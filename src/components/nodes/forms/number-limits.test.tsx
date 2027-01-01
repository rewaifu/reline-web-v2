import { afterEach, expect, it } from "vitest";
import { cleanup, fire, mount } from "@rezejs/testing-library";
import { store } from "reze-js";
import { NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { t, type MessageKey } from "~/lib/i18n";
import { createNode, nodeRegistry } from "~/lib/nodes";
import "~/nodes/builtin-ui";

afterEach(cleanup);

const open = (type: string, label: MessageKey) => {
  const nodes = store([createNode(type)!]);
  const Form = nodeRegistry.get(type)!.Form!;
  const view = mount(() => (
    <NodesDispatchContext value={createNodesDispatch(nodes)}>
      <Form node={nodes[0]} />
    </NodesDispatchContext>
  ));
  const row = [...view.el.querySelectorAll("label")].find(
    (el) => el.textContent === t(label),
  )!.parentElement!;
  const field = row.querySelector<HTMLInputElement>("input[inputmode]")!;
  return { options: nodes[0].options, field };
};

it.each([
  ["level", "form.level.lowInput", "10.5", false],
  ["level", "form.level.gamma", "1.5", true],
  ["resize", "form.resize.width", "100.5", false],
  ["resize", "form.resize.spreadSize", "100.5", false],
  ["screentone", "form.screentone.dotSize", "7.5", false],
  ["screentone", "form.screentone.angle", "22.5", false],
  ["screentone", "form.screentone.ssaaScale", "1.5", true],
] as const)("%s, %s: %s can be entered: %s", (type, label, data, allowed) => {
  const { field } = open(type, label);
  field.select();
  const entry = { data, bubbles: true, cancelable: true };
  expect(field.dispatchEvent(new InputEvent("beforeinput", entry))).toBe(
    allowed,
  );
});

it.each([
  ["level", "form.level.gamma", "0", { gamma: 0.1 }],
  ["resize", "form.resize.width", "0", { width: 3 }],
  ["resize", "form.resize.width", "20002000", { width: 16_384 }],
] as const)("%s, %s: %s is stored as %o", (type, label, text, stored) => {
  const { options, field } = open(type, label);
  field.value = text;
  fire(field, "input");
  fire(field, "blur");
  expect(options).toMatchObject(stored);
});
