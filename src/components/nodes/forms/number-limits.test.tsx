import { afterEach, expect, it } from "vitest";
import { cleanup, fire, mount } from "@rezejs/testing-library";
import { store } from "reze-js";
import { FieldFindingsContext, NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { t, type MessageKey } from "~/lib/i18n";
import { createNode, nodeRegistry } from "~/lib/nodes";
import { validateNodes } from "~/lib/pipeline/validate";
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

const errorsOf = (type: string, options: object) => {
  const node = createNode(type)!;
  Object.assign(node.options, options);
  const errors = validateNodes([node]).filter((d) => d.severity === "error");
  return { node, errors: errors.filter((d) => d.path !== undefined) };
};

it.each([
  ["level", { low_input: 10.5 }, "10.5"],
  ["level", { high_input: 250.5 }, "250.5"],
  ["level", { low_output: 10.5 }, "10.5"],
  ["level", { high_output: 250.5 }, "250.5"],
  ["level", { gamma: 0 }, "0"],
  ["sharp", { low_input: 10.5 }, "10.5"],
  ["sharp", { high_input: 250.5 }, "250.5"],
  ["sharp", { gamma: 0 }, "0"],
  ["resize", { width: 100.5 }, "100.5"],
  ["resize", { resize_type: "height", height: 100.5 }, "100.5"],
  ["resize", { spread_size: 200.5 }, "200.5"],
  ["upscale", { exact_tiler_size: 512.5 }, "512.5"],
  ["screentone", { dot_size: 7.5 }, "7.5"],
  ["screentone", { halftone_mode: "cmyk", angle: 22.5 }, "22.5"],
  ["screentone", { halftone_mode: "hsv", angle: [22.5, 0, 0] }, "22.5"],
  ["screentone", { halftone_mode: "rgb", dot_size: [7, 7.5, 7] }, "7.5"],
  ["hyst_norm", { blur_n: 3.5 }, "3.5"],
  ["hyst_norm", { window_radius: 3.5 }, "3.5"],
  ["hyst_norm", { min_distance: 10.5 }, "10.5"],
])("%s %o: an error under the field with %s", (type, options, shown) => {
  const { node, errors } = errorsOf(type, options);
  const Form = nodeRegistry.get(type)!.Form!;
  const view = mount(() => (
    <NodesDispatchContext value={() => {}}>
      <FieldFindingsContext
        value={(option) => () => errors.filter((d) => d.path === option)}
      >
        <Form node={node} />
      </FieldFindingsContext>
    </NodesDispatchContext>
  ));
  const fields = [...view.el.querySelectorAll("li")].map((el) => {
    const row = el.closest("[class*=row]")!;
    expect(el.textContent).toContain(row.querySelector("label")!.textContent);
    return row.querySelector<HTMLInputElement>("input[inputmode]")?.value;
  });
  expect(fields).toEqual([shown]);
});

it.each([
  ["level", { gamma: 0.05 }],
  ["sharp", { diapason_white: 2.5 }],
  ["resize", { resize_type: "percent", percent: 0.333 }],
  ["resize", { spread: false, spread_size: 200.5 }],
  ["resize", { resize_type: "height", height: 100, spread_size: 200.5 }],
  ["upscale", { target_scale: 1.5 }],
  ["upscale", { tiler: "no_tiling", exact_tiler_size: 512.5 }],
  ["screentone", { halftone_mode: "rgb", angle: [0, 22.5, 45] }],
  ["hyst_norm", { min_prominence: 0.55 }],
])("%s %o: the runner takes it, no error", (type, options) => {
  expect(errorsOf(type, options).errors).toEqual([]);
});
