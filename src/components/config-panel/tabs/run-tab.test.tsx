import { cleanup, fire, mount, settle, tick } from "@rezejs/testing-library";
import { store } from "reze-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisContext,
  NodesContext,
  NodesDispatchContext,
} from "~/context/contexts";
import { analyze } from "~/lib/config";
import { raw, render, setLocale, type LocalText } from "~/lib/i18n";
import { createNode, nodeRegistry } from "~/lib/nodes";
import type { LinkReport } from "~/lib/link-probe";
import type { NodeDef } from "~/lib/nodes/types";
import type { RunMessage, RunTrouble } from "~/lib/run-client";
import { uiRegistry } from "~/lib/ui/registry";
import { endpoint, setEndpoint } from "~/lib/ws";
import type { StackNode } from "~/types/node";
import { RunTab } from "./run-tab";

/** What the tab asked of the client, in order. */
const asked = vi.hoisted(() => [] as unknown[][]);
const sent = vi.hoisted(() => ({
  url: "",
  config: undefined as unknown,
  uids: [] as readonly string[],
}));
/** Whether the client takes a run on, or has another one already. */
const free = vi.hoisted(() => ({ now: true }));
/** Where the client's run is. */
const run = vi.hoisted(() => ({
  phase: "idle",
  stopAsked: false,
  leftBehind: false,
  messages: (): RunMessage[] => [],
  troubles: [] as RunTrouble[],
}));
vi.mock("~/lib/run-client", () => ({
  runClient: {
    phase: () => run.phase,
    stopAsked: () => run.stopAsked,
    leftBehind: () => run.leftBehind,
    progress: () => undefined,
    runId: () => undefined,
    messages: () => run.messages(),
    troubles: () => run.troubles,
    record: () => ({ url: "ws://runner/run" }),
    clearMessages: () => asked.push(["clear"]),
    start: (url: string, config: unknown, uids: readonly string[]) => {
      asked.push(["start"]);
      Object.assign(sent, { url, config, uids });
      return free.now;
    },
    recover: () => asked.push(["recover", endpoint()]),
    find: async () => void asked.push(["find", endpoint()]),
    stop: () => asked.push(["stop"]),
    giveUp: () => asked.push(["giveUp"]),
    report: (kind: string, text: LocalText) =>
      asked.push(["report", kind, render(text)]),
  },
}));
const link = vi.hoisted(() => ({
  report: undefined as LinkReport | undefined,
}));
const code = vi.hoisted(() => ({ edited: false }));
vi.mock("./code-tab", () => ({ codeEdited: () => code.edited }));
vi.mock("~/lib/link-status", () => ({
  checkLink: async (url: string) => void asked.push(["checkLink", url]),
  refreshLink: async (url: string) => void asked.push(["refreshLink", url]),
  linkChecking: () => false,
  linkReport: () => link.report,
}));

const undo: (() => void)[] = [];
/** A node type whose preparation is the test's to finish. */
const define = (prepare: NonNullable<NodeDef["prepare"]>): StackNode => {
  undo.push(
    nodeRegistry.define({
      type: "test.prepared",
      label: raw("Prepared"),
      defaults: () => ({}),
      prepare,
    }),
  );
  return createNode("test.prepared")!;
};

const show = (...nodes: StackNode[]) => {
  const analysis = analyze(nodes);
  const stack = store(nodes);
  const { el } = mount(() => (
    <NodesContext value={stack}>
      <NodesDispatchContext
        value={({ payload }) => asked.push(["change", payload])}
      >
        <AnalysisContext value={() => analysis}>
          <RunTab />
        </AnalysisContext>
      </NodesDispatchContext>
    </NodesContext>
  ));
  const button = (label: string) => {
    const found = [...el.querySelectorAll("button")].find(
      (b) => b.textContent === label,
    );
    if (found === undefined) throw new Error(`no button “${label}”`);
    return found;
  };
  return { el, button, stack };
};

