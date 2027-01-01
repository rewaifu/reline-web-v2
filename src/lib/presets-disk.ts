import * as v from "valibot";
import { analyze } from "~/lib/config";
import { raw, type LocalText } from "~/lib/i18n";
import { sanitizeNodes } from "~/lib/node-shape";
import { WsRequestError, wsHub } from "~/lib/ws";
import { endpoint } from "~/lib/ws/endpoint";
import type { ConfigPreset } from "~/lib/presets";

/**
 * Presets on the runner's disk. The runner owns a folder (`RELINE_PRESETS_DIR`)
 * and the page reads and writes files in it by name, so a preset follows the
 * machine the work happens on. The runner separates the pipeline on write.
 */

/** What a preset file holds. `nodes` is checked node by node afterwards: a
 * file edited by hand may carry anything. */
const PresetFile = v.looseObject({
  id: v.pipe(v.string(), v.minLength(1)),
  name: v.pipe(v.string(), v.minLength(1)),
  description: v.optional(v.string(), ""),
  nodes: v.array(v.unknown()),
  changed_at: v.optional(v.number()),
  pipeline: v.optional(v.unknown()),
  pipeline_sha256: v.optional(v.nullable(v.string())),
});

const fileOf = (id: string): string => `${id}.json`;
const DRAFT_FILE = fileOf("draft");

/** The description a user preset is saved with — a dictionary key, so it reads
 * in the language of whoever looks. Anything else in a file is plain text. */
const USER_DESCRIPTION = "panel.presets.description.user";

const readDescription = (text: string): LocalText =>
  text === USER_DESCRIPTION ? USER_DESCRIPTION : raw(text);

const writeDescription = (description: LocalText): string =>
  typeof description === "string"
    ? description
    : "raw" in description
      ? description.raw
      : "";

export interface DiskList {
  /** The runner has a presets folder. */
  enabled: boolean;
  presets: ConfigPreset[];
  /** Files that are not presets (unreadable, wrong shape): left alone. */
  skipped: string[];
  legacy: Map<string, v.InferOutput<typeof PresetFile>>;
}

export const diskFiles = async () =>
  v.parse(
    v.object({
      entries: v.array(v.string()),
      enabled: v.boolean(),
    }),
    await wsHub.call("config_list", {}),
  );

/** The runner answers one by one: the last of many requests would wait too long.
 * Nothing more is sent once the address is another one. */
export const inBatches = async (
  requests: Array<() => Promise<void>>,
): Promise<void> => {
  const address = endpoint();
  for (let at = 0; at < requests.length; at += 5) {
    if (address !== endpoint())
      throw new WsRequestError("addressChanged", "config_list");
    await Promise.all(requests.slice(at, at + 5).map((send) => send()));
  }
};

/** Read every preset file, the draft before the others: `onDraft` gets it at
 * once. Rejects when the runner cannot be reached or does not know the method;
 * a single bad file only lands in `skipped`. */
export const listDiskPresets = async (
  onDraft: (draft: ConfigPreset) => void,
): Promise<DiskList> => {
  const list = await diskFiles();
  const legacy: DiskList["legacy"] = new Map();
  if (!list.enabled)
    return { enabled: false, presets: [], skipped: [], legacy };
  const presets: ConfigPreset[] = [];
  const skipped: string[] = [];
  await inBatches(
    list.entries
      .filter((name) => name.endsWith(".json"))
      .sort((a, b) => Number(b === DRAFT_FILE) - Number(a === DRAFT_FILE))
      .map((name) => async () => {
        try {
          const reply = v.parse(
            v.object({ content: v.string() }),
            await wsHub.call("config_read", { name }),
          );
          const file = v.parse(PresetFile, JSON.parse(reply.content));
          // the name on disk is the id's: a file renamed by hand is not trusted
          if (fileOf(file.id) !== name) throw new Error("id does not match");
          if (file.pipeline_sha256 === undefined) legacy.set(file.id, file);
          const preset = {
            id: file.id,
            name: file.name,
            description: readDescription(file.description),
            nodes: sanitizeNodes(file.nodes),
            changedAt: file.changed_at,
          };
          presets.push(preset);
          if (name === DRAFT_FILE) onDraft(preset);
        } catch (error) {
          if (error instanceof WsRequestError) {
            const reason = error.failure?.code ?? error.kind;
            const noLink = ["closed", "addressChanged"].includes(reason);
            // until the draft is read nobody knows which stack is later
            const noDraft =
              name === DRAFT_FILE &&
              ["timeout", "storage_lost", "drive_not_mounted"].includes(reason);
            if (noLink || noDraft) throw error;
          }
          skipped.push(name);
        }
      }),
  );
  presets.sort((a, b) => a.id.localeCompare(b.id));
  return { enabled: true, presets, skipped: skipped.sort(), legacy };
};

export const writeDiskPreset = async (
  preset: ConfigPreset,
  original?: v.InferOutput<typeof PresetFile>,
): Promise<void> => {
  const checked = analyze(preset.nodes);
  await wsHub.call("config_write", {
    name: fileOf(preset.id),
    content: JSON.stringify({
      id: preset.id,
      name: preset.name,
      description: writeDescription(preset.description),
      nodes: preset.nodes,
      changed_at: preset.changedAt,
      // Migration adds the pipeline without rewriting hand-edited node data.
      ...original,
      pipeline: checked.errors ? null : checked.config,
    }),
  });
};

/** Remove a preset's file. A file that is already gone is the goal reached, not
 * a failure: the runner answers it with an error, and that is not retried. A
 * runner that names no reason gets the benefit of the doubt. */
export const deleteDiskPreset = async (id: string): Promise<void> => {
  try {
    await wsHub.call("config_delete", { name: fileOf(id) });
  } catch (error) {
    if (
      error instanceof WsRequestError &&
      error.kind === "remote" &&
      (error.failure === undefined || error.failure.code === "path_not_found")
    )
      return;
    throw error;
  }
};
