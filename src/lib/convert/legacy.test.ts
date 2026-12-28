import { describe, expect, it } from "vitest";
import { nodesToString, stringToNodes } from "~/lib/config";
import {
  convertToStack,
  isLegacyConfig,
  type LegacyMigration,
} from "~/lib/convert";
import { sanitizeNodes } from "~/lib/node-shape";
import { DType, NodeType, TilerType } from "~/types/enums";
import type { NodeOptions, PureNode } from "~/types/node";

const MODEL = "4x_DWTP_DS_ATDl2";
const URL = `https://bucket.yor.ovh/torch_models/${MODEL}.tar.xz`;
const RAW_DIR = "/content/drive/MyDrive/raws";

/** The pre-preprocess format: a bare array, `download`/`unarchive` inline in
 * the pipeline and models addressed by their mounted path. */
const LEGACY = JSON.stringify([
  { type: "unarchive", options: { path: RAW_DIR } },
  {
    type: "folder_reader",
    options: { path: RAW_DIR, recursive: false, mode: "rgb" },
  },
  { type: "download", options: { name: MODEL } },
  {
    type: "upscale",
    options: {
      model: `/content/models/${MODEL}.pth`,
      dtype: "F32",
      tiler: "exact",
      exact_tiler_size: 800,
      allow_cpu_upscale: false,
    },
  },
]);

/** Import against a stub model database holding exactly one entry. */
const importConfig = (text: string) => {
  const migrations: LegacyMigration[] = [];
  const nodes = stringToNodes(text, {
    urlOf: (name) => (name === MODEL ? URL : undefined),
    onLegacy: (m) => {
      migrations.push(m);
    },
  });
  return { nodes, migration: migrations[0] };
};

describe("legacy flat config import", () => {
  it("rewrites the mounted model path to the mdb name and finds its link", () => {
    const { nodes } = importConfig(LEGACY);
    expect(nodes.map((n) => n.type)).toEqual([
      NodeType.FOLDER_READER,
      NodeType.UPSCALE,
    ]);
    expect(nodes[1].options).toEqual({
      model: MODEL,
      is_own_model: false,
      model_url: URL,
      dtype: DType.F32,
      tiler: TilerType.EXACT,
      exact_tiler_size: 800,
      allow_cpu_upscale: false,
    });
  });

  it("turns the inline unarchive into the reader flag", () => {
    const { nodes } = importConfig(LEGACY);
    expect(nodes[0].options).toEqual({
      path: RAW_DIR,
      recursive: false,
      mode: "rgb",
      unarchive: true,
    });
  });

  it("reports exactly what was migrated", () => {
    const { migration } = importConfig(LEGACY);
    expect(migration).toEqual({
      downloads: [MODEL],
      unarchives: [RAW_DIR],
      models: [{ from: `/content/models/${MODEL}.pth`, to: MODEL }],
    });
  });

  it("names the folder even if the old config has an archive", () => {
    const { migration } = importConfig(
      LEGACY.replace(RAW_DIR, `${RAW_DIR}.zip`),
    );
    expect(migration.unarchives).toEqual([RAW_DIR]);
  });

  it("re-exports as the current format with preprocessors owning their parents", () => {
    const { nodes } = importConfig(LEGACY);
    const pure = JSON.parse(nodesToString(nodes)) as {
      nodes: { type: string }[];
      preprocess: { type: string; options: unknown; meta?: unknown }[];
    };
    expect(pure.nodes.map((n) => n.type)).toEqual(["folder_reader", "upscale"]);
    expect(pure.preprocess).toEqual([
      {
        type: "download",
        options: { name: MODEL, url: URL },
        meta: { parents: [nodes[1].uid] },
      },
      {
        type: "unarchive",
        options: { path: RAW_DIR },
        meta: { parents: [nodes[0].uid] },
      },
    ]);
  });

  it("keeps a download name that arrives as a mounted path", () => {
    const text = JSON.stringify([
      { type: "download", options: { name: `/content/models/${MODEL}.pth` } },
      {
        type: "upscale",
        options: {
          model: MODEL,
          dtype: "F32",
          tiler: "exact",
          exact_tiler_size: 800,
          allow_cpu_upscale: false,
        },
      },
    ]);
    const { nodes } = importConfig(text);
    expect(nodes[0].options).toMatchObject({
      model: MODEL,
      is_own_model: false,
      model_url: URL,
    });
  });
});