beforeEach(() => {
  setLocale("en");
  asked.length = 0;
  free.now = true;
  run.phase = "idle";
  run.stopAsked = false;
  run.leftBehind = false;
  link.report = undefined;
  run.messages = () => [];
  run.troubles = [];
  code.edited = false;
});
afterEach(() => {
  cleanup();
  while (undo.length > 0) undo.pop()?.();
});

it("an edit of the code that is not applied is named before a run, not during it", () => {
  const text = "Your edit on the Code tab is not applied";
  expect(show().el.textContent).not.toContain(text);
  code.edited = true;
  expect(show().el.textContent).toContain(text);
  run.phase = "running";
  expect(show().el.textContent).not.toContain(text);
});

it("has a place for plugins between its buttons and the link", () => {
  undo.push(uiRegistry.slot("run.controls", () => <b>more</b>));
  const more = show().el.querySelector("b")!.parentElement!;
  expect(more.previousElementSibling?.textContent).toContain("Stop");
  expect(more.nextElementSibling?.getAttribute("role")).toBe("status");
});

describe("stopping a run", () => {
  /** A press at a time of the test's choosing, as Safari on iOS words it: the
   * second tap of a double one says `detail: 1` too. */
  const press = (el: HTMLElement, at: number) => {
    const click = new MouseEvent("click", { bubbles: true, detail: 1 });
    Object.defineProperty(click, "timeStamp", { value: at });
    el.dispatchEvent(click);
  };

  it("is still said while the link is down, and can be given up on", () => {
    run.phase = "recovering";
    run.stopAsked = true;
    const { el, button } = show();
    expect(el.textContent).toContain("Stopping…");
    fire(button("Don’t wait"), "click");
    expect(asked).toEqual([["giveUp"]]);
  });

  it("is not given up on by the presses that follow at once", () => {
    run.phase = "recovering";
    const { button } = show();
    const stop = button("■ Stop");
    press(stop, 1000);
    run.stopAsked = true;
    // each is close to the one before it, the last is far from the first
    for (const at of [1300, 1900, 2500]) press(stop, at);
    expect(asked).toEqual([["stop"]]);
    press(stop, 3200);
    expect(asked).toEqual([["stop"], ["giveUp"]]);
  });

  it("is pressed once by a key that is held", () => {
    run.phase = "running";
    const { button } = show();
    const hold = (key: string, repeat: boolean) =>
      button("■ Stop").dispatchEvent(
        new KeyboardEvent("keydown", {
          key,
          repeat,
          bubbles: true,
          cancelable: true,
        }),
      );
    // `false`: the browser is told not to press the button
    expect(hold("Enter", false)).toBe(true);
    expect(hold("Enter", true)).toBe(false);
    expect(hold("Tab", true)).toBe(true);
  });

  it.each(["running", "recovering"])("is asked for while %s", (phase) => {
    run.phase = phase;
    const { button } = show();
    fire(button("■ Stop"), "click");
    expect(asked).toEqual([["stop"]]);
  });
});

describe("the journal", () => {
  it("is not pushed down by the explanations", () => {
    run.messages = () => [{ at: 1, kind: "warn", text: raw("skipped") }];
    run.troubles = [{ kind: "warn", text: raw("skipped, explained") }];
    const text = show().el.textContent;
    expect(text.indexOf("skipped, explained")).toBeGreaterThan(
      text.indexOf("skipped"),
    );
  });
});

