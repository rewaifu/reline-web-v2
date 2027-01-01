import { cleanup, mount } from "@rezejs/testing-library";
import { store } from "reze-js";
import { afterEach, describe, expect, it } from "vitest";
import { NodesContext, NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { useAddNode } from "~/hooks/use-node-actions";
import { analyze } from "~/lib/config";
import { raw } from "~/lib/i18n";
import { createNode, nodeRegistry } from "~/lib/nodes";
import { pipeline } from "~/lib/pipeline";
import type { StackNode } from "~/types/node";

const undo: (() => void)[] = [];
afterEach(() => {
  cleanup();
  while (undo.length > 0) undo.pop()?.();
});

const TYPES: Record<string, string> = {
  R: "folder_reader",
  W: "folder_writer",
  P: "level",
};
/** A letter per node, in lower case when it is off. */
const stack = (order: string): StackNode[] =>
  order.split("").map((letter) => ({
    ...createNode(TYPES[letter.toUpperCase()] ?? `test.${letter}`)!,
    enabled: letter === letter.toUpperCase(),
  }));

const definePluginNode = (letter: string, ...wireTypes: string[]) => {
  const shared = wireTypes.map((type) => ({ type, options: {} }));
  undo.push(
    nodeRegistry.define({
      type: `test.${letter}`,
      label: raw(letter),
      defaults: () => ({}),
      toPure: () => shared,
    }),
  );
};

describe("a node that the runner skips is marked", () => {
  const marked = (order: string): string => {
    const nodes = stack(order);
    const { byUid } = analyze(nodes);
    const mark = ({ uid }: StackNode) => {
      const found = byUid.get(uid)?.find(({ code }) => code === "node.skipped");
      return found && (found.severity === "error" ? "!" : "-");
    };
    return nodes.map((node, at) => mark(node) ?? order[at]).join("");
  };

  it.each([
    ["RPW", "RPW"],
    ["RPWP", "RPW-"],
    ["PRPW", "-RPW"],
    ["WRP", "!RP"],
    ["RPWW", "RPW!"],
    ["RPWPW", "RPW-!"],
    ["RRPW", "R!PW"],
    ["RPRPW", "RP!PW"],
    ["RPwRPW", "RPw!PW"],
    ["RPWPRPW", "RPW-RPW"],
    ["RPwPW", "RPwPW"],
    ["RPWrPW", "RPWr-!"],
    ["RPWp", "RPWp"],
    // the whole stack is told that it has no reader
    ["PW", "PW"],
  ])("%s: %s", (order, expected) => {
    expect(marked(order)).toBe(expected);
  });

  it("the mark says on which side of the chain the node stands", () => {
    const why = (order: string, at: number) => {
      const nodes = stack(order);
      return analyze(nodes)
        .byUid.get(nodes[at].uid)
        ?.map(({ message }) => message);
    };
    expect(why("PRPW", 0)).toEqual(["diag.beforeReader"]);
    expect(why("RPWP", 3)).toEqual(["diag.afterWriter"]);
    expect(why("RPWPRPW", 3)).toEqual(["diag.afterWriter"]);
    expect(why("RPRPW", 2)).toEqual(["diag.secondReader"]);
    expect(why("RPWPW", 4)).toEqual(["diag.secondWriter"]);
  });

  it("a second reader or writer in a row stops the run, other marks do not", () => {
    expect(analyze(stack("RPWP"))).toMatchObject({ errors: 0, warnings: 1 });
    expect(analyze(stack("RRPWPW"))).toMatchObject({ errors: 2, warnings: 1 });
  });

  it("a plugin's node goes by what it is written as", () => {
    definePluginNode("S", "folder_reader");
    definePluginNode("T", "level", "folder_writer");
    definePluginNode("V", "folder_writer", "level");
    definePluginNode("X", "only_its_runner_knows");
    expect(marked("SPTP")).toBe("SPT-");
    expect(marked("TSPT")).toBe("-SPT");
    expect(marked("RPVP")).toBe("RPV-");
    expect(marked("RWXP")).toBe("RWXP");
  });

  it("a writer added by a plugin's hook counts", () => {
    const writer = { type: "folder_writer", options: {} };
    undo.push(
      pipeline.use("toPure.config", ({ nodes }) => {
        nodes.splice(1, 0, writer);
      }),
    );
    expect(marked("RPW")).toBe("R-!");
  });

  it("an empty place left by a hook does not stop the run", () => {
    undo.push(
      pipeline.use("toPure.config", ({ nodes }) => {
        nodes.splice(1, 0, undefined as never);
      }),
    );
    expect(marked("RPWP")).toBe("RPW-");
    expect(analyze(stack("RPW")).errors).toBe(0);
  });

  it("a config spoilt by a hook is reported, not thrown", () => {
    undo.push(
      pipeline.use("toPure.config", (config) => {
        config.nodes = null as never;
      }),
    );
    expect(analyze(stack("RPW")).errors).toBe(1);
  });
});

describe("a new node goes where it runs", () => {
  const add = (type: string, order: string): string => {
    const before = stack(order);
    const nodes = store([...before]);
    let addNode = (_type: string): void => {};
    let selected: string | undefined;
    const Plus = () => {
      addNode = useAddNode((uid) => (selected = uid));
      return null;
    };
    mount(() => (
      <NodesContext value={nodes}>
        <NodesDispatchContext value={createNodesDispatch(nodes)}>
          <Plus />
        </NodesDispatchContext>
      </NodesContext>
    ));
    addNode(type);
    return nodes
      .map(({ uid }) =>
        uid === selected ? "+" : order[before.findIndex((n) => n.uid === uid)],
      )
      .join("");
  };

  it.each([
    ["RPW", "RP+W"],
    ["RPWP", "RP+WP"],
    ["RPWW", "RP+WW"],
    ["RPWRPW", "RPWRP+W"],
    ["RPWRP", "RPWRP+"],
    ["RPWrPW", "RP+WrPW"],
    ["RPw", "RP+w"],
    ["PW", "P+W"],
    ["RP", "RP+"],
    ["", "+"],
  ])("noise into %s: %s", (order, expected) => {
    expect(add("noise", order)).toBe(expected);
  });

  it("a writer goes to the end, and so does a reader when there is one", () => {
    expect(add("folder_writer", "RPW")).toBe("RPW+");
    expect(add("folder_reader", "RPW")).toBe("RPW+");
    expect(add("folder_reader", "rPW")).toBe("+rPW");
  });
});
