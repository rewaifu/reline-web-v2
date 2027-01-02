import { afterEach, describe, expect, it } from "vitest";
import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { store } from "reze-js";
import { NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { sanitizeNodes } from "~/lib/node-shape";
import { FolderWriterForm } from "./folder-writer";

describe("a folder is either emptied or added to", () => {
  afterEach(cleanup);

  it.each([
    ["Clean folder before run", "Skip finished pages"],
    ["Skip finished pages", "Clean folder before run"],
  ])("turning on “%s” turns off “%s”", (one, other) => {
    const nodes = store(sanitizeNodes([{ type: "folder_writer" }]));
    const view = mount(() => (
      <NodesDispatchContext value={createNodesDispatch(nodes)}>
        <FolderWriterForm node={nodes[0]} />
      </NodesDispatchContext>
    ));
    const switchOf = (name: string) =>
      [...view.el.querySelectorAll("label")]
        .find(({ textContent }) => textContent === name)!
        .parentElement!.querySelector('[role="switch"]')!;
    const states = () =>
      [one, other].map((name) => switchOf(name).getAttribute("aria-checked"));
    const press = (name: string) => {
      fire(switchOf(name), "click");
      tick();
      return states();
    };
    expect(states()).toEqual(["false", "false"]);
    expect(press(one)).toEqual(["true", "false"]);
    expect(press(other)).toEqual(["false", "true"]);
    expect(press(one)).toEqual(["true", "false"]);
    expect(press(one)).toEqual(["false", "false"]);
  });
});