describe("starting a run", () => {
  it("a refusal names the node each reason is about", async () => {
    const [first, second] = [createNode("upscale")!, createNode("upscale")!];
    second.options.model = "";
    second.name = "Second pass";
    const reader = createNode("folder_reader")!;
    reader.options.path = "";
    // nothing here is asked of the model database
    first.options.is_own_model = true;
    second.options.is_own_model = true;
    const { button } = show(reader, first, second);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked).toEqual([
      ["clear"],
      ["report", "error", "Run cancelled: errors in the config — 2"],
      ["report", "error", "Folder Reader (node 1): Fill in “Path to folder”"],
      ["report", "error", "Second pass (node 3): Fill in “Model path”"],
    ]);
  });

  it("the click is seen while a node is being prepared, and can be taken back", async () => {
    let release = (): void => {};
    const node = define(
      () =>
        new Promise((resolve) => {
          release = () => resolve(undefined);
        }),
    );
    const { el, button } = show(node);
    fire(button("▶ Start"), "click");
    await settle();
    expect(el.textContent).toContain("Preparing…");
    expect(button("▶ Start").disabled).toBe(true);
    expect(button("■ Stop").disabled).toBe(false);

    fire(button("■ Stop"), "click");
    await settle();
    expect(button("▶ Start").disabled).toBe(false);
    release();
    await settle();
    expect(asked).toEqual([
      ["clear"],
      ["report", "ok", "Cancelled before connecting"],
    ]);
  });

  it.each(["connecting", "recovering"])(
    "keeps the buttons as they are while %s",
    (phase) => {
      run.phase = phase;
      const { el, button } = show();
      expect(el.textContent).toMatch(/Stop.*link has not been.*Connecting…/);
      expect(button("▶ Start").disabled).toBe(true);
    },
  );

  it("takes the place of the problems of the config", () => {
    const reader = createNode("folder_reader")!;
    reader.options.path = "";
    expect(show(reader).el.textContent).toContain("Config problems");
    run.phase = "running";
    expect(show(reader).el.textContent).not.toContain("Config problems");
  });

  it("cuts the spaces around a path and says so", async () => {
    const reader = createNode("folder_reader")!;
    reader.options.path = "/raws/ch 1 ";
    const upscale = createNode("upscale")!;
    Object.assign(upscale.options, { is_own_model: true, model: " /4x.pth" });
    const writer = createNode("folder_writer")!;
    Object.assign(writer.options, {
      path: " /out ",
      postprocess: { psd: { enabled: true, source_path: "/pages " } },
    });
    const { button } = show(reader, upscale, writer);
    fire(button("▶ Start"), "click");
    await settle();
    expect(sent.config).toMatchObject({
      nodes: [
        { options: { path: "/raws/ch 1" } },
        { options: { model: "/4x.pth" } },
        { options: { path: "/out" } },
      ],
      postprocess: [{ options: { path: "/out", source_path: "/pages" } }],
    });
    const change = ({ uid }: StackNode, options: object) => [
      "change",
      { uid, options },
    ];
    const said = (node: string, field: string) => [
      "report",
      "info",
      `${node}: removed extra spaces at the start or the end of “${field}”`,
    ];
    expect(asked).toEqual([
      ["clear"],
      change(reader, { path: "/raws/ch 1" }),
      change(upscale, { model: "/4x.pth" }),
      change(writer, {
        path: "/out",
        postprocess: { psd: { enabled: true, source_path: "/pages" } },
      }),
      ["start"],
      said("Folder Reader (node 1)", "Path to folder"),
      said("Upscale (node 2)", "Model path"),
      said("Folder Writer (node 3)", "Path to folder"),
      said("Folder Writer (node 3)", "Source folder"),
    ]);
  });

  it("what could not be checked is said after the start, which empties the journal", async () => {
    const node = define(() => Promise.reject(new Error("no answer")));
    const { button } = show(node);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked).toEqual([
      ["clear"],
      ["start"],
      [
        "report",
        "warn",
        "Prepared (node 1): the settings were not checked and stay as they are. no answer",
      ],
    ]);
  });

  it("what the preparation found is put in", async () => {
    const node = define(async () => ({ model: "4x_b" }));
    const { button } = show(node);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked).toEqual([
      ["clear"],
      ["change", { uid: node.uid, options: { model: "4x_b" } }],
      ["start"],
    ]);
  });

  it("what was typed during the preparation stays, and the run goes without it", async () => {
    const { promise, resolve } = Promise.withResolvers<{ model: string }>();
    const node = define(() => promise);
    node.options.model = "asked";
    const { button, stack } = show(node, createNode("level")!);
    fire(button("▶ Start"), "click");
    stack[0].options.model = "typed";
    stack[1].options.gamma = 2;
    const uids = stack.map(({ uid }) => uid);
    stack.splice(1, 1, createNode("level")!);
    resolve({ model: "found" });
    await settle();
    expect(asked).toEqual([["clear"], ["start"]]);
    expect(sent.uids).toEqual(uids);
    expect(sent.config).toMatchObject({
      nodes: [{ options: { model: "found" } }, { options: { gamma: 1 } }],
    });
  });

  it("a refusal has the last word after what could not be checked", async () => {
    const node = define(() => Promise.reject(new Error("no answer")));
    const reader = createNode("folder_reader")!;
    reader.options.path = "";
    const { button } = show(reader, node);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked.map(([what, kind]) => [what, kind])).toEqual([
      ["clear", undefined],
      ["report", "warn"],
      ["report", "error"],
      ["report", "error"],
    ]);
    expect(asked[1][2]).toContain("no answer");
  });

  it("a run that another one got ahead of says so", async () => {
    free.now = false;
    const { button } = show(createNode("level")!);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked).toEqual([
      ["clear"],
      ["start"],
      [
        "report",
        "error",
        "Run cancelled: another run began during the preparation",
      ],
    ]);
  });

  it("a node that is off is not prepared", async () => {
    const prepare = vi.fn(async () => undefined);
    const off = { ...define(prepare), enabled: false };
    const { button } = show(createNode("level")!, off);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked).toEqual([["clear"], ["start"]]);
    expect(prepare).not.toHaveBeenCalled();
  });
});

