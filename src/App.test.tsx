import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "~/App";
import { LAYOUT_STORAGE_KEY, STORAGE_KEY } from "~/constants";
import { dispatchAction, stackNodes } from "~/context/store-bridge";
import { t } from "~/lib/i18n";
import { NodesActionType } from "~/types/actions";

const setPath = (path: string) => {
  const [{ uid }] = stackNodes();
  dispatchAction({
    type: NodesActionType.CHANGE,
    payload: { uid, options: { path } },
  });
  tick();
};

const hideRightPanel = () => {
  const label = t("chrome.stack.togglePanel", {
    label: t("chrome.columns.right"),
  });
  fire(document.querySelector(`button[aria-label="${label}"]`)!, "click");
  tick();
};

const close = () => window.dispatchEvent(new Event("pagehide"));
const goToBackground = () =>
  document.dispatchEvent(new Event("visibilitychange"));

const savedStack = () => localStorage.getItem(STORAGE_KEY);
const savedLayout = () => localStorage.getItem(LAYOUT_STORAGE_KEY);

beforeEach(() => {
  vi.useFakeTimers();
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
  });
  vi.stubGlobal("fetch", async () => new Response(null, { status: 404 }));
  vi.stubGlobal("matchMedia", () => new EventTarget());
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {}
      disconnect() {}
    },
  );
  mount(() => <App />);
  vi.advanceTimersByTime(300);
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

it.each([
  ["closed", close],
  ["put in the background", goToBackground],
])("the last change is saved when the page is %s", (_how, leave) => {
  setPath("/raws/ch05");
  hideRightPanel();
  leave();
  expect(savedStack()).toContain("/raws/ch05");
  expect(savedLayout()).toContain('"right":true');
});

it("a page where nothing was changed keeps what another tab has saved", () => {
  localStorage.setItem(STORAGE_KEY, "another stack");
  localStorage.setItem(LAYOUT_STORAGE_KEY, "another layout");
  goToBackground();
  close();
  expect(savedStack()).toBe("another stack");
  expect(savedLayout()).toBe("another layout");
});

it("an editor that is gone saves nothing", () => {
  setPath("/raws/ch05");
  cleanup();
  close();
  goToBackground();
  vi.advanceTimersByTime(300);
  expect(savedStack()).not.toContain("/raws/ch05");
});

it("several changes in a row are written once", () => {
  const write = vi.spyOn(localStorage, "setItem");
  setPath("/raws/ch05");
  vi.advanceTimersByTime(200);
  setPath("/raws/ch06");
  vi.advanceTimersByTime(200);
  expect(write).not.toHaveBeenCalled();
  vi.advanceTimersByTime(100);
  expect(savedStack()).toContain("/raws/ch06");
  close();
  expect(write).toHaveBeenCalledTimes(1);
});
