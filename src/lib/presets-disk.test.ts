import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  onTestFinished,
  vi,
} from "vitest";
import { NodeType } from "~/types/enums";
import type { StackNode } from "~/types/node";

class MemoryStorage {
  private data = new Map<string, string>();
  get length() {
    return this.data.size;
  }
  key(i: number) {
    return [...this.data.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.data.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.data.set(k, String(v));
  }
  removeItem(k: string) {
    this.data.delete(k);
  }
}

/** The runner's folder, in memory, behind the same four methods the real one
 * answers. Each method can be made to fail. */
const runner = vi.hoisted(() => ({
  enabled: true,
  down: false,
  /** The code a delete is refused with. */
  refusal: undefined as string | undefined,
  beforeReply: undefined as ((call: string) => void) | undefined,
  /** How long one file takes. The next request waits for the one before. */
  msPerFile: 0,
  previous: Promise.resolve(),
  files: new Map<string, string>(),
  pipelines: new Map<string, unknown>(),
  calls: [] as string[],
}));

vi.mock("~/lib/ws", async () => {
  await import("~/lib/ws/core");
  const { wsMethods } = await import("~/lib/ws/methods");
  class WsRequestError extends Error {
    constructor(
      readonly kind: string,
      readonly method: string,
      readonly failure?: { code: string },
    ) {
      super(`${method}: ${kind}`);
    }
  }
  return {
    WsRequestError,
    wsHub: {
      call: async (name: string, data: Record<string, unknown>) => {
        const call =
          name === "config_list" ? name : `${name} ${String(data.name)}`;
        runner.calls.push(call);
        runner.beforeReply?.(call);
        if (runner.down) throw new WsRequestError("closed", name);
        if (runner.msPerFile) {
          const sent = Date.now();
          runner.previous = runner.previous.then(
            () => new Promise((done) => setTimeout(done, runner.msPerFile)),
          );
          await runner.previous;
          if (Date.now() - sent > (wsMethods.get(name)?.timeoutMs ?? 17_000))
            throw new WsRequestError("timeout", name);
        }
        const file = String(data.name);
        switch (name) {
          case "config_list":
            return {
              entries: [...runner.files.keys()].sort(),
              enabled: runner.enabled,
            };
          case "config_read":
            if (!runner.files.has(file))
              throw new WsRequestError("remote", name);
            return { name: file, content: runner.files.get(file) };
          case "config_write": {
            const { pipeline, ...editor } = JSON.parse(String(data.content));
            runner.pipelines.set(file, pipeline);
            runner.files.set(
              file,
              JSON.stringify({
                ...editor,
                pipeline_sha256: pipeline ? "digest" : null,
              }),
            );
            return { name: file };
          }
          case "config_delete":
            if (runner.refusal !== undefined)
              throw new WsRequestError("remote", name, {
                code: runner.refusal,
              });
            if (!runner.files.delete(file))
              throw new WsRequestError("remote", name);
            return {};
          default:
            throw new Error(`unexpected ${name}`);
        }
      },
    },
  };
});

const node = (type: string = NodeType.LEVEL): StackNode =>
  ({ uid: "u1", type, options: {} }) as StackNode;

const fileOf = (id: string, name = id, nodes: unknown[] = [node()]) =>
  JSON.stringify({ id, name, description: "", nodes });

/** This many presets that only the browser has. */
const inBrowser = (count: number) => {
  const ids = Array.from({ length: count }, (_, i) => `user-${i + 101}`);
  const list = ids.map((id) => fileOf(id)).join();
  localStorage.setItem("reline-web:presets", `[${list}]`);
};

const fresh = async () => {
  vi.resetModules();
  return import("~/lib/presets");
};

const names = (presets: Array<{ id: string }>) => presets.map((p) => p.id);

beforeEach(() => {
  runner.enabled = true;
  runner.down = false;
  runner.refusal = undefined;
  runner.beforeReply = undefined;
  runner.msPerFile = 0;
  runner.files = new Map();
  runner.pipelines.clear();
  runner.calls = [];
  vi.stubGlobal("localStorage", new MemoryStorage());
  window.history.replaceState({}, "", "/");
});
afterEach(() => vi.unstubAllGlobals());

describe("presets on the runner's disk", () => {
  it("tracks another editor's saves and deletes without resurrecting a deleted file", async () => {
    const p = await fresh();
    runner.files.set("draft.json", fileOf("draft"));
    await p.syncPresets();
    runner.files.set("user-31.json", fileOf("user-31", "Shared"));
    await p.refreshPresets();
    expect(names(p.allPresets())).toContain("user-31");
    runner.files.delete("user-31.json");
    await p.refreshPresets();
    expect(names(p.allPresets())).not.toContain("user-31");
    expect([...runner.files.keys()]).toEqual(["draft.json"]);
  });

  it("keeps the presets when the runner's folder is suddenly empty", async () => {
    const p = await fresh();
    runner.files.set("user-31.json", fileOf("user-31", "Shared"));
    await p.syncPresets();
    runner.files.clear();
    await p.refreshPresets();
    expect(names(p.allPresets())).toContain("user-31");
    expect([...runner.files.keys()]).toEqual(["user-31.json"]);

    runner.files.set("user-31.json", "{ not json");
    await p.syncPresets();
    expect(names(p.allPresets())).toContain("user-31");
  });

  it("another runner's folder deletes nothing here", async () => {
    const p = await fresh();
    const { setEndpoint } = await import("~/lib/ws/endpoint");
    runner.files.set("user-31.json", fileOf("user-31", "Shared"));
    await p.syncPresets();
    runner.files = new Map([["user-32.json", fileOf("user-32", "Other")]]);
    setEndpoint("ws://127.0.0.1:9000/run");
    await p.syncPresets();
    expect(names(p.allPresets())).toContain("user-31");
  });

  it("asks for the draft before the other files", async () => {
    for (const id of ["chapter", "draft", "user-31"])
      runner.files.set(`${id}.json`, fileOf(id));
    const p = await fresh();
    await p.syncPresets();
    expect(runner.calls[1]).toBe("config_read draft.json");
  });

  it("one file that never comes does not keep the others away", async () => {
    const p = await fresh();
    const { WsRequestError } = await import("~/lib/ws");
    for (const id of ["user-31", "user-32"])
      runner.files.set(`${id}.json`, fileOf(id));
    runner.beforeReply = (call) => {
      if (call === "config_read user-31.json")
        throw new WsRequestError("timeout", "config_read");
    };
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("synced");
    expect(names(p.allPresets())).toContain("user-32");
  });

  it("reads and rewrites a full folder on a slow disk", async () => {
    vi.useFakeTimers();
    onTestFinished(() => void vi.useRealTimers());
    const ids = Array.from({ length: 50 }, (_, i) => `user-${i + 101}`);
    for (const id of ["draft", ...ids])
      runner.files.set(`${id}.json`, fileOf(id));
    runner.msPerFile = 4000;
    const p = await fresh();
    void p.syncPresets();
    await vi.advanceTimersByTimeAsync(450_000);
    expect(p.presetsDisk()).toBe("synced");
    expect(names(p.allPresets())).toEqual(expect.arrayContaining(ids));
  });

  it("a deleted preset leaves the disk though the others cannot be written", async () => {
    runner.files.set("user-31.json", fileOf("user-31"));
    localStorage.setItem("reline-web:presets:deleted", '["user-31"]');
    inBrowser(5);
    const p = await fresh();
    runner.beforeReply = (call) => {
      if (call.startsWith("config_write")) throw new Error("disk full");
    };
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("failed");
    expect(runner.files.size).toBe(0);
  });

  it("presets are saved though others cannot be deleted", async () => {
    const ids = Array.from({ length: 5 }, (_, i) => `user-${i + 31}`);
    for (const id of ids) runner.files.set(`${id}.json`, fileOf(id));
    localStorage.setItem("reline-web:presets:deleted", JSON.stringify(ids));
    inBrowser(6);
    const p = await fresh();
    runner.refusal = "no_permission";
    await p.syncPresets();
    expect(runner.files.size).toBe(11);
    expect(p.presetsDisk()).toBe("failed");
  });

  it("sends no more presets once the address is another one", async () => {
    inBrowser(12);
    const p = await fresh();
    const { setEndpoint } = await import("~/lib/ws/endpoint");
    runner.beforeReply = (call) => {
      if (call.startsWith("config_write"))
        setEndpoint("ws://127.0.0.1:9000/run");
    };
    await p.syncPresets();
    expect(runner.files.size).toBe(5);
    expect(p.presetsDisk()).toBe("idle");
  });

  it("adds a runnable pipeline to older presets and keeps drafts separate", async () => {
    const p = await fresh();
    const { createDefaultNodes } = await import("~/lib/nodes");
    const nodes = createDefaultNodes();
    runner.files.set("user-1.json", fileOf("user-1", "Test", nodes));
    await p.syncPresets();
    expect(await p.saveDraft(nodes, 1)).toBe(true);
    for (const file of ["user-1.json", "draft.json"])
      expect(runner.pipelines.get(file)).toMatchObject({
        nodes: expect.any(Array),
        preprocess: expect.any(Array),
      });
    await p.syncPresets();
    expect(p.diskDraft()?.nodes.map((node) => node.type)).toEqual(
      nodes.map((node) => node.type),
    );
    expect(names(p.allPresets())).not.toContain("draft");
  });

  it("does nothing, and says so, when the runner has no folder", async () => {
    runner.enabled = false;
    const p = await fresh();
    p.saveUserPreset("Local", [node()]);
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("off");
    expect(runner.calls).toEqual(["config_list"]);
    expect(p.allPresets().some((preset) => preset.name === "Local")).toBe(true);
  });

  it("a runner that cannot be reached is a failure and loses nothing", async () => {
    const p = await fresh();
    p.saveUserPreset("Local", [node()]);
    runner.down = true;
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("failed");
    expect(p.presetsDiskProblem()).toEqual({ raw: "config_list: closed" });
    expect(p.allPresets().some((preset) => preset.name === "Local")).toBe(true);

    // the reason goes with the failure
    runner.down = false;
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("synced");
    expect(p.presetsDiskProblem()).toBeUndefined();
  });

  it("a file the runner could not delete is a failure, a missing one is not", async () => {
    const p = await fresh();
    const kept = p.saveUserPreset("Kept", [node()]);
    await p.syncPresets();
    runner.refusal = "path_not_found";
    p.deletePreset(kept.id);
    await vi.waitFor(() =>
      expect(runner.calls).toContain(`config_delete ${kept.id}.json`),
    );
    // the refusal has to get back before its absence means anything
    await new Promise((resolve) => setTimeout(resolve, 0));
    expect(p.presetsDisk()).toBe("synced");

    const locked = p.saveUserPreset("Locked", [node()]);
    runner.refusal = "no_permission";
    p.deletePreset(locked.id);
    await vi.waitFor(() => expect(p.presetsDisk()).toBe("failed"));
    expect(p.presetsDiskProblem()).toEqual({ raw: "config_delete: remote" });
  });

  it("brings the two sides together: disk-only comes here, browser-only goes there", async () => {
    runner.files.set("user-2.json", fileOf("user-2", "From disk"));
    const p = await fresh();
    const mine = p.saveUserPreset("From browser", [node()]);
    await p.syncPresets();

    expect(p.presetsDisk()).toBe("synced");
    const all = p.allPresets();
    expect(all.map((preset) => preset.name)).toEqual(
      expect.arrayContaining(["From disk", "From browser"]),
    );
    expect([...runner.files.keys()].sort()).toEqual(
      [`${mine.id}.json`, "user-2.json"].sort(),
    );
    expect(
      JSON.parse(runner.files.get(`${mine.id}.json`) ?? "{}"),
    ).toMatchObject({
      id: mine.id,
      name: "From browser",
      description: "panel.presets.description.user",
    });
  });

  it("the disk's copy wins for the same id", async () => {
    const p = await fresh();
    const mine = p.saveUserPreset("Old name", [node()]);
    runner.files.set(`${mine.id}.json`, fileOf(mine.id, "New name"));
    await p.syncPresets();
    expect(
      p
        .allPresets()
        .filter((preset) => preset.id === mine.id)
        .map((x) => x.name),
    ).toEqual(["New name"]);
  });

  it("leaves a file it cannot read alone — never overwrites it", async () => {
    runner.files.set("user-9.json", "{ not json");
    runner.files.set("user-8.json", fileOf("user-7", "Renamed by hand"));
    const p = await fresh();
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("synced");
    expect(runner.files.get("user-9.json")).toBe("{ not json");
    expect(runner.files.get("user-8.json")).toBe(
      fileOf("user-7", "Renamed by hand"),
    );
    expect(
      p.allPresets().filter((preset) => preset.id.startsWith("user-")),
    ).toEqual([]);
  });

  it("a file that cannot be read is skipped, a lost link is a failure", async () => {
    runner.files.set("user-1.json", fileOf("user-1"));
    runner.files.set("user-2.json", fileOf("user-2"));
    const p = await fresh();
    runner.beforeReply = (call) => {
      if (call === "config_read user-1.json")
        runner.files.delete("user-1.json");
    };
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("synced");
    expect(names(p.allPresets())).toContain("user-2");

    runner.beforeReply = (call) => {
      if (call === "config_read user-2.json") runner.down = true;
    };
    await p.syncPresets();
    expect(p.presetsDisk()).toBe("failed");
    expect(p.presetsDiskProblem()).toEqual({ raw: "config_read: closed" });
  });

  it("takes only user presets from the disk", async () => {
    runner.files.set("default.json", fileOf("default", "Hijack"));
    const p = await fresh();
    await p.syncPresets();
    expect(p.allPresets().map((preset) => preset.name)).not.toContain("Hijack");
  });

  it("keeps nodes of a file honest: junk nodes are dropped, not rendered", async () => {
    runner.files.set(
      "user-3.json",
      fileOf("user-3", "Junk", [null, 7, node()]),
    );
    const p = await fresh();
    await p.syncPresets();
    const preset = p.allPresets().find((x) => x.id === "user-3");
    expect(preset?.nodes).toHaveLength(1);
  });

  it("is idempotent: a second sync writes nothing", async () => {
    const p = await fresh();
    p.saveUserPreset("Once", [node()]);
    await p.syncPresets();
    runner.calls = [];
    await p.syncPresets();
    expect(runner.calls.filter((c) => c.startsWith("config_write"))).toEqual(
      [],
    );
  });
});

describe("saving and deleting after a sync", () => {
  it("a save goes to the disk as it happens", async () => {
    const p = await fresh();
    await p.syncPresets();
    const saved = p.saveUserPreset("Live", [node()]);
    await vi.waitFor(() =>
      expect(runner.files.has(`${saved.id}.json`)).toBe(true),
    );
  });

  it("before any sync a save stays in the browser — no runner is known", async () => {
    const p = await fresh();
    p.saveUserPreset("Quiet", [node()]);
    expect(runner.calls).toEqual([]);
  });

  it("a delete removes the file", async () => {
    const p = await fresh();
    await p.syncPresets();
    const saved = p.saveUserPreset("Gone soon", [node()]);
    await vi.waitFor(() => expect(runner.files.size).toBe(1));
    p.deletePreset(saved.id);
    await vi.waitFor(() => expect(runner.files.size).toBe(0));
    expect(names(p.allPresets())).not.toContain(saved.id);
  });

  it("a delete that could not reach the runner is not undone by the next sync", async () => {
    const p = await fresh();
    const saved = p.saveUserPreset("Doomed", [node()]);
    await p.syncPresets();
    expect(runner.files.size).toBe(1);

    runner.down = true;
    p.deletePreset(saved.id);
    await vi.waitFor(() => expect(p.presetsDisk()).toBe("failed"));
    expect(runner.files.size).toBe(1);

    runner.down = false;
    await p.syncPresets();
    // the file is gone from the disk, and did not come back as a "new" preset
    expect(runner.files.size).toBe(0);
    expect(names(p.allPresets())).not.toContain(saved.id);
  });

  it("deleting a preset that never reached the disk is not a failure", async () => {
    const p = await fresh();
    await p.syncPresets();
    runner.files.clear();
    const saved = p.saveUserPreset("Never written", [node()]);
    runner.files.clear();
    p.deletePreset(saved.id);
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(p.presetsDisk()).toBe("synced");
  });

  it("an overwritten preset does not come back from a runner that has it", async () => {
    const p = await fresh();
    const old = p.saveUserPreset("Same", [node()]);
    runner.files.set(`${old.id}.json`, fileOf(old.id, "Same"));
    vi.spyOn(Date, "now").mockReturnValueOnce(Date.now() + 1);
    const { id } = p.saveUserPreset("Same", []);
    await p.syncPresets();
    expect([...runner.files.keys()]).toEqual([`${id}.json`]);
  });

  it("a save the browser refuses keeps the old preset, runner or not", async () => {
    const p = await fresh();
    await p.syncPresets();
    const old = p.saveUserPreset("Live", [node()]);
    vi.spyOn(localStorage, "setItem").mockImplementation(() => {
      throw new Error("quota");
    });
    expect(() => p.saveUserPreset("Live", [])).toThrow("refused");
    expect(names(p.allPresets())).toContain(old.id);
  });

  it("hiding a stock preset is local and never touches the disk", async () => {
    const p = await fresh();
    await p.syncPresets();
    runner.calls = [];
    p.deletePreset("default");
    expect(runner.calls).toEqual([]);
  });
});

describe("saving and deleting during a sync", () => {
  const syncAndMeanwhile = async (
    call: string,
    act: (p: Awaited<ReturnType<typeof fresh>>) => void,
  ) => {
    runner.files.set("user-1.json", fileOf("user-1"));
    localStorage.setItem("reline-web:presets", `[${fileOf("user-2")}]`);
    const p = await fresh();
    runner.beforeReply = (current) => {
      if (current !== call) return;
      runner.beforeReply = undefined;
      act(p);
    };
    await p.syncPresets();
    return p;
  };

  it.each([
    ["user-1", "config_list", "user-2"],
    ["user-1", "config_read user-1.json", "user-2"],
    ["user-1", "config_write user-2.json", "user-2"],
    ["user-2", "config_write user-2.json", "user-1"],
  ])("%s deleted during %s does not come back", async (gone, call, left) => {
    const p = await syncAndMeanwhile(call, (presets) =>
      presets.deletePreset(gone),
    );
    expect(p.presetsDisk()).toBe("synced");
    expect([...runner.files.keys()]).toEqual([`${left}.json`]);

    await p.syncPresets();
    expect(names(p.allPresets())).toContain(left);
    expect(names(p.allPresets())).not.toContain(gone);
  });

  it("a preset saved meanwhile reaches the disk too", async () => {
    let saved = "";
    await syncAndMeanwhile("config_write user-2.json", (presets) => {
      saved = presets.saveUserPreset("Meanwhile", [node()]).id;
    });
    expect([...runner.files.keys()]).toContain(`${saved}.json`);
  });
});

it("a deleted preset is removed from the disk even if its file cannot be read", async () => {
  localStorage.setItem("reline-web:presets:deleted", '["user-1"]');
  runner.files.set("user-1.json", "{ not json");
  const p = await fresh();
  await p.syncPresets();
  expect(runner.files.size).toBe(0);
  expect(localStorage.getItem("reline-web:presets:deleted")).toBeNull();
});
