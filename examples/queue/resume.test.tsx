import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { root, store } from "reze-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PROTOCOL_VERSION } from "../../src/lib/ws/protocol";
import type { Component } from "../../src/types/component";
import type { PureConfig, StackNode } from "../../src/types/node";

/** The queue over the real run client: what it does after a stop, a reload and a
 * lost link. Only the runner is not real. */

vi.mock("notepack.io", () => ({
  encode: (value: unknown) => new TextEncoder().encode(JSON.stringify(value)),
  decode: (input: Uint8Array) =>
    JSON.parse(new TextDecoder().decode(input)) as unknown,
}));

const URL = "ws://127.0.0.1:8000/run";

interface Frame {
  m: string;
  d?: Record<string, unknown>;
}

interface Result {
  ok: boolean;
  cancelled?: boolean;
  error?: string;
  warnings?: object[];
}
const CANCELLED = { ok: false, cancelled: true };
/** One run at a time, and the finished ones are remembered by their numbers. */
const runner = {
  going: undefined as string | undefined,
  results: new Map<string, Result>(),
  started: [] as PureConfig[],
  sockets: new Set<Socket>(),
  /** Takes a run up, and its answer is lost. */
  mute: false,
  /** Ends a stopped run only when the test says so. */
  slow: false,
  tell(frame: Frame) {
    for (const socket of this.sockets) socket.receive(frame);
  },
  finish(result: Result = { ok: true }) {
    const run_id = this.going!;
    this.going = undefined;
    this.results.set(run_id, result);
    this.tell({ m: "done", d: { ...result, run_id } });
  },
  answer({ m, d = {} }: Frame): Frame | undefined {
    const run_id = d.run_id as string;
    if (m === "version") return { m, d: { protocol: PROTOCOL_VERSION } };
    if (m === "start") {
      if (this.going !== undefined)
        return {
          m: "error",
          d: { failure: { code: "busy" }, run_id: this.going },
        };
      this.started.push(d.pipeline as PureConfig);
      this.going = run_id;
      return this.mute ? undefined : { m: "accepted", d: { run_id } };
    }
    if (m === "stop") {
      if (!this.slow) queueMicrotask(() => this.finish(CANCELLED));
      return { m: "ok" };
    }
    if (m !== "status" && m !== "attach") return undefined;
    const result = this.results.get(run_id);
    if (run_id !== this.going && result === undefined)
      return { m: "error", d: { failure: { code: "unknown_run" } } };
    const ended = result?.cancelled ? "cancelled" : "failed";
    const status =
      result === undefined ? "running" : result.ok ? "done" : ended;
    return {
      m: m === "attach" ? "attached" : m,
      d: { run_id, status, ...(result === undefined ? {} : { result }) },
    };
  },
};

class Socket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  readyState = Socket.CONNECTING;
  binaryType = "";
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: ArrayBuffer }) => void) | null = null;
  constructor() {
    queueMicrotask(() => {
      if (this.readyState !== Socket.CONNECTING) return;
      this.readyState = Socket.OPEN;
      runner.sockets.add(this);
      this.onopen?.();
    });
  }
  send(payload: Uint8Array) {
    const frame = JSON.parse(new TextDecoder().decode(payload)) as Frame;
    const reply = runner.answer(frame);
    if (reply !== undefined) queueMicrotask(() => this.receive(reply));
  }
  receive(frame: Frame | "garbage") {
    const bytes = new TextEncoder().encode(
      frame === "garbage" ? "?" : JSON.stringify(frame),
    );
    this.onmessage?.({ data: bytes.buffer as ArrayBuffer });
  }
  close() {
    this.readyState = Socket.CLOSED;
    runner.sockets.delete(this);
  }
}

/** Lets the frames, the promises behind them and the page catch up. */
const settle = async () => {
  for (let i = 0; i < 5; i++) {
    await new Promise((resolve) => setTimeout(resolve, 0));
    tick();
  }
};

