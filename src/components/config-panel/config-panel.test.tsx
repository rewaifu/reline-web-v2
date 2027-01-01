import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { store } from "reze-js";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import {
  AnalysisContext,
  NodesContext,
  NodesDispatchContext,
} from "~/context/contexts";
import { analyze } from "~/lib/config";
import { setLocale } from "~/lib/i18n";
import type { StackNode } from "~/types/node";
import { ConfigPanel } from "./config-panel";

vi.mock("~/components/ui/menu-position", () => ({
  createMenuPosition: () => {},
}));

const watched = new Set<Element>();

beforeEach(async () => {
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe: (el: Element) => void;
      disconnect = () => watched.clear();
      constructor(report: () => void) {
        this.observe = (el) => {
          watched.add(el);
          queueMicrotask(report);
        };
      }
    },
  );
  // jsdom has no layout: a label takes 8 px a letter, the menu button 40 px
  const layout = vi.spyOn(HTMLElement.prototype, "offsetWidth", "get");
  layout.mockImplementation(function (this: HTMLElement) {
    const tab = this.getAttribute("role") === "tab";
    return tab ? (this.textContent ?? "").length * 8 : 40;
  });
  vi.spyOn(Element.prototype, "clientWidth", "get").mockReturnValue(200);
  setLocale("en");
  const nodes = store<StackNode[]>([]);
  mount(() => (
    <NodesContext value={nodes}>
      <NodesDispatchContext value={() => {}}>
        <AnalysisContext value={() => analyze(nodes)}>
          <ConfigPanel selectedUid={() => null} />
        </AnalysisContext>
      </NodesDispatchContext>
    </NodesContext>
  ));
  await settle();
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it("keeps “Run” in the row, and the row still when a tab on it is clicked", async () => {
  const press = async (selector: string, text = "") => {
    const all = [...document.querySelectorAll(selector)];
    fire(
      all.find((el) => el.textContent?.includes(text))!,
      "click",
    );
    await settle();
  };
  const row = () =>
    [...document.querySelectorAll('[role="tab"]:not([data-overflow])')].map(
      (tab) => tab.textContent,
    );
  expect(row()).toEqual(["Code", "Presets", "Run"]);

  await press('button[aria-label="More tabs"]');
  await press('[role="option"]', "Instructions");
  expect(row()).toEqual(["Instructions", "Code", "Run"]);

  await press('[role="tab"]', "Code");
  expect(row()).toEqual(["Instructions", "Code", "Run"]);
});

it("watches the width of the row and of every tab while it is open", () => {
  const list = document.querySelector('[role="tablist"]')!;
  expect(watched).toEqual(new Set([...list.children, list.parentElement]));
  cleanup();
  expect(watched.size).toBe(0);
});
