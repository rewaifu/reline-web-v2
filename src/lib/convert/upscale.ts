import * as v from "valibot";
import type { FromPure, ToPure } from "~/lib/nodes/types";
import type { StackNode } from "~/types/node";
import { UpscaleOptionsSchema } from "~/types/options";
import { stripModelPath } from "~/lib/convert/model-name";
import { NodeType, PureNodeType } from "~/types/enums";

// `is_own_model: false` is a UI flag: the model was picked from the mdb
// database, so the upscale spawns a Download preprocessor carrying the
// download link; the serialized upscale keeps the bare name (no extension).
// Two upscales with the same model share one Download node (dedupe by name,
// parents merged in meta).

export const convertUpscaleToPure: ToPure = (node, { preprocess }) => {
  const { is_own_model, model_url, ...rest } = v.parse(
    UpscaleOptionsSchema,
    node.options,
  );
  if (is_own_model || rest.model === "") {
    // own path needs no download; an unpicked model must not spawn a
    // Download preprocessor with an empty name
    return [{ type: PureNodeType.UPSCALE, options: rest }];
  }
  preprocess.push({
    type: PureNodeType.DOWNLOAD,
    options:
      model_url === undefined
        ? { name: rest.model }
        : { name: rest.model, url: model_url },
    meta: node.uid ? { parents: [node.uid] } : undefined,
  });
  return [{ type: PureNodeType.UPSCALE, options: rest }];
};

// Import: the serialized upscale has no `is_own_model` flag — it is derived
// from the download section (current format) or from the model database
// (legacy configs keep the mounted path and carry no link at all).
const upscaleImportSchema = v.omit(UpscaleOptionsSchema, [
  "is_own_model",
  "model_url",
]);

export const convertUpscaleToStack: FromPure = (node, ctx) => {
  const options = v.parse(upscaleImportSchema, node.options);
  const stripped = stripModelPath(options.model);
  const name = stripped ?? options.model;
  const downloaded = ctx.downloadedModels.get(name);
  // a legacy mounted path is never an own model when the database knows the
  // name — its link is what the Download preprocessor needs; in a current
  // config such a path is an own model, whether the list is loaded or not
  const url =
    downloaded ??
    (stripped === null || !ctx.legacy ? undefined : ctx.urlOf(name));
  const isOwn = !ctx.downloadedModels.has(name) && url === undefined;
  if (stripped !== null && !isOwn) {
    // the mounted path was replaced by the bare mdb name
    ctx.migration.models.push({ from: options.model, to: name });
  }
  // own model: keep the typed path (the runner resolves it itself)
  if (isOwn) return { ...options, is_own_model: true };
  return {
    ...options,
    model: name,
    is_own_model: false,
    ...(url === undefined ? {} : { model_url: url }),
  };
};

export const unlinkedModels = (nodes: readonly StackNode[]) => {
  const downloaded = new Set<string>();
  const mounted = new Set<string>();
  for (const { type, options } of nodes) {
    if (type !== NodeType.UPSCALE || typeof options.model !== "string")
      continue;
    const { model, model_url, is_own_model } = options;
    const path = stripModelPath(model);
    if (is_own_model === true) {
      if (path !== null) mounted.add(path);
    } else if (model !== "" && model_url === undefined) downloaded.add(model);
  }
  return { downloaded: [...downloaded], mounted: [...mounted] };
};
