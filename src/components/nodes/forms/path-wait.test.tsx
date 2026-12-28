import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fire, mount } from "@rezejs/testing-library";
import { signal } from "reze-js";

const ask = vi.hoisted(() => vi.fn<() => Promise<unknown>>());
vi.mock("~/lib/ls-client", () => ({ lsClient: { ls: ask } }));
vi.mock("~/lib/model-db", () => ({
  modelNames: ask,
  modelsLoaded: () => false,
  resolveModelName: async () => undefined,
}));

import { PathRow, type PathRowProps } from "~/components/nodes/forms/shared";
import { setLocale } from "~/lib/i18n";
import { WsRequestError } from "~/lib/ws";

const WAITING_MODELS = "Waiting for the model list from the runner…";
const WAITING_FOLDER = "Waiting for the folder contents from the runner…";
const REFUSAL = "No suggestions. No link to the runner";

const scrolledTo = vi.fn<(this: Element) => void>();
Element.prototype.scrollIntoView = scrolledTo;

let reply: PromiseWithResolvers<unknown>;
const refuse = () => reply.reject(new WsRequestError("closed", "ls"));

const folders = (...names: string[]) => ({ entries: names, dirs: names });

const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

const focusField = (source: PathRowProps["source"], initial = "") => {
  let value = signal(initial);
  const { el } = mount(() => (
    <PathRow
      label="Path"
      value={value}
      onInput={(next: string) => (value = next)}
      source={source}
    />
  ));
  const input = el.querySelector("input")!;
  input.focus();
  return {
    input,
    type: async (text: string) => {
      input.value = text;
      fire(input, "input");
      await after(0);
    },
    press: async (key: string) => {
      input.dispatchEvent(new KeyboardEvent("keydown", { key, bubbles: true }));
      await after(0);
    },
    line: () => el.querySelector('[role="status"]'),
    menu: () => el.querySelector('[role="listbox"]')?.textContent,
  };
};

beforeEach(() => {
  vi.useFakeTimers();
  setLocale("en");
  reply = Promise.withResolvers();
  ask.mockReset();
  ask.mockImplementation(() => reply.promise);
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

const FIELDS = [
  {
    source: "mdb",
    waiting: WAITING_MODELS,
    answer: [{ name: "2x_a", url: "https://models.test/2x_a.tar.xz" }],
    rows: "2x_a",
    empty: [],
  },
  {
    source: "dirs",
    waiting: WAITING_FOLDER,
    answer: folders("raws"),
    rows: "raws/",
    empty: folders(),
  },
] as const;

describe.each(FIELDS)(
  "the line about waiting, source $source",
  ({ source, waiting, answer, rows, empty }) => {
    it("appears after a second and gives way to the refusal", async () => {
      const { line } = focusField(source);
      await after(999);
      expect(line()).toBeNull();
      await after(1);
      const region = line();
      expect(region?.textContent).toBe(waiting);

      refuse();
      await after(0);
      expect(line()?.textContent).toBe(REFUSAL);
      // one live region for both: a screen reader hears the text change
      expect(line()).toBe(region);
    });

    it("goes when the answer comes", async () => {
      const { line, menu } = focusField(source);
      await after(1000);
      expect(line()?.textContent).toBe(waiting);
      reply.resolve(answer);
      await after(1000);
      expect(line()).toBeNull();
      expect(menu()).toBe(rows);
    });

    it("does not flash under a quick answer, even an empty one", async () => {
      const { line } = focusField(source);
      await after(999);
      reply.resolve(empty);
      await after(1000);
      expect(line()).toBeNull();
    });

    it("starts over with the next request", async () => {
      const { line, type } = focusField(source);
      await after(1000);
      expect(line()?.textContent).toBe(waiting);
      await type("r");
      await after(999);
      expect(line()).toBeNull();
      await after(1);
      expect(line()?.textContent).toBe(waiting);
    });

    it("does not replace the last refusal before its time", async () => {
      const { line, type } = focusField(source);
      await after(250);
      refuse();
      await after(1000);
      expect(line()?.textContent).toBe(REFUSAL);

      reply = Promise.withResolvers();
      await type("r");
      await after(999);
      expect(line()?.textContent).toBe(REFUSAL);
      await after(1);
      expect(line()?.textContent).toBe(waiting);
    });

    it("goes when the field is left", async () => {
      const { input, line } = focusField(source);
      await after(1000);
      expect(line()?.textContent).toBe(waiting);
      input.blur();
      await after(0);
      expect(line()).toBeNull();

      input.focus();
      await after(500);
      input.blur();
      await after(1000);
      expect(line()).toBeNull();
    });

    it("does not come after Escape", async () => {
      const { line, press } = focusField(source);
      await after(500);
      await press("Escape");
      await after(1000);
      expect(line()).toBeNull();
    });
  },
);

it("what opens under the field is scrolled into view", async () => {
  const seen = () => scrolledTo.mock.contexts.map((el) => el.textContent);
  const { press } = focusField("dirs");
  await after(1000);
  expect(seen()).toContain(WAITING_FOLDER);
  reply.resolve(folders("raws"));
  await after(0);
  expect(seen()).toContain("raws/");
  ask.mockResolvedValue(folders("ch1", "ch2"));
  scrolledTo.mockClear();
  await press("Enter");
  await after(250);
  expect(seen()).toContain("ch1/ch2/");
});

describe("the line about waiting and the rows of an earlier answer", () => {
  it("takes the place of rows from another folder", async () => {
    ask.mockResolvedValueOnce(folders("raws"));
    const { line, menu, type } = focusField("dirs");
    await after(250);
    expect(menu()).toBe("raws/");
    await type("raws/");
    await after(1000);
    expect(line()?.textContent).toBe(WAITING_FOLDER);
    expect(menu()).toBeUndefined();
  });

  it("leaves the rows that the arrow opens again", async () => {
    ask.mockResolvedValueOnce(folders("ch1", "ch2"));
    const { line, menu, press } = focusField("dirs", "raws/ch1");
    await after(250);
    await press("Escape");
    expect(menu()).toBeUndefined();
    await press("ArrowDown");
    await after(1000);
    expect(line()).toBeNull();
    expect(menu()).toBe("ch1/ch2/");
  });

  it("leaves the rows that still fit", async () => {
    ask.mockResolvedValueOnce(folders("raws", "raws_extra"));
    const { input, line, press, type } = focusField("dirs");
    await type("raws");
    await after(250);
    await type("raw");
    await after(1000);
    expect(line()).toBeNull();
    await press("Enter");
    expect(input.value).toBe("raws/");
  });

  it("does not come after a file is picked", async () => {
    ask.mockResolvedValueOnce({ entries: ["a.pth", "b.pth"], dirs: [] });
    const { input, line, press, type } = focusField("weights");
    await after(250);
    await type("a");
    await after(500);
    await press("Enter");
    expect(input.value).toBe("a.pth");
    await after(1000);
    expect(line()).toBeNull();
  });
});
