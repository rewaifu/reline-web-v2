import { describe, expect, it } from "vitest";
import type { Failure } from "../../src/lib/failure";
import type { PureConfig, PureNode } from "../../src/types/node";
import { resultsOf, withResults, type Places } from "./src/results";

const node = (type: string, options: PureNode["options"]): PureNode => ({
  type,
  options,
});
const off = (item: PureNode): PureNode => ({
  ...item,
  meta: { disabled: true },
});
const reader = (path: string) => node("folder_reader", { path });
const writer = (path: string) => node("folder_writer", { path });
const emptied = (path: string) => node("cleandir", { path });
const step = (nodes: PureNode[], preprocess: PureNode[] = []): PureConfig => ({
  nodes,
  preprocess,
});

const moved = (index: number, result: unknown): Failure => ({
  code: "output_exists",
  params: { result },
  at: { index },
});
const failed = (...warnings: Failure[]) => ({ ok: false, warnings });
const done = (...warnings: Failure[]) => ({ ok: true, warnings });

const readAfter = (
  path: string,
  ...runs: [PureConfig, Parameters<typeof resultsOf>[1]][]
) => {
  let results: Places = new Map();
  for (const [config, outcome] of runs)
    results = new Map([...results, ...resultsOf(config, outcome)]);
  return withResults(step([reader(path)]), results).nodes[0].options.path;
};

describe("where a step reads the results of the steps before it", () => {
  const first = step([reader("raws"), writer("./stage/")]);
  const taken = done(moved(1, "/data/stage_1"));

  it.each([
    ["the folder itself", "stage", "/data/stage_1"],
    ["a folder inside", "stage/ch1", "/data/stage_1/ch1"],
    ["however it is written", ".//stage/", "/data/stage_1"],
    ["a folder that only starts alike", "stages", "stages"],
    ["the folder around", ".", "."],
  ])("%s", (_name, path, place) => {
    expect(readAfter(path, [first, taken])).toBe(place);
  });

  it("in the folder that was free", () => {
    expect(readAfter("stage", [first, done()])).toBe("stage");
    const small = [reader("raws"), node("resize", {}), writer("stage")];
    expect(readAfter("stage", [first, taken], [step(small), done()])).toBe(
      "stage",
    );
    // an editor older than the plugin
    expect(readAfter("stage", [first, { ok: true }])).toBe("stage");
  });

  it("in the last one that has written there", () => {
    const again = done(moved(1, "/data/stage_2"));
    expect(readAfter("stage", [first, taken], [first, again])).toBe(
      "/data/stage_2",
    );
    expect(readAfter("stage", [first, taken], [first, failed()])).toBe(
      "/data/stage_1",
    );
    for (const idle of [
      step([reader("raws"), off(writer("stage"))]),
      step([off(reader("raws")), writer("stage")]),
      step([
        reader("raws"),
        writer("out"),
        off(reader("raws")),
        writer("stage"),
      ]),
    ])
      expect(readAfter("stage", [first, taken], [idle, done()])).toBe(
        "/data/stage_1",
      );
  });

  it("in a folder inside another result", () => {
    const inside = step([reader("covers"), writer("stage/covers")]);
    expect(readAfter("stage/covers", [first, taken], [inside, done()])).toBe(
      "stage/covers",
    );
    const both = [...first.nodes, ...inside.nodes];
    expect(readAfter("stage/covers", [step(both), taken])).toBe(
      "/data/stage_1/covers",
    );
    // emptied, so it does not go along
    const clean = [off(emptied("stage")), emptied("stage/covers")];
    expect(readAfter("stage/covers", [step(both, clean), taken])).toBe(
      "stage/covers",
    );
  });

  it("whatever else the runner warns about", () => {
    const { params, at } = moved(1, "/data/elsewhere");
    for (const warning of [
      { code: "images_skipped", params, at },
      moved(0, "/data/elsewhere"),
      moved(1, undefined),
      { ...moved(1, "/data/elsewhere"), at: {} },
    ])
      expect(readAfter("stage", [first, done(warning)])).toBe("stage");
  });
});

describe("the config that is sent", () => {
  const results: Places = new Map([["stage", "/data/stage_1"]]);

  it("unpacks and takes the backgrounds where the results are", () => {
    const config = {
      preprocess: [node("unarchive", { path: "stage" }), emptied("stage")],
      nodes: [reader("stage"), node("resize", { width: 800 }), writer("out")],
      postprocess: [
        node("psd_postprocess", { path: "out", source_path: "stage" }),
      ],
    };
    expect(withResults(config, results)).toEqual({
      preprocess: [
        node("unarchive", { path: "/data/stage_1" }),
        emptied("stage"),
      ],
      nodes: [
        reader("/data/stage_1"),
        node("resize", { width: 800 }),
        writer("out"),
      ],
      postprocess: [
        node("psd_postprocess", { path: "out", source_path: "/data/stage_1" }),
      ],
    });
  });

  it("leaves to the runner what the config writes itself", () => {
    const own = [
      reader("raws"),
      writer("stage"),
      reader("stage"),
      writer("out"),
    ];
    const idle = [off(reader("raws")), writer("stage"), reader("stage")];
    const config = {
      ...step([...idle, off(writer("stage")), reader("stage"), ...own]),
      postprocess: [
        node("psd_postprocess", { path: "out", source_path: "stage" }),
      ],
    };
    const sent = withResults(config, results);
    expect(sent.nodes.map(({ options }) => options.path)).toEqual([
      "raws",
      "stage",
      "/data/stage_1",
      "stage",
      "/data/stage_1",
      "raws",
      "stage",
      "stage",
      "out",
    ]);
    expect(sent.postprocess?.[0].options.source_path).toBe("stage");
    expect(results.get("stage")).toBe("/data/stage_1");
  });
});
