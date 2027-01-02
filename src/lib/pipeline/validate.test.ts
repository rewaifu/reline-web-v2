import { afterEach, describe, expect, it, vi } from "vitest";
import { analyze, stringToNodes } from "~/lib/config";
import { raw, render, setLocale } from "~/lib/i18n";
import { createDefaultNodes, createNode, nodeRegistry } from "~/lib/nodes";
import { CONFIG_PRESETS } from "~/lib/presets";
import { pipeline, validateNodes } from "~/lib/pipeline";
import type { StackNode } from "~/types/node";

vi.mock("~/lib/model-db", () => ({ isUnlisted: () => true }));

const undo: (() => void)[] = [];
afterEach(() => {
  while (undo.length > 0) undo.pop()?.();
});
const codes = (nodes: readonly StackNode[]) =>
  validateNodes(nodes).map((d) => d.code);

describe("built-in rules", () => {
  it("the starter stack and every stock preset are clean", () => {
    // a rule that flags the app's own defaults would block every first run
    expect(analyze(createDefaultNodes()).diagnostics).toEqual([]);
    for (const preset of CONFIG_PRESETS)
      expect(analyze(preset.nodes).diagnostics, preset.id).toEqual([]);
  });

  it("every built-in default passes its own schema", () => {
    for (const def of nodeRegistry.list())
      expect(
        validateNodes([createNode(def.type)!]).filter(
          (d) => d.code === "node.schema",
        ),
        def.type,
      ).toEqual([]);
  });

  it("an empty stack and an all-disabled stack are errors", () => {
    expect(codes([])).toEqual(["pipeline.empty"]);
    const off = createDefaultNodes().map((n) => ({ ...n, enabled: false }));
    expect(codes(off)).toEqual(["pipeline.noneEnabled"]);
  });

  it("a missing reader or writer is only a warning", () => {
    const level = createNode("level")!;
    const found = validateNodes([level]);
    expect(found.map((d) => [d.code, d.severity])).toEqual([
      ["pipeline.noReader", "warn"],
      ["pipeline.noWriter", "warn"],
    ]);
  });

  it("a bad option names the node and the field", () => {
    const node = createNode("upscale")!;
    node.options.exact_tiler_size = "abc";
    const found = validateNodes([node]).filter((d) => d.code === "node.schema");
    expect(found).toHaveLength(1);
    expect(found[0]).toMatchObject({
      uid: node.uid,
      path: "exact_tiler_size",
      severity: "error",
    });
  });

  it.each([
    ["folder_reader", { path: "" }, "path", "Fill in “Path to folder”"],
    ["folder_writer", { path: "  " }, "path", "Fill in “Path to folder”"],
    [
      "folder_writer",
      { postprocess: { psd: { enabled: true, source_path: "" } } },
      "postprocess.psd.source_path",
      "Fill in “Source folder”",
    ],
    ["upscale", { model: "" }, "model", "Fill in “Model path”"],
    [
      "folder_reader",
      { path: " ~/raws" },
      "path",
      "“Path to folder”: the path contains an invalid character “~”",
    ],
    [
      "folder_writer",
      { path: "~" },
      "path",
      "“Path to folder”: the path contains an invalid character “~”",
    ],
    [
      "folder_writer",
      { path: "'/content/out'" },
      "path",
      "“Path to folder”: the path contains an invalid character “'”",
    ],
    [
      "folder_writer",
      {
        postprocess: { psd: { enabled: true, source_path: '"/content/raws"' } },
      },
      "postprocess.psd.source_path",
      '“Source folder”: the path contains an invalid character “"”',
    ],
    [
      "upscale",
      { model: "~/4x.pth", is_own_model: true },
      "model",
      "“Model path”: the path contains an invalid character “~”",
    ],
    [
      "upscale",
      { exact_tiler_size: 64 },
      "exact_tiler_size",
      "“Tiler size” has to be greater than 64",
    ],
    [
      "upscale",
      { target_scale: 1 },
      "target_scale",
      "“Target scale” has to be greater than 1",
    ],
    ["resize", { width: 0 }, "width", "“Width (px)” has to be greater than 0"],
    [
      "resize",
      { width: 100.5 },
      "width",
      "“Width (px)” has to be a whole number",
    ],
    [
      "resize",
      { resize_type: "height", width: undefined },
      "height",
      "Fill in “Height (px)”",
    ],
  ])(
    "what cannot work is said before the run: %s %o",
    (type, options, path, text) => {
      setLocale("en");
      const node = createNode(type)!;
      Object.assign(node.options, options);
      const found = validateNodes([node]).filter((d) => d.uid === node.uid);
      expect(found).toMatchObject([{ severity: "error", path }]);
      expect(render(found[0].message)).toBe(text);
      // a node that is off is not run, so it stops nothing
      expect(
        validateNodes([{ ...node, enabled: false }]).filter(
          (d) => d.uid === node.uid,
        ),
      ).toEqual([]);
    },
  );

  it.each([
    "/content/drive/MyDrive/ch 1 ",
    '/content/drive/MyDrive/Re:Zero/"What?"',
    "~draft/ch~1",
    "'90s",
  ])("a path the runner takes is no error: %s", (path) => {
    const reader = createNode("folder_reader")!;
    reader.options.path = path;
    expect(
      validateNodes([reader]).filter((d) => d.severity === "error"),
    ).toEqual([]);
  });

  describe("the folder that is written to", () => {
    const chain = (...paths: string[]) =>
      paths.map((path, i) => {
        const node = createNode(i % 2 ? "folder_writer" : "folder_reader")!;
        node.options.path = path;
        return node;
      });
    const errors = (nodes: readonly StackNode[]) =>
      analyze(nodes)
        .diagnostics.filter((d) => d.severity === "error")
        .map(({ uid, message, fix }) => [
          nodes.findIndex((node) => node.uid === uid),
          render(message),
          fix?.options.path,
        ]);
    const same = "Reading and writing use the same folder";

    it.each([
      [["/content/raws", "/content/raws"], 1, "/content/raws/output"],
      [["/content/raws ", "/content//raws/"], 1, "/content/raws/output"],
      [["./raws", "raws/."], 1, "raws/output"],
      [[".", "./"], 1, "output"],
      [["raws", "out", "out", "raws"], 3, "raws/output"],
      [["out", "copy", "raws", "out"], 3, "out/output"],
      [["raws", ".", "manga/x", "manga/x"], 3, "manga/x/output"],
    ])("%j reads and writes one folder", (paths, at, output) => {
      const nodes = chain(...paths);
      expect(errors(nodes)).toEqual([[at, same, output]]);
      nodes[at].options.path = output;
      expect(errors(nodes)).toEqual([]);
    });

    it.each([
      [["/content/raws", "/content/raws/output"]],
      [["/content/raws/ch 1", "/content/raws"]],
      [["raws", "/raws"]],
      [["raws", "Raws"]],
      [["raws", "out", "out", "out"]],
      [["raws", "out", "more", "out"]],
    ])("%j does not", (paths) => {
      expect(errors(chain(...paths))).toEqual([]);
    });

    it("a chain that is switched off neither fills a folder nor reads it", () => {
      const off = (nodes: StackNode[]) =>
        nodes.map((node, i) => ({ ...node, enabled: i > 1 }));
      expect(errors(off(chain("raws", "out", "out", "out")))).toEqual([
        [3, same, "out/output"],
      ]);
      expect(errors(off(chain("out", "copy", "raws", "out")))).toEqual([]);
    });

    it("offers no other folder when a second pass reads this one", () => {
      expect(errors(chain("raws", "raws", "raws", "last"))).toEqual([
        [1, same, undefined],
      ]);
    });

    it("a plugin may ask about the writer alone", () => {
      const [, writer] = chain("raws", "raws");
      expect(nodeRegistry.get("folder_writer")!.validate!(writer)).toEqual([]);
    });

    it("two empty fields are not one folder", () => {
      const required = "Fill in “Path to folder”";
      expect(errors(chain("", " "))).toEqual([
        [0, required, undefined],
        [1, required, undefined],
      ]);
    });
  });

  it("a model that is not in the list is a warning, unless it is an own one or has a link", () => {
    setLocale("en");
    const [picked, own, linked] = [
      { model_url: undefined },
      { model_url: undefined, is_own_model: true },
      { model_url: "https://own.link/4x_c.pth" },
    ].map((change) => {
      const node = createNode("upscale")!;
      Object.assign(node.options, { model: "4x_c", ...change });
      return node;
    });
    const found = validateNodes([picked, own, linked]).filter((d) => d.path);
    expect(found).toMatchObject([{ uid: picked.uid, severity: "warn" }]);
    expect(render(found[0].message)).toBe(
      "The model “4x_c” is not in the list",
    );
  });

  it.each([
    [{ model: "weights/4x_c.pth" }, "node.ownModelOff"],
    [{ model: "D:\\4x_c.pth" }, "node.ownModelOff"],
    [{ model: "weights/4x_c", model_url: "https://4x_c" }, "node.ownModelOff"],
    [{ model: "4x_c.pth" }, "node.modelNotListed"],
    [{ model: "https://own.link/4x_c.pth" }, "node.modelNotListed"],
  ])("with the own model off %j is a warning: %s", (options, code) => {
    const node = createNode("upscale")!;
    Object.assign(node.options, { model_url: undefined }, options);
    expect(validateNodes([node]).filter((d) => d.path)).toMatchObject([
      { code, severity: "warn" },
    ]);
  });

  it("an option that is not in use is not checked", () => {
    const upscale = createNode("upscale")!;
    Object.assign(upscale.options, { tiler: "no_tiling", exact_tiler_size: 0 });
    const writer = createNode("folder_writer")!;
    writer.options.postprocess = { psd: { enabled: false, source_path: "" } };
    expect(
      validateNodes([upscale, writer]).filter((d) => d.severity === "error"),
    ).toEqual([]);
  });

  const negative = (type: string, options: object) => {
    setLocale("en");
    const node = createNode(type)!;
    Object.assign(node.options, options);
    return validateNodes([node])
      .filter((d) => d.code === "node.negative")
      .map((d) => `${d.severity}: ${render(d.message)}`);
  };

  it.each([
    ["level", { low_input: 200, high_input: 100 }, "input"],
    ["sharp", { low_input: 200, high_input: 100 }, "input"],
    ["level", { low_output: 200, high_output: 100 }, "output"],
  ])("a negative is a warning: %s %o", (type, options, side) => {
    expect(negative(type, options)).toEqual([
      `warn: Low ${side} is above high ${side}: the page will be a negative`,
    ]);
  });

  it.each([
    { low_input: 200, high_input: 100, low_output: 200, high_output: 100 },
    { low_input: 200, high_input: 100, low_output: 90, high_output: 90 },
    { low_input: 100, high_input: 100 },
    { low_output: 90, high_output: 90 },
  ])("no warning when the page is not a negative: %o", (options) => {
    expect(negative("level", options)).toEqual([]);
  });

  it("an orphan is a warning, not an error", () => {
    const orphan: StackNode = {
      uid: "o",
      type: "acme.gone",
      options: {},
      collapsed: true,
    };
    const found = validateNodes([orphan]).find((d) => d.code === "node.orphan");
    expect(found).toMatchObject({ severity: "warn", uid: "o" });
  });
});

