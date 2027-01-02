import { afterEach, beforeEach, expect, it, vi } from "vitest";
// loading the page takes seconds: not within the time of the first test
import "~/App";
import { NodesActionType } from "~/types/actions";
import type { StackNode } from "~/types/node";

// jsdom has no layout, and placing a menu in it takes seconds
vi.mock("~/components/ui/menu-position", () => ({
  createMenuPosition: () => {},
}));

const HOME = "ws://127.0.0.1:8000/run";
const OTHER = "ws://127.0.0.1:9000/run";
/** Nobody answers there. */
const AWAY = "ws://127.0.0.1:9001/run";

/** The runners' disks. */
let disks: Record<string, Map<string, string>>;
let down: boolean;
/** Whether the runners have a folder for presets. */
let enabled: boolean;
/** Methods that do their work and then fail: what each one fails with. */
let failing: Record<string, string>;
/** How long a runner takes to answer, and to give one preset. */
let delay: number;
let presetDelay: number;

const draft = (runner = HOME) =>
  JSON.parse(disks[runner].get("draft.json") ?? "null");
const draftPath = (runner = HOME) => draft(runner)?.nodes[0].options.path;

let close = () => {};

/** Opens the page anew: nothing but the browser's storage and the disks is left
 * of the one before. */
const open = async (runner = HOME) => {
  close();
  vi.resetModules();
  window.history.replaceState({}, "", `/?api=${runner}`);
  const [{ App }, ws, store, { clearStoredNodes }, { cleanup, mount }] =
    await Promise.all([
      import("~/App"),
      import("~/lib/ws"),
      import("~/context/store-bridge"),
      import("~/components/crash/crash"),
      import("@rezejs/testing-library"),
    ]);
  vi.spyOn(ws.wsHub, "call").mockImplementation(
    async (method: string, data: { name?: string; content?: string } = {}) => {
      const files = disks[ws.endpoint()];
      const name = String(data.name);
      const ms = name.startsWith("user-") ? presetDelay : delay;
      await new Promise((resolve) => setTimeout(resolve, ms));
      if (down) throw new Error("no link");
      if (method === "config_list")
        return { entries: [...files.keys()], enabled };
      if (method === "config_write") {
        const { pipeline, ...file } = JSON.parse(String(data.content));
        const pipeline_sha256 = pipeline === null ? null : "digest";
        files.set(name, JSON.stringify({ ...file, pipeline_sha256 }));
      }
      const code = failing[method];
      if (code === "timeout") throw new ws.WsRequestError(code, method);
      if (code)
        throw new ws.WsRequestError("remote", method, "", {
          code,
          params: {},
          at: {},
        });
      return { name, content: files.get(name) };
    },
  );
  close = () => {
    window.dispatchEvent(new Event("pagehide"));
    cleanup();
    close = () => {};
  };
  mount(() => <App />);
  const change = (payload: Partial<StackNode>) =>
    store.dispatchAction({
      type: NodesActionType.CHANGE,
      payload: { uid: store.stackNodes()[0].uid, ...payload },
    });
  return {
    path: () => store.stackNodes()[0].options.path,
    uids: () => store.stackNodes().map(({ uid }) => uid),
    setPath: (path: string) => change({ options: { path } }),
    unfold: () => change({ collapsed: false }),
    setRunner: ws.setEndpoint,
    clearStoredNodes,
  };
};

const wait = (ms: number) => vi.advanceTimersByTimeAsync(ms);

/** Another browser changes the stack and saves it on the disk of this runner. */
const changeElsewhere = (path: string, clockAhead = 0, runner = HOME) => {
  const file = draft() ?? draft(OTHER);
  file.nodes[0].options.path = path;
  const changed_at = Date.now() + clockAhead;
  disks[runner].set("draft.json", JSON.stringify({ ...file, changed_at }));
};

const stored = (runner = HOME) =>
  localStorage.getItem(`reline-web:stack:${runner}`) ?? "";

