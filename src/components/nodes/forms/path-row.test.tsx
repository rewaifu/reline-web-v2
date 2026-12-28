import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { signal } from "reze-js";

/** Reported: typing a folder name at the very start of a path field (no `/`
 * yet) showed no suggestions, while `./raws` or `raws/` did. The runner splits
 * the resolved path into directory and prefix; for a bare name the directory is
 * empty, and a build that does not fall back to "." lists nothing at all — a
 * silent empty answer, not an error. The field therefore asks for `./raws`,
 * which names the same folder on every build. */

interface LsSpy {
  (
    path: string,
    opts?: unknown,
  ): Promise<{ entries: string[]; dirs: string[] }>;
}

const ls = vi.fn<LsSpy>();

vi.mock("~/lib/ls-client", () => ({
  lsClient: { ls: (path: string, opts?: unknown) => ls(path, opts) },
}));

const models = vi.hoisted(() =>
  vi.fn<() => Promise<{ name: string; url: string }[]>>(),
);
const modelsLoaded = vi.hoisted(() => vi.fn<() => boolean>());
vi.mock("~/lib/model-db", () => ({
  modelNames: models,
  modelsLoaded,
  resolveModelName: async (typed: string) =>
    typed === ""
      ? undefined
      : (await models()).find((m) => m.name.startsWith(typed)),
}));

import { PathRow, type PathRowProps } from "~/components/nodes/forms/shared";
import { setLocale } from "~/lib/i18n";
import { WsRequestError } from "~/lib/ws";

Element.prototype.scrollIntoView = () => {};

const FOLDER = ["raws", "raws_extra", "other"];

const Harness = (props: {
  initial?: string;
  source?: PathRowProps["source"];
  onPick?: PathRowProps["onPick"];
}) => {
  let value = signal(props.initial ?? "");
  let source = signal<PathRowProps["source"]>(props.source ?? "dirs");
  return (
    <>
      <PathRow
        label="Path to folder"
        value={value}
        onInput={(next: string) => (value = next)}
        onPick={props.onPick}
        source={source}
      />
      <button
        type="button"
        onClick={() => (source = source === "mdb" ? "weights" : "mdb")}
      >
        Own model
      </button>
    </>
  );
};

const combobox = (el: HTMLElement) =>
  el.querySelector('[role="combobox"]') as HTMLInputElement;

const typeInto = (input: HTMLInputElement, text: string) => {
  input.value = text;
  fire(input, "input");
};

