import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { store } from "reze-js";
import { NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { convertToPure } from "~/lib/convert";
import { sanitizeNodes } from "~/lib/node-shape";
import { FolderReaderForm } from "./folder-reader";

const setup = (options: Record<string, unknown>) => {
  const nodes = store(sanitizeNodes([{ type: "folder_reader", options }]));
  const view = mount(() => (
    <NodesDispatchContext value={createNodesDispatch(nodes)}>
      <FolderReaderForm node={nodes[0]} />
    </NodesDispatchContext>
  ));
  const [recursive, unarchive] = view.el.querySelectorAll('[role="switch"]');
  return {
    recursive,
    unarchive,
    recursiveLabel: view.el.querySelectorAll("label")[2],
    isRead: () => convertToPure(nodes).nodes[0].options.recursive,
    click: (el: Element) => {
      fire(el, "click");
      tick();
    },
  };
};

describe("unpacking archives reads the nested folders", () => {
  afterEach(cleanup);

  it.each([false, true])("recursive was %s", (before) => {
    const { recursive, unarchive, recursiveLabel, isRead, click } = setup({
      recursive: before,
    });
    click(unarchive);
    for (const target of [recursive, recursiveLabel]) {
      click(target);
      expect(recursive.getAttribute("aria-checked")).toBe("true");
      expect(recursive.getAttribute("aria-disabled")).toBe("true");
      expect(isRead()).toBe(true);
    }

    click(unarchive);
    expect(recursive.getAttribute("aria-checked")).toBe(String(before));
    expect(isRead()).toBe(before);
    click(recursive);
    expect(isRead()).toBe(!before);
  });
});
