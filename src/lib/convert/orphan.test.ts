import { describe, expect, it } from "vitest";
import { convertToPure, convertToStack, exportConfig } from "~/lib/convert";
import { nodeRegistry } from "~/lib/nodes";
import { raw, render, setLocale } from "~/lib/i18n";
import { stringToNodes, nodesToString } from "~/lib/config";
import { errorText } from "~/lib/local-error";
import type { PureConfig, StackNode } from "~/types/node";

/** A config that names a node type this build has no definition for (a plugin
 * that is off, a newer build) must survive a load → export round trip with the
 * node's options byte for byte — and a node that cannot be serialised must
 * never take the export down with it. */
const CONFIG = {
  nodes: [
    {
      type: "folder_reader",
      options: { path: "/in", mode: "gray", recursive: false },
    },
    {
      type: "acme.denoise",
      options: { strength: 0.4, tags: ["a", { b: 1 }] },
      meta: { name: "denoise" },
    },
    { type: "folder_writer", options: { path: "/out", format: "png" } },
  ],
  preprocess: [],
  postprocess: [],
} as unknown as PureConfig;

describe("orphan nodes through the converters", () => {
  it("import keeps an unknown wire type with its options and name", () => {
    const nodes = convertToStack(CONFIG);
    expect(nodes.map((n) => n.type)).toEqual([
      "folder_reader",
      "acme.denoise",
      "folder_writer",
    ]);
    expect(nodes[1].options).toEqual({ strength: 0.4, tags: ["a", { b: 1 }] });
    expect(nodes[1].name).toBe("denoise");
  });

  it("export writes an orphan back as it came", () => {
    const again = JSON.parse(
      nodesToString(convertToStack(CONFIG)),
    ) as PureConfig;
    expect(again.nodes[1]).toEqual(CONFIG.nodes[1]);
  });

  it("survives the text round trip next to real nodes", () => {
    const text = JSON.stringify(CONFIG);
    const nodes = stringToNodes(text);
    expect(nodes).toHaveLength(3);
    expect(JSON.parse(nodesToString(nodes)).nodes[1].options).toEqual(
      CONFIG.nodes[1].options,
    );
  });

  it("a plugin that defines the type later claims the node", () => {
    const dispose = nodeRegistry.define({
      type: "acme.denoise",
      label: raw("Denoise"),
      defaults: () => ({ strength: 0.1 }),
    });
    const nodes = convertToStack(CONFIG);
    dispose();
    expect(nodes[1].type).toBe("acme.denoise");
  });
});

describe("a text that is not a config", () => {
  const said = (text: string): string => {
    try {
      stringToNodes(text);
    } catch (error) {
      return render(errorText(error));
    }
    return "imported";
  };
  const config = (...nodes: unknown[]) => JSON.stringify({ nodes });

  it("is refused in words, not taken for an empty stack", () => {
    setLocale("en");
    const notConfig = "This is not a Reline config: it has no “nodes” list";
    for (const text of ['{"foo":1}', "null", "42", '"text"', '{"nodes":{}}'])
      expect(said(text), text).toBe(notConfig);
    expect(said("{nodes")).toMatch(/^Invalid JSON: /);
    expect(said('{"nodes":[],"preprocess":{}}')).toBe(notConfig);
  });

  it("an entry that is not a node is named by its list and number", () => {
    setLocale("en");
    const node = { type: "level", options: {} };
    expect(said(config(node, "oops"))).toBe(
      "The config was not read: entry 2 of the “nodes” list does not look like a node",
    );
    expect(said(config({ options: {} }))).toContain("entry 1 of");
    expect(said(config({ type: "level", options: [1] }))).toContain(
      "entry 1 of",
    );
    expect(said('{"nodes":[],"preprocess":[null]}')).toContain("“preprocess”");
  });

  it("a node with a wrong option is named, with the option", () => {
    setLocale("en");
    const reader = { path: "/in", mode: "gray", recursive: false };
    expect(
      said(
        config(
          { type: "folder_reader", options: reader },
          { type: "folder_reader", options: { ...reader, mode: "sepia" } },
        ),
      ),
    ).toMatch(
      /^The config was not read\. Folder Reader \(node 2\)\. Field “mode”: .*"sepia"$/,
    );
    expect(
      said(
        config({
          type: "folder_reader",
          options: { ...reader, mode: "sepia" },
          meta: { name: "Scans" },
        }),
      ),
    ).toMatch(/^The config was not read\. Scans \(node 1\)\. Field “mode”: /);
  });

  it("a config without the helper sections, or with none in them, is read", () => {
    expect(said(config())).toBe("imported");
    expect(said('{"nodes":[],"preprocess":null,"postprocess":null}')).toBe(
      "imported",
    );
    expect(said("[]")).toBe("imported");
  });
});

describe("a node that cannot be serialised", () => {
  const broken = (): StackNode => ({
    uid: "bad",
    type: "upscale",
    options: { model: 42, dtype: "nope" },
    collapsed: true,
  });

  it("throws without a reporter (strict callers and tests)", () => {
    expect(() => convertToPure([broken()])).toThrow();
  });

  it("is reported, written through unchanged, and does not stop the rest", () => {
    const good: StackNode = {
      uid: "good",
      type: "level",
      options: {
        low_input: 0,
        high_input: 255,
        low_output: 0,
        high_output: 255,
        gamma: 1,
      },
      collapsed: true,
    };
    const { config, issues } = exportConfig([broken(), good]);
    expect(issues).toHaveLength(1);
    expect(issues[0]).toMatchObject({ uid: "bad", type: "upscale" });
    expect(config.nodes.map((n) => n.type)).toEqual(["upscale", "level"]);
    expect(config.nodes[0].options).toEqual({ model: 42, dtype: "nope" });
    // no helper entry is left behind by the failed node
    expect(config.preprocess).toEqual([]);
  });

  it("nodesToString never throws on node data", () => {
    expect(() => nodesToString([broken()])).not.toThrow();
  });
});