/** Opens the page; the browser's storage is what is left of the one before. */
const open = async (kept?: StackNode[]) => {
  for (const socket of runner.sockets) {
    socket.onmessage = null;
    socket.onclose = null;
  }
  runner.sockets.clear();
  cleanup();
  vi.resetModules();
  const [
    { createPluginApi },
    { bindStore },
    { createNodesDispatch },
    { createDefaultNodes },
    { uiRegistry },
    { setLocale },
    { runClient, RUN_ID_KEY },
    plugin,
  ] = await Promise.all([
    import("../../src/lib/plugins/api"),
    import("../../src/context/store-bridge"),
    import("../../src/context/reducer"),
    import("../../src/lib/nodes"),
    import("../../src/lib/ui/registry"),
    import("../../src/lib/i18n"),
    import("../../src/lib/run-client"),
    import("./src/index"),
  ]);
  setLocale("en");
  let nodes!: StackNode[];
  root(() => {
    const stack = store<StackNode[]>(kept ?? createDefaultNodes());
    nodes = stack;
    bindStore(stack, createNodesDispatch(stack));
  });
  // as the page does it
  if (localStorage.getItem(RUN_ID_KEY) !== null) runClient.recover();
  const caps = ["ui", "storage", "run", "config", "store", "i18n"] as const;
  const api = createPluginApi({
    manifest: {
      id: "reline.queue",
      name: "x",
      version: "1.0.0",
      api: 2,
      entry: "x.js",
      caps: [...caps],
    },
    granted: new Set(caps),
    own: () => {},
    log: () => {},
  });
  root(() => {
    void plugin.default.activate(api as never);
  });
  const tab = uiRegistry
    .panelTabs()
    .find((t) => t.id === "reline.queue:queue")!;
  const Toolbar = uiRegistry.slotEntries("topbar")[0]
    .Component as unknown as Component<object>;
  const { el } = mount(() => (
    <>
      <tab.Component selectedUid={() => null} />
      <Toolbar />
    </>
  ));
  await settle();
  const find = (name: string) =>
    [...el.querySelectorAll("button")].find(
      (b) => b.textContent === name || b.getAttribute("aria-label") === name,
    );
  const rows = () => [...el.querySelectorAll<HTMLElement>(".rq-step")];
  return {
    nodes,
    api,
    runClient,
    rows,
    find,
    press: async (name: string) => {
      const button = find(name);
      if (button === undefined) throw new Error(`no button “${name}”`);
      expect(button.disabled).toBe(false);
      fire(button, "click");
      await settle();
    },
    play: async (at: number) => {
      fire(rows()[at].querySelector(".rq-play")!, "click");
      await settle();
    },
    /** Three steps that write `a`, `b`, `c`; the third reads what the first wrote. */
    fill: () => {
      for (const [from, to] of [
        ["raws", "a"],
        ["raws", "b"],
        ["a", "c"],
      ]) {
        const reader = { path: from, mode: "gray", recursive: false };
        const config = {
          nodes: [
            { type: "folder_reader", options: reader },
            { type: "folder_writer", options: { path: to, format: "png" } },
          ],
          preprocess: [],
        };
        api.config!.replaceStack(api.config!.parse(JSON.stringify(config)));
        fire(find("Add to queue")!, "click");
      }
      tick();
    },
    /** “Start” of the Run tab. */
    startShown: () =>
      runClient.start(
        URL,
        api.config!.toPure(nodes),
        nodes.map(({ uid }) => uid),
      ),
    click: async (at: number, part = ".rq-name") => {
      fire(rows()[at].querySelector(part)!, "click");
      await settle();
    },
    canResume: () => !find("⟳ Resume queue")!.disabled,
    statuses: () => rows().map((row) => row.dataset.status),
    line: () => el.querySelector(".rq-line")?.textContent,
  };
};

const lose = async () => {
  for (const socket of runner.sockets) socket.receive("garbage");
  await settle();
};
const finish = async (result?: Result) => {
  runner.finish(result);
  await settle();
};
/** Where each run was told to write. */
const written = () =>
  runner.started.map(({ nodes }) => nodes.at(-1)!.options.path);
const moved = {
  code: "output_exists",
  params: { path: "/data/a", result: "/data/a_1" },
  at: { index: 1 },
};

beforeEach(() => {
  localStorage.clear();
  runner.going = undefined;
  runner.results.clear();
  runner.started = [];
  runner.mute = false;
  runner.slow = false;
  vi.stubGlobal("WebSocket", Socket);
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
});

