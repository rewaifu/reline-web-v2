import * as v from "valibot";
import {
  message,
  raw,
  render,
  t,
  type MessageDescriptor,
  type MessageKey,
  type RawText,
} from "~/lib/i18n";
import { ru } from "~/lib/i18n/messages/failure";
import { nodeRegistry } from "~/lib/nodes/registry";
import { formatBytes } from "~/lib/run-format";
import type { PureConfig } from "~/types/node";

/**
 * What the runner says about a failure (the codes are in `WS_API.md`) turned into
 * words: a title, the place, the values it knew and what to do about it.
 *
 * The runner and the editor are deployed apart, so every part but the code is
 * optional and a part of the wrong shape is dropped rather than trusted: a
 * failure must never fail to be shown.
 */

const text = v.pipe(v.string(), v.minLength(1));
const count = v.pipe(v.number(), v.finite(), v.minValue(0));
const optional = <T extends v.GenericSchema>(schema: T) =>
  v.fallback(v.optional(schema), undefined);

const PlaceSchema = v.object({
  /** Which list of the config the entry is in. */
  section: optional(v.picklist(["nodes", "preprocess", "postprocess"])),
  /** Its position there as the config was sent, switched-off entries included. */
  index: optional(v.pipe(count, v.integer())),
  /** Wire type of the node or helper. */
  node: optional(text),
  image: optional(text),
  done: optional(count),
  total: optional(count),
});

const FailureSchema = v.object({
  code: text,
  params: v.fallback(v.optional(v.record(v.string(), v.unknown()), {}), {}),
  at: v.fallback(v.optional(PlaceSchema, {}), {}),
  /** Traceback, when there is somebody else's exception behind the failure. */
  detail: optional(text),
  /** What the runner runs on: versions, the device. */
  env: optional(v.record(v.string(), v.string())),
});

export type FailurePlace = v.InferOutput<typeof PlaceSchema>;

export interface Failure extends v.InferOutput<typeof FailureSchema> {
  /** The runner's own sentence: all there is for a code this build cannot name. */
  said?: string;
}

/** The `failure` of a frame; `said` is the plain text that came along with it. */
export const readFailure = (
  value: unknown,
  said?: string,
): Failure | undefined => {
  const parsed = v.safeParse(FailureSchema, value);
  return parsed.success ? { ...parsed.output, said } : undefined;
};

/** The warnings of a run, as `attached` and `done` list them. */
export const readWarnings = (value: unknown): Failure[] =>
  Array.isArray(value) ? value.flatMap((item) => readFailure(item) ?? []) : [];

export type FailureTextKey = keyof typeof ru.failure.code;

const textKeyOf = ({
  code,
  params,
  at,
}: Failure): FailureTextKey | undefined => {
  if (code === "out_of_memory" && params.device === "cpu")
    return "out_of_memory_cpu";
  if (code === "path_not_set" && params.option === "source_path")
    return "path_not_set_source";
  // it was there when the run began
  if (code === "path_not_found" && at.done !== undefined)
    return "path_not_found_midway";
  // `hasOwn`: a code is a string off the wire, and "constructor" is one too
  return Object.hasOwn(ru.failure.code, code)
    ? (code as FailureTextKey)
    : undefined;
};

/** The value a title is about, first one present. */
const SUBJECTS = ["path", "model", "type", "method"] as const;
/** Codes whose title is about the node or the runner; their path is a detail. */
const NO_SUBJECT: ReadonlySet<string> = new Set(["node_failed", "internal"]);
/** Codes whose title is about the folders in `names`. */
const ABOUT_NAMES: ReadonlySet<string> = new Set([
  "archives_same_name",
  "archive_folder_exists",
]);
/** Codes about files: the line names the first few, the card lists them all. */
const fileList = v.picklist([
  "pages_same_name",
  "files_skipped",
  "images_skipped",
  "files_deleted",
  "psd_skipped",
]);

const readValue = (value: unknown): string | undefined => {
  if (typeof value === "string") return value.trim() || undefined;
  if (typeof value === "number" && value !== 0) return String(value);
  return undefined;
};

const folderName = (path: unknown): string =>
  readValue(path)
    ?.split(/[/\\]/u)
    .findLast((part) => part !== "") ?? "…";

/** The runner lists a few names and counts the rest. */
const listOf = ({ names, count }: Failure["params"]) => {
  const few = Array.isArray(names)
    ? names.filter((name) => typeof name === "string")
    : [];
  return {
    few,
    names: few.join(", "),
    complete: few.length > 0 && readValue(count) === String(few.length),
  };
};

const NAMES_IN_LINE = 3;

const firstNames = (
  params: Failure["params"],
  most = Infinity,
): string | MessageDescriptor | undefined => {
  const { few: all } = listOf(params);
  if (all.length === 0) return undefined;
  const first = all.slice(0, most);
  const names = first.join(", ");
  const total = v.is(count, params.count) ? params.count : 0;
  const rest = Math.max(total, all.length) - first.length;
  return rest > 0 ? message("failure.andMore", { names, rest }) : names;
};

