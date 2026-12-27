import * as v from "valibot";
import {
  OptionsBagSchema,
  type PureConfig,
  type PureNode,
  type StackNode,
} from "~/types/node";
import {
  convertToStack,
  exportConfig,
  type StackImportOptions,
} from "~/lib/convert";
import { message } from "~/lib/i18n";
import { errorText, LocalError } from "~/lib/local-error";
import { pipeline } from "~/lib/pipeline/hooks";
import { orderRules } from "~/lib/pipeline/order";
import { validateNodes } from "~/lib/pipeline/validate";
import type { Diagnostic } from "~/lib/pipeline/types";

/** The config as the text the user sees, copies and downloads — the same text
 * a hook of the `export.serialize` stage may rewrite. Throws only when the
 * config holds something JSON cannot carry (a cycle, a BigInt); `analyze`
 * catches that for the memo, a one-off caller can too. */
const serializeConfig = (config: PureConfig): string =>
  pipeline.apply("export.serialize", JSON.stringify(config, null, 2), config);

/** The config as JSON text. Never throws for node data: a node that cannot be
 * serialised is written as it is (see `exportConfig` for the report). */
export const nodesToString = (nodes: readonly StackNode[]): string =>
  serializeConfig(exportConfig(nodes).config);

const List = v.array(v.unknown());
/** The current format, and the older one that was the bare list of nodes. */
const ConfigShape = v.union([
  List,
  v.looseObject({
    nodes: List,
    preprocess: v.nullish(List, []),
    postprocess: v.nullish(List, []),
  }),
]);
const EntryShape = v.looseObject({
  type: v.pipe(v.string(), v.minLength(1)),
  // which option is missing is for the node's own converter to say
  options: v.optional(OptionsBagSchema, {}),
});

const readEntries = (name: string, list: readonly unknown[]): PureNode[] =>
  list.map((item, index) => {
    const entry = v.safeParse(EntryShape, item);
    if (entry.success) return entry.output as PureNode;
    throw new LocalError(
      message("panel.status.badEntry", { list: name, number: index + 1 }),
    );
  });

/** Is this JSON a config at all? Its nodes are checked one by one later. */
const readConfig = (value: unknown): PureConfig | PureNode[] => {
  const shape = v.safeParse(ConfigShape, value);
  if (!shape.success) throw new LocalError(message("panel.status.notConfig"));
  const config = shape.output;
  if (Array.isArray(config)) return readEntries("nodes", config);
  return {
    ...config,
    nodes: readEntries("nodes", config.nodes),
    preprocess: readEntries("preprocess", config.preprocess ?? []),
    postprocess: readEntries("postprocess", config.postprocess ?? []),
  };
};

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text);
  } catch (error) {
    throw new LocalError(
      message("panel.status.invalidJson", { detail: errorText(error) }),
    );
  }
};

/** A config text read as a config; throws a `LocalError` that says what is wrong
 * with it. A hook of the `import.parse` stage sees the parsed JSON first (an
 * older or foreign shape can be rewritten there). */
export const parseConfig = (text: string): PureConfig | PureNode[] =>
  readConfig(pipeline.apply("import.parse", parseJson(text)));

export const stringToNodes = (
  text: string,
  options: StackImportOptions = {},
): StackNode[] => convertToStack(parseConfig(text), options);

/** Everything the UI knows about the stack as it stands. */
export interface Analysis {
  config: PureConfig;
  /** The config as shown in the Code tab ("" when it cannot be serialised). */
  text: string;
  diagnostics: readonly Diagnostic[];
  /** The diagnostics that name a node, by its uid. */
  byUid: ReadonlyMap<string, readonly Diagnostic[]>;
  errors: number;
  warnings: number;
}

/** Serialise and validate the stack in one pass. Pure and total: every input a
 * user (or a plugin) can produce comes back as findings, never as a throw — the
 * UI calls this inside a memo, where an exception halts Solid's reactive
 * system. */
export const analyze = (nodes: readonly StackNode[]): Analysis => {
  const { config, issues, owners } = exportConfig(nodes);
  const found = validateNodes(nodes);
  // a node the schema already flagged would be reported twice: its converter
  // fails on the very same value
  const flagged = new Set(
    found
      .filter((d) => d.severity === "error" || d.code === "node.schema")
      .map((d) => d.uid),
  );
  // nothing runs a switched-off node: what is wrong with it stops nobody
  const off = new Set(
    nodes.filter((node) => node.enabled === false).map((node) => node.uid),
  );
  const diagnostics: Diagnostic[] = [
    ...issues
      .filter((issue) => !flagged.has(issue.uid))
      .map((issue): Diagnostic => ({
        code: "node.convert",
        severity: off.has(issue.uid) ? "warn" : "error",
        uid: issue.uid,
        message: message("diag.convertFailed", { detail: issue.message }),
      })),
    ...found,
  ];
  let text = "";
  try {
    // guarded as well: a hook may leave anything in a config it edits in place
    diagnostics.push(...orderRules(config, owners));
    text = serializeConfig(config);
  } catch (error) {
    diagnostics.push({
      code: "export.failed",
      severity: "error",
      message: message("diag.exportFailed", {
        detail: error instanceof Error ? error.message : String(error),
      }),
    });
  }
  const byUid = new Map<string, Diagnostic[]>();
  for (const diagnostic of diagnostics) {
    if (diagnostic.uid === undefined) continue;
    const list = byUid.get(diagnostic.uid) ?? [];
    list.push(diagnostic);
    byUid.set(diagnostic.uid, list);
  }
  return {
    config,
    text,
    diagnostics,
    byUid,
    errors: diagnostics.filter((d) => d.severity === "error").length,
    warnings: diagnostics.filter((d) => d.severity === "warn").length,
  };
};