describe("a queue that was interrupted", () => {
  it("goes on after a reload with the run that is still going", async () => {
    const before = await open();
    before.fill();
    await before.press("▶ Run queue");
    await finish({ ok: true, warnings: [moved] });
    expect(before.statuses()).toEqual(["ok", "running", "pending"]);

    const page = await open();
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
    await page.press("⟳ Resume queue");
    expect(page.line()).toBe("Queue 2/3");
    expect(written()).toEqual(["a", "b"]);
    await finish();
    expect(page.statuses()).toEqual(["ok", "ok", "running"]);
    // the third step reads where the runner has put the result of the first
    expect(written()).toEqual(["a", "b", "c"]);
    expect(runner.started[2].nodes[0].options.path).toBe("/data/a_1");
    await finish();
    expect(page.line()).toBe("Queue finished: 3 of 3 steps done");
    expect(page.canResume()).toBe(false);
  });

  it("marks the step that was going even if nobody resumes the queue", async () => {
    const before = await open();
    before.fill();
    await before.press("▶ Run queue");
    const page = await open();
    await finish();
    expect(page.statuses()).toEqual(["ok", "pending", "pending"]);
    expect(written()).toEqual(["a"]);
  });

  it("learns how a run ended that ended while the page was closed", async () => {
    const before = await open();
    before.fill();
    await before.press("▶ Run queue");
    await finish();
    runner.sockets.clear();
    await finish({ ok: true });
    const page = await open();
    await page.press("⟳ Resume queue");
    expect(page.statuses()).toEqual(["ok", "ok", "running"]);
    expect(written()).toEqual(["a", "b", "c"]);
  });

  it("runs the step again when the runner was restarted", async () => {
    const before = await open();
    before.fill();
    await before.press("▶ Run queue");
    await finish();
    runner.going = undefined;
    runner.results.clear();
    const page = await open();
    await page.press("⟳ Resume queue");
    expect(written()).toEqual(["a", "b", "b"]);
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
  });

  it("does not count a step that was removed after it was done", async () => {
    const page = await open();
    page.fill();
    await page.press("▶ Run queue");
    await finish();
    await page.click(0, ".rq-remove");
    expect(page.line()).toBe("Queue 1/2");
    await finish();
    await finish();
    expect(page.line()).toBe("Queue finished: 2 of 2 steps done");
  });

  it("starts a stopped step anew and leaves the done and the skipped alone", async () => {
    const page = await open();
    page.fill();
    await page.press("▶ Run queue");
    await page.press("Skip");
    expect(page.statuses()).toEqual(["skipped", "running", "pending"]);
    page.runClient.stop();
    await settle();
    expect(page.statuses()).toEqual(["skipped", "cancelled", "pending"]);
    await page.press("⟳ Resume queue");
    expect(written()).toEqual(["a", "b", "b"]);
    await finish();
    await finish();
    expect(page.statuses()).toEqual(["skipped", "ok", "ok"]);
  });

  it("tries a failed step again, and stops at it again", async () => {
    const page = await open();
    page.fill();
    await page.press("▶ Run queue");
    await finish({ ok: false, error: "no images" });
    expect(page.statuses()).toEqual(["failed", "pending", "pending"]);
    await page.press("⟳ Resume queue");
    await finish({ ok: false, error: "no images" });
    expect(page.statuses()).toEqual(["failed", "pending", "pending"]);
    expect(written()).toEqual(["a", "a"]);
  });

  it("finds the run again after the link was lost", async () => {
    const page = await open();
    page.fill();
    await page.press("▶ Run queue");
    await finish();
    await lose();
    expect(page.statuses()).toEqual(["ok", "failed", "pending"]);
    expect(runner.going).toBeDefined();
    await page.press("⟳ Resume queue");
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
    await finish();
    expect(page.statuses()).toEqual(["ok", "ok", "running"]);
    expect(written()).toEqual(["a", "b", "c"]);
  });

  it("waits for a run that is none of its steps and does not count it", async () => {
    const page = await open();
    page.fill();
    await page.play(0);
    await finish();
    const other = { nodes: [], preprocess: [] } as unknown as PureConfig;
    page.runClient.start(URL, other);
    await settle();
    await page.press("⟳ Resume queue");
    expect(page.line()).toBe("The queue waits for the run to end");
    expect(page.find("Skip")).toBeUndefined();
    expect(page.statuses()).toEqual(["ok", "pending", "pending"]);
    await finish();
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
  });

  it("does not go on after a run that was stopped while it waited", async () => {
    const page = await open();
    page.fill();
    await page.play(0);
    await finish();
    const other = { nodes: [], preprocess: [] } as unknown as PureConfig;
    page.runClient.start(URL, other);
    await settle();
    await page.press("⟳ Resume queue");
    page.runClient.stop();
    await settle();
    expect(page.statuses()).toEqual(["ok", "pending", "pending"]);
    expect(runner.going).toBeUndefined();
  });
});

