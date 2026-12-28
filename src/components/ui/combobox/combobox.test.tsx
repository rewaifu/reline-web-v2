import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { afterEach, describe, expect, it, vi } from "vitest";
import { UiCombobox } from "./combobox";

vi.mock("@floating-ui/dom", () => ({
  computePosition: async () => ({ x: 0, y: 0 }),
  autoUpdate: () => () => {},
  flip: () => ({}),
  offset: () => ({}),
  shift: () => ({}),
  size: () => ({}),
}));

afterEach(cleanup);

const setup = () => {
  const onChange = vi.fn();
  const { el } = mount(() => (
    <UiCombobox
      value="slinear4"
      items={["linear", "slinear4", "box", "nearest"]}
      onChange={onChange}
    />
  ));
  const input = el.querySelector("input")!;
  const arrow = el.querySelector("button")!;
  const isOpen = () => document.querySelector("[role=listbox]") !== null;
  const enter = (text: string) => {
    input.focus();
    input.value = text;
    fire(input, "input");
    tick();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "Enter", bubbles: true }),
    );
  };
  return { onChange, arrow, isOpen, enter };
};

describe("UiCombobox", () => {
  it.each([
    ["the exact match", "Linear", "linear"],
    ["the first match when none is exact", "near", "linear"],
    ["the current value when the field is empty", "", "slinear4"],
  ])("Enter picks %s", (_, typed, picked) => {
    const { onChange, enter } = setup();
    enter(typed);
    expect(onChange).toHaveBeenCalledWith(picked);
  });

  it("the arrow opens the list with one click and closes it with the next", () => {
    const { arrow, isOpen } = setup();
    for (const open of [true, false, true]) {
      fire(arrow, "click");
      tick();
      expect(isOpen()).toBe(open);
    }
  });
});
