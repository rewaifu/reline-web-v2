import {
  cleanup,
  fire,
  mount,
  settle,
  tick,
  type Mounted,
} from "@rezejs/testing-library";
import { root, store } from "reze-js";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { PluginApi } from "../../src/lib/plugins/api";
import type { RunOutcome } from "../../src/lib/run-client";
import type { Component } from "../../src/types/component";
import type { PureConfig, StackNode } from "../../src/types/node";

/** The Queue plugin against the real host API: its own source, the
 * real `createPluginApi`, a real stack — only the run client is replaced (a run
 * needs a runner). What is checked is the plugin's contract: steps run one at a
 * time, in order, each only after the previous one ended, and a failure or a
 * stop ends the queue. */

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

/** A runner that records what it was asked to run and ends each run on demand. */
const fakeRun = vi.hoisted(() => {
  const state = {
    started: [] as unknown[],
    listeners: new Set<
      (o: { ok: boolean; cancelled: boolean; text: string }) => void
    >(),
    busy: false,
    stops: 0,
    progress: undefined as unknown,
    stopAsked: false,
  };
  return state;
});

vi.mock("../../src/lib/run-client", () => ({
  runClient: {
    phase: () => (fakeRun.busy ? "running" : "idle"),
    progress: () => fakeRun.progress,
    stopAsked: () => fakeRun.stopAsked,
    record: () => undefined,
    start: (_url: string, config: unknown) => {
      if (fakeRun.busy) return false;
      fakeRun.busy = true;
      fakeRun.started.push(config);
      return true;
    },
    stop: () => {
      fakeRun.stops += 1;
    },
    onFinish: (listener: (o: RunOutcome) => void) => {
      fakeRun.listeners.add(listener as never);
      return () => fakeRun.listeners.delete(listener as never);
    },
  },
}));

const endRun = (outcome: Partial<RunOutcome> = {}) => {
  fakeRun.busy = false;
  for (const listener of Array.from(fakeRun.listeners))
    listener({
      ok: true,
      cancelled: false,
      text: "run.done",
      warnings: [],
      lost: false,
      forgotten: false,
      ...outcome,
    } as never);
};

let mem: MemoryStorage;

/** A new page load: storage survives unless the test says otherwise. */
const boot = async (
  options: { freshStorage?: boolean; nodes?: StackNode[] } = {},
) => {
  if (options.freshStorage === true) {
    mem = new MemoryStorage();
    vi.stubGlobal("localStorage", mem);
  }
  vi.resetModules();
  fakeRun.started = [];
  fakeRun.listeners.clear();
  fakeRun.busy = false;
  fakeRun.stops = 0;
  fakeRun.progress = undefined;
  fakeRun.stopAsked = false;
  const [
    { createPluginApi },
    { bindStore },
    { createNodesDispatch },
    { createDefaultNodes },
    ui,
    { setLocale },
    plugin,
  ] = await Promise.all([
    import("../../src/lib/plugins/api"),
    import("../../src/context/store-bridge"),
    import("../../src/context/reducer"),
    import("../../src/lib/nodes"),
    import("../../src/lib/ui/registry"),
    import("../../src/lib/i18n"),
    import("./src/index"),
  ]);
  setLocale("en");
  let nodes!: StackNode[];
  const disposers: (() => void)[] = [];
  root(() => {
    // the harness hands the store out to the test, outside any scope
    const nodesStore = store<StackNode[]>(
      options.nodes ?? createDefaultNodes(),
    );
    nodes = nodesStore;
    disposers.push(bindStore(nodesStore, createNodesDispatch(nodesStore)));
  });
  const api = createPluginApi({
    manifest: {
      id: "reline.queue",
      name: "x",
      version: "1.0.0",
      api: 2,
      entry: "x.js",
      caps: ["ui", "storage", "run", "config", "store", "i18n"],
    },
    granted: new Set(["ui", "storage", "run", "config", "store", "i18n"]),
    own: (d) => disposers.push(d),
    log: () => {},
  });
  root(() => {
    void plugin.default.activate(api as never);
  });
  const tab = ui.uiRegistry
    .panelTabs()
    .find((t) => t.id === "reline.queue:queue")!;
  const [controls] = ui.uiRegistry.slotEntries("run.controls");
  const [preset] = ui.uiRegistry.slotEntries("preset.actions");
  const [code] = ui.uiRegistry.slotEntries("code.actions");
  const [summary] = ui.uiRegistry.slotEntries("stack.summary");
  const [toolbar] = ui.uiRegistry.slotEntries("topbar");
  const mountSlot = (entry: typeof controls, context = {}) => {
    const Part = entry.Component as unknown as Component<object>;
    return mount(() => <Part {...context} />);
  };
  const Summary = summary.Component as unknown as Component<object>;
  const Controls = controls.Component as unknown as Component<object>;
  const Toolbar = toolbar.Component as unknown as Component<object>;
  const view = mount(() => (
    <>
      <div>
        <tab.Component selectedUid={() => null} />
      </div>
      <Controls />
      <header>
        <Summary />
      </header>
      <Toolbar />
    </>
  ));
  const runTab = (context: object) => mountSlot(controls, context);
  const codeTab = (text: string) => mountSlot(code, { text: () => text });
  const presetRow = (context: object) => mountSlot(preset, { preset: context });
  return {
    view,
    api: api as PluginApi,
    nodes,
    disposers,
    presetRow,
    codeTab,
    runTab,
  };
};