describe("what a config leaves out or calls by an old name", () => {
  const read = (type: string, options: NodeOptions) =>
    sanitizeNodes(convertToStack([{ type, options }]))[0].options;

  it.each<[string, NodeOptions, NodeOptions]>([
    ["folder_reader", { path: "/in" }, { mode: "dynamic", recursive: false }],
    ["folder_writer", { path: "/out" }, { format: "png" }],
    [
      "upscale",
      { model: "/models/x.pth", tiler: "no_tiling" },
      { dtype: "F32", exact_tiler_size: 256, allow_cpu_upscale: false },
    ],
    [
      "sharp",
      {},
      {
        low_input: 0,
        high_input: 255,
        diapason_white: -1,
        canny: false,
        canny_type: "normal",
      },
    ],
    ["resize", { width: 1000 }, { filter: "catmullrom", spread: false }],
    ["halftone", {}, { ssaa_scale: 0 }],
    ["level", {}, { high_input: 255 }],
  ])("%s gets what the runner would take", (type, options, expected) => {
    expect(read(type, options)).toMatchObject(expected);
  });

  it("two filters of resize were renamed", () => {
    const filter = (name: string) =>
      read("resize", { width: 1000, filter: name }).filter;
    expect(filter("cubic_catrom")).toBe("catmullrom");
    expect(filter("cubic_mitchell")).toBe("mitchell");
  });
});

describe("what counts as a legacy config", () => {
  const [, , download, upscale] = JSON.parse(LEGACY) as PureNode[];

  it("a bare list, or helpers still among the nodes", () => {
    expect(isLegacyConfig([upscale])).toBe(true);
    expect(isLegacyConfig({ nodes: [download, upscale], preprocess: [] })).toBe(
      true,
    );
  });

  it("not a current one, a mounted path and a download without a link included", () => {
    expect(isLegacyConfig({ nodes: [upscale], preprocess: [download] })).toBe(
      false,
    );
  });
});

describe("current format import", () => {
  it("keeps a mounted path as an own model, though the list knows the name", () => {
    const [, , , upscale] = JSON.parse(LEGACY) as PureNode[];
    const { nodes, migration } = importConfig(
      JSON.stringify({ nodes: [upscale] }),
    );
    expect(nodes[0].options).toMatchObject({
      model: `/content/models/${MODEL}.pth`,
      is_own_model: true,
    });
    expect(migration).toBeUndefined();
  });

  it("is not reported as legacy", () => {
    const { nodes } = importConfig(LEGACY);
    const again = importConfig(nodesToString(nodes));
    expect(again.migration).toBeUndefined();
    expect(again.nodes[0].options).toMatchObject({ unarchive: true });
    expect(again.nodes[1].options).toMatchObject({
      model: MODEL,
      is_own_model: false,
      model_url: URL,
    });
  });

  it("keeps an unknown mounted path as an own model", () => {
    const text = JSON.stringify([
      {
        type: "upscale",
        options: {
          model: "/content/models/local_only.pth",
          dtype: "F32",
          tiler: "exact",
          exact_tiler_size: 800,
          allow_cpu_upscale: false,
        },
      },
    ]);
    const { nodes, migration } = importConfig(text);
    expect(nodes[0].options).toMatchObject({
      model: "/content/models/local_only.pth",
      is_own_model: true,
    });
    // nothing was rewritten: no notice, and no download link was invented
    expect(migration).toBeUndefined();
  });
});
