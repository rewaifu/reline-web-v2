import type { MessageKey } from "~/lib/i18n";
import { NodeType, PureNodeType } from "~/types/enums";
import type { PureConfig, PureNode, StackNode } from "~/types/node";
import type { Diagnostic } from "./types";

const KNOWN_TYPES: ReadonlySet<string> = new Set(Object.values(PureNodeType));

/** Why a node does not run, by the reader or the writer above it. */
const whySkipped = (type: string, above?: string): MessageKey | undefined => {
  const { FOLDER_READER, FOLDER_WRITER } = PureNodeType;
  if (type === FOLDER_READER)
    return above === FOLDER_READER ? "diag.secondReader" : undefined;
  if (above === undefined) return "diag.beforeReader";
  if (above === FOLDER_READER) return undefined;
  return type === FOLDER_WRITER ? "diag.secondWriter" : "diag.afterWriter";
};

/** The runner works from a reader to the first writer below it and skips the
 * rest without a word (`PipelineWs.run` in reline_ws). It refuses a reader or a
 * writer without a pair (`check_order`). */
export const orderRules = (
  config: PureConfig,
  owners: ReadonlyMap<PureNode, string>,
): Diagnostic[] => {
  const steps = config.nodes.filter(
    (entry) => entry && entry.meta?.disabled !== true,
  );
  // a type that only a plugin's runner knows may read or write as well
  if (steps.some(({ type }) => !KNOWN_TYPES.has(type))) return [];
  if (!steps.some(({ type }) => type === PureNodeType.FOLDER_READER)) return [];
  const found: Diagnostic[] = [];
  let above: string | undefined;
  for (const entry of steps) {
    const readsOrWrites =
      entry.type === PureNodeType.FOLDER_READER ||
      entry.type === PureNodeType.FOLDER_WRITER;
    const reason = whySkipped(entry.type, above);
    const uid = owners.get(entry);
    if (reason !== undefined && uid !== undefined)
      found.push({
        code: "node.skipped",
        severity: readsOrWrites ? "error" : "warn",
        uid,
        message: reason,
      });
    if (readsOrWrites) above = entry.type;
  }
  return found;
};

/** Where a new node of this type has to stand to be run. */
export const placeFor = (type: string, nodes: readonly StackNode[]): number => {
  const { FOLDER_READER, FOLDER_WRITER } = NodeType;
  const lastReader = nodes.findLastIndex(
    (node) => node.enabled !== false && node.type === FOLDER_READER,
  );
  if (type === FOLDER_READER && lastReader === -1) return 0;
  if (type === FOLDER_READER || type === FOLDER_WRITER) return nodes.length;
  const writer = nodes.findIndex(
    (node, index) => index > lastReader && node.type === FOLDER_WRITER,
  );
  return writer === -1 ? nodes.length : writer;
};
