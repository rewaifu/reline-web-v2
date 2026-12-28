import { root } from "reze-js";
import { afterEach, expect, it, vi } from "vitest";
import { createColumnsLayout } from "~/hooks/use-columns-layout";
import { storage } from "~/lib/storage";

afterEach(() => vi.restoreAllMocks());

const boxOf = (width: number) => {
  const el = document.createElement("div");
  el.getBoundingClientRect = () =>
    ({ left: 0, right: width, width }) as DOMRect;
  el.setPointerCapture = () => {};
  return el;
};

it.each([
  { list: "open", width: 363, left: 363 },
  { list: "closed", width: 0, left: 515 },
])("a divider in a small window, the list is $list", ({ width, left }) => {
  vi.spyOn(storage, "getJson").mockReturnValue({
    left: 515,
    right: 685,
    hidden: { left: width === 0 },
  });
  const row = boxOf(1264);
  const divider = boxOf(10);
  row.append(boxOf(width), boxOf(10), boxOf(400), divider, boxOf(481));

  root((dispose) => {
    const columns = createColumnsLayout();
    columns.startResize("right", {
      currentTarget: divider,
    } as unknown as PointerEvent);
    expect(columns.layout()).toMatchObject({ left: 515, right: 685 });
    columns.moveResize({ clientX: 1264 - 440 } as PointerEvent);
    expect(columns.layout()).toMatchObject({ left, right: 440 });
    dispose();
  });
});

it("an arrow moves the divider on either side where it points", () => {
  root((dispose) => {
    const { layout, nudge } = createColumnsLayout();
    const { left, right } = layout();
    nudge("left", 1);
    nudge("right", 1);
    expect(layout().left).toBeGreaterThan(left);
    expect(layout().right).toBeLessThan(right);
    dispose();
  });
});
