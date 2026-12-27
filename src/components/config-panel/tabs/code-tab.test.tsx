import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisContext, NodesDispatchContext } from "~/context/contexts";
import { analyze } from "~/lib/config";
import { setLocale } from "~/lib/i18n";
import { createNode } from "~/lib/nodes";
import { CodeTab } from "./code-tab";

const clipboard = vi.hoisted(() => ({ copyText: vi.fn() }));
vi.mock("~/lib/clipboard", () => clipboard);
vi.mock("~/lib/model-db", () => ({
  modelUrl: () => undefined,
  preloadModelNames: async () => undefined,
}));

const show = () => {
  const dispatch = vi.fn();
  const analysis = analyze([createNode("folder_reader")!]);
  const { el } = mount(() => (
    <NodesDispatchContext value={dispatch}>
      <AnalysisContext value={() => analysis}>
        <CodeTab />
      </AnalysisContext>
    </NodesDispatchContext>
  ));
  return {
    dispatch,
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
});
afterEach(cleanup);

describe("the code tab", () => {
  it("a file that is no config changes nothing and says why", async () => {
    const { choose, dispatch, lines } = show();
    await choose('{"name": "x"}');
    expect(lines()).toEqual([
      "This is not a Reline config: it has no “nodes” list",
    ]);
    await choose("{");
    expect(lines()).toEqual([expect.stringMatching(/^Invalid JSON: ./)]);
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
    await choose('{"nodes": []}');
    expect(dispatch).toHaveBeenCalledOnce();
    const said = lines();
    expect(said).toHaveLength(1);
    fire(copy(), "click");
    await settle();
    expect(lines()).toEqual(said);
  });
});
