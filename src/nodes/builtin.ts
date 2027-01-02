import { nodeRegistry } from "~/lib/nodes/registry";
import type { NodeDef, PrepareRun, RunLog } from "~/lib/nodes/types";
import { message, type MessageKey } from "~/lib/i18n";
import {
  convertFolderReaderToPure,
  convertFolderReaderToStack,
} from "~/lib/convert/folder-reader";
import {
  convertFolderWriterToPure,
  convertFolderWriterToStack,
} from "~/lib/convert/folder-writer";
import {
  convertHalftoneToStack,
  convertScreentoneToPure,
} from "~/lib/convert/halftone";
import {
  convertResizeToPure,
  convertResizeToStack,
} from "~/lib/convert/resize";
import {
  convertUpscaleToPure,
  convertUpscaleToStack,
} from "~/lib/convert/upscale";
import { findModel } from "~/lib/model-db";
import {
  CannyType,
  CvtType,
  DotType,
  DType,
  FilterType,
  HalftoneMode,
  NodeType,
  PsdFit,
  PureNodeType,
  ReaderNodeMode,
  ResizeType,
  TilerType,
  WriterNodeFormat,
} from "~/types/enums";
import {
  cvtColorNodeOptionsSchema,
  folderReaderOptionsSchema,
  folderWriterOptionsSchema,
  hystNormOptionsSchema,
  levelNodeOptionsSchema,
  noiseOptionsSchema,
  NoiseMode,
  resizeOptionsSchema,
  screentoneOptionsSchema,
  sharpNodeOptionsSchema,
  UpscaleOptionsSchema,
} from "~/types/options";
import { percentToShare, RESIZE_MODE_PARAMS } from "~/types/options/resize";
import type {
  FolderReaderNodeOptions,
  FolderWriterNodeOptions,
  ResizeNodeOptions,
} from "~/types/options";
import {
  hystNormRules,
  readerRules,
  resizeRules,
  screentoneRules,
  thresholdRules,
  upscaleRules,
  writerRules,
} from "./builtin-rules";

/**
 * The built-in node types, defined through the same registry a plugin uses.
 * This file is data and converters only — the forms are attached in
 * `builtin-ui.ts`, so the converters (and their tests) never pull in the UI.
 */

const cutSpaces = (
  option: string,
  field: MessageKey,
  path: string,
  log: RunLog,
) => {
  const cut = path.trim();
  if (cut === path) return undefined;
  log(message("run.spacesCut", { field: message(field) }));
  return { [option]: cut };
};

const prepareReader: PrepareRun = async ({ options }, log) => {
  const { path } = options as FolderReaderNodeOptions;
  return cutSpaces("path", "form.folder_reader.path", path, log);
};

const prepareWriter: PrepareRun = async ({ options }, log) => {
  const { path, postprocess } = options as FolderWriterNodeOptions;
  const folder = cutSpaces("path", "form.folder_writer.path", path, log);
  const psd = postprocess?.psd;
  if (psd?.enabled !== true) return folder;
  const source = cutSpaces(
    "source_path",
    "form.folder_writer.psdSource",
    psd.source_path,
    log,
  );
  if (source === undefined) return folder;
  return { ...folder, postprocess: { psd: { ...psd, ...source } } };
};

/** The list may have come after the name was typed: the link is put in now. */
const prepareUpscale: PrepareRun = async (node, log) => {
  const { model, is_own_model, model_url } = node.options;
  if (typeof model !== "string") return undefined;
  if (is_own_model !== false)
    return cutSpaces("model", "form.upscale.model", model, log);
  const hit = await findModel(model);
  if (hit === undefined)
    return cutSpaces("model", "form.upscale.model", model, log);
  if (hit.name === model && hit.url === model_url) return undefined;
  return { model: hit.name, model_url: hit.url };
};

const DEFAULT_MODEL = {
  model: "4x_dwtp_ds_moesr_v2",
  model_url: "https://bucket.yor.ovh/torch_models/4x_dwtp_ds_moesr_v2.tar.xz",
};

const normalizeUpscale: NodeDef["normalize"] = (options) => {
  if (
    options.model !== DEFAULT_MODEL.model &&
    options.model_url === DEFAULT_MODEL.model_url
  )
    delete options.model_url;
};

/** Resize defaults carry `width` (the BY_WIDTH mode's value). A stored
 * BY_HEIGHT node persists without `width` (undefined is dropped by JSON), so a
 * plain merge resurrects the default width next to the height — and the backend
 * reads width+height as `absolute`. Drop the size params the stored mode does
 * not own right where outside data becomes a node. */
const normalizeResize: NodeDef["normalize"] = (options) => {
  const resize = options as unknown as ResizeNodeOptions;
  const owned: Record<string, true> = {};
  for (const key of RESIZE_MODE_PARAMS[resize.resize_type as ResizeType] ?? [])
    owned[key] = true;
  for (const key of ["width", "height", "percent"] as const)
    if (!owned[key]) delete resize[key];
  if (typeof resize.percent === "number")
    resize.percent = percentToShare(resize.percent);
};

/** Old writer stores predate the flags: a missing clean_before is off, and a
 * partial psd block (e.g. `{enabled:true}` with no fit/source) is filled so the
 * form never reads undefined and `enabled:true` actually runs. */
