import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { signal } from "reze-js";
import { setLocale, t } from "~/lib/i18n";
import { SliderRow } from "./shared";

/** The slider, its numeric entry and the ▲/▼ steppers all write through one
 * callback, and the limits are the contract: a value outside `min`/`max` must
 * never reach the store, however it was entered. */

const setup = (start = 250, min = 0, max = 255, step = 1) => {
  const seen: number[] = [];
  const view = mount(() => {
    let value = signal(start);
    return (
      <SliderRow
        label="High input"
        value={value}
        min={min}
        max={max}
        step={step}
        onInput={(next: number) => {
          seen.push(next);
          value = next;
        }}
      />
    );
  });
  const slider = view.el.querySelector<HTMLInputElement>("input[type=range]")!;
  const field = () =>
    view.el.querySelector("input[inputmode]") as HTMLInputElement | null;
  const arrow = (dir: "up" | "down") =>
    view.el.querySelector<HTMLButtonElement>(
      `button[aria-label="${t(dir === "up" ? "ui.increase" : "ui.decrease", { label: "High input" })}"]`,
    );
  const type = (text: string) => {
    const el = field();
    if (el === null) throw new Error("no number field");
    el.value = text;
    fire(el, "input");
  };
  const blur = () => {
    const el = field();
    if (el === null) throw new Error("no number field");
    fire(el, "blur");
  };
  const press = (key: string) =>
    field()?.dispatchEvent(
      new KeyboardEvent("keydown", { key, bubbles: true }),
    );
  const allows = (data: string) =>
    field()?.dispatchEvent(
      new InputEvent("beforeinput", { data, bubbles: true, cancelable: true }),
    );
  return { seen, slider, field, arrow, type, blur, press, allows };
};

describe("slider row: entry and steppers respect the limits", () => {
  afterEach(cleanup);

  beforeEach(() => setLocale("ru"));

  it("renders the arrows next to the value", () => {
    const { arrow } = setup();
    expect(arrow("up")?.textContent).toBe("");
    expect(arrow("up")).not.toBeNull();
    expect(arrow("down")).not.toBeNull();
  });

  it("steps by one and clamps at the top", () => {
    const { seen, arrow } = setup(254);
    arrow("up")?.click();
    expect(seen).toEqual([255]);
    arrow("up")?.click();
    expect(seen).toEqual([255, 255]);
  });

  it("steps down and clamps at the bottom", () => {
    const { seen, arrow } = setup(1);
    arrow("down")?.click();
    expect(seen).toEqual([0]);
    arrow("down")?.click();
    expect(seen).toEqual([0, 0]);
  });

  it("commits a typed value that already sits inside the limits", () => {
    const { seen, type } = setup();
    type("42");
    expect(seen).toEqual([42]);
  });

  it("holds an out-of-range value until the field is committed", () => {
    const { seen, type, blur } = setup(200);
    type("999");
    expect(seen).toEqual([]);
    blur();
    expect(seen).toEqual([255]);
  });

  it("holds half-typed intermediate states and clamps them on commit", () => {
    const { seen, type, blur } = setup(200);
    type("");
    type("-");
    expect(seen).toEqual([]);
    blur();
    expect(seen).toEqual([]);
  });

  it.each(["2,", "2,5", "1.", "-"])("shows %s as it was typed", (text) => {
    const { field, type } = setup(1, -1, 10, 0.1);
    type(text);
    tick();
    expect(field()?.value).toBe(text);
  });

  it.each([
    ["1.5", 1.5],
    ["1,5", 1.5],
    ["-1", -1],
    ["2 000", 2000],
  ])("reads %s as %d", (text, value) => {
    const { seen, type } = setup(1, -1, 5000, 0.1);
    type(text);
    expect(seen).toEqual([value]);
  });

  it.each([
    ["", ["5", ",", "-"]],
    ["1", ["5", ","]],
    ["1,5", ["5"]],
  ])("after %o takes only %o", (text, taken) => {
    const { type, allows } = setup(1, -1, 10, 0.1);
    type(text);
    expect(["5", ",", "-", "e"].filter((sign) => allows(sign))).toEqual(taken);
  });

  it("takes a comma typed over the selected number", () => {
    const { field, allows } = setup(1.5, 0, 10, 0.1);
    expect(allows(",")).toBe(false);
    field()?.select();
    expect(allows(",")).toBe(true);
  });

  it("takes no minus when the numbers start at zero", () => {
    const { type, allows } = setup(1, 0, 10, 0.1);
    type("");
    expect(allows("-")).toBe(false);
  });

  it("takes no fraction where only whole numbers go", () => {
    const { seen, field, type, blur, allows } = setup(200);
    expect(["5", ".", ",", "10.5"].filter((text) => allows(text))).toEqual([
      "5",
    ]);
    type("10.5");
    tick();
    blur();
    tick();
    expect(seen).toEqual([]);
    expect(field()?.value).toBe("200");
  });

  it("goes back to the former number when the field is left empty", () => {
    const { field, type, blur } = setup(200);
    for (const text of ["20", "2", ""]) {
      type(text);
      tick();
    }
    blur();
    tick();
    expect(field()?.value).toBe("200");
  });

  it("steps with the arrow keys from what is typed", () => {
    const { seen, type, press } = setup(200);
    type("999");
    press("ArrowDown");
    press("ArrowUp");
    expect(seen).toEqual([255, 254, 255]);
  });

  it("steps a fractional number by its own step", () => {
    const { seen, arrow, type, blur } = setup(1, 0, 10, 0.1);
    arrow("up")?.click();
    expect(seen).toEqual([1.1]);
    type("99");
    expect(seen).toEqual([1.1]);
    blur();
    expect(seen).toEqual([1.1, 10]);
  });

  it("stores no float residue when stepping fractions", () => {
    const { seen, arrow } = setup(0.2, 0, 10, 0.1);
    arrow("up")?.click();
    expect(seen).toEqual([0.3]);
    expect(seen[0]).toBe(0.3);
  });

  it("snaps an off-grid value to the step grid instead of keeping the offset", () => {
    const { seen, arrow } = setup(500, 0, 2048, 128);
    arrow("up")?.click();
    tick();
    expect(seen).toEqual([512]);
    arrow("up")?.click();
    tick();
    expect(seen).toEqual([512, 640]);
    arrow("down")?.click();
    tick();
    expect(seen).toEqual([512, 640, 512]);
  });

  it("gives the number back when the finger on the slider scrolls", () => {
    const { seen, slider } = setup(33.33);
    fire(slider, "pointerdown");
    slider.value = "90";
    fire(slider, "input");
    fire(slider, "pointercancel");
    expect(seen).toEqual([90, 33.33]);
  });

  it("keeps the number when a finger lands on it to stop the stack", () => {
    const { seen, slider } = setup(200);
    fire(document.body, "scroll");
    fire(slider, "touchstart");
    slider.value = "90";
    fire(slider, "input");
    expect(seen).toEqual([]);
    expect(slider.value).toBe("200");
  });

  it("a field that was only passed through keeps its value", () => {
    // an imported value the field itself would not let in
    const { seen, type, blur } = setup(300);
    blur();
    expect(seen).toEqual([]);
    type("400");
    blur();
    expect(seen).toEqual([255]);
  });
});
