import { cleanup, fire, mount, tick } from "@rezejs/testing-library";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { App } from "~/App";
import { LAYOUT_STORAGE_KEY } from "~/constants";
import { dispatchAction, stackNodes } from "~/context/store-bridge";
import { setLocale, t } from "~/lib/i18n";
import { pluginRuntime } from "~/lib/plugins/runtime";
import { runClient } from "~/lib/run-client";
import { stackKey } from "~/lib/stack-record";
import { endpoint } from "~/lib/ws";
import { NodesActionType } from "~/types/actions";

// jsdom has no layout, and placing a menu in it takes seconds
vi.mock("~/components/ui/menu-position", () => ({
  createMenuPosition: () => {},
}));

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

const STACK_KEY = stackKey(endpoint());
const savedStack = () => localStorage.getItem(STACK_KEY);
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
  vi.restoreAllMocks();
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
  localStorage.setItem(STACK_KEY, "another stack");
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

it("a stack left empty is empty after a reload", () => {
  const uids = stackNodes().map(({ uid }) => uid);
  expect(uids).not.toEqual([]);
  for (const payload of uids)
    dispatchAction({ type: NodesActionType.DELETE, payload });
  tick();
  close();
  cleanup();
  mount(() => <App />);
  expect(stackNodes()).toHaveLength(0);
});

it("the run of the address is found at opening, and in the other tabs", async () => {
  const find = vi.spyOn(runClient, "find");
  const follow = vi.spyOn(runClient, "followOtherTabs");
  cleanup();
  mount(() => <App />);
  await Promise.resolve();
  expect(find).toHaveBeenCalledOnce();
  expect(follow).not.toHaveBeenCalled();
  window.dispatchEvent(new StorageEvent("storage"));
  expect(follow).toHaveBeenCalledOnce();
});

it("the page is taken for a healthy one only when its plugins have started", async () => {
  const { promise, resolve } = Promise.withResolvers<void>();
  vi.spyOn(pluginRuntime, "start").mockReturnValue(promise);
  const confirm = vi.spyOn(pluginRuntime, "confirmHealthy");
  cleanup();
  mount(() => <App />);
  await vi.advanceTimersByTimeAsync(10_000);
  expect(confirm).not.toHaveBeenCalled();
  resolve();
  await vi.advanceTimersByTimeAsync(0);
  expect(confirm).toHaveBeenCalledOnce();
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
  const writes = write.mock.calls.filter(([key]) => key === STACK_KEY);
  expect(writes).toHaveLength(1);
});

it("the language is changed with the button after the tabs", () => {
  const press = (selector: string) => {
    fire(document.querySelector(selector)!, "click");
    tick();
  };
  const tabs = () =>
    [...document.querySelectorAll('[role="tab"]')].map(
      (tab) => tab.textContent,
    );
  setLocale("ru");
  tick();
  expect(tabs()).toEqual(["Инструкции", "Код", "Пресеты", "Запуск", "Плагины"]);
  press('button[aria-label="Язык · Language"]');
  press('[role="option"]:last-child');
  expect(tabs()).toEqual(["Instructions", "Code", "Presets", "Run", "Plugins"]);
  expect(localStorage.getItem("reline-web:locale")).toBe("en");
});