const button = (view: Mounted, name: RegExp) => {
  const found = [...view.el.querySelectorAll("button")].find(
    (b) =>
      name.test(b.textContent ?? "") ||
      name.test(b.getAttribute("aria-label") ?? ""),
  );
  if (found === undefined) throw new Error(`no button ${name}`);
  return found as HTMLButtonElement;
};
const rows = (view: Mounted) => view.el.querySelectorAll(".rq-step");
const statuses = (view: Mounted) =>
  [...rows(view)].map((row) => row.getAttribute("data-status"));
const line = (view: Mounted) => view.el.querySelector(".rq-line")?.textContent;
const key = (el: Element, name: string) =>
  el.dispatchEvent(new KeyboardEvent("keydown", { key: name, bubbles: true }));
const typesOf = (nodes: readonly StackNode[]) => nodes.map(({ type }) => type);
/** Lets pending promises and the run-finish callbacks land, then flushes the DOM. */
const drain = async () => {
  await Promise.resolve();
  tick();
  await settle();
  tick();
};

beforeEach(() => {
  mem = new MemoryStorage();
  vi.stubGlobal("localStorage", mem);
});
afterEach(() => {
  cleanup();
  document.body.replaceChildren();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Queue plugin", () => {
  it("builds steps from the current stack and runs them one after another", async () => {
    const { view, api, nodes } = await boot();
    fire(button(view, /Add to queue/), "click");
    // edit the stack between steps: the second step is a different config
    api.store!.dispatch({ type: "DELETE", payload: nodes[1].uid } as never);
    tick();
    fire(button(view, /Add to queue/), "click");
    tick();
    expect(rows(view)).toHaveLength(2);

    fire(button(view, /Run queue/), "click");
    await drain();
    // the first step only: the second waits for the first to end
    expect(fakeRun.started).toHaveLength(1);
    endRun();
    await drain();
    expect(fakeRun.started).toHaveLength(2);
    const [first, second] = fakeRun.started as PureConfig[];
    expect(first.nodes.length).toBe(second.nodes.length + 1);
    endRun();
    await drain();
    expect(statuses(view)).toEqual(["ok", "ok"]);
    expect(line(view)).toBe("Queue finished: 2 of 2 steps done");
  });

  it("stops at the first failure by default, and carries on when asked to", async () => {
    let w = await boot();
    for (let i = 0; i < 3; i++) fire(button(w.view, /Add to queue/), "click");
    tick();
    fire(button(w.view, /Run queue/), "click");
    await drain();
    endRun({ ok: false });
    await drain();
    expect(fakeRun.started).toHaveLength(1);
    expect(statuses(w.view)).toEqual(["failed", "pending", "pending"]);

    cleanup();
    w = await boot({ freshStorage: true });
    for (let i = 0; i < 3; i++) fire(button(w.view, /Add to queue/), "click");
    tick();
    // the last switch on the tab is "stop at the first failure"
    fire(w.view.el.querySelectorAll("[role=switch]")[3]!, "click");
    tick();
    fire(button(w.view, /Run queue/), "click");
    await drain();
    endRun({ ok: false });
    await drain();
    endRun();
    await drain();
    endRun();
    await drain();
    expect(fakeRun.started).toHaveLength(3);
    expect(statuses(w.view)).toEqual(["failed", "ok", "ok"]);
  });

  it("only enabled steps run, in list order, and the arrow keys change the order", async () => {
    const { view, nodes, api } = await boot();
    fire(button(view, /Add to queue/), "click");
    api.store!.dispatch({ type: "DELETE", payload: nodes[0].uid } as never);
    tick();
    fire(button(view, /Add to queue/), "click");
    api.store!.dispatch({ type: "DELETE", payload: nodes[0].uid } as never);
    tick();
    fire(button(view, /Add to queue/), "click");
    tick();
    const sizes = () => rows(view).length;
    expect(sizes()).toBe(3);
    // switch the middle step off, then move the last one to the top
    fire(rows(view)[1].querySelector("[role=switch]")!, "click");
    tick();
    const grip = (at: number) => rows(view)[at].querySelector(".rq-grip")!;
    key(grip(2), "ArrowUp");
    tick();
    key(grip(1), "ArrowUp");
    tick();
    // the row itself is for opening, not for moving
    key(rows(view)[2], "ArrowUp");
    tick();
    fire(button(view, /Run queue/), "click");
    await drain();
    endRun();
    await drain();
    const lengths = (fakeRun.started as PureConfig[]).map(
      (c) => c.nodes.length,
    );
    // default stack has 7 nodes; the steps hold 7, 6, 5 — after the moves the
    // last (5) is first, then the first (7); the switched-off 6 never ran
    expect(lengths).toEqual([5, 7]);
    endRun();
    await drain();
  });

  it("Stop of the Run tab ends the queue: nothing after the step starts", async () => {
    const { view } = await boot();
    for (let i = 0; i < 2; i++) fire(button(view, /Add to queue/), "click");
    tick();
    fire(button(view, /Run queue/), "click");
    await drain();
    endRun({ ok: false, cancelled: true });
    await drain();
    expect(fakeRun.started).toHaveLength(1);
    expect(statuses(view)).toEqual(["cancelled", "pending"]);
  });

  it("Skip stops the step and goes on to the next one", async () => {
    const { view } = await boot();
    for (let i = 0; i < 2; i++) fire(button(view, /Add to queue/), "click");
    tick();
    expect(() => button(view, /^Skip$/)).toThrow();
    fire(button(view, /Run queue/), "click");
    await drain();
    expect(line(view)).toBe("Queue 1/2");
    fire(button(view, /^Skip$/), "click");
    expect(fakeRun.stops).toBe(1);
    endRun({ ok: false, cancelled: true });
    await drain();
    expect(fakeRun.started).toHaveLength(2);
    expect(statuses(view)).toEqual(["skipped", "running"]);
    expect(line(view)).toBe("Queue 2/2");
    // the skip was for the first step only
    endRun({ ok: false, cancelled: true });
    await drain();
    expect(statuses(view)).toEqual(["skipped", "cancelled"]);
    expect(() => button(view, /^Skip$/)).toThrow();
  });

  it.each([
    ["the link was lost", false],
    ["a skip was not confirmed", true],
  ])("ends when %s: the runner may be busy still", async (_name, skipped) => {
    const { view } = await boot();
    for (let i = 0; i < 2; i++) fire(button(view, /Add to queue/), "click");
    tick();
    fire(view.el.querySelectorAll("[role=switch]")[2]!, "click");
    tick();
    fire(button(view, /Run queue/), "click");
    await drain();
    if (skipped) fire(button(view, /^Skip$/), "click");
    const text = { raw: "no answer" };
    endRun({ ok: false, cancelled: skipped, lost: true, text });
    await drain();
    expect(fakeRun.started).toHaveLength(1);
    expect(statuses(view)).toEqual(["failed", "pending"]);
    // below the row: the name and the buttons stay level with each other
    expect(rows(view)[0].lastElementChild?.textContent).toBe("no answer");
  });

  it("a step added to a queue that runs is run as well", async () => {
    const { view } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    expect(document.querySelector(".rq-toast")?.textContent).toBe(
      "Added to the queue: Step 1",
    );
    fire(button(view, /Run queue/), "click");
    await drain();
    expect(line(view)).toBe("Queue 1/1");
    fire(button(view, /Add to queue/), "click");
    await drain();
    expect(line(view)).toBe("Queue 1/2");
    endRun();
    await drain();
    expect(fakeRun.started).toHaveLength(2);
    endRun();
    await drain();
    expect(statuses(view)).toEqual(["ok", "ok"]);
  });

  it("the Queue tab runs and skips too, below the list", async () => {
    const { view } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    const tab = view.el.querySelector(".rq")!;
    const labels = () =>
      [...tab.querySelectorAll(".rq-run button")].map((b) => b.textContent);
    const always = ["▶ Run queue", "⟳ Resume queue", "Reset queue"];
    expect(labels()).toEqual(always);
    expect(
      [...tab.querySelector(".rq-actions")!.querySelectorAll("button")].map(
        (b) => b.textContent,
      ),
    ).toEqual(["Import configs…", "Clear queue"]);
    const run = view.el.querySelector("div > .rq-run:not(.rq .rq-run)")!;
    expect(run.textContent).toBe(always.join(""));
    expect(
      tab
        .querySelector(".rq-list")!
        .compareDocumentPosition(tab.querySelector(".rq-run")!) &
        Node.DOCUMENT_POSITION_FOLLOWING,
    ).toBeTruthy();
    fire(tab.querySelector(".rq-run button")!, "click");
    await drain();
    expect(labels()).toEqual([...always, "Skip"]);
    expect(tab.querySelector(".rq-line")?.textContent).toBe("Queue 1/1");
    endRun();
    await drain();
  });

  it("names the open step above the stack; a click beside the steps closes it", async () => {
    const { view, api, nodes } = await boot();
    fire(button(view, /Add to queue/), "click");
    api.store!.dispatch({ type: "DELETE", payload: nodes[0].uid } as never);
    tick();
    const name = () => view.el.querySelector("header")?.textContent;
    expect(name()).toBe("");
    for (const place of [".rq", ".rq-actions", "div:has(> .rq)"]) {
      fire(rows(view)[0], "click");
      tick();
      expect(name()).toBe("Step 1");
      expect(nodes).toHaveLength(7);
      // neither the gap between two steps nor a text closes it
      fire(view.el.querySelector(".rq-list")!, "click");
      fire(view.el.querySelector(".rq-meta")!, "click");
      tick();
      expect(name()).toBe("Step 1");
      fire(view.el.querySelector(place)!, "click");
      tick();
      expect(name()).toBe("");
      expect(nodes).toHaveLength(6);
    }
  });

  it("adds a preset as a step and leaves the editor alone", async () => {
    const { view, nodes, presetRow } = await boot();
    const before = typesOf(nodes);
    const kept = JSON.parse(JSON.stringify(nodes.slice(0, 2))) as StackNode[];
    const row = presetRow({ id: "p", name: "Scans", nodes: kept });
    fire(button(row, /Add Scans to the queue/), "click");
    tick();
    expect(typesOf(nodes)).toEqual(before);
    expect(rows(view)[0].textContent).toContain("Scans");
    expect(rows(view)[0].textContent).toContain("2 nodes");
    expect(document.querySelector(".rq-toast")?.textContent).toBe(
      "Added to the queue: Scans",
    );
  });

  it("adds the config of the Code tab, or says what is wrong with it", async () => {
    const { view, api, nodes, codeTab } = await boot();
    const toast = () => document.querySelector(".rq-toast")!;
    const two = api.config!.toPure(nodes.slice(0, 2));
    fire(button(codeTab(JSON.stringify(two)), /Add this config/), "click");
    tick();
    expect(rows(view)[0].textContent).toContain("2 nodes");
    expect(toast().textContent).toBe("Added to the queue: Step 1");
    expect(toast().hasAttribute("data-bad")).toBe(false);
    for (const wrong of ["{", '{"nodes":[]}']) {
      fire(button(codeTab(wrong), /Add this config/), "click");
      tick();
      expect(rows(view)).toHaveLength(1);
      expect(toast().hasAttribute("data-bad")).toBe(true);
      expect(toast().textContent).not.toMatch(/^$|Added|panel\./);
    }
  });

  it("the message about an added step goes away", async () => {
    const { view } = await boot();
    vi.useFakeTimers();
    try {
      fire(button(view, /Add to queue/), "click");
      tick();
      const toast = document.querySelector(".rq-toast")!;
      expect(toast.textContent).not.toBe("");
      vi.advanceTimersByTime(2000);
      tick();
      expect(toast.textContent).toBe("");
    } finally {
      vi.useRealTimers();
    }
  });

  it("opens a step by a click, keeps its changes and gives the own stack back", async () => {
    const { view, api, nodes } = await boot();
    const own = typesOf(nodes);
    fire(button(view, /Add to queue/), "click");
    fire(button(view, /Add to queue/), "click");
    api.store!.dispatch({ type: "DELETE", payload: nodes[1].uid } as never);
    tick();
    const edited = typesOf(nodes);

    fire(rows(view)[0], "click");
    tick();
    expect(typesOf(nodes)).toEqual(own);
    expect(rows(view)[0].getAttribute("aria-current")).toBe("true");
    for (const { uid } of nodes.slice(2))
      api.store!.dispatch({ type: "DELETE", payload: uid } as never);
    // the second step is opened at once: the first must not lose the change
    fire(rows(view)[1], "click");
    tick();
    expect(typesOf(nodes)).toEqual(own);
    expect(rows(view)[0].textContent).toContain("2 nodes");

    fire(button(view, /Back to your stack/), "click");
    tick();
    expect(typesOf(nodes)).toEqual(edited);
    expect(view.el.querySelector("[aria-current]")).toBeNull();
    // the own stack is nobody's step
    api.store!.dispatch({ type: "DELETE", payload: nodes[0].uid } as never);
    window.dispatchEvent(new Event("pagehide"));
    tick();
    expect(rows(view)[1].textContent).toContain("7 nodes");
  });

  it("a step that was emptied opens empty, not with what the editor held", async () => {
    const { view, api, nodes } = await boot();
    for (let i = 0; i < 2; i++) fire(button(view, /Add to queue/), "click");
    tick();
    fire(rows(view)[0], "click");
    for (const uid of nodes.map((node) => node.uid))
      api.store!.dispatch({ type: "DELETE", payload: uid } as never);
    fire(rows(view)[1], "click");
    tick();
    expect(nodes).toHaveLength(7);
    fire(rows(view)[0], "click");
    tick();
    expect(nodes).toHaveLength(0);
    expect(rows(view)[1].textContent).toContain("7 nodes");
  });

  it("a click on a control of the row does not open the step", async () => {
    const { view } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    for (const control of ["[role=switch]", ".rq-grip"])
      fire(rows(view)[0].querySelector(control)!, "click");
    tick();
    expect(view.el.querySelector("[aria-current]")).toBeNull();
    key(rows(view)[0], "Enter");
    tick();
    expect(view.el.querySelector("[aria-current]")).not.toBeNull();
  });

  it("removing the open step, or switching the plugin off, gives the own stack back", async () => {
    const { view, api, nodes, disposers } = await boot();
    fire(button(view, /Add to queue/), "click");
    fire(button(view, /Add to queue/), "click");
    for (const { uid } of nodes.slice(1))
      api.store!.dispatch({ type: "DELETE", payload: uid } as never);
    tick();
    fire(rows(view)[0], "click");
    tick();
    expect(nodes).toHaveLength(7);
    fire(rows(view)[0].querySelector("[aria-label='Remove step']")!, "click");
    tick();
    expect(nodes).toHaveLength(1);
    fire(rows(view)[0], "click");
    tick();
    expect(nodes).toHaveLength(7);
    // all but the first, which is the stack itself
    for (const dispose of disposers.splice(1).reverse()) dispose();
    expect(nodes).toHaveLength(1);
  });

  it("Clear queue removes the steps that were not run, the open one too", async () => {
    const { view, api, nodes } = await boot();
    expect(button(view, /Clear queue/).disabled).toBe(true);
    for (let i = 0; i < 3; i++) fire(button(view, /Add to queue/), "click");
    api.store!.dispatch({ type: "DELETE", payload: nodes[0].uid } as never);
    tick();
    fire(rows(view)[2], "click");
    tick();
    fire(button(view, /Run queue/), "click");
    await drain();
    endRun();
    await drain();
    expect(statuses(view)).toEqual(["ok", "running", "pending"]);
    fire(button(view, /Clear queue/), "click");
    tick();
    expect(statuses(view)).toEqual(["ok", "running"]);
    expect(nodes).toHaveLength(6);
    endRun();
    await drain();
    expect(fakeRun.started).toHaveLength(2);
    expect(line(view)).toBe("Queue finished: 2 of 2 steps done");
    expect(button(view, /Clear queue/).disabled).toBe(true);
  });

  it("tells how far a step has got, and how far it got when it was stopped", async () => {
    const { view } = await boot();
    for (let i = 0; i < 2; i++) fire(button(view, /Add to queue/), "click");
    tick();
    fakeRun.progress = { percent: 35, stage: "process", done: 7, total: 20 };
    fire(button(view, /Run queue/), "click");
    await drain();
    expect(rows(view)[0].textContent).toContain("7 nodes · running · 7/20");
    expect(rows(view)[1].textContent).toContain("7 nodes · waiting");
    endRun({ ok: false, cancelled: true });
    await drain();
    expect(rows(view)[0].textContent).toContain("7 nodes · stopped · 7/20");
    fakeRun.progress = { percent: 42, stage: "download", bytesDone: 9 };
    fire(button(view, /Run queue/), "click");
    await drain();
    expect(rows(view)[0].textContent).toContain("7 nodes · running · 42%");
  });

  it("a step reads the folder the runner gave to an earlier one", async () => {
    const { view, api } = await boot();
    for (const [from, to] of [
      ["raws", "stage/"],
      ["stage", "final"],
      ["stage", "small"],
    ]) {
      const config = {
        nodes: [
          {
            type: "folder_reader",
            options: { path: from, mode: "gray", recursive: false },
          },
          { type: "folder_writer", options: { path: to, format: "png" } },
        ],
        preprocess: [],
      };
      api.config!.replaceStack(api.config!.parse(JSON.stringify(config)));
      tick();
      fire(button(view, /Add to queue/), "click");
      tick();
    }
    fire(button(view, /Run queue/), "click");
    await drain();
    const params = { path: "/data/stage", result: "/data/stage_1" };
    endRun({ warnings: [{ code: "output_exists", params, at: { index: 1 } }] });
    await drain();
    endRun();
    await drain();
    expect(
      (fakeRun.started as PureConfig[]).map(
        ({ nodes }) => nodes[0].options.path,
      ),
    ).toEqual(["raws", "/data/stage_1", "/data/stage_1"]);
  });

  it("a step that is no longer valid is not sent to the runner", async () => {
    const first = await boot();
    fire(button(first.view, /Add to queue/), "click");
    tick();
    await drain();
    // damage the stored step the way a hand edit or an older build could: an
    // option the node's schema rejects
    const key = "reline-web:plugin:reline.queue:state";
    const saved = JSON.parse(mem.getItem(key)!);
    saved.steps[0].config.nodes[1].options.dtype = "nope";
    mem.setItem(key, JSON.stringify(saved));
    cleanup();
    const second = await boot();
    fire(button(second.view, /Run queue/), "click");
    await drain();
    expect(fakeRun.started).toHaveLength(0);
    expect(rows(second.view)[0].getAttribute("data-status")).toBe("failed");
    expect(rows(second.view)[0].textContent).toContain("invalid");
  });

  it("keeps its steps across a reload", async () => {
    const first = await boot();
    fire(button(first.view, /Add to queue/), "click");
    tick();
    await drain();
    cleanup();
    const second = await boot();
    expect(rows(second.view)).toHaveLength(1);
  });

  it("after a reload a step stays open only if the editor still shows it", async () => {
    const first = await boot();
    fire(button(first.view, /Add to queue/), "click");
    tick();
    fire(rows(first.view)[0], "click");
    tick();
    const kept = JSON.parse(JSON.stringify(first.nodes)) as StackNode[];
    cleanup();
    const same = await boot({ nodes: kept });
    expect(same.view.el.textContent).toContain("Step 1");
    expect(rows(same.view)[0].getAttribute("aria-current")).toBe("true");
    cleanup();

    const other = await boot({ nodes: kept.slice(0, 2) });
    expect(other.view.el.textContent).toContain("Your own stack is set aside");
    const { uid } = other.nodes[0];
    other.api.store!.dispatch({ type: "DELETE", payload: uid } as never);
    window.dispatchEvent(new Event("pagehide"));
    tick();
    expect(rows(other.view)[0].textContent).toContain("7 nodes");
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fire(button(other.view, /Back to your stack/), "click");
    tick();
    expect(other.nodes).toHaveLength(7);
  });

  it("a stack that is set aside is given up only after a question", async () => {
    const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
    const first = await boot();
    fire(button(first.view, /Add to queue/), "click");
    for (const uid of first.nodes.slice(3).map((node) => node.uid))
      first.api.store!.dispatch({ type: "DELETE", payload: uid } as never);
    tick();
    fire(rows(first.view)[0], "click");
    tick();
    const kept = JSON.parse(JSON.stringify(first.nodes)) as StackNode[];
    cleanup();
    expect(ask).not.toHaveBeenCalled();

    // changed while the plugin was not there: nobody else has these two nodes
    const { view, nodes } = await boot({ nodes: kept.slice(0, 2) });
    fire(view.el.querySelector(".rq")!, "click");
    expect(ask).not.toHaveBeenCalled();
    fire(rows(view)[0], "click");
    fire(button(view, /Back to your stack/), "click");
    expect(ask).toHaveBeenCalledTimes(2);
    expect(nodes).toHaveLength(2);

    ask.mockReturnValue(true);
    fire(rows(view)[0], "click");
    tick();
    expect(nodes).toHaveLength(7);
    fire(button(view, /Back to your stack/), "click");
    tick();
    expect(nodes).toHaveLength(3);
    expect(ask).toHaveBeenCalledTimes(3);
  });

  it("a step stays open though the plugin of its node starts later", async () => {
    const first = await boot();
    const { nodeRegistry, createNode } = await import("../../src/lib/nodes");
    nodeRegistry.define({
      type: "acme.x.node",
      pureType: "acme_wire",
      label: { raw: "X" },
      defaults: () => ({ size: 1 }),
      toPure: ({ options }) => [
        { type: "acme_wire", options: { px: options.size } },
      ],
    });
    first.api.store!.dispatch({
      type: "ADD",
      payload: createNode("acme.x.node"),
    } as never);
    fire(button(first.view, /Add to queue/), "click");
    tick();
    fire(rows(first.view)[0], "click");
    tick();
    const kept = JSON.parse(JSON.stringify(first.nodes)) as StackNode[];
    cleanup();
    const { view } = await boot({ nodes: kept });
    expect(rows(view)[0].getAttribute("aria-current")).toBe("true");
  });

  it("the draft of the runner's disk does not get into the open step", async () => {
    const { view, api, nodes } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    fire(rows(view)[0], "click");
    tick();
    const payload = JSON.parse(JSON.stringify(nodes.slice(0, 2)));
    api.store!.dispatch({ type: "IMPORT", payload, origin: "disk" } as never);
    window.dispatchEvent(new Event("pagehide"));
    tick();
    expect(nodes).toHaveLength(2);
    expect(rows(view)[0].textContent).toContain("7 nodes");
    expect(rows(view)[0].getAttribute("aria-current")).toBeNull();
    // what the user imports is a change of the step
    fire(button(view, /Clear queue/), "click");
    fire(button(view, /Add to queue/), "click");
    tick();
    vi.spyOn(window, "confirm").mockReturnValue(true);
    fire(rows(view)[0], "click");
    api.store!.dispatch({
      type: "IMPORT",
      payload: payload.slice(1),
    } as never);
    window.dispatchEvent(new Event("pagehide"));
    tick();
    expect(rows(view)[0].textContent).toContain("1 nodes");
  });

  it("a preset of an older build is repaired as when it is applied", async () => {
    const { view, nodes, presetRow } = await boot();
    const old = JSON.parse(JSON.stringify(nodes)) as StackNode[];
    const at = old.findIndex(({ type }) => type === "upscale");
    delete old[at].options.allow_cpu_upscale;
    fire(
      button(presetRow({ id: "p", name: "Old", nodes: old }), /Add Old/),
      "click",
    );
    tick();
    fire(button(view, /Run queue/), "click");
    await drain();
    const [sent] = fakeRun.started as PureConfig[];
    expect(sent.preprocess.map(({ type }) => type)).toContain("download");
    expect(old[at].options).not.toHaveProperty("allow_cpu_upscale");
  });

  it("says so when there is no room, and does not open what it cannot give back", async () => {
    const { view, nodes, api, presetRow } = await boot();
    fire(button(view, /Add to queue/), "click");
    api.store!.dispatch({ type: "DELETE", payload: nodes[0].uid } as never);
    tick();
    const used = mem.getItem("reline-web:plugin:reline.queue:state")!.length;
    mem.setItem(
      "reline-web:plugin:reline.queue:pad",
      "x".repeat(256 * 1024 - used - 200),
    );
    const toast = () => document.querySelector(".rq-toast")!;
    const row = presetRow({ id: "p", name: "Scans", nodes: [...nodes] });
    for (const add of [
      button(view, /Add to queue/),
      button(row, /Add Scans/),
    ]) {
      fire(add, "click");
      tick();
      expect(rows(view)).toHaveLength(1);
      expect(toast().hasAttribute("data-bad")).toBe(true);
      expect(toast().textContent).toContain("out of storage");
    }
    fire(rows(view)[0], "click");
    tick();
    expect(nodes).toHaveLength(6);
    expect(view.el.querySelector("[aria-current]")).toBeNull();
    expect(view.el.querySelector(".rq-err")?.textContent).toContain(
      "out of storage",
    );
  });

  it("does not offer to skip a step that was asked to stop", async () => {
    const { view } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    fakeRun.stopAsked = true;
    fire(button(view, /Run queue/), "click");
    await drain();
    expect(button(view, /^Skip$/).disabled).toBe(true);
  });

  it("starts at the address that is in the field of the Run tab, or not at all", async () => {
    const { view, runTab } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    const half = runTab({ addressReady: () => false, applyAddress: () => {} });
    expect(button(half, /Run queue/).disabled).toBe(true);
    const applied: number[] = [];
    const whole = runTab({
      addressReady: () => true,
      applyAddress: () => applied.push(fakeRun.started.length),
    });
    fire(button(whole, /Run queue/), "click");
    await drain();
    expect(applied).toEqual([0]);
    expect(fakeRun.started).toHaveLength(1);
  });

  it("refuses to start in an editor that is too old for it", async () => {
    const { api } = await boot();
    const plugin = await import("./src/index");
    const old = { ...api, i18n: { ...api.i18n, render: undefined } };
    expect(() => plugin.default.activate(old as never)).toThrow(
      /newer version of the editor/,
    );
  });

  it("imports config files as steps and reports a file it cannot read", async () => {
    const { view } = await boot();
    // jsdom's File has no `text()`
    const file = (content: string, name: string) =>
      Object.assign(new File([content], name), { text: async () => content });
    const good = file(
      JSON.stringify({
        nodes: [
          {
            type: "level",
            options: {
              low_input: 0,
              high_input: 255,
              low_output: 0,
              high_output: 255,
              gamma: 1,
            },
          },
        ],
        preprocess: [],
      }),
      "night-pass.json",
    );
    const bad = file("not json", "broken.json");
    const input = view.el.querySelector("input[type=file]") as HTMLInputElement;
    Object.defineProperty(input, "files", { value: [good, bad] });
    fire(input, "input");
    await vi.waitFor(() => expect(rows(view)).toHaveLength(1));
    expect(rows(view)[0].querySelector(".rq-name")?.textContent).toBe(
      "night-pass",
    );
    expect(view.el.textContent).toContain("broken.json");
  });

  it("a run that is already going fails the step instead of queueing behind it", async () => {
    const { view } = await boot();
    fire(button(view, /Add to queue/), "click");
    tick();
    fakeRun.busy = true;
    fire(button(view, /Run queue/), "click");
    await drain();
    expect(rows(view)[0].getAttribute("data-status")).toBe("failed");
    expect(fakeRun.started).toHaveLength(0);
  });
});

describe("the built artifact", () => {
  it("matches the integrity its manifest pins (rebuild with `pnpm plugin:build`)", () => {
    const dir = join(process.cwd(), "public/plugins/queue");
    const manifest = JSON.parse(
      readFileSync(join(dir, "plugin.json"), "utf8"),
    ) as { integrity: string; entry: string; id: string };
    const code = readFileSync(join(dir, manifest.entry));
    expect(`sha384-${createHash("sha384").update(code).digest("base64")}`).toBe(
      manifest.integrity,
    );
    expect(manifest.id).toBe("reline.queue");
  });
});