describe("definition and hook rules", () => {
  it("a definition's validate runs with the uid filled in, and a throw becomes a finding", () => {
    undo.push(
      nodeRegistry.define({
        type: "test.v",
        label: raw("V"),
        defaults: () => ({ n: 1 }),
        validate: (node) =>
          node.options.n === 1
            ? [{ code: "test.one", severity: "warn", message: raw("one") }]
            : [],
      }),
    );
    const node = createNode("test.v")!;
    expect(validateNodes([node]).find((d) => d.code === "test.one")?.uid).toBe(
      node.uid,
    );
    undo.push(
      nodeRegistry.define({
        type: "test.v",
        label: raw("V"),
        defaults: () => ({}),
        validate: () => {
          throw new Error("kaput");
        },
      }),
    );
    expect(codes([createNode("test.v")!])).toContain("node.validateFailed");
  });

  it("a validate hook's findings join the rest", () => {
    undo.push(
      pipeline.use("validate", () => [
        { code: "acme.gpu", severity: "error", message: raw("no GPU") },
      ]),
    );
    expect(codes(createDefaultNodes())).toEqual(["acme.gpu"]);
  });
});

describe("analyze", () => {
  it("returns text, config and findings in one pass, indexed by node", () => {
    const nodes = createDefaultNodes();
    nodes[1].options.dtype = "nope";
    const result = analyze(nodes);
    expect(result.errors).toBe(1);
    expect(result.warnings).toBe(0);
    expect(result.byUid.get(nodes[1].uid)).toHaveLength(1);
    expect(JSON.parse(result.text).nodes).toHaveLength(nodes.length);
  });

  it("a broken node that is switched off stops nobody", () => {
    const node = createNode("sharp")!;
    node.options.canny = "x";
    expect(analyze([node]).errors).toBe(1);
    const off = analyze([createNode("level")!, { ...node, enabled: false }]);
    expect(off.errors).toBe(0);
    expect(off.byUid.get(node.uid)?.map((d) => d.code)).toEqual([
      "node.schema",
    ]);
  });

  it("never throws, even when the config cannot become text", () => {
    undo.push(
      pipeline.use("toPure.config", (config) => {
        const cyclic: Record<string, unknown> = {};
        cyclic.self = cyclic;
        config.nodes[0].options.cyclic = cyclic;
      }),
    );
    const result = analyze(createDefaultNodes());
    expect(result.text).toBe("");
    expect(result.diagnostics.some((d) => d.code === "export.failed")).toBe(
      true,
    );
  });

  it("toPure and serialize hooks shape the text the Code tab shows", () => {
    undo.push(
      pipeline.use("toPure.node", (pure, node) =>
        node.type === "level"
          ? [...pure, { type: "extra", options: {} }]
          : pure,
      ),
      pipeline.use("export.serialize", (text) => `// edited\n${text}`),
    );
    const result = analyze(createDefaultNodes());
    expect(result.text.startsWith("// edited\n")).toBe(true);
    expect(result.config.nodes.some((n) => n.type === "extra")).toBe(true);
  });
});

describe("import stages", () => {
  it("import.parse rewrites the parsed JSON before it is read as a config", () => {
    undo.push(
      pipeline.use("import.parse", (value) => {
        const legacy = value as { steps?: unknown[] };
        return legacy.steps === undefined
          ? value
          : { nodes: legacy.steps, preprocess: [] };
      }),
    );
    const nodes = stringToNodes(
      JSON.stringify({
        steps: [
          {
            type: "level",
            options: {
              gamma: 2,
              low_input: 0,
              high_input: 255,
              low_output: 0,
              high_output: 255,
            },
          },
        ],
      }),
    );
    expect(nodes.map((n) => n.type)).toEqual(["level"]);
  });
});
