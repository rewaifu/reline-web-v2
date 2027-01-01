import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { store } from "reze-js";
import { NodesDispatchContext } from "~/context/contexts";
import { createNodesDispatch } from "~/context/reducer";
import { convertToPure } from "~/lib/convert";
import { sanitizeNodes } from "~/lib/node-shape";
import { storage } from "~/lib/storage";
import { ResizeForm } from "./resize";

/** The form shows percents, the runner multiplies both sides by the number it
 * gets. The number used to go out as it was shown, and 50 made a page fifty
 * times larger instead of half as large. */

// jsdom has no layout: a fixed place is enough for the mode menu
vi.mock("@floating-ui/dom", () => ({
  computePosition: async () => ({ x: 0, y: 0 }),
  autoUpdate: () => () => {},
  flip: () => ({}),
  offset: () => ({}),
  shift: () => ({}),
  size: () => ({}),
}));
Element.prototype.scrollIntoView = () => {};

const setup = (options: Record<string, unknown>) => {
  const nodes = store(sanitizeNodes([{ type: "resize", options }]));
  const view = mount(() => (
    <NodesDispatchContext value={createNodesDispatch(nodes)}>
      <ResizeForm node={nodes[0]} />
    </NodesDispatchContext>
  ));
  const find = <T extends HTMLElement>(selector: string) => {
    const el = view.el.querySelector<T>(selector);
    if (el === null) throw new Error(`no ${selector}`);
    return el;
  };
  return {
    field: () => find<HTMLInputElement>("input[inputmode]"),
    slider: () => find<HTMLInputElement>('input[type="range"]'),
    labels: () =>
      [...view.el.querySelectorAll("label")].map((el) => el.textContent),
    toggle: () => {
      fire(find('[role="switch"]'), "click");
      tick();
    },
    sent: () => convertToPure(nodes).nodes[0].options,
    /** Picks a mode from the keyboard: its first letter, then Enter. */
    pick: (mode: string) => {
      for (const key of [mode[0], "Enter"]) {
        find('[aria-haspopup="listbox"]').dispatchEvent(
          new KeyboardEvent("keydown", { key, bubbles: true }),
        );
        tick();
      }
    },
  };
};

describe("resize by percent", () => {
  beforeEach(() => localStorage.clear());

  afterEach(cleanup);

  it("shows percents and sends a share", () => {
    // 0.29 * 100 is 28.999999999999996
    const { field, slider, sent } = setup({
      resize_type: "percent",
      percent: 0.29,
    });
    expect(field().value).toBe("29");
    expect(slider().value).toBe("29");

    field().value = "50";
    fire(field(), "input");
    expect(sent()).toMatchObject({ percent: 0.5 });

    slider().value = "25";
    fire(slider(), "input");
    expect(sent()).toMatchObject({ percent: 0.25 });
  });

  it("takes a fraction of a percent", () => {
    const { field, sent } = setup({ resize_type: "percent", percent: 0.5 });
    field().value = "12.5";
    fire(field(), "input");
    expect(sent()).toMatchObject({ percent: 0.125 });
  });

  it("starts at a half when the mode is opened for the first time", () => {
    const { field, sent, pick } = setup({ resize_type: "width", width: 1000 });
    pick("percent");
    expect(field().value).toBe("50");
    expect(sent()).toMatchObject({ percent: 0.5 });
    expect(sent()).not.toHaveProperty("width");
  });

  it("comes back to the percent it was left at, also to an old one", () => {
    storage.setJson("reline-web:resize-stash", { width: 1000, percent: 30 });
    const { field, sent, pick } = setup({ resize_type: "width", width: 2000 });
    pick("percent");
    expect(sent()).toMatchObject({ percent: 0.3 });

    field().value = "40";
    fire(field(), "input");
    pick("width");
    expect(sent()).toMatchObject({ width: 2000 });
    pick("percent");
    expect(sent()).toMatchObject({ percent: 0.4 });
  });
});

describe("resize by height", () => {
  afterEach(cleanup);

  it("asks for the height again when the first one is erased", () => {
    const { field, sent } = setup({ resize_type: "height" });
    for (const text of ["15", ""]) {
      field().value = text;
      fire(field(), "input");
    }
    fire(field(), "blur");
    expect(sent().height).toBeUndefined();
  });

  it("keeps the height within what a JPEG can hold", () => {
    const { field, sent } = setup({ resize_type: "height", height: 2000 });
    field().value = "20002000";
    fire(field(), "input");
    fire(field(), "blur");
    expect(sent()).toMatchObject({ height: 65_500 });
  });
});

describe("resize with spreads", () => {
  afterEach(cleanup);

  it("turns spreads off and on, the spread width is kept", () => {
    const { labels, toggle, sent } = setup({
      resize_type: "width",
      width: 1000,
      spread: true,
      spread_size: 2600,
    });
    for (const spread of [false, true]) {
      toggle();
      expect(sent()).toMatchObject({ spread, spread_size: 2600 });
      expect(labels().includes("Spread width")).toBe(spread);
    }
  });

  it.each(["height", "absolute", "percent"])("has no spreads by %s", (mode) => {
    const { labels } = setup({ resize_type: mode, spread: true });
    expect(labels().join()).not.toContain("Spread");
  });
});
