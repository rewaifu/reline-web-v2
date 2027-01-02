import { afterEach, expect, it, vi } from "vitest";
import { cleanup, mount, tick } from "@rezejs/testing-library";
import { store } from "reze-js";
import { NodesContext, NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { t } from "~/lib/i18n";
import { createDefaultNodes, nodeLabel } from "~/lib/nodes";
import { NodesList } from "./nodes-list";

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

it("the crosses rest for a moment after a removal", () => {
  vi.useFakeTimers();
  const nodes = store(createDefaultNodes());
  const view = mount(() => (
    <NodesContext value={nodes}>
      <NodesDispatchContext value={createNodesDispatch(nodes)}>
        <NodesList
          selectedUid={() => null}
          isSelected={() => false}
          onSelect={() => {}}
        />
      </NodesDispatchContext>
    </NodesContext>
  ));
  const crosses = () =>
    nodes.map(({ type }) =>
      view.el.querySelector<HTMLButtonElement>(
        `[aria-label="${t("chrome.removeNamed", { name: nodeLabel(type) })}"]`,
      )!,
    );
  const types = nodes.map(({ type }) => type);
  const clickAfter = (pause: number) => {
    vi.advanceTimersByTime(pause);
    tick();
    crosses()[0].click();
    tick();
    return nodes.map(({ type }) => type);
  };
  expect(clickAfter(1000)).toEqual(types.slice(1));
  expect(crosses().every((cross) => cross.disabled)).toBe(true);
  expect(clickAfter(90)).toEqual(types.slice(1));
  expect(clickAfter(20)).toEqual(types.slice(2));
});
