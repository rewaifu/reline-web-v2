import { convertScreentoneToPure } from "~/lib/convert/halftone";
import { message, type MessageKey } from "~/lib/i18n";
import { isUnlisted } from "~/lib/model-db";
import type { NodeDef } from "~/lib/nodes/types";
import type { Diagnostic } from "~/lib/pipeline/types";
import { NodeType, ResizeType, TilerType } from "~/types/enums";
import type { StackNode } from "~/types/node";
import type {
  FolderReaderNodeOptions,
  FolderWriterNodeOptions,
  LevelNodeOptions,
  ResizeNodeOptions,
  UpscaleNodeOptions,
} from "~/types/options";
import {
  RESIZE_MODE_PARAMS,
  type ResizeSizeParam,
} from "~/types/options/resize";

/**
 * What a form or an old config lets through and the runner refuses. Caught here,
 * the answer is on the card before the start, not in the journal after it.
 * A value of the wrong type is the schema's finding, not repeated here.
 */
type Rules = NonNullable<NodeDef["validate"]>;
type Finding = Omit<Diagnostic, "uid">;

/** The runner cuts a page into tiles that overlap by this much: one that is not
 * larger never gets to the end of the page. */
const TILE_OVERLAP = 64;
export const MIN_TILE = TILE_OVERLAP + 1;

const filled = (
  path: string,
  label: MessageKey,
  value: string | number | undefined,
): Finding[] =>
  value === undefined || (typeof value === "string" && value.trim() === "")
    ? [
        {
          code: "node.required",
          severity: "error",
          path,
          message: message("diag.required", { field: message(label) }),
        },
      ]
    : [];

