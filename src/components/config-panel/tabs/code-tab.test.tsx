import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { store } from "reze-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  AnalysisContext,
  NodesContext,
  NodesDispatchContext,
} from "~/context/contexts";
import { analyze } from "~/lib/config";
import { setLocale } from "~/lib/i18n";
import { createNode, defaultOptions } from "~/lib/nodes";
import { pipeline } from "~/lib/pipeline/hooks";
import { restoreStockPresets, saveUserPreset } from "~/lib/presets";
import type { StackNode } from "~/types/node";
import { uiRegistry } from "~/lib/ui/registry";
import { CodeTab, codeEdited } from "./code-tab";

const clipboard = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("~/lib/clipboard", () => clipboard);
/** The model list: `answer` ends the wait, with a list or without one. */
const db = vi.hoisted(() => {
  const waiting: (() => void)[] = [];
  let links: Record<string, string> | undefined;
  return {
    reset: () => {
      waiting.length = 0;
      links = undefined;
    },
    answer: (list?: Record<string, string>) => {
      links = list;
      for (const wake of waiting.splice(0)) wake();
    },
    module: {
      modelUrl: (name: string) => links?.[name],
      modelsStale: () => links === undefined,
      preloadModelNames: vi.fn(
        () => new Promise<void>((resolve) => waiting.push(resolve)),
      ),
    },
  };
});
vi.mock("~/lib/model-db", () => db.module);

const URL = "https://models.example/m.tar.xz";
const upscale = (model: string) => ({
  type: "upscale",
  options: {
    model,
    dtype: "F32",
    tiler: "exact",
    exact_tiler_size: 800,
    allow_cpu_upscale: false,
  },
});
const legacy = (name: string) =>
  JSON.stringify([
    { type: "download", options: { name } },
    upscale(`/content/models/${name}.pth`),
  ]);
/** A stack with one upscale by this model. */
const node = createNode("upscale")!;
const using = (model: string, model_url?: string): StackNode[] => [
  { ...node, options: { ...node.options, model, model_url } },
];
const CONFIG = JSON.stringify({ nodes: [upscale("m")] });
const WAITING =
  "Legacy config: waiting for the runner's model list to find the links…";

const show = (stack: StackNode[] = [createNode("folder_reader")!]) => {
  const dispatch = vi.fn();
  const nodes = store(stack);
  const { el } = mount(() => (
    <NodesContext value={nodes}>
      <NodesDispatchContext value={dispatch}>
        <AnalysisContext value={() => analyze([...nodes])}>
          <CodeTab />
        </AnalysisContext>
      </NodesDispatchContext>
    </NodesContext>
  ));
  const press = async (label: string) => {
    fire(el.querySelector(`[aria-label="${label}"]`)!, "click");
    await settle();
  };
  return {
    dispatch,
    press,
    presetKey: (key: string) => {
      el.querySelector('[aria-label="Preset"]')!.dispatchEvent(
        new KeyboardEvent("keydown", { key, bubbles: true }),
      );
    },
    /** The stack becomes another one, whoever changed it. */
    changeStack: (next: StackNode[] = [createNode("folder_writer")!]) => {
      nodes.splice(0, nodes.length, ...next);
    },
    editor: () => el.querySelector("textarea"),
    type: async (text: string) => {
      const area = el.querySelector("textarea")!;
      area.value = text;
      fire(area, "input");
      await settle();
    },
    /** The models of the last applied config, with their links. */
    applied: () =>
      (
        dispatch.mock.lastCall![0] as {
          payload: { options: Record<string, unknown> }[];
        }
      ).payload.map(({ options }) => [options.model, options.model_url]),
    copy: () => el.querySelector('[aria-label="Copy code"]')!,
    lines: () => [...el.querySelectorAll("p")].map((p) => p.textContent),
    /** What choosing a file in the picker does. */
    choose: async (text: string) => {
      const input = el.querySelector<HTMLInputElement>("input[type=file]")!;
      // jsdom has no `File.text`
      const file = Object.assign(new File([text], "config.json"), {
        text: async () => text,
      });
      Object.defineProperty(input, "files", {
        configurable: true,
        value: [file],
      });
      fire(input, "input");
      await settle();
    },
  };
};

