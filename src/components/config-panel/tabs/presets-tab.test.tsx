import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { NodesContext, NodesDispatchContext } from "~/context/contexts";
import { setLocale } from "~/lib/i18n";
import { createNode } from "~/lib/nodes";
import { allPresets } from "~/lib/presets";
import { uiRegistry } from "~/lib/ui/registry";
import { wsHub } from "~/lib/ws";
import type { StackNode } from "~/types/node";
import { PresetsTab } from "./presets-tab";

const show = () => {
  const nodes: StackNode[] = [];
  const { el } = mount(() => (
    <NodesContext value={nodes}>
      <NodesDispatchContext value={() => undefined}>
        <PresetsTab />
      </NodesDispatchContext>
    </NodesContext>
  ));
  const field = el.querySelector("input")!;
  const save = async (name: string) => {
    field.value = name;
    fire(field, "input");
    await settle();
    fire(field.nextElementSibling!, "click");
    await settle();
  };
  return { el, nodes, save };
};

const nodesIn = (name: string) =>
  allPresets()
    .filter((preset) => preset.name === name)
    .map((preset) => preset.nodes.length);

beforeEach(() => {
  setLocale("en");
  let now = Date.now();
  vi.spyOn(Date, "now").mockImplementation(() => ++now);
});
afterEach(() => {
  vi.restoreAllMocks();
  cleanup();
});

it("has a place for plugins before the button that removes a preset", () => {
  const dispose = uiRegistry.slot("preset.actions", (props) => (
    <b>{props.preset.name}</b>
  ));
  const added = [...show().el.querySelectorAll("b")];
  dispose();
  expect(added.map((b) => b.textContent)).toEqual(
    allPresets().map(({ name }) => name),
  );
  expect(
    added[0].parentElement?.nextElementSibling?.getAttribute("aria-label"),
  ).toContain(allPresets()[0].name);
});

it("a taken name is overwritten only after a question", async () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { nodes, save } = show();
  await save("Mine");
  expect(ask).not.toHaveBeenCalled();
  nodes.push(createNode("level")!);
  await save(" Mine ");
  expect(nodesIn("Mine")).toEqual([0]);
  ask.mockReturnValue(true);
  await save("Mine");
  expect(nodesIn("Mine")).toEqual([1]);
});

it("a preset the browser refuses is not saved, and the old one stays", async () => {
  vi.spyOn(window, "confirm").mockReturnValue(true);
  const { el, nodes, save } = show();
  await save("Full");
  nodes.push(createNode("level")!);
  vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
    throw new Error("quota");
  });
  await save("Full");
  expect(nodesIn("Full")).toEqual([0]);
  expect(el.textContent).toContain("The browser refused to save the preset");
});

it("an own preset is deleted only after a question, a stock one is hidden at once", async () => {
  const ask = vi.spyOn(window, "confirm").mockReturnValue(false);
  const { el, save } = show();
  const remove = (name: string) =>
    fire(el.querySelector(`[aria-label="Delete preset ${name}"]`)!, "click");
  await save("Gone");
  remove("Gone");
  expect(nodesIn("Gone")).toEqual([0]);
  ask.mockReturnValue(true);
  remove("Gone");
  expect(nodesIn("Gone")).toEqual([]);
  remove("Default");
  expect(ask).toHaveBeenCalledTimes(2);
  expect(nodesIn("Default")).toEqual([]);
});

it("a failure stays on the screen while the disk is asked again", async () => {
  const call = vi.spyOn(wsHub, "call").mockRejectedValue(new Error("no link"));
  const { el } = show();
  const sync = el.querySelector(`[aria-label="Sync with the runner's disk"]`)!;
  const line = () => sync.previousElementSibling!.textContent;
  fire(sync, "click");
  await settle();
  expect(line()).toContain("unavailable");

  let answer: (reply: unknown) => void = () => {};
  call.mockReturnValue(new Promise((resolve) => (answer = resolve)));
  fire(sync, "click");
  await settle();
  expect(line()).toContain("unavailable");

  answer({ entries: [], enabled: true });
  await settle();
  expect(line()).toBe("Presets are saved to the runner's disk");
});