const normalizeWriter: NodeDef["normalize"] = (options) => {
  const writer = options as {
    clean_before?: unknown;
    postprocess?: { psd?: Record<string, unknown> };
  };
  if (typeof writer.clean_before !== "boolean") writer.clean_before = false;
  const psd = writer.postprocess?.psd;
  if (psd === undefined) return;
  if (typeof psd.source_path !== "string") psd.source_path = "";
  if (!Object.values(PsdFit).includes(psd.fit as PsdFit))
    psd.fit = PsdFit.ORIGINAL;
  if (typeof psd.enabled !== "boolean") psd.enabled = false;
  if (typeof psd.delete_originals !== "boolean") psd.delete_originals = false;
};

const BUILTINS: NodeDef[] = [
  {
    type: NodeType.FOLDER_READER,
    label: "node.folder_reader",
    schema: folderReaderOptionsSchema,
    defaults: () => ({
      path: "/content/drive/MyDrive/raws",
      mode: ReaderNodeMode.GRAY,
      recursive: false,
      unarchive: false,
    }),
    runnerDefaults: { mode: ReaderNodeMode.DYNAMIC, recursive: false },
    toPure: convertFolderReaderToPure,
    fromPure: convertFolderReaderToStack,
    validate: readerRules,
    prepare: prepareReader,
  },
  {
    type: NodeType.FOLDER_WRITER,
    label: "node.folder_writer",
    schema: folderWriterOptionsSchema,
    defaults: () => ({
      path: "/content/drive/MyDrive/raws/output",
      format: WriterNodeFormat.PNG,
      clean_before: false,
      skip_ready: false,
    }),
    runnerDefaults: { format: WriterNodeFormat.PNG },
    normalize: normalizeWriter,
    toPure: convertFolderWriterToPure,
    fromPure: convertFolderWriterToStack,
    validate: writerRules,
    prepare: prepareWriter,
  },
  {
    type: NodeType.UPSCALE,
    label: "node.upscale",
    schema: UpscaleOptionsSchema,
    defaults: () => ({
      ...DEFAULT_MODEL,
      is_own_model: false,
      dtype: DType.F32,
      tiler: TilerType.EXACT,
      exact_tiler_size: 896,
      allow_cpu_upscale: false,
    }),
    runnerDefaults: {
      dtype: DType.F32,
      exact_tiler_size: 256,
      allow_cpu_upscale: false,
    },
    toPure: convertUpscaleToPure,
    fromPure: convertUpscaleToStack,
    normalize: normalizeUpscale,
    validate: upscaleRules,
    prepare: prepareUpscale,
  },
  {
    type: NodeType.SHARP,
    label: "node.sharp",
    schema: sharpNodeOptionsSchema,
    defaults: () => ({
      low_input: 2,
      high_input: 253,
      gamma: 1,
      diapason_white: 2,
      diapason_black: -1,
      canny: true,
      canny_type: CannyType.UNSHARP,
    }),
    runnerDefaults: {
      low_input: 0,
      high_input: 255,
      diapason_white: -1,
      canny: false,
      canny_type: CannyType.NORMAL,
    },
    validate: thresholdRules,
  },
  {
    type: NodeType.RESIZE,
    label: "node.resize",
    schema: resizeOptionsSchema,
    defaults: () => ({
      resize_type: ResizeType.BY_WIDTH,
      width: 2000,
      filter: FilterType.SLINEAR4,
      spread: true,
      spread_size: 2800,
    }),
    runnerDefaults: { filter: FilterType.CATMULLROM, spread: false },
    normalize: normalizeResize,
    toPure: convertResizeToPure,
    fromPure: convertResizeToStack,
    validate: resizeRules,
  },
  {
    type: NodeType.SCREENTONE,
    pureType: PureNodeType.HALFTONE,
    label: "node.screentone",
    schema: screentoneOptionsSchema,
    defaults: () => ({
      halftone_mode: HalftoneMode.GRAY,
      dot_size: 7,
      angle: 0,
      dot_type: DotType.CIRCLE,
      ssaa_scale: 2,
    }),
    // 0 is not sent, and the runner goes without it
    runnerDefaults: { ssaa_scale: 0 },
    toPure: convertScreentoneToPure,
    fromPure: convertHalftoneToStack,
    validate: screentoneRules,
  },
  {
    type: NodeType.LEVEL,
    label: "node.level",
    schema: levelNodeOptionsSchema,
    defaults: () => ({
      low_input: 0,
      high_input: 253,
      low_output: 0,
      high_output: 255,
      gamma: 1,
    }),
    runnerDefaults: { high_input: 255 },
    validate: thresholdRules,
  },
  {
    type: NodeType.CVT_COLOR,
    label: "node.cvt_color",
    schema: cvtColorNodeOptionsSchema,
    defaults: () => ({ cvt_type: CvtType.RGB2Gray2020 }),
  },
  {
    type: NodeType.HYST_NORM,
    label: "node.hyst_norm",
    schema: hystNormOptionsSchema,
    defaults: () => ({
      blur_n: 3,
      window_radius: 3,
      min_prominence: 0.5,
      min_distance: 10,
      percentage: 0.22,
    }),
    validate: hystNormRules,
  },
  {
    type: NodeType.NOISE,
    label: "node.noise",
    schema: noiseOptionsSchema,
    defaults: () => ({
      a: 1,
      b: 1,
      alpha: 0.1,
      noise_mode: NoiseMode.RGB,
      th_min: 1,
      th_max: 254,
      seed: null,
    }),
  },
];

for (const def of BUILTINS) nodeRegistry.define(def);
