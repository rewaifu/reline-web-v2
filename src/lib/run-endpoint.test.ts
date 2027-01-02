import { Buffer } from "node:buffer";
import { decode, encode } from "notepack.io";
import { tick } from "@rezejs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "~/lib/ws/protocol";

// the Node build that vitest loads reads strings out of a Buffer only
vi.mock("notepack.io", async (original) => {
  const real = await original<typeof import("notepack.io")>();
  return {
    ...real,
    decode: (bytes: Uint8Array): unknown => real.decode(Buffer.from(bytes)),
  };
});

/** The runner address is one setting, not a field only `start()` reads: the
 * reported bug was the app behaving as if the address came from the URL alone —
 * `ls` kept dialling it and a typed value that was never used
 * in a run was lost on the next tab switch. The frames below are also checked
 * once, because "the UI sends its config and nothing else" is the contract the
 * deployment relies on. */

interface FakeStorage {
  getItem(key: string): string | null;
  setItem(key: string, value: string): void;
  clear(): void;
  readonly length: number;
}

/** jsdom in this setup has no storage of its own, and the module only needs
 * get/set/clear semantics — a Map is the whole contract. */
const useStorage = (): FakeStorage => {
  const map = new Map<string, string>();
  const storage: FakeStorage = {
    getItem: (key) => map.get(key) ?? null,
    setItem: (key, value) => void map.set(key, value),
    clear: () => map.clear(),
    get length() {
      return map.size;
    },
  };
  vi.stubGlobal("localStorage", storage);
  return storage;
};

const useUrl = (search: string) =>
  window.history.replaceState({}, "", `/${search}`);

class StubSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  url: string;
  closed = false;
  readyState = 1;
  binaryType = "arraybuffer";
  onopen: (() => void) | null = null;
  onmessage: ((event: unknown) => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  sent: unknown[] = [];
  constructor(url: string) {
    this.url = url;
    sockets.push(this);
  }
  send(data: unknown) {
    this.sent.push(data);
  }
  close() {
    this.closed = true;
    this.readyState = 3;
  }
}

let sockets: StubSocket[] = [];

// The endpoint is read once, when the module is first evaluated: exercising
// "what the app starts with" needs a fresh module registry, which a static
// import cannot give (the address would be frozen at the first test).
const loadRun = async () => {
  vi.resetModules();
  const ws = await import("~/lib/ws");
  const { createRunClient } = await import("~/lib/run-client");
  return { ...ws, createRunClient };
};

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("run endpoint", () => {
  let storage: FakeStorage;

  beforeEach(() => {
    storage = useStorage();
    useUrl("");
  });

  it("takes ?api= at load, the stored value otherwise", async () => {
    useUrl("?api=wss://from-url/run");
    storage.setItem("reline-web:runEndpoint", "ws://stored/run");
    const run = await loadRun();
    expect(run.endpoint()).toBe("wss://from-url/run");

    useUrl("");
    const reloaded = await loadRun();
    expect(reloaded.endpoint()).toBe("ws://stored/run");
  });

  it("a run does not take the address out of the link", async () => {
    useUrl("?api=wss://from-url/run");
    const run = await loadRun();
    run.setEndpoint(run.endpoint());
    expect(window.location.search).toBe("?api=wss://from-url/run");
  });

  it("a tab opened without a link keeps its address when another is used", async () => {
    storage.setItem("reline-web:runEndpoint", "wss://first/run");
    await loadRun();
    storage.setItem("reline-web:runEndpoint", "wss://second/run");
    expect((await loadRun()).endpoint()).toBe("wss://first/run");
  });

  it("an entered address takes the place of the one in the link", async () => {
    useUrl("?api=wss://from-url/run&plugins=off#top");
    const run = await loadRun();
    run.setEndpoint(" https://typed/run ");
    expect(run.endpoint()).toBe("wss://typed/run");
    expect(window.location.href).toMatch(
      /\/\?api=wss:\/\/typed\/run&plugins=off#top$/,
    );

    useUrl("");
    expect((await loadRun()).endpoint()).toBe("wss://typed/run");
  });

  it("the built-in address counts as chosen only once it is used", async () => {
    const run = await loadRun();
    storage.setItem("reline-web:runEndpoint", "wss://second/run");
    expect(run.endpoint()).toBe("ws://127.0.0.1:8000/run");
    expect(run.endpointConfigured()).toBe(false);
    expect(window.location.search).toBe("");
    run.setEndpoint(run.endpoint());
    expect(run.endpointConfigured()).toBe(true);
    expect(window.location.search).toBe("?api=ws://127.0.0.1:8000/run");
  });

  it.each([
    ["wss://0123456789abcdef.kuma.pics/run", true],
    ["ws://localhost:8000/run", true],
    ["ws://127.0.0.1/run", true],
    ["wss://facade.kuma.pics/run", false],
    ["wss://0123456789abcdef.kuma.pics.example/run", false],
    ["ws://192.168.0.2:8000/run", false],
  ])("the page may turn to %s on its own: %s", async (address, trusted) => {
    expect((await loadRun()).endpointTrusted()).toBe(false);
    useUrl(`?api=${address}`);
    expect((await loadRun()).endpointTrusted()).toBe(trusted);
  });
});

describe("the run frame", () => {
  beforeEach(() => {
    useStorage();
    useUrl("");
    sockets = [];
    vi.stubGlobal("WebSocket", StubSocket);
  });

  it("carries the config, the run's number and nothing else", async () => {
    const run = await loadRun();
    const client = run.createRunClient();
    client.start("ws://runner/run", { nodes: [], preprocess: [] });
    // a real socket opens asynchronously; `start` goes out once the runner has
    // named its version
    const [socket] = sockets;
    socket.onopen?.();
    const d = { protocol: PROTOCOL_VERSION };
    socket.onmessage?.({
      data: new Uint8Array(encode({ m: "version", id: 1, d })).buffer,
    });

    const frame = decode(socket.sent[1] as Uint8Array) as {
      m: string;
      d: Record<string, unknown>;
    };
    expect(frame.m).toBe("start");
    // where the runner reads and writes is a launch parameter, never a frame
    // field the UI could get wrong
    expect(Object.keys(frame.d)).toEqual(["pipeline", "run_id"]);
    client.stop();
  });
});

describe("ls follows the address", () => {
  beforeEach(() => {
    useStorage();
    useUrl("");
    sockets = [];
    vi.stubGlobal("WebSocket", StubSocket);
  });

  it("dials the current address and drops a socket to the old one", async () => {
    const run = await loadRun();
    run.setEndpoint("ws://first/run");
    tick();
    // same reason as `loadRun`: the client is a singleton created at import
    const { lsClient } = await import("~/lib/ls-client");

    void lsClient.ls("/a").catch(() => {});
    expect(sockets.map((socket) => socket.url)).toEqual(["ws://first/run"]);

    // the user edits the address while that socket is still open
    run.setEndpoint("ws://second/run");
    tick();
    void lsClient.ls("/b").catch(() => {});
    expect(sockets.map((socket) => socket.url)).toEqual([
      "ws://first/run",
      "ws://second/run",
    ]);
    expect(sockets[0].closed).toBe(true);
  });
});