describe("a run that the queue lost sight of", () => {
  const start = async () => {
    const page = await open();
    page.fill();
    await page.press("▶ Run queue");
    return page;
  };

  it("is not forgotten when another step is tried meanwhile", async () => {
    const page = await start();
    await lose();
    await page.play(1);
    expect(page.statuses()).toEqual(["failed", "failed", "pending"]);
    await finish();
    await page.press("⟳ Resume queue");
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
    expect(written()).toEqual(["a", "b"]);
  });

  it("is found by the number it was asked for with, also after a reload", async () => {
    runner.mute = true;
    await start();
    await lose();
    const page = await open();
    await page.press("⟳ Resume queue");
    expect(page.statuses()).toEqual(["running", "pending", "pending"]);
    runner.mute = false;
    await finish();
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
    expect(written()).toEqual(["a", "b"]);
  });

  it("is asked about after a run that is none of the steps", async () => {
    const page = await start();
    await lose();
    await finish();
    const other = { nodes: [], preprocess: [] } as unknown as PureConfig;
    page.runClient.start(URL, other);
    await settle();
    await page.press("⟳ Resume queue");
    await finish();
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
    expect(runner.started).toHaveLength(3);
  });

  it("of a step that was removed neither counts nor stops the queue", async () => {
    const page = await start();
    await finish();
    await lose();
    await page.click(1, ".rq-remove");
    await page.press("⟳ Resume queue");
    expect(page.line()).toBe("The queue waits for the run to end");
    await finish({ ok: false, error: "no images" });
    expect(page.line()).toBe("Queue 2/2");
    await finish();
    expect(page.line()).toBe("Queue finished: 2 of 2 steps done");
    expect(written()).toEqual(["a", "b", "c"]);
  });

  it("says nothing about a step that was done again since", async () => {
    const page = await start();
    await lose();
    await finish({ ok: false, error: "no images" });
    await page.play(0);
    await finish();
    await page.press("⟳ Resume queue");
    expect(page.statuses()).toEqual(["ok", "running", "pending"]);
    expect(written()).toEqual(["a", "a", "b"]);
  });

  it("is run again at once if it was stopped before the queue was resumed", async () => {
    const page = await start();
    await lose();
    await finish(CANCELLED);
    await page.press("⟳ Resume queue");
    expect(page.statuses()).toEqual(["running", "pending", "pending"]);
    expect(written()).toEqual(["a", "a"]);
  });

  it("is waited for and run again if its stop was not waited for", async () => {
    const page = await start();
    runner.slow = true;
    page.runClient.stop();
    await settle();
    page.runClient.giveUp();
    await settle();
    expect(page.statuses()).toEqual(["failed", "pending", "pending"]);
    await page.press("⟳ Resume queue");
    expect(written()).toEqual(["a"]);
    await finish(CANCELLED);
    expect(page.statuses()).toEqual(["running", "pending", "pending"]);
    expect(written()).toEqual(["a", "a"]);
  });

  it("is run again when the page was reloaded in the middle of its stop", async () => {
    const before = await start();
    runner.slow = true;
    before.runClient.stop();
    await settle();
    const page = await open();
    expect(page.runClient.stopAsked()).toBe(true);
    await page.press("⟳ Resume queue");
    await finish(CANCELLED);
    expect(written()).toEqual(["a", "a"]);
  });

  it("ends the queue when it is stopped after the queue was resumed", async () => {
    const page = await start();
    runner.slow = true;
    page.runClient.stop();
    await settle();
    page.runClient.giveUp();
    await settle();
    await page.press("⟳ Resume queue");
    page.runClient.stop();
    await settle();
    await finish(CANCELLED);
    expect(page.statuses()).toEqual(["cancelled", "pending", "pending"]);
    expect(written()).toEqual(["a"]);
  });

  it.each([
    ["it was found after a reload", true],
    ["it was found after the link was lost", false],
  ])("ends the queue when another device stops it: %s", async (_how, again) => {
    let page = await start();
    if (again) page = await open();
    else await lose();
    await page.press("⟳ Resume queue");
    await finish(CANCELLED);
    expect(page.statuses()).toEqual(["cancelled", "pending", "pending"]);
    expect(written()).toEqual(["a"]);
  });
});

