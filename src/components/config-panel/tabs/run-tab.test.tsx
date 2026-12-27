import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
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
import type { NodeDef } from "~/lib/nodes/types";
import type { StackNode } from "~/types/node";
import { RunTab } from "./run-tab";

/** What the tab asked of the client, in order. */
const asked = vi.hoisted(() => [] as unknown[][]);
/** Whether the client takes a run on, or has another one already. */
const free = vi.hoisted(() => ({ now: true }));
vi.mock("~/lib/run-client", () => ({
  runClient: {
    phase: () => "idle",
    progress: () => undefined,
    runId: () => undefined,
    messages: () => [],
    troubles: () => [],
    record: () => undefined,
    clearMessages: () => asked.push(["clear"]),
    start: () => {
      asked.push(["start"]);
      return free.now;
    },
    stop: () => asked.push(["stop"]),
    report: (kind: string, text: LocalText) =>
      asked.push(["report", kind, render(text)]),
  },
}));
vi.mock("~/lib/link-status", () => ({
  checkLink: async () => undefined,
  linkChecking: () => false,
  linkReport: () => undefined,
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
  const { el } = mount(() => (
    <NodesContext value={store(nodes)}>
      <NodesDispatchContext value={() => {}}>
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
  return { el, button };
};

beforeEach(() => {
  setLocale("en");
  asked.length = 0;
  free.now = true;
});
afterEach(() => {
  cleanup();
  while (undo.length > 0) undo.pop()?.();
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
    const { button } = show(node);
    fire(button("▶ Start"), "click");
    await settle();
    expect(button("Preparing…").disabled).toBe(true);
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

  it("a refusal does not hide what could not be checked", async () => {
    const node = define(() => Promise.reject(new Error("no answer")));
    const reader = createNode("folder_reader")!;
    reader.options.path = "";
    const { button } = show(reader, node);
    fire(button("▶ Start"), "click");
    await settle();
    expect(asked.map(([what, kind]) => [what, kind])).toEqual([
      ["clear", undefined],
      ["report", "error"],
      ["report", "error"],
      ["report", "warn"],
    ]);
    expect(asked.at(-1)?.[2]).toContain("no answer");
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