beforeEach(() => {
  setLocale("en");
  clipboard.copyText.mockReset();
  db.reset();
  db.module.preloadModelNames.mockClear();
});
afterEach(() => {
  const discard = document.querySelector('[aria-label="Discard edit"]');
  if (discard) fire(discard, "click");
  cleanup();
});

describe("the code tab", () => {
  it("a file that is no config changes nothing and says why", async () => {
    const { choose, dispatch, lines } = show();
    await choose('{"name": "x"}');
    expect(lines()).toEqual([
      "This is not a Reline config: it has no “nodes” list",
    ]);
    await choose("{");
    expect(lines()).toEqual([expect.stringMatching(/^Invalid JSON: ./)]);
    await choose('{"nodes": []}');
    expect(lines()).toEqual([
      expect.stringMatching(/^The config has no nodes/),
    ]);
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("a refused copy is said, and forgotten once a copy works", async () => {
    clipboard.copyText.mockResolvedValueOnce(false).mockResolvedValueOnce(true);
    const { copy, lines } = show();
    fire(copy(), "click");
    await settle();
    expect(lines()).toEqual([
      "The browser refused to copy. Select the config text or download it as a file",
    ]);
    fire(copy(), "click");
    await settle();
    expect(lines()).toEqual([]);
  });

  it("a copy leaves the line about the import that worked", async () => {
    clipboard.copyText.mockResolvedValueOnce(true);
    const { choose, copy, dispatch, lines } = show();
    await choose(CONFIG);
    expect(dispatch).toHaveBeenCalledOnce();
    const said = lines();
    expect(said).toHaveLength(1);
    fire(copy(), "click");
    await settle();
    expect(lines()).toEqual(said);
  });

  it("applies the preset that was picked, not its namesake", async () => {
    saveUserPreset("Mangascale", using("mine"));
    restoreStockPresets();
    const { applied, presetKey } = show();
    for (const key of ["Enter", "End", "Enter"]) presetKey(key);
    await settle();
    expect(applied()).toEqual([["mine", undefined]]);
    const trigger = document.querySelector('[aria-label="Preset"]')!;
    expect(trigger.textContent).toBe("Mangascale");
  });
});

describe("an edit that is not applied yet", () => {
  const ask = vi.spyOn(window, "confirm");
  beforeEach(() => void ask.mockReset().mockReturnValue(false));

  const pickPreset = async ({ presetKey }: ReturnType<typeof show>) => {
    presetKey("Enter");
    presetKey("Enter");
    await settle();
  };

  it("is still there after a visit to another tab", async () => {
    const { press, type } = show();
    await press("Edit code");
    await type("{ mine");
    cleanup();
    expect(show().editor()?.value).toBe("{ mine");
  });

  it("is what gets copied", async () => {
    const { copy, press, type } = show();
    await press("Edit code");
    await type("{ mine");
    fire(copy(), "click");
    expect(clipboard.copyText).toHaveBeenCalledWith("{ mine");
  });

  it.each([
    ["a preset", pickPreset],
    ["a file", (tab: ReturnType<typeof show>) => tab.choose(CONFIG)],
  ])("%s takes its place only after a question", async (_, load) => {
    const tab = show();
    await tab.press("Edit code");
    await tab.type(legacy("m"));
    await tab.press("Apply edit");
    await load(tab);
    expect(tab.dispatch).not.toHaveBeenCalled();
    expect(tab.editor()?.value).toBe(legacy("m"));
    expect(tab.lines()).toEqual([WAITING]);
    ask.mockReturnValue(true);
    await load(tab);
    expect(tab.editor()).toBeNull();
    await load(tab);
    expect(tab.dispatch).toHaveBeenCalledTimes(2);
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("replaces nodes that changed meanwhile only after a question", async () => {
    const { changeStack, dispatch, lines, press, type } = show();
    await press("Edit code");
    await type("{");
    changeStack();
    await type("{ nope");
    await press("Apply edit");
    expect(lines()).toEqual([]);
    ask.mockReturnValueOnce(true);
    await press("Apply edit");
    expect(lines()).toEqual([expect.stringMatching(/^Invalid JSON/)]);
    await type(CONFIG);
    await press("Apply edit");
    expect(dispatch).toHaveBeenCalledOnce();
    expect(ask).toHaveBeenCalledTimes(2);
  });

  it("takes its error along when it is discarded", async () => {
    const { lines, press, type } = show();
    await press("Edit code");
    await type("{ nope");
    await press("Apply edit");
    expect(lines()).toHaveLength(1);
    await press("Discard edit");
    expect(lines()).toEqual([]);
  });

  it("follows the nodes and asks nothing while it is no different", async () => {
    const tab = show();
    await tab.press("Edit code");
    const text = tab.editor()!.value;
    await tab.type(`${text} `);
    expect(codeEdited()).toBe(true);
    await tab.type(text);
    expect(codeEdited()).toBe(false);
    tab.changeStack();
    await settle();
    expect(tab.editor()?.value).toContain("folder_writer");
    await tab.press("Apply edit");
    await tab.press("Edit code");
    await pickPreset(tab);
    expect(tab.editor()).toBeNull();
    expect(ask).not.toHaveBeenCalled();
  });
});

describe("an import while the runner is silent", () => {
  it("a current config is applied at once", async () => {
    const { applied, choose, dispatch, lines } = show();
    // a mounted path and a download without a link would be looked up
    await choose(
      JSON.stringify({
        nodes: [upscale("/content/models/own.pth")],
        preprocess: [{ type: "download", options: { name: "m" } }],
      }),
    );
    expect(dispatch).toHaveBeenCalledOnce();
    expect(applied()).toEqual([["/content/models/own.pth", undefined]]);
    expect(lines()).toEqual(["Imported the file “config.json”"]);
    expect(db.module.preloadModelNames).not.toHaveBeenCalled();
  });

  it("a legacy config with no model to look up does not wait either", async () => {
    const { choose, dispatch } = show();
    await choose(
      '[{"type": "folder_reader", "options": {"path": "a", "recursive": false, "mode": "rgb"}}]',
    );
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("a legacy config says that it waits, then gets its links", async () => {
    const { applied, choose, dispatch, lines } = show();
    await choose(legacy("m"));
    expect(lines()).toEqual([WAITING]);
    expect(dispatch).not.toHaveBeenCalled();
    db.answer({ m: URL });
    await settle();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(applied()).toEqual([["m", URL]]);
    expect(lines()).toEqual([expect.stringContaining("database: m")]);
  });

  it("a legacy config is applied without links when no list comes, and says so", async () => {
    const { applied, choose, lines } = show();
    await choose(legacy("m"));
    db.answer();
    await settle();
    expect(applied()).toEqual([["m", undefined]]);
    expect(lines()).toEqual([
      expect.stringMatching(
        /the link will be looked up at the start of a run: m$/,
      ),
    ]);
    // nobody looked: "not found" would be a guess
    expect(lines()[0]).not.toContain("no link found");
  });

  it("a mounted path nobody downloads is to be imported again", async () => {
    const { applied, choose, lines } = show();
    await choose(JSON.stringify([upscale("/content/models/m.pth")]));
    expect(lines()).toEqual([WAITING]);
    db.answer();
    await settle();
    expect(applied()).toEqual([["/content/models/m.pth", undefined]]);
    expect(lines()).toEqual([
      expect.stringMatching(/still a path: m\. Import the original config/),
    ]);
  });

  it("a legacy config whose nodes have their links does not wait", async () => {
    const { choose, dispatch, lines } = show();
    // the default model brings its link along
    await choose(legacy(String(defaultOptions("upscale")!.model)));
    expect(dispatch).toHaveBeenCalledOnce();
    expect(lines()).toEqual([expect.not.stringContaining("did not send")]);
    expect(db.module.preloadModelNames).not.toHaveBeenCalled();
  });

  it("the current shape with a download among its nodes waits like a legacy one", async () => {
    const { applied, choose, lines } = show();
    await choose(`{"nodes": ${legacy("m")}}`);
    expect(lines()).toEqual([WAITING]);
    db.answer({ m: URL });
    await settle();
    expect(applied()).toEqual([["m", URL]]);
  });

  it("a link the editor fills in meanwhile is no edit", async () => {
    const { applied, changeStack, choose } = show(using("used"));
    await choose(legacy("m"));
    changeStack(using("used", URL));
    db.answer({ m: URL, used: URL });
    await settle();
    expect(applied()).toEqual([["m", URL]]);
  });

  it("another model picked meanwhile is an edit", async () => {
    const { changeStack, choose, dispatch } = show(using("used"));
    await choose(legacy("m"));
    changeStack(using("m", URL));
    db.answer({ m: URL, used: URL });
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("a list without the model is not a list that did not come", async () => {
    const { choose, lines } = show();
    await choose(legacy("m"));
    db.answer({ other: URL });
    await settle();
    expect(lines()).toEqual([expect.stringMatching(/no link found: m$/)]);
  });

  it("a preset picked meanwhile wins", async () => {
    const { choose, dispatch, lines, presetKey } = show();
    await choose(legacy("m"));
    // by keyboard, in one go: placing an open menu takes jsdom seconds
    presetKey("Enter");
    presetKey("Enter");
    await settle();
    db.answer({ m: URL });
    await settle();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(lines()).toEqual([expect.stringMatching(/^Preset .* applied$/)]);
  });

  it("opening the editor drops the file that waits", async () => {
    const { choose, dispatch, editor, press } = show();
    await choose(legacy("m"));
    await press("Edit code");
    db.answer({ m: URL });
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
    expect(editor()).not.toBeNull();
  });

  it("discarding the edit drops it while it waits", async () => {
    const { dispatch, lines, press, type } = show();
    await press("Edit code");
    await type(legacy("m"));
    await press("Apply edit");
    await press("Discard edit");
    expect(lines()).toEqual([]);
    db.answer({ m: URL });
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
  });

  it("a plugin's import hook sees the text once, waiting or not", async () => {
    const hook = vi.fn((json: unknown) => json);
    const off = pipeline.use("import.parse", hook, { id: "test:parse" });
    const { choose, dispatch } = show();
    await choose(legacy("m"));
    db.answer({ m: URL });
    await settle();
    off();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(hook).toHaveBeenCalledOnce();
  });

  it("a second press applies the config once", async () => {
    const { dispatch, press, type } = show();
    await press("Edit code");
    await type(legacy("m"));
    await press("Apply edit");
    await press("Apply edit");
    db.answer({ m: URL });
    await settle();
    expect(dispatch).toHaveBeenCalledOnce();
  });

  it("text typed meanwhile stays, and the older one is not applied", async () => {
    const { dispatch, editor, lines, press, type } = show();
    await press("Edit code");
    await type(legacy("old"));
    await press("Apply edit");
    expect(lines()).toEqual([WAITING]);
    await type(legacy("new"));
    expect(lines()).toEqual([]);
    db.answer({ old: URL });
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
    expect(editor()?.value).toBe(legacy("new"));
  });

  it("a newer file wins over the one that waits", async () => {
    const { choose, dispatch, lines } = show();
    await choose(legacy("old"));
    await choose(CONFIG);
    expect(lines()).toEqual(["Imported the file “config.json”"]);
    db.answer({ old: URL });
    await settle();
    expect(dispatch).toHaveBeenCalledOnce();
    expect(lines()).toEqual(["Imported the file “config.json”"]);
  });

  it("a stack that changed meanwhile is not replaced", async () => {
    const { changeStack, choose, dispatch, lines } = show();
    await choose(legacy("m"));
    changeStack();
    db.answer({ m: URL });
    await settle();
    expect(dispatch).not.toHaveBeenCalled();
    expect(lines()).toEqual([
      expect.stringMatching(/^The config was not applied: the nodes changed/),
    ]);
  });

  it("the wait and its result survive leaving the tab", async () => {
    const first = show();
    await first.choose(legacy("m"));
    cleanup();
    const second = show();
    expect(second.lines()).toEqual([WAITING]);
    cleanup();
    db.answer({ m: URL });
    await settle();
    expect(first.applied()).toEqual([["m", URL]]);
    const third = show();
    expect(third.lines()).toHaveLength(1);
    cleanup();
    expect(show().lines()).toEqual([]);
  });
});

it("gives plugins the text that is shown, an edit that is not applied too", async () => {
  const seen: string[] = [];
  const dispose = uiRegistry.slot("code.actions", (props) => (
    <button
      type="button"
      aria-label="plugin"
      onClick={() => seen.push(props.text())}
    />
  ));
  const tab = show();
  await tab.press("plugin");
  await tab.press("Edit code");
  await tab.type("{ not yet");
  await tab.press("plugin");
  await tab.press("Discard edit");
  dispose();
  expect(JSON.parse(seen[0]).nodes[0].type).toBe("folder_reader");
  expect(seen[1]).toBe("{ not yet");
});