describe("the address", () => {
  const field = (el: HTMLElement) => el.querySelector("input")!;
  const type = (el: HTMLElement, text: string, inputType = "insertText") => {
    field(el).focus();
    field(el).value = text;
    field(el).dispatchEvent(
      new InputEvent("input", { bubbles: true, inputType }),
    );
    tick();
  };
  beforeEach(() => setEndpoint("ws://before/run"));

  it("is used once the field is left", () => {
    const { el } = show();
    type(el, "ws://left/run");
    expect(endpoint()).toBe("ws://before/run");
    field(el).blur();
    expect(endpoint()).toBe("ws://left/run");
  });

  it("is used on Enter", () => {
    const { el } = show();
    type(el, "ws://entered/run");
    field(el).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(endpoint()).toBe("ws://entered/run");
  });

  it("is used as soon as it is pasted", () => {
    const { el } = show();
    type(el, " https://pasted/run ", "insertFromPaste");
    expect(endpoint()).toBe("wss://pasted/run");
    expect(field(el).value).toBe("wss://pasted/run");
  });

  it("of another runner: its run is looked for, once", () => {
    const { el } = show();
    type(el, "ws://another/run");
    expect(asked).toEqual([]);
    field(el).blur();
    field(el).focus();
    field(el).dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
    expect(asked).toEqual([["find", "ws://another/run"]]);
  });

  it("of another runner calls off a run that is being prepared", async () => {
    const { promise, resolve } = Promise.withResolvers<undefined>();
    const { el, button } = show(define(() => promise));
    fire(button("▶ Start"), "click");
    tick();
    type(el, "ws://another/run", "insertFromPaste");
    expect(el.textContent).not.toContain("Preparing…");
    resolve(undefined);
    await settle();
    expect(asked).toEqual([["clear"], ["find", "ws://another/run"]]);
  });

  it("is used by a button pressed with the keyboard open", async () => {
    run.leftBehind = true;
    const { el, button } = show(createNode("level")!);
    type(el, "ws://started/run");
    fire(button("▶ Start"), "click");
    await settle();
    expect(sent.url).toBe("ws://started/run");
    type(el, "ws://resumed/run");
    fire(button("⟳ Resume"), "click");
    expect(asked.at(-1)).toEqual(["recover", "ws://resumed/run"]);
  });

  it.each(["", "ws://half", "half/run"])(
    "is not used half entered: “%s”",
    (text) => {
      run.leftBehind = true;
      const { el, button } = show();
      type(el, text, "insertFromPaste");
      field(el).blur();
      expect(field(el).value).toBe(text);
      expect(endpoint()).toBe("ws://before/run");
      expect(button("▶ Start").disabled).toBe(true);
      expect(button("⟳ Resume").disabled).toBe(true);
    },
  );

  it("is told to the plugins beside the buttons", () => {
    undo.push(
      uiRegistry.slot("run.controls", (props) => (
        <button
          type="button"
          disabled={!props.addressReady()}
          onClick={() => props.applyAddress()}
        >
          more
        </button>
      )),
    );
    const { el, button } = show();
    type(el, "ws://half");
    expect(button("more").disabled).toBe(true);
    type(el, "ws://whole/run");
    expect(button("more").disabled).toBe(false);
    expect(endpoint()).toBe("ws://before/run");
    fire(button("more"), "click");
    expect(endpoint()).toBe("ws://whole/run");
  });

  it("is not chosen by a visit to the field", () => {
    const setItem = vi.fn();
    vi.stubGlobal("localStorage", { setItem });
    const { el } = show();
    field(el).focus();
    field(el).blur();
    expect(setItem).not.toHaveBeenCalled();
    vi.unstubAllGlobals();
  });
});