/** Another tab with the same link changes the stack. */
const changeInOtherTab = (path: string) => {
  const record = JSON.parse(stored());
  record.nodes[0].options.path = path;
  record.changedAt = Date.now();
  localStorage.setItem(`reline-web:stack:${HOME}`, JSON.stringify(record));
  window.dispatchEvent(new StorageEvent("storage"));
};

/** The stack was changed and saved here, then changed in another browser. */
const openAfterAnother = async (answersIn = delay) => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  changeElsewhere("/raws/ch07");
  delay = answersIn;
  return open();
};

beforeEach(() => {
  vi.useFakeTimers();
  disks = { [HOME]: new Map(), [OTHER]: new Map() };
  down = false;
  enabled = true;
  failing = {};
  delay = 10;
  presetDelay = 10;
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
    clear: () => entries.clear(),
    key: (at: number) => [...entries.keys()][at] ?? null,
    get length() {
      return entries.size;
    },
  });
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  vi.stubGlobal("matchMedia", () => new EventTarget());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
});

afterEach(() => {
  close();
  vi.unstubAllGlobals();
  vi.useRealTimers();
  window.history.replaceState({}, "", "/");
});

it("a change made right before the page is closed is not undone by the draft", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  const changed_at = Date.now();
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch05");
  expect(draft()).toMatchObject({ changed_at });
  first.setPath("/raws/ch06");
  await wait(0);

  const second = await open();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch06");
  expect(draftPath()).toBe("/raws/ch06");
});

it("what was changed without the runner gets to its disk later", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  down = true;
  first.setPath("/raws/ch06");
  await wait(2000);
  expect(draftPath()).toBe("/raws/ch05");

  down = false;
  const second = await open();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch06");
  expect(draftPath()).toBe("/raws/ch06");
});

it("what was changed without the runner gets to its disk when its address is entered", async () => {
  const home = await open();
  await wait(1000);
  home.setPath("/raws/ch05");
  await wait(1000);
  down = true;
  home.setPath("/raws/ch06");
  await wait(1000);
  down = false;
  const other = await open(OTHER);
  await wait(1000);
  other.setPath("/raws/ch07");
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch05");

  other.setRunner(HOME);
  await wait(1000);
  expect(other.path()).toBe("/raws/ch06");
  expect(draftPath()).toBe("/raws/ch06");
});

it("a change made while the runner is away replaces an earlier draft", async () => {
  const second = await openAfterAnother();
  down = true;
  await wait(1000);
  second.setPath("/raws/ch08");
  await wait(1000);

  down = false;
  await wait(20_000);
  expect(second.path()).toBe("/raws/ch08");
  expect(draftPath()).toBe("/raws/ch08");
});

it("a draft from a clock that is ahead does not undo what was changed after it", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  changeElsewhere("/raws/ch07", 3_600_000);

  const second = await open();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch07");
  down = true;
  const third = await open();
  await wait(1000);
  third.setPath("/raws/ch08");
  await wait(1000);

  down = false;
  const fourth = await open();
  await wait(1000);
  expect(fourth.path()).toBe("/raws/ch08");
});

it("a draft changed later in another browser is opened", async () => {
  const second = await openAfterAnother();
  const { changed_at } = draft();
  await wait(2000);
  expect(second.path()).toBe("/raws/ch07");
  expect(draft().changed_at).toBe(changed_at);
});

it("a draft that the editor opens is told from what the user imports", async () => {
  const second = await openAfterAnother();
  const { onStoreAction } = await import("~/context/actions");
  const seen: unknown[] = [];
  onStoreAction(({ type, origin }) => seen.push([type, origin]));
  await wait(1000);
  second.setPath("/raws/ch08");
  expect(seen).toEqual([
    ["IMPORT", "disk"],
    ["CHANGE", undefined],
  ]);
});