describe("a step run alone", () => {
  it("gets its status, and the queue goes on with the others", async () => {
    const page = await open();
    page.fill();
    expect(page.canResume()).toBe(false);
    await page.play(1);
    expect(page.statuses()).toEqual(["pending", "running", "pending"]);
    expect(page.rows()[0].querySelector("button.rq-play")).toHaveProperty(
      "disabled",
      true,
    );
    await finish();
    expect(page.statuses()).toEqual(["pending", "ok", "pending"]);
    await page.press("⟳ Resume queue");
    await finish();
    await finish();
    expect(written()).toEqual(["b", "a", "c"]);
    expect(page.statuses()).toEqual(["ok", "ok", "ok"]);
  });

  it("counts when it is open and is started from the Run tab", async () => {
    const page = await open();
    page.fill();
    const start = async () => {
      page.startShown();
      await settle();
    };
    // the user's own stack is nobody's step
    await start();
    await finish();
    expect(page.statuses()).toEqual(["pending", "pending", "pending"]);
    fire(page.rows()[1], "click");
    await settle();
    await start();
    expect(page.statuses()).toEqual(["pending", "running", "pending"]);
    await finish({ ok: false, error: "no images" });
    expect(page.statuses()).toEqual(["pending", "failed", "pending"]);
  });

  it("a step opened while the user's own stack is being started is not that run", async () => {
    const page = await open();
    page.fill();
    page.startShown();
    tick();
    expect(page.runClient.phase()).toBe("connecting");
    await page.click(1);
    await finish();
    expect(page.statuses()).toEqual(["pending", "pending", "pending"]);
  });

  it("Stop after a queue that ended with Skip is a stop", async () => {
    const page = await open();
    page.fill();
    await page.press("▶ Run queue");
    await finish();
    await finish();
    await page.press("Skip");
    expect(page.statuses()).toEqual(["ok", "ok", "skipped"]);
    await page.click(0);
    page.startShown();
    await settle();
    page.runClient.stop();
    await settle();
    expect(page.statuses()).toEqual(["cancelled", "ok", "skipped"]);
    expect(page.canResume()).toBe(true);
  });

  it("a run found by “Resume” of the Run tab is not taken for the open step", async () => {
    const page = await open();
    page.fill();
    // the user's own stack, and its link is lost
    page.startShown();
    await settle();
    await lose();
    fire(page.rows()[1], "click");
    await settle();
    page.runClient.recover();
    await settle();
    expect(page.runClient.phase()).toBe("running");
    expect(page.runClient.record()?.config).toBeDefined();
    expect(page.statuses()).toEqual(["pending", "pending", "pending"]);
  });
});

it("Reset makes every step waiting again and forgets where the results are", async () => {
  const page = await open();
  page.fill();
  expect(page.find("Reset queue")!.disabled).toBe(true);
  await page.play(0);
  expect(page.find("Reset queue")!.disabled).toBe(true);
  await finish({ ok: true, warnings: [moved] });
  await page.press("Reset queue");
  expect(page.statuses()).toEqual(["pending", "pending", "pending"]);
  expect(page.canResume()).toBe(false);
  await page.play(2);
  expect(runner.started[1].nodes[0].options.path).toBe("a");
});