describe("resuming a run", () => {
  afterEach(() => vi.useRealTimers());

  it.each(["recovering", "running"])("is off while %s", (phase) => {
    vi.useFakeTimers();
    run.phase = phase;
    run.leftBehind = true;
    const { el, button } = show();
    const field = el.querySelector("input")!;
    field.value = "ws://typed/run";
    fire(field, "input");
    tick();
    expect(button("⟳ Resume").disabled).toBe(true);
    vi.advanceTimersByTime(700);
    expect(asked).toEqual([]);
  });

  it.each<[string, Partial<LinkReport> | undefined, boolean, boolean]>([
    ["off: the runner has not been asked", undefined, false, false],
    ["off: another one was", { url: "ws://other/run" }, false, false],
    ["off: the runner is free", { busy: false }, false, false],
    ["on: the runner is busy", { busy: true }, false, true],
    ["on: the runner does not say", {}, false, true],
    ["on: the runner is out of reach", { state: "noNetwork" }, false, true],
    ["on: a run was left behind", { busy: false }, true, true],
  ])("%s", (_name, report, leftBehind, possible) => {
    if (report !== undefined)
      link.report = { state: "online", url: endpoint(), at: 0, ...report };
    run.leftBehind = leftBehind;
    expect(show().button("⟳ Resume").disabled).toBe(!possible);
  });

  it.each(["visibilitychange", "focus", "online"])(
    "the runner is asked again on %s",
    (event) => {
      vi.useFakeTimers();
      const hidden = vi.spyOn(document, "hidden", "get").mockReturnValue(true);
      const back = () => {
        window.dispatchEvent(new Event(event));
        window.dispatchEvent(new Event(event));
        vi.advanceTimersByTime(700);
      };
      show();
      vi.advanceTimersByTime(700);
      asked.length = 0;
      back();
      expect(asked).toEqual([]);
      hidden.mockReturnValue(false);
      back();
      expect(asked).toEqual([["refreshLink", endpoint()]]);
      run.phase = "running";
      back();
      run.phase = "idle";
      cleanup();
      back();
      expect(asked).toHaveLength(1);
      hidden.mockRestore();
    },
  );
});
