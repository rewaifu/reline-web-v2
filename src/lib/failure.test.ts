import { readFileSync } from "node:fs";
import { beforeEach, describe, expect, it } from "vitest";
import {
  describePlace,
  failureFacts,
  failureHint,
  failureLine,
  failureTitle,
  readFailure,
  readWarnings,
  type Failure,
} from "~/lib/failure";
import { render, setLocale } from "~/lib/i18n";
import { en, ru } from "~/lib/i18n/messages";
import "~/lib/nodes";
import type { PureConfig } from "~/types/node";

const read = (value: unknown, said?: string): Failure => {
  const failure = readFailure(value, said);
  if (failure === undefined) throw new Error("not a failure");
  return failure;
};
const line = (value: unknown, said?: string) =>
  render(failureLine(read(value, said)));
const facts = (code: string, params: object) =>
  failureFacts(read({ code, params }));

/** Every text of a dictionary. */
const texts = (value: unknown): string[] =>
  typeof value === "object" && value !== null
    ? Object.values(value).flatMap(texts)
    : [String(value)];

beforeEach(() => setLocale("en"));

describe("the codes", () => {
  /** Keys that split one code in two, by a value that comes with it. */
  const VARIANTS = [
    "out_of_memory_cpu",
    "path_not_found_midway",
    "path_not_set_source",
  ];

  it("each one in WS_API.md has a title and an advice, and none is left over", () => {
    // the chapter that lists the codes, with its groups (####) and without the rest
    const chapter = readFileSync("WS_API.md", "utf8")
      .split(/\n(?=#{2,3} )/)
      .find((part) => part.includes("\n| `node_failed`"));
    if (chapter === undefined) throw new Error("no chapter with the codes");
    // the table before the first group is of the fields
    const tables = chapter.slice(chapter.indexOf("\n#### "));
    const codes = [...tables.matchAll(/^\| `(\w+)`/gmu)].map(
      ([, code]) => code,
    );
    expect(codes.length).toBeGreaterThan(40);
    expect([...codes, ...VARIANTS].sort()).toEqual(
      Object.keys(ru.failure.code).sort(),
    );
    for (const { failure } of [ru, en])
      for (const [code, { title, hint }] of Object.entries(failure.code)) {
        expect(title, code).toBeTruthy();
        expect(hint, code).toBeTruthy();
      }
  });
});

describe("the advice", () => {
  it.each([
    ["ru", ru, /«([^»]+)»/gu],
    ["en", en, /“([^”]+)”/gu],
  ] as const)(
    "names controls as they are called on screen: %s",
    (_, dict, quoted) => {
      // a button's label starts with its glyph
      const labels = new Set(
        texts(dict).map((text) => text.replace(/^[▶⟳■] /u, "")),
      );
      const named = [
        ...texts(dict.failure.code),
        dict.run.reconnectFailedHint,
        dict.run.noStopAckHint,
        dict.run.stopNotSentHint,
        dict.run.stopLostHint,
        dict.run.stopHeardHint,
      ].flatMap((text) => [...text.matchAll(quoted)].map(([, name]) => name));
      expect(named.length).toBeGreaterThan(10);
      expect(named.filter((name) => !labels.has(name))).toEqual([]);
    },
  );
});

describe("readFailure", () => {
  it("needs a code and nothing else", () => {
    expect(read({ code: "disk_full" })).toMatchObject({
      code: "disk_full",
      params: {},
      at: {},
    });
    for (const value of [undefined, null, "disk_full", {}, { code: "" }])
      expect(readFailure(value)).toBeUndefined();
  });

  it("drops a malformed part and keeps the rest", () => {
    const failure = read(
      {
        code: "node_failed",
        params: ["not", "an", "object"],
        at: { section: "elsewhere", index: -1, node: "upscale", done: "two" },
        detail: 7,
        env: { version: 1 },
        later: "a field of a newer runner",
      },
      "upscale failed",
    );
    expect(failure.said).toBe("upscale failed");
    expect(failure.at.node).toBe("upscale");
    expect(failure.at.section).toBeUndefined();
    expect(failure.at.index).toBeUndefined();
    expect(failure.at.done).toBeUndefined();
    expect(failure.detail).toBeUndefined();
    expect(failure.env).toBeUndefined();
    expect(failureFacts(failure)).toEqual([]);
  });

  it("reads the warnings it can and skips the others", () => {
    const warnings = readWarnings([
      { code: "images_skipped" },
      "psd_none",
      { params: {} },
      { code: "psd_none" },
    ]);
    expect(warnings.map(({ code }) => code)).toEqual([
      "images_skipped",
      "psd_none",
    ]);
    expect(readWarnings(undefined)).toEqual([]);
    expect(readWarnings({ code: "psd_none" })).toEqual([]);
  });
});

describe("failureLine", () => {
  it("names the thing the failure is about", () => {
    expect(line({ code: "path_not_found", params: { path: "/raws" } })).toBe(
      "Folder or file not found: /raws",
    );
    expect(line({ code: "model_not_found", params: { model: "4x_a" } })).toBe(
      "Model not found: 4x_a",
    );
    expect(line({ code: "unknown_node", params: { type: "blur" } })).toBe(
      "The runner does not know this node: blur",
    );
    expect(line({ code: "disk_full" })).toBe("The runner's disk is full");
  });

  it("names both folders when the result goes to another one", () => {
    const params = { path: "/data/my out/", result: "C:\\data\\my out_1" };
    expect(line({ code: "output_exists", params })).toBe(
      "The folder my out already exists, the result will be written to my out_1",
    );
    expect(line({ code: "output_exists" })).toBe(
      "The folder … already exists, the result will be written to …",
    );
    expect(facts("output_exists", params)).toEqual([
      "New folder: C:\\data\\my out_1",
    ]);
  });

  it.each([
    [
      "archives_same_name",
      "Archives with the same name will be unpacked into separate folders",
    ],
    ["archive_folder_exists", "The folders for the archives already exist"],
  ])("names the folders of the archives: %s", (code, title) => {
    const params = { path: "/raws", count: 2, names: ["ch1_rar", "ch1_zip"] };
    expect(line({ code, params })).toBe(`${title}: ch1_rar, ch1_zip`);
    expect(line({ code, params: { ...params, count: 8 } })).toBe(
      `${title}: ch1_rar, ch1_zip…`,
    );
    expect(facts(code, params)).toEqual(["Path: /raws"]);
  });

  it("does not take the file of a node's own error for its subject", () => {
    const params = { path: "/raws/1.png", reason: "ValueError" };
    expect(line({ code: "node_failed", params })).toBe(
      "The node could not process an image",
    );
    expect(facts("node_failed", params)).toEqual([
      "Cause: ValueError",
      "Path: /raws/1.png",
    ]);
  });

  it("names the skipped images, the first three of many", () => {
    const names = ["ch1/1.png", "ch1/2.heic", "ch1/3.png", "ch1/4.png"];
    const skipped = (sent: string[], count: number) =>
      read({
        code: "images_skipped",
        params: { path: "/raws", count, names: sent },
      });
    const lineOf = (failure: Failure) => render(failureLine(failure));
    expect(lineOf(skipped(names.slice(0, 3), 3))).toBe(
      "Skipped images: ch1/1.png, ch1/2.heic, ch1/3.png",
    );
    const many = skipped(names, 40);
    expect(lineOf(many)).toBe(
      "Skipped images: ch1/1.png, ch1/2.heic, ch1/3.png and 37 more",
    );
    setLocale("ru");
    expect(lineOf(many)).toBe(
      "Пропущены изображения: ch1/1.png, ch1/2.heic, ch1/3.png и ещё 37",
    );
    expect(render(failureTitle(many))).toBe("Пропущены изображения");
  });

  it("names the files that are not images the same way", () => {
    const names = ["ch1.zip", "credits.txt", "notes.txt", "todo.txt"];
    const failure = read({
      code: "files_skipped",
      params: { path: "/raws", count: 4, names },
    });
    expect(render(failureLine(failure))).toBe(
      "These files are not images and will be skipped: ch1.zip, credits.txt, notes.txt and 1 more",
    );
    expect(render(failureTitle(failure))).toBe(
      "These files are not images and will be skipped",
    );
  });

  it("names the files that the cleaning deleted the same way", () => {
    const names = ["ch/raws.zip", "notes.txt", "run.py", "todo.txt"];
    const failure = read({
      code: "files_deleted",
      params: { path: "/out", count: 4, names },
    });
    expect(render(failureLine(failure))).toBe(
      "Cleaning the folder deleted more than images: ch/raws.zip, notes.txt, run.py and 1 more",
    );
    expect(render(failureTitle(failure))).toBe(
      "Cleaning the folder deleted more than images",
    );
    expect(failureFacts(failure)).toEqual([
      "Path: /out",
      "Files: ch/raws.zip, notes.txt, run.py, todo.txt",
    ]);
  });

  it("names the pages that are left without a PSD the same way", () => {
    const names = ["ch2/1", "ch2/2", "ch2/3", "ch2/4", "ch2/5", "ch2/6"];
    const failure = read({
      code: "psd_skipped",
      params: { path: "/out", count: 6, total: 9, names },
    });
    expect(render(failureLine(failure))).toBe(
      "Some PSD files were not assembled: ch2/1, ch2/2, ch2/3 and 3 more",
    );
    expect(render(failureTitle(failure))).toBe(
      "Some PSD files were not assembled",
    );
    expect(failureFacts(failure)).toEqual([
      "Path: /out",
      "Files: ch2/1, ch2/2, ch2/3, ch2/4, ch2/5, ch2/6",
    ]);
  });

  it("names the pages that share a name the same way", () => {
    const names = ["1.jpg", "1.png", "ch1/2.jpg", "ch1/2.psd"];
    const failure = read({
      code: "pages_same_name",
      params: { path: "/raws", count: 4, names },
    });
    expect(render(failureLine(failure))).toBe(
      "Pages with the same name will be saved with a double extension: 1.jpg, 1.png, ch1/2.jpg and 1 more",
    );
    expect(render(failureTitle(failure))).toBe(
      "Pages with the same name will be saved with a double extension",
    );
    expect(failureFacts(failure)).toEqual([
      "Path: /raws",
      "Files: 1.jpg, 1.png, ch1/2.jpg, ch1/2.psd",
    ]);
  });

  it("speaks of the memory and the path that are really meant", () => {
    const memory = (device: string) =>
      read({ code: "out_of_memory", params: { device } });
    expect(render(failureLine(memory("cuda")))).toBe("Out of video memory");
    expect(render(failureLine(memory("cpu")))).toBe(
      "The runner ran out of memory",
    );
    expect(failureHint(memory("cpu"))).toBe(
      "failure.code.out_of_memory_cpu.hint",
    );
    expect(
      line({ code: "path_not_set", params: { option: "source_path" } }),
    ).toBe("No source folder for the PSD");
  });

  it("tells a folder that went away from a wrong path", () => {
    const missing = (at: object) =>
      read({ code: "path_not_found", params: { path: "/out" }, at });
    const wrong = missing({ section: "nodes", index: 1 });
    expect(render(failureLine(wrong))).toBe("Folder or file not found: /out");
    const gone = missing({ section: "nodes", index: 1, done: 0, total: 9 });
    expect(render(failureLine(gone))).toBe(
      "The folder disappeared during the run: /out",
    );
    expect(failureHint(gone)).toBe("failure.code.path_not_found_midway.hint");
  });

  it("falls back to the runner's words for a code of a newer runner", () => {
    const failure = read(
      { code: "tpu_on_fire", params: { path: "/x" } },
      "ouch",
    );
    expect(render(failureLine(failure))).toBe("ouch");
    expect(failureHint(failure)).toBe("failure.unknownHint");
    expect(failureFacts(failure)).toEqual([]);
    expect(line({ code: "tpu_on_fire" })).toBe("tpu_on_fire");
    // a name every object has is not a code this build knows
    expect(line({ code: "constructor" }, "odd")).toBe("odd");
  });

  it("follows the language", () => {
    const text = failureLine(
      read({ code: "no_images", params: { path: "/a" } }),
    );
    expect(render(text)).toBe("The folder has no images: /a");
    setLocale("ru");
    expect(render(text)).toBe(`${ru.failure.code.no_images.title}: /a`);
  });
});

describe("failureFacts", () => {
  it("lists what the runner knew", () => {
    expect(
      facts("download_refused", {
        model: "4x_a",
        url: "https://files.example/4x_a.pth",
        status: 403,
      }),
    ).toEqual([
      "Link: https://files.example/4x_a.pth",
      "The server answered: 403",
    ]);
    expect(
      facts("download_incomplete", {
        url: "https://files.example/a",
        received: 1024 * 1024,
        total: 3 * 1024 * 1024,
      }),
    ).toEqual(["Link: https://files.example/a", "Received 1.0 MB of 3.0 MB"]);
  });

  it("names every skipped image the runner has sent", () => {
    const names = ["1.png", "2.png", "3.png", "4.png", "5.png", "6.png"];
    const params = { path: "/raws", names };
    expect(facts("images_skipped", { ...params, count: 6 })).toEqual([
      "Path: /raws",
      "Files: 1.png, 2.png, 3.png, 4.png, 5.png, 6.png",
    ]);
    expect(facts("images_skipped", { ...params, count: 1500 })).toEqual([
      "Path: /raws",
      "Files: 1.png, 2.png, 3.png, 4.png, 5.png, 6.png and 1494 more",
    ]);
    expect(facts("images_skipped", { path: "/raws", count: 7 })).toEqual([
      "Path: /raws",
      "Files: 7",
    ]);
    const broken = { names: ["1.png", 7], count: { valueOf: 1, toString: 1 } };
    expect(facts("images_skipped", broken)).toEqual(["Files: 1.png"]);
  });

  it("counts files, and names them when the names are few", () => {
    const names = ["a.png", "b.png"];
    expect(facts("images_unreadable", { count: 2, names })).toEqual([
      "Files: a.png, b.png",
    ]);
    expect(facts("images_unreadable", { count: 9, names })).toEqual([
      "Files: 9",
      "For example: a.png, b.png",
    ]);
  });

  it("tells the runner's own reasons in the language on screen", () => {
    setLocale("ru");
    const code = "download_unreachable";
    expect(facts(code, { url: "not a link", reason: "not a link" })).toEqual([
      "Ссылка: not a link",
      "Причина: это не ссылка",
    ]);
    expect(facts(code, { reason: "timed out" })).toEqual([
      "Причина: timed out",
    ]);
  });

  it("leaves out what is empty or zero", () => {
    expect(facts("no_images", { path: "/raws", files: 0 })).toEqual([]);
    expect(facts("no_images", { path: "/raws", files: 3 })).toEqual([
      "Files of other formats: 3",
    ]);
    expect(facts("model_invalid", { path: "/m.pth", reason: "" })).toEqual([]);
  });
});

describe("describePlace", () => {
  const CONFIG: PureConfig = {
    nodes: [
      { type: "folder_reader", options: {} },
      { type: "upscale", options: {}, meta: { name: "First pass" } },
    ],
    preprocess: [],
  };

  it("names a node the way the stack shows it", () => {
    const at = { section: "nodes", index: 0, node: "folder_reader" } as const;
    expect(describePlace(at)).toBe("Folder Reader (node 1)");
    expect(describePlace({ ...at, index: 1, node: "upscale" }, CONFIG)).toBe(
      "First pass (node 2)",
    );
  });

  it("names a helper by what it does, not by its place in a hidden list", () => {
    expect(
      describePlace({ section: "preprocess", index: 3, node: "download" }),
    ).toBe("Model download");
    expect(
      describePlace({
        section: "postprocess",
        index: 0,
        node: "psd_postprocess",
      }),
    ).toBe("PSD assembly");
  });

  it("adds the image and how far the run got", () => {
    expect(
      describePlace({
        section: "nodes",
        index: 1,
        node: "upscale",
        image: "ch01/003",
        done: 0,
        total: 40,
      }),
    ).toBe("Upscale (node 2) · image ch01/003 · 0 of 40 done");
  });

  it("keeps the type of a node this build does not know", () => {
    expect(describePlace({ section: "nodes", index: 4, node: "blur" })).toBe(
      "blur (node 5)",
    );
    expect(describePlace({})).toBeUndefined();
  });
});