const BAD_CHARACTER = {
  home: /^(~)(?:\/|$)/u,
  quotes: /^(["']).*\1$/u,
};

const goodPath = (
  path: string,
  label: MessageKey,
  value: string | undefined,
): Finding[] => {
  const typed = String(value ?? "").trim();
  const character = Object.values(BAD_CHARACTER)
    .map((bad) => bad.exec(typed)?.[1])
    .find((found) => found !== undefined);
  if (character === undefined) return filled(path, label, value);
  return [
    {
      code: "node.path",
      severity: "error",
      path,
      message: message("diag.badCharacter", {
        field: message(label),
        character,
      }),
    },
  ];
};

const above = (
  min: number,
  path: string,
  label: MessageKey,
  value: number | undefined,
): Finding[] =>
  typeof value === "number" && value <= min
    ? [
        {
          code: "node.tooSmall",
          severity: "error",
          path,
          message: message("diag.tooSmall", { field: message(label), min }),
        },
      ]
    : [];

const whole = (path: string, label: MessageKey, value: unknown): Finding[] =>
  typeof value === "number" && !Number.isInteger(value)
    ? [
        {
          code: "node.notWhole",
          severity: "error",
          path,
          message: message("diag.notWhole", { field: message(label) }),
        },
      ]
    : [];

/** `/content/raws/` for every way to write that folder down. */
const folderOf = ({ options }: StackNode): string => {
  const { path } = options as { path?: string };
  return `${String(path ?? "").trim()}/`
    .replace(/\/(?:\.?\/)+/gu, "/")
    .replace(/^\.\//u, "");
};

/** The folders with the pages of the user. A second pass may write back into the
 * folder that it reads: the first one has filled it. */
const sourceFolders = (nodes: readonly StackNode[]): string[] => {
  const sources: string[] = [];
  const results: string[] = [];
  for (const node of nodes) {
    if (node.enabled === false) continue;
    const folder = folderOf(node);
    if (node.type === NodeType.FOLDER_WRITER) results.push(folder);
    if (node.type === NodeType.FOLDER_READER && !results.includes(folder))
      sources.push(folder);
  }
  return sources;
};

const resultFolder = (
  writer: StackNode,
  nodes: readonly StackNode[],
): Finding[] => {
  const folder = folderOf(writer);
  if (sourceFolders(nodes).includes(folder)) {
    const below = nodes.slice(nodes.findIndex(({ uid }) => uid === writer.uid));
    // a second pass would go on reading the old folder
    const readAgain = below.some(
      (node) =>
        node.type === NodeType.FOLDER_READER && folderOf(node) === folder,
    );
    return [
      {
        code: "node.sameFolder",
        severity: "error",
        path: "path",
        message: "diag.sameFolder",
        fix: readAgain
          ? undefined
          : { label: "diag.writeInside", options: { path: `${folder}output` } },
      },
    ];
  }
  return [];
};

export const readerRules: Rules = ({ options }) => {
  const { path } = options as FolderReaderNodeOptions;
  return goodPath("path", "form.folder_reader.path", path);
};

export const writerRules: Rules = (node, nodes = []) => {
  const { path, postprocess } = node.options as FolderWriterNodeOptions;
  const psd = postprocess?.psd;
  const badPath = goodPath("path", "form.folder_writer.path", path);
  return [
    ...(badPath.length > 0 ? badPath : resultFolder(node, nodes)),
    ...(psd?.enabled === true
      ? goodPath(
          "postprocess.psd.source_path",
          "form.folder_writer.psdSource",
          psd.source_path,
        )
      : []),
  ];
};

export const upscaleRules: Rules = ({ options }) => {
  const upscale = options as UpscaleNodeOptions;
  const { model, tiler, exact_tiler_size, target_scale } = upscale;
  const isPath = /[\\/]/u.test(model) && !model.includes("://");
  // only warnings: the file may lie on the runner already
  const ownModelOff: Finding[] =
    !upscale.is_own_model && isPath
      ? [
          {
            code: "node.ownModelOff",
            severity: "warn",
            path: "model",
            message: "diag.ownModelOff",
          },
        ]
      : [];
  const notListed: Finding[] =
    !upscale.is_own_model && !upscale.model_url && !isPath && isUnlisted(model)
      ? [
          {
            code: "node.modelNotListed",
            severity: "warn",
            path: "model",
            message: message("diag.modelNotListed", { model }),
          },
        ]
      : [];
  return [
    ...goodPath("model", "form.upscale.model", model),
    ...ownModelOff,
    ...notListed,
    ...(tiler === TilerType.EXACT
      ? [
          ...above(
            TILE_OVERLAP,
            "exact_tiler_size",
            "form.upscale.exactSize",
            exact_tiler_size,
          ),
          ...whole(
            "exact_tiler_size",
            "form.upscale.exactSize",
            exact_tiler_size,
          ),
        ]
      : []),
    // times the source: the node only enlarges, resize is there for the rest
    ...above(1, "target_scale", "form.upscale.targetScale", target_scale),
  ];
};

export const resizeRules: Rules = ({ options }) => {
  const resize = options as ResizeNodeOptions;
  const size = (key: ResizeSizeParam) => {
    const label: MessageKey = `form.resize.${key}`;
    return [
      ...filled(key, label, resize[key]),
      ...above(0, key, label, resize[key]),
      ...(key === "percent" ? [] : whole(key, label, resize[key])),
    ];
  };
  const type = resize.resize_type as ResizeType;
  return [
    ...(RESIZE_MODE_PARAMS[type] ?? []).flatMap(size),
    ...(type === ResizeType.BY_WIDTH && resize.spread
      ? whole("spread_size", "form.resize.spreadSize", resize.spread_size)
      : []),
  ];
};

export const screentoneRules: Rules = (node) => {
  const [{ options }] = convertScreentoneToPure(node);
  return [
    ...[options.dot_size]
      .flat()
      .flatMap((size, i) =>
        whole(`dot_size.${i}`, "form.screentone.dotSize", size),
      ),
    // the runner takes fractions in a list of angles
    ...whole("angle.0", "form.screentone.angle", options.angle),
  ];
};

export const hystNormRules: Rules = ({ options }) => [
  ...whole("blur_n", "form.hyst_norm.blurN", options.blur_n),
  ...whole(
    "window_radius",
    "form.hyst_norm.windowRadius",
    options.window_radius,
  ),
  ...whole("min_distance", "form.hyst_norm.minDistance", options.min_distance),
];

export const thresholdRules: Rules = ({ options }) => {
  // “sharp” has no output thresholds
  const {
    low_input = 0,
    high_input = 255,
    low_output = 0,
    high_output = 255,
    gamma,
  } = options as Partial<LevelNodeOptions>;
  const inputTurned = low_input > high_input;
  // turned twice, the page is as it was
  const negative = inputTurned
    ? low_output < high_output
    : low_output > high_output;
  // only a warning: a negative can be wanted
  const turned: Finding[] = negative
    ? [
        {
          code: "node.negative",
          severity: "warn",
          path: inputTurned ? "high_input" : "high_output",
          message: inputTurned ? "diag.turnedInputs" : "diag.turnedOutputs",
        },
      ]
    : [];
  return [
    ...whole("low_input", "form.level.lowInput", low_input),
    ...whole("high_input", "form.level.highInput", high_input),
    ...whole("low_output", "form.level.lowOutput", low_output),
    ...whole("high_output", "form.level.highOutput", high_output),
    ...above(0, "gamma", "form.level.gamma", gamma),
    ...turned,
  ];
};