it("nodes of another address are told from it too, those of another tab are not", async () => {
  enabled = false;
  const other = await open(OTHER);
  other.setPath("/raws/ch05");
  await wait(1000);
  const tab = await open();
  const { onStoreAction } = await import("~/context/actions");
  const seen: unknown[] = [];
  onStoreAction(({ type, origin }) => seen.push([type, origin, tab.path()]));
  tab.setPath("/raws/ch06");
  await wait(1000);
  changeInOtherTab("/raws/ch07");
  tab.setRunner(OTHER);
  await wait(1000);
  expect(seen).toEqual([
    ["CHANGE", undefined, "/raws/ch06"],
    ["IMPORT", "disk", "/raws/ch05"],
  ]);
});

it("what a plugin does with the nodes of another address does not replace a later draft", async () => {
  const other = await open(OTHER);
  await wait(1000);
  other.setPath("/raws/ch05");
  await wait(1000);
  disks[HOME] = new Map(disks[OTHER]);
  changeElsewhere("/raws/ch07", 0, OTHER);
  const tab = await open();
  await wait(1000);
  const { onStoreAction } = await import("~/context/actions");
  onStoreAction(({ origin }) => {
    if (origin === "disk") tab.setPath(`${String(tab.path())}/fixed`);
  });
  tab.setRunner(OTHER);
  await wait(1000);
  expect(tab.path()).toBe("/raws/ch07/fixed");
  expect(draftPath(OTHER)).toBe("/raws/ch07");
});

it.each(["timeout", "storage_lost"])(
  "a draft that was not given (%s) is asked for again",
  async (code) => {
    const second = await openAfterAnother();
    failing = { config_read: code };
    await wait(1000);
    failing = {};
    await wait(20_000);
    expect(second.path()).toBe("/raws/ch07");
  },
);

it("changes made after a draft was opened are saved too", async () => {
  const second = await openAfterAnother();
  await wait(1000);
  second.setPath("/raws/ch08");
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch08");
});

it("the draft of this browser does not rebuild the stack", async () => {
  const second = await openAfterAnother();
  await wait(1000);
  const uids = second.uids();

  const third = await open();
  await wait(1000);
  expect(third.uids()).toEqual(uids);
});

it("unfolding a card does not count as a change", async () => {
  const second = await openAfterAnother();
  second.unfold();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch07");

  changeElsewhere("/raws/ch09");
  second.unfold();
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch09");
});

it("what is typed before the disk answers gives way to a later draft", async () => {
  const second = await openAfterAnother(500);
  await wait(100);
  second.setPath("/raws/ch06");
  await wait(3000);
  expect(second.path()).toBe("/raws/ch07");
  expect(draftPath()).toBe("/raws/ch07");
});

it("a later draft is opened without waiting for the presets", async () => {
  await openAfterAnother();
  disks[HOME].set("user-1.json", JSON.stringify({ ...draft(), id: "user-1" }));
  presetDelay = 15_000;
  const second = await open();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch07");
  second.setPath("/raws/ch08");
  await wait(20_000);
  expect(second.path()).toBe("/raws/ch08");
  expect(draftPath()).toBe("/raws/ch08");
});

it("the draft of a runner that was left is not opened", async () => {
  const second = await openAfterAnother(500);
  await wait(700);
  second.setRunner(OTHER);
  await wait(3000);
  expect(second.path()).toBe("/raws/ch05");
  expect(draftPath(OTHER)).toBe("/raws/ch05");
});

it("an earlier change does not replace a later draft when the link is back", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  down = true;
  first.setPath("/raws/ch06");
  await wait(6000);
  changeElsewhere("/raws/ch07", 3_600_000);
  down = false;
  await wait(20_000);
  expect(draftPath()).toBe("/raws/ch07");

  first.setPath("/raws/ch08");
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch08");
});