const subjectOf = ({
  code,
  params,
}: Failure): string | MessageDescriptor | undefined => {
  if (NO_SUBJECT.has(code)) return undefined;
  if (v.is(fileList, code)) return firstNames(params, NAMES_IN_LINE);
  if (ABOUT_NAMES.has(code)) {
    const { names, complete } = listOf(params);
    return complete ? names : `${names}…`;
  }
  return SUBJECTS.map((name) => readValue(params[name])).find(
    (value) => value !== undefined,
  );
};

/** The failure in one line. */
export const failureLine = (failure: Failure): MessageDescriptor | RawText => {
  const key = textKeyOf(failure);
  if (key === undefined) return raw(failure.said ?? failure.code);
  if (key === "output_exists")
    return message("failure.code.output_exists.title", {
      folder: folderName(failure.params.path),
      result: folderName(failure.params.result),
    });
  const title = message(`failure.code.${key}.title`);
  const subject = subjectOf(failure);
  return subject === undefined
    ? title
    : message("failure.line", { title, subject });
};

/** The heading of its card, which lists the files itself. */
export const failureTitle = (failure: Failure): MessageDescriptor | RawText =>
  v.is(fileList, failure.code)
    ? message(`failure.code.${failure.code}.title`)
    : failureLine(failure);

/** What to do about it. */
export const failureHint = (failure: Failure): MessageKey => {
  const key = textKeyOf(failure);
  return key === undefined ? "failure.unknownHint" : `failure.code.${key}.hint`;
};

/** Values shown as they are, in this order. */
const PLAIN_FACTS = [
  "result",
  "holds",
  "source",
  "folder",
  "url",
  "status",
  "files",
  "tools",
  "reason",
] as const;

const fileFacts = (params: Failure["params"]): string[] => {
  const amount = readValue(params.count);
  const { names, complete } = listOf(params);
  const facts: string[] = [];
  if (amount !== undefined && !complete)
    facts.push(t("failure.fact.count", { count: amount }));
  if (names !== "")
    facts.push(
      t(complete ? "failure.fact.names" : "failure.fact.someNames", { names }),
    );
  return facts;
};

/** Everything else the runner knew, one line each, in the language on screen:
 * call it where it renders. */
export const failureFacts = (failure: Failure): string[] => {
  const { code, params } = failure;
  // a code without a text of its own has nothing the values could complete
  if (textKeyOf(failure) === undefined) return [];
  const facts = PLAIN_FACTS.flatMap((name) => {
    const value = readValue(params[name]);
    if (value === undefined) return [];
    const words =
      name === "reason" && Object.hasOwn(ru.failure.reason, value)
        ? t(`failure.reason.${value as keyof typeof ru.failure.reason}`)
        : value;
    return [t(`failure.fact.${name}`, { value: words })];
  });
  const path = readValue(params.path);
  if (path !== undefined && path !== subjectOf(failure))
    facts.push(t("failure.fact.path", { value: path }));
  if (ABOUT_NAMES.has(code)) return facts;
  if (code === "download_incomplete") {
    const received = formatBytes(Number(params.received));
    const total = formatBytes(Number(params.total));
    if (received !== undefined && total !== undefined)
      facts.push(t("failure.fact.received", { received, total }));
    return facts;
  }
  const files = v.is(fileList, code) ? firstNames(params) : undefined;
  if (files !== undefined)
    return [...facts, t("failure.fact.names", { names: files })];
  return [...facts, ...fileFacts(params)];
};

const entryName = (
  { section, index, node }: FailurePlace,
  config: PureConfig | undefined,
): string | undefined => {
  if (node === undefined) return undefined;
  if (section !== "nodes")
    return Object.hasOwn(ru.failure.step, node)
      ? t(`failure.step.${node as keyof typeof ru.failure.step}`)
      : node;
  const label = nodeRegistry.byPureType(node)?.label;
  const name = label === undefined ? node : render(label);
  if (index === undefined) return name;
  return t("failure.place.node", {
    // the name the user gave it, if the config still says so
    name: config?.nodes[index]?.meta?.name ?? name,
    number: index + 1,
  });
};

/** Where it happened: “Upscale (node 2) · image ch01/003 · 2 of 40 done”.
 * `config` is the one the run was started with. */
export const describePlace = (
  at: FailurePlace,
  config?: PureConfig,
): string | undefined => {
  const parts = [
    entryName(at, config),
    at.image === undefined
      ? undefined
      : t("failure.place.image", { image: at.image }),
    at.total === undefined
      ? undefined
      : t("failure.place.done", { done: at.done ?? 0, total: at.total }),
  ].filter((part) => part !== undefined);
  return parts.length === 0 ? undefined : parts.join(" · ");
};