describe("path completion", () => {
  afterEach(cleanup);

  beforeEach(() => {
    ls.mockReset();
    ls.mockResolvedValue({
      entries: FOLDER.filter((name) => name.startsWith("raws")),
      dirs: FOLDER.filter((name) => name === "raws"),
    });
  });

  it("asks about a bare folder name", async () => {
    const view = mount(() => <Harness />);
    const input = combobox(view.el);
    typeInto(input, "raws");
    await vi.waitFor(() => expect(ls).toHaveBeenCalledWith("./raws", {}));
    // the field itself keeps what was typed — the `./` is a wire detail
    expect(input.value).toBe("raws");
  });

  it("leaves a value that already has a slash alone", async () => {
    const view = mount(() => <Harness />);
    typeInto(combobox(view.el), "/content/raw");
    await vi.waitFor(() => expect(ls).toHaveBeenCalledWith("/content/raw", {}));
  });

  it("opens the menu on a bare name and completes it with a slash", async () => {
    const view = mount(() => <Harness />);
    const input = combobox(view.el);
    typeInto(input, "raws");
    let list: Element | null = null;
    await vi.waitFor(() => {
      list = view.el.querySelector('[role="listbox"]');
      expect(list).not.toBeNull();
    });
    // `source="dirs"` keeps folders only — the file match must not appear
    expect((list as unknown as Element).textContent).toBe("raws/");
    fire(
      (list as unknown as Element).querySelector("button") as Element,
      "click",
    );
    await vi.waitFor(() => expect(input.value).toBe("raws/"));
  });

  it("asks with the folder in place once it is complete", async () => {
    const view = mount(() => <Harness />);
    typeInto(combobox(view.el), "raws/");
    await vi.waitFor(() => expect(ls).toHaveBeenCalledWith("raws/", {}));
  });

  it("lists the whole folder on focus, filters only once typing", async () => {
    const Seeded = () => {
      let value = signal("raws");
      return (
        <PathRow
          label="Path to folder"
          value={value}
          onInput={(next: string) => (value = next)}
          source="dirs"
        />
      );
    };
    const view = mount(() => <Seeded />);
    const input = combobox(view.el);
    fire(input, "focus");
    // the bare name is a prefix filter only while typing — entering the
    // field lists the whole current directory instead
    await vi.waitFor(() => expect(ls).toHaveBeenCalledWith("./", {}));
    await settle();
  });

  it("says why there is nothing to complete with, until the field is left", async () => {
    setLocale("en");
    const view = mount(() => <Harness />);
    const input = combobox(view.el);
    input.focus();
    typeInto(input, "raws");
    await vi.waitFor(() =>
      expect(view.el.querySelector('[role="listbox"]')).not.toBeNull(),
    );

    // the same field a moment later, with the runner gone
    ls.mockRejectedValue(new WsRequestError("closed", "ls"));
    typeInto(input, "raws/ch");
    const reason = () => view.el.querySelector('[role="status"]')?.textContent;
    await vi.waitFor(() =>
      expect(reason()).toBe("No suggestions. No link to the runner"),
    );
    // the rows of the folder before are gone with the menu: Tab completes nothing
    expect(view.el.querySelector('[role="listbox"]')).toBeNull();
    input.dispatchEvent(
      new KeyboardEvent("keydown", { key: "ArrowDown", bubbles: true }),
    );
    await settle();
    expect(view.el.querySelector('[role="listbox"]')).toBeNull();
    expect(input.value).toBe("raws/ch");

    input.blur();
    await settle();
    expect(reason()).toBeUndefined();
  });

  describe("the menu of suggestions", () => {
    const DISK: Record<string, string[]> = {
      "./": ["out/", "raws/", "raws_old/", "a.pth", "b.pth"],
      "raws/": ["ch1/"],
      "/my/": ["backup/", "output/", "output_old/"],
      "/my/output/": ["a/", "output/"],
      "/many/": [1, 2, 3, 4, 5, 6, 7, 8, 9].map((n) => `ch${n}/`),
    };

    const after = (ms: number) => vi.advanceTimersByTimeAsync(ms);

    const enter = (source: PathRowProps["source"] = "dirs", initial = "") => {
      const onPick = vi.fn();
      const { el } = mount(() => (
        <Harness source={source} initial={initial} onPick={onPick} />
      ));
      const input = combobox(el);
      input.focus();
      return {
        input,
        onPick,
        type: async (text: string) => {
          typeInto(input, text);
          await after(0);
        },
        /** Whether the key was left to the browser. */
        press: async (key: string) => {
          const passed = input.dispatchEvent(
            new KeyboardEvent("keydown", {
              key,
              bubbles: true,
              cancelable: true,
            }),
          );
          await after(0);
          return passed;
        },
        click: async (name: string) => {
          const row = [...el.querySelectorAll("button")].find(
            (button) => button.textContent === name,
          );
          fire(row!, "click");
          await after(0);
        },
        rows: () =>
          [...el.querySelectorAll('[role="listbox"] button')].map(
            (row) => row.textContent,
          ),
      };
    };

    beforeEach(() => {
      vi.useFakeTimers();
      modelsLoaded.mockReturnValue(false);
      models.mockResolvedValue(
        ["1x_a", "2x_b", "2x_c"].map((name) => ({
          name,
          url: `https://models.test/${name}.tar.xz`,
        })),
      );
      ls.mockImplementation(async (path) => {
        const cut = path.lastIndexOf("/") + 1;
        const found = (DISK[path.slice(0, cut)] ?? []).filter((name) =>
          name.startsWith(path.slice(cut)),
        );
        return {
          entries: found.map((name) => name.replace("/", "")),
          dirs: found
            .filter((name) => name.endsWith("/"))
            .map((name) => name.replace("/", "")),
        };
      });
    });

    afterEach(() => {
      vi.useRealTimers();
    });

    it.each(["Tab", "Enter"])("goes one folder deeper on %s", async (key) => {
      const { input, type, press } = enter();
      await type("r");
      await after(250);
      await press(key);
      expect(input.value).toBe("raws/");
      await after(250);
      await press(key);
      expect(input.value).toBe("raws/ch1/");
    });

    it("does not ask for a list once the field is left", async () => {
      const { input, type, rows } = enter();
      await type("raws");
      input.blur();
      await after(1000);
      expect(ls).not.toHaveBeenCalled();
      expect(rows()).toEqual([]);
    });

    it.each([
      { name: "the field is left", leave: "blur" },
      { name: "Escape", leave: "Escape" },
    ])("does not open on an answer after $name", async ({ leave }) => {
      const late = Promise.withResolvers<{
        entries: string[];
        dirs: string[];
      }>();
      ls.mockReturnValueOnce(late.promise);
      const { input, press, rows } = enter();
      await after(250);
      expect(ls).toHaveBeenCalledOnce();
      if (leave === "blur") input.blur();
      else await press(leave);
      late.resolve({ entries: ["raws"], dirs: ["raws"] });
      await after(0);
      expect(rows()).toEqual([]);
    });

    it("lists again on return, whatever the first answer brings", async () => {
      const first = Promise.withResolvers<{
        entries: string[];
        dirs: string[];
      }>();
      ls.mockReturnValueOnce(first.promise);
      const { input, rows } = enter();
      await after(250);
      input.blur();
      input.focus();
      await after(250);
      first.resolve({ entries: ["late"], dirs: ["late"] });
      await after(0);
      expect(rows()).toEqual(["out/", "raws/", "raws_old/"]);
    });

    it("does not open for a model after the field is left, and corrects the name", async () => {
      const { input, onPick, type, rows } = enter("mdb");
      await type("2x_");
      input.blur();
      await after(1000);
      expect(rows()).toEqual([]);
      expect(input.value).toBe("2x_b");
      const url = "https://models.test/2x_b.tar.xz";
      expect(onPick).toHaveBeenCalledWith("2x_b", { url });
    });

    it("does not correct a name that is no longer there, or an own model", async () => {
      const late = Promise.withResolvers<{ name: string; url: string }[]>();
      models.mockReturnValue(late.promise);
      const emptied = enter("mdb");
      await emptied.type("2x_");
      emptied.input.blur();
      emptied.input.focus();
      await emptied.type("");
      emptied.input.blur();
      const own = enter("mdb");
      await own.type("2x_");
      own.input.blur();
      await own.click("Own model");

      late.resolve([{ name: "2x_b", url: "" }]);
      await after(0);
      expect(emptied.input.value).toBe("");
      expect(own.input.value).toBe("2x_");
      expect(own.onPick).not.toHaveBeenCalled();
    });

    it("completes a folder once, however quick the second go", async () => {
      const { input, type, press, click } = enter();
      await type("raws");
      await after(250);
      await press("Enter");
      expect(await press("Tab")).toBe(false);
      expect(await press("ArrowDown")).toBe(false);
      expect(await press("Enter")).toBe(false);
      expect(input.value).toBe("raws/");

      await type("");
      await after(250);
      await click("raws/");
      await click("raws/");
      expect(input.value).toBe("raws/");
    });

    it("puts in nothing from the folder before while the next one is typed", async () => {
      const { input, type, press, rows } = enter();
      await after(250);
      for (const text of ["r", "ra", "raw", "raws", "raws/"]) await type(text);
      expect(rows()).toEqual(["raws/", "raws_old/"]);
      expect(input.hasAttribute("aria-activedescendant")).toBe(false);
      await press("Tab");
      expect(input.value).toBe("raws/");
    });

    it("keeps the rows that fit while a name is typed", async () => {
      const { input, type, press, rows } = enter();
      await after(250);
      ls.mockClear();
      await press("ArrowDown");
      await press("ArrowDown");
      await type("r");
      expect(rows()).toEqual(["raws/", "raws_old/"]);
      await type("raws_");
      expect(ls).not.toHaveBeenCalled();
      await press("Enter");
      expect(input.value).toBe("raws_old/");
    });

    it.each(["Tab", "Enter"])(
      "puts in the first folder on %s, whatever name is in the field",
      async (key) => {
        const { input, press } = enter("dirs", "/my/output");
        await after(250);
        await press(key);
        expect(input.value).toBe("/my/backup/");
      },
    );

    it("serves a row that still fits once a letter is erased", async () => {
      const { input, type, press, click } = enter("dirs", "/my/");
      for (const pick of [() => press("Tab"), () => click("output_old/")]) {
        await type("/my/output_old");
        await after(250);
        await type("/my/output_");
        await pick();
        expect(input.value).toBe("/my/output_old/");
      }
    });

    it("has the names from before for a letter typed and erased", async () => {
      const { input, type, press } = enter();
      await type("r");
      await after(250);
      await type("raws_");
      await type("raws");
      await press("Tab");
      expect(input.value).toBe("raws/");
    });

    it("finds a folder beyond the rows on screen", async () => {
      const { input, type, press, rows } = enter("dirs", "/many/");
      await after(250);
      await type("/many/ch");
      expect(rows()).toHaveLength(8);
      await type("/many/ch9");
      await press("Tab");
      expect(input.value).toBe("/many/ch9/");
    });

    it.each([
      [1, "/my/output/"],
      [2, "/my/output_old/"],
    ])(
      "keeps row %i, chosen with an arrow, while it fits",
      async (row, path) => {
        const { input, type, press } = enter("dirs", "/my/output");
        await after(250);
        for (let i = 0; i < row; i++) await press("ArrowDown");
        await type("/my/o");
        await press("Tab");
        expect(input.value).toBe(path);
      },
    );

    it("starts a folder just entered at its first row", async () => {
      const { input, press } = enter("dirs", "/my/");
      await after(250);
      await press("ArrowDown");
      await press("Enter");
      await after(250);
      await press("Enter");
      expect(input.value).toBe("/my/output/a/");
    });

    it("keeps the chosen row when the answer puts another one above it", async () => {
      ls.mockResolvedValueOnce({
        entries: ["output", "output_old"],
        dirs: ["output", "output_old"],
      });
      const { input, type, press } = enter("dirs", "/my/");
      await after(250);
      await press("ArrowDown");
      await type("/my/");
      await after(250);
      await press("Tab");
      expect(input.value).toBe("/my/output_old/");
    });

    it("leaves the rows when none fits: a click takes one, Tab nothing", async () => {
      const { input, type, press, click, rows } = enter("dirs", "/my/");
      await after(250);
      await type("/my/x");
      expect(rows()).toEqual(["backup/", "output/", "output_old/"]);
      expect(input.hasAttribute("aria-activedescendant")).toBe(false);
      expect(await press("Tab")).toBe(false);
      expect(input.value).toBe("/my/x");
      await click("output/");
      expect(input.value).toBe("/my/output/");

      await type("/my/x");
      await after(250);
      expect(rows()).toEqual([]);
      expect(await press("ArrowDown")).toBe(true);
      expect(await press("Tab")).toBe(true);
    });

    it.each([false, true])(
      "puts in the chosen model, the list in memory: %s",
      async (inMemory) => {
        modelsLoaded.mockReturnValue(inMemory);
        models.mockResolvedValue([
          { name: "4x_a", url: "link-a" },
          { name: "4x_b", url: "link-b" },
        ]);
        const { input, type, press, onPick } = enter("mdb");
        await type("x");
        await after(250);
        await press("ArrowDown");
        await press("Enter");
        expect(input.value).toBe("4x_b");
        expect(onPick).toHaveBeenLastCalledWith("4x_b", { url: "link-b" });
      },
    );

    it("puts in no database model for an own one", async () => {
      const { input, press, click, rows } = enter("mdb", "2x_b");
      await after(250);
      input.blur();
      await click("Own model");
      input.focus();
      await press("ArrowDown");
      await press("Enter");
      expect(input.value).toBe("2x_b");
      await after(250);
      expect(rows()).toContain("a.pth");
    });

    it("puts in a database model after an own one from a folder", async () => {
      const { input, type, press, click } = enter("weights", "raws/");
      await after(250);
      input.blur();
      await click("Own model");
      input.focus();
      await type("2x");
      await after(250);
      // `ch1` was a row of that folder
      await type("c");
      await press("Enter");
      expect(input.value).toBe("c");
      await type("2x");
      await after(250);
      await press("Enter");
      expect(input.value).toBe("2x_b");
    });

    it("opens again on the arrow after Escape", async () => {
      const { type, press, rows } = enter();
      await after(250);
      await type("r");
      await press("Escape");
      await after(1000);
      expect(rows()).toEqual([]);
      await press("ArrowDown");
      expect(rows()).toEqual(["raws/", "raws_old/"]);
    });

    it("gives all the rows back after Escape: the text filters only while typing", async () => {
      const { press, rows } = enter("dirs", "/my/output");
      await after(250);
      await press("Escape");
      await press("ArrowDown");
      expect(rows()).toEqual(["backup/", "output/", "output_old/"]);
    });

    it("has no rows to give after a refusal", async () => {
      const { type, press, rows } = enter();
      await after(250);
      ls.mockRejectedValueOnce(new WsRequestError("closed", "ls"));
      await type("r");
      await after(250);
      await type("ra");
      await press("ArrowDown");
      expect(rows()).toEqual([]);
    });

    it("asks on the arrow when Escape came before any row, and only once", async () => {
      const { press, rows } = enter();
      await press("Escape");
      await after(1000);
      expect(ls).not.toHaveBeenCalled();
      await press("ArrowDown");
      await after(200);
      await press("ArrowDown");
      await after(50);
      expect(ls).toHaveBeenCalledOnce();
      expect(rows()).toEqual(["out/", "raws/", "raws_old/"]);
    });

    it("stays closed after a file is picked", async () => {
      const { input, type, press, rows } = enter("weights");
      await after(250);
      await type("a");
      await press("Enter");
      expect(input.value).toBe("a.pth");
      await after(1000);
      expect(rows()).toEqual([]);
    });
  });
});
