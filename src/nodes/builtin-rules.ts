import { message, type MessageKey } from "~/lib/i18n";
import type { NodeDef } from "~/lib/nodes/types";
import type { Diagnostic } from "~/lib/pipeline/types";
import { ResizeType, TilerType } from "~/types/enums";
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
 * What a form lets through and the runner refuses. Caught here, the answer is on
 * the card while the node is being filled in, not in the journal after a start.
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

export const readerRules: Rules = ({ options }) => {
  const { path } = options as FolderReaderNodeOptions;
  return goodPath("path", "form.folder_reader.path", path);
};

export const writerRules: Rules = ({ options }) => {
  const { path, postprocess } = options as FolderWriterNodeOptions;
  const psd = postprocess?.psd;
  return [
    ...goodPath("path", "form.folder_writer.path", path),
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
  const { model, tiler, exact_tiler_size, target_scale } =
    options as UpscaleNodeOptions;
  return [
    ...goodPath("model", "form.upscale.model", model),
    ...(tiler === TilerType.EXACT
      ? above(
          TILE_OVERLAP,
          "exact_tiler_size",
          "form.upscale.exactSize",
          exact_tiler_size,
        )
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
    ];
  };
  return (RESIZE_MODE_PARAMS[resize.resize_type as ResizeType] ?? []).flatMap(
    size,
  );
};

/** Only a warning: a negative can be wanted. */
export const thresholdRules: Rules = ({ options }) => {
  // “sharp” has no output thresholds
  const {
    low_input = 0,
    high_input = 255,
    low_output = 0,
    high_output = 255,
  } = options as Partial<LevelNodeOptions>;
  const inputTurned = low_input > high_input;
  // turned twice, the page is as it was
  const negative = inputTurned
    ? low_output < high_output
    : low_output > high_output;
  return negative
    ? [
        {
          code: "node.negative",
          severity: "warn",
          path: inputTurned ? "high_input" : "high_output",
          message: inputTurned ? "diag.turnedInputs" : "diag.turnedOutputs",
        },
      ]
    : [];
};
