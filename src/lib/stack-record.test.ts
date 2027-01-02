import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { runKey, stopKey } from "~/lib/run-client";
import { openStack, readStack, stackKey } from "~/lib/stack-record";

const DAY = 24 * 60 * 60 * 1000;

const keep = (address: string, path: string, changedAt: number, days = 0) =>
  localStorage.setItem(
    stackKey(address),
    JSON.stringify({
      nodes: [path],
      changedAt,
      savedAt: changedAt,
      usedAt: Date.now() - days * DAY,
    }),
  );

beforeEach(() => {
  const entries = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => entries.get(key) ?? null,
    setItem: (key: string, value: string) => void entries.set(key, value),
    removeItem: (key: string) => void entries.delete(key),
    key: (at: number) => [...entries.keys()][at] ?? null,
    get length() {
      return entries.size;
    },
  });
});

afterEach(() => vi.unstubAllGlobals());

it("the stack of an earlier version is opened with its times", () => {
  localStorage.setItem("reline-web:config", '["/raws/ch05"]');
  localStorage.setItem("reline-web:changedAt", "20");
  localStorage.setItem("reline-web:savedAt", "10");
  expect(openStack("ws://a/run")).toMatchObject({
    nodes: ["/raws/ch05"],
    changedAt: 20,
    savedAt: 10,
  });
  expect(localStorage.getItem("reline-web:config")).toBe('["/raws/ch05"]');
});

it("a stack of a version that kept no times is opened too", () => {
  localStorage.setItem("reline-web:config", '["/raws/ch05"]');
  expect(openStack("ws://a/run")).toMatchObject({
    nodes: ["/raws/ch05"],
    changedAt: -1,
  });
});

it("a new address begins with the stack that was changed last", () => {
  localStorage.setItem("reline-web:config", '["/raws/ch05"]');
  localStorage.setItem("reline-web:changedAt", "20");
  keep("ws://a/run", "/raws/ch06", 30);
  keep("ws://b/run", "/raws/ch07", 10);
  expect(openStack("ws://new/run").nodes).toEqual(["/raws/ch06"]);
  expect(openStack("ws://b/run").nodes).toEqual(["/raws/ch07"]);
});

it("what was not used for 30 days is removed, the last one is still opened", () => {
  keep("ws://a/run", "/raws/ch05", 10, 31);
  keep("ws://b/run", "/raws/ch06", 20, 31);
  keep("ws://c/run", "/raws/ch04", 5, 29);
  for (const key of [runKey, stopKey]) {
    localStorage.setItem(key("ws://a/run"), "a1b2c3");
    localStorage.setItem(key("ws://c/run"), "d4e5f6");
  }
  expect(openStack("ws://new/run").nodes).toEqual(["/raws/ch06"]);
  expect(readStack("ws://a/run")).toBeUndefined();
  expect(readStack("ws://b/run")).toBeUndefined();
  expect(readStack("ws://c/run")?.nodes).toEqual(["/raws/ch04"]);
  for (const key of [runKey, stopKey]) {
    expect(localStorage.getItem(key("ws://a/run"))).toBeNull();
    expect(localStorage.getItem(key("ws://c/run"))).toBe("d4e5f6");
  }
});

it("a record that cannot be read is removed", () => {
  localStorage.setItem(stackKey("ws://a/run"), "{");
  keep("ws://b/run", "/raws/ch06", 20);
  expect(openStack("ws://a/run").nodes).toEqual(["/raws/ch06"]);
  expect(localStorage.getItem(stackKey("ws://a/run"))).toBeNull();
});

it("without a storage there is nothing to open", () => {
  vi.stubGlobal("localStorage", undefined);
  expect(openStack("ws://a/run")).toMatchObject({
    nodes: undefined,
    changedAt: -1,
  });
});