it("each runner opens the stack from its own disk", async () => {
  const home = await open();
  await wait(1000);
  home.setPath("/raws/ch05");
  await wait(1000);
  const other = await open(OTHER);
  await wait(1000);
  expect(draftPath(OTHER)).toBe("/raws/ch05");
  other.setPath("/raws/ch06");
  await wait(1000);

  const again = await open();
  await wait(1000);
  expect(again.path()).toBe("/raws/ch05");
  expect(draftPath()).toBe("/raws/ch05");
  again.setRunner(OTHER);
  await wait(1000);
  expect(again.path()).toBe("/raws/ch06");
  expect(draftPath(OTHER)).toBe("/raws/ch06");
  again.setRunner(HOME);
  await wait(1000);
  expect(again.path()).toBe("/raws/ch05");
  expect(draftPath()).toBe("/raws/ch05");
});

it("each link has its own stack, a new one begins with the last", async () => {
  enabled = false;
  const home = await open();
  home.setPath("/raws/ch05");
  await wait(0);
  const other = await open(OTHER);
  expect(other.path()).toBe("/raws/ch05");
  other.setPath("/raws/ch06");
  await wait(0);

  expect((await open(OTHER)).path()).toBe("/raws/ch06");
  const again = await open();
  expect(again.path()).toBe("/raws/ch05");
  again.setRunner(OTHER);
  await wait(0);
  expect(again.path()).toBe("/raws/ch06");
  again.setRunner(HOME);
  await wait(0);
  expect(again.path()).toBe("/raws/ch05");
});

it("an address that is entered shows the nodes of its disk", async () => {
  const tab = await open();
  await wait(1000);
  tab.setPath("/raws/ch05");
  await wait(1000);
  changeElsewhere("/raws/ch07", -3_600_000, OTHER);
  tab.setRunner(OTHER);
  await wait(1000);
  expect(tab.path()).toBe("/raws/ch07");

  tab.setRunner(HOME);
  await wait(1000);
  expect(tab.path()).toBe("/raws/ch05");
  expect(draftPath(OTHER)).toBe("/raws/ch07");
});

it("a later draft of the address that is entered is opened", async () => {
  const other = await open(OTHER);
  await wait(1000);
  other.setPath("/raws/ch05");
  await wait(1000);
  disks[HOME] = new Map(disks[OTHER]);
  changeElsewhere("/raws/ch07", 0, OTHER);
  const home = await open();
  await wait(1000);
  home.setPath("/raws/ch06");
  await wait(1000);
  home.setRunner(AWAY);
  await wait(1000);
  home.setRunner(OTHER);
  await wait(1000);
  expect(home.path()).toBe("/raws/ch07");
});

it("the draft of a runner that was left is not opened at an address whose disk is not asked", async () => {
  const lan = "ws://192.168.0.5:8000/run";
  const other = await open(lan);
  other.setPath("/raws/ch06");
  await wait(1000);
  const home = await open();
  await wait(1000);
  delay = 500;
  home.setPath("/raws/ch05");
  await wait(1000);
  home.setRunner(lan);
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch05");
  expect(home.path()).toBe("/raws/ch06");
  expect(JSON.parse(stored(lan)).savedAt).toBe(-1);
});

it("a change made right before another address is entered stays at the first one", async () => {
  const tab = await open();
  await wait(1000);
  tab.setPath("/raws/ch05");
  await wait(0);
  tab.setRunner(OTHER);
  await wait(0);
  tab.setPath("/raws/ch06");
  await wait(1000);

  expect((await open()).path()).toBe("/raws/ch05");
});

it("a change made in another tab with the same link is shown at once", async () => {
  const tab = await open();
  await wait(1000);
  tab.setPath("/raws/ch05");
  await wait(1000);
  const uids = tab.uids();
  changeInOtherTab("/raws/ch06");
  const written = stored();
  expect(tab.path()).toBe("/raws/ch06");
  expect(tab.uids()).toEqual(uids);

  await wait(1000);
  expect(stored()).toBe(written);
  expect(draftPath()).toBe("/raws/ch05");

  tab.setPath("/raws/ch07");
  await wait(1000);
  expect(stored()).toContain("/raws/ch07");
  expect(draftPath()).toBe("/raws/ch07");
});

