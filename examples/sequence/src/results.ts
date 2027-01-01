import type { PureConfig, PureNode, RunOutcome } from "@reline/plugin-sdk";

/** The runner does not write into a folder that has files: what a step was to put
 * into `stage` ends up in `stage_1`, and the steps after it have to read it there. */
export type Places = Map<string, string>;

const SOURCE_OPTIONS = new Map([
  ["folder_reader", "path"],
  ["unarchive", "path"],
  ["psd_postprocess", "source_path"],
]);

/** `./stage/` is `stage`. */
const plain = (path: string) => path.replace(/^(\.\/+)+|\/+$/g, "");

const folderOf = (type: string, node: PureNode): string | undefined =>
  node.type === type &&
  !node.meta?.disabled &&
  typeof node.options.path === "string"
    ? plain(node.options.path)
    : undefined;

/** A writer whose reader is off gets nothing to write. */
const outputsOf = (nodes: PureNode[]): (string | undefined)[] => {
  let read = false;
  return nodes.map((node) => {
    read ||= folderOf("folder_reader", node) !== undefined;
    const output = read ? folderOf("folder_writer", node) : undefined;
    if (output !== undefined) read = false;
    return output;
  });
};

const follow = (path: string, places: Places): string => {
  const name = plain(path);
  const closest = [...places]
    .sort(([one], [other]) => other.length - one.length)
    .find(([folder]) => `${name}/`.startsWith(`${folder}/`));
  if (closest === undefined) return path;
  const [folder, place] = closest;
  return place + name.slice(folder.length);
};

/** The config that reads the results of earlier steps where they are. What it writes
 * itself the runner finds on its own. */
export const withResults = (
  config: PureConfig,
  earlier: Places,
): PureConfig => {
  const places = new Map(earlier);
  const outputs = outputsOf(config.nodes);
  const redirect = (node: PureNode): PureNode => {
    const output = outputs[config.nodes.indexOf(node)];
    if (output !== undefined) places.set(output, output);
    const option = SOURCE_OPTIONS.get(node.type) ?? "";
    const path = node.options[option];
    if (typeof path !== "string") return node;
    const options = { ...node.options, [option]: follow(path, places) };
    return { ...node, options };
  };
  return {
    preprocess: config.preprocess.map(redirect),
    nodes: config.nodes.map(redirect),
    postprocess: config.postprocess?.map(redirect),
  };
};

export const resultsOf = (
  config: PureConfig,
  // an editor older than the plugin tells of no warnings
  { ok, warnings = [] }: Pick<RunOutcome, "ok"> & Partial<RunOutcome>,
): Places => {
  const outputs = outputsOf(config.nodes);
  const moved: Places = new Map();
  for (const node of config.preprocess) {
    const emptied = folderOf("cleandir", node);
    if (emptied !== undefined) moved.set(emptied, emptied);
  }
  for (const { code, at, params } of warnings) {
    const output = outputs[at.index ?? -1];
    if (code !== "output_exists" || output === undefined) continue;
    if (typeof params.result === "string") moved.set(output, params.result);
  }
  const results: Places = new Map();
  for (const output of outputs) {
    if (output === undefined) continue;
    const place = follow(output, moved);
    if (ok || place !== output) results.set(output, place);
  }
  return results;
};