it("a change taken from another tab is not replaced by an earlier draft", async () => {
  const tab = await openAfterAnother(500);
  await wait(700);
  changeInOtherTab("/raws/ch08");
  await wait(3000);
  expect(tab.path()).toBe("/raws/ch08");
});

it.each(["opened", "entered"])(
  "the stack that gave way to the draft of an address that is %s does not come back",
  async (how) => {
    const other = await open(OTHER);
    await wait(1000);
    other.setPath("/raws/ch05");
    await wait(1000);
    changeElsewhere("/raws/ch07", -3_600_000);
    delay = 500;
    let tab = await open();
    if (how === "entered") {
      await wait(500);
      const before = await open(OTHER);
      before.setPath("/raws/ch06");
      await wait(0);
      tab = await open(OTHER);
      tab.setRunner(HOME);
    }
    await wait(1100);
    expect(tab.path()).toBe("/raws/ch07");
    expect(stored()).toContain("/raws/ch05");
    window.dispatchEvent(new StorageEvent("storage"));
    expect(tab.path()).toBe("/raws/ch07");
  },
);

it("nodes taken from another tab stay with this one at another address", async () => {
  enabled = false;
  const tab = await open();
  tab.setPath("/raws/ch05");
  await wait(1000);
  changeInOtherTab("/raws/ch06");
  await wait(1000);
  tab.setRunner(OTHER);
  await wait(1000);
  const home = await open();
  home.setPath("/raws/ch07");
  await wait(1000);
  expect((await open(OTHER)).path()).toBe("/raws/ch06");
});

it("a tab where a later change was made does not take an earlier one", async () => {
  const tab = await open();
  await wait(1000);
  changeInOtherTab("/raws/ch05");
  await wait(1000);
  tab.setPath("/raws/ch06");
  window.dispatchEvent(new StorageEvent("storage"));
  await wait(1000);
  expect(tab.path()).toBe("/raws/ch06");
});

it("what was saved without an answer does not go to another runner", async () => {
  const other = await open(OTHER);
  await wait(1000);
  other.setPath("/raws/ch01");
  await wait(1000);
  const home = await open();
  await wait(1000);
  failing = { config_write: "timeout" };
  home.setPath("/raws/ch05");
  await wait(1000);
  failing = {};
  await open();
  await wait(1000);
  expect(draftPath()).toBe("/raws/ch05");

  const again = await open(OTHER);
  await wait(1000);
  expect(again.path()).toBe("/raws/ch01");
  expect(draftPath(OTHER)).toBe("/raws/ch01");
});

it("a draft that cannot be read is replaced only by a new change", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  first.setPath("/raws/ch06");
  await wait(0);
  disks[HOME].set("draft.json", "{");

  const second = await open();
  await wait(1000);
  expect(disks[HOME].get("draft.json")).toBe("{");
  down = true;
  second.setPath("/raws/ch07");
  await wait(1000);
  down = false;
  await wait(20_000);
  expect(draftPath()).toBe("/raws/ch07");
});

it("a draft edited by hand is opened", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  const text = disks[HOME].get("draft.json")!;
  disks[HOME].set("draft.json", text.replace("/raws/ch05", "/raws/ch06"));

  const second = await open();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch06");
});

it("nodes that were reset do not come back from the disk", async () => {
  const first = await open();
  await wait(1000);
  first.setPath("/raws/ch05");
  await wait(1000);
  changeElsewhere("/raws/ch07", 3_600_000);
  const second = await open();
  await wait(1000);
  expect(second.path()).toBe("/raws/ch07");
  second.clearStoredNodes();

  const third = await open();
  await wait(1000);
  expect(third.path()).not.toBe("/raws/ch07");
  expect(draftPath()).toBe(third.path());
});

it("nodes that were reset do not come back with the answer to their last save", async () => {
  const first = await open();
  await wait(1000);
  delay = 500;
  first.setPath("/raws/ch05");
  await wait(1000);
  first.clearStoredNodes();
  await wait(1000);

  const second = await open();
  await wait(3000);
  expect(second.path()).not.toBe("/raws/ch05");
});
