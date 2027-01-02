import type { NodeOptions, StackNode } from "~/types/node";
import { signal } from "reze-js";
import { NodeType, ReaderNodeMode, DType, FilterType } from "~/types/enums";
import { createDefaultNodes, createNode } from "~/lib/nodes";
import { message, type LocalText } from "~/lib/i18n";
import { storage } from "~/lib/storage";
import { endpoint } from "~/lib/ws/endpoint";
import {
  deleteDiskPreset,
  diskFiles,
  inBatches,
  listDiskPresets,
  writeDiskPreset,
} from "~/lib/presets-disk";
import { errorText, LocalError } from "~/lib/local-error";

export interface ConfigPreset {
  id: string;
  /** Shown as-is: stock presets carry proper names ("Mangascale"), so there is
   * nothing to translate. */
  name: string;
  /** A dictionary key, or plain text for a preset saved before i18n: render it
   * with `render` from `~/lib/i18n`, which leaves an unknown string alone. */
  description: LocalText;
  nodes: StackNode[];
  /** When the stack was changed last. Only the draft has it. */
  changedAt?: number;
}
/** A stock node: the type's own defaults with only what the preset changes.
 * No option lists of its own — a copy of the defaults here once drifted from
 * the real ones, and a preset is exactly where nobody would look. */
const stock = (type: string, changes: NodeOptions = {}): StackNode => {
  const node = createNode(type);
  if (node === undefined) throw new Error(`stock preset: unknown node ${type}`);
  Object.assign(node.options, changes);
  return node;
};

const reader = (mode: ReaderNodeMode): StackNode =>
  stock(NodeType.FOLDER_READER, { mode });

const writer = (): StackNode => stock(NodeType.FOLDER_WRITER);

const MODEL_BASE = "https://bucket.yor.ovh/torch_models";

/** The url is derived from the model name and only overridden when the model is
 * published as a bare file: a wrong-but-plausible url downloads the wrong
 * weights under the right name, so it is never passed by hand for a `.tar.xz`. */
const upscale = (
  model: string,
  dtype: DType = DType.F32,
  size = 896,
  url?: string,
): StackNode =>
  stock(NodeType.UPSCALE, {
    model,
    model_url: url ?? `${MODEL_BASE}/${model}.tar.xz`,
    dtype,
    exact_tiler_size: size,
  });

const resize = (filter: FilterType = FilterType.SLINEAR4): StackNode =>
  stock(NodeType.RESIZE, { filter });

const gray2020 = (): StackNode => stock(NodeType.CVT_COLOR);

const level = (): StackNode => stock(NodeType.LEVEL);

export const CONFIG_PRESETS: ConfigPreset[] = [
  {
    id: "default",
    name: "Default",
    description: "panel.presets.description.default",
    nodes: createDefaultNodes(),
  },
  {
    id: "mangascale",
    name: "Mangascale",
    description: "panel.presets.description.mangascale",
    nodes: [
      reader(ReaderNodeMode.GRAY),
      upscale("4x_wtp_MangaScale_GfisrV2"),
      level(),
      resize(FilterType.SHAMMING4),
      gray2020(),
      writer(),
    ],
  },
  {
    id: "color-mosrl",
    name: "Default color 4x",
    description: "panel.presets.description.color-mosrl",
    nodes: [
      reader(ReaderNodeMode.RGB),
      upscale("4x_umzi_digital_art_mosr_l"),
      level(),
      resize(FilterType.ICATMULLROM),
      writer(),
    ],
  },
  {
    id: "color-smosr",
    name: "Default color 2x",
    description: "panel.presets.description.color-smosr",
    nodes: [
      reader(ReaderNodeMode.RGB),
      // published as a bare .safetensors, not as the usual .tar.xz
      upscale(
        "2x_enhancr_da_smosr_v1",
        DType.F32,
        896,
        `${MODEL_BASE}/2x_enhancr_da_smosr_v1.safetensors`,
      ),
      level(),
      resize(FilterType.ICATMULLROM),
      writer(),
    ],
  },
  {
    id: "color-heavy",
    name: "Heavy color",
    description: "panel.presets.description.color-heavy",
    nodes: [
      reader(ReaderNodeMode.RGB),
      upscale("4x_IllustrationJaNai_V3detail_DAT2_28k_bf16", DType.BF16, 600),
      level(),
      resize(FilterType.ICATMULLROM),
      writer(),
    ],
  },
];

// --- user presets (localStorage) + hiding of stock ones ---------------------

const USER_PRESETS_KEY = "reline-web:presets";
const HIDDEN_STOCK_KEY = "reline-web:hiddenStock";

const readList = (key: string): string[] => {
  const stored = storage.getJson(key);
  return Array.isArray(stored) ? (stored as string[]) : [];
};

const loadUserPresets = (): ConfigPreset[] => {
  const stored = storage.getJson(USER_PRESETS_KEY);
  return Array.isArray(stored) ? (stored as ConfigPreset[]) : [];
};

let userPresets = signal<ConfigPreset[]>(loadUserPresets());
let hiddenStock = signal<string[]>(readList(HIDDEN_STOCK_KEY));

/** Built-ins (minus hidden) first, then user-saved presets. */
export const allPresets = (): ConfigPreset[] => [
  ...CONFIG_PRESETS.filter((p) => !hiddenStock.includes(p.id)),
  ...userPresets,
];

export const hiddenStockCount = (): number => hiddenStock.length;

export const restoreStockPresets = () => {
  storage.remove(HIDDEN_STOCK_KEY);
  hiddenStock = [];
};

const writeUserPresets = (list: ConfigPreset[]) =>
  storage.setJson(USER_PRESETS_KEY, list);

// --- the runner's disk -------------------------------------------------------

/** Where the presets stand against the runner's folder: `off` = the runner has
 * none configured, `failed` = it could not be reached (or answered badly). */
export type PresetsDisk = "idle" | "syncing" | "synced" | "off" | "failed";

let disk = signal<PresetsDisk>("idle");
let diskAddress = signal("");
export const presetsDisk = (): PresetsDisk =>
  disk === "syncing" || diskAddress === endpoint() ? disk : "idle";
/** `null`: the file is there, but it cannot be read. */
let draft = signal<ConfigPreset | null | undefined>(undefined);
export const diskDraft = () => (diskAddress === endpoint() ? draft : undefined);

/** Why the disk is `failed`. */
let diskProblem = signal<LocalText | undefined>(undefined);
export const presetsDiskProblem = (): LocalText | undefined =>
  presetsDisk() === "failed" ? diskProblem : undefined;

const diskFailed = (error: unknown) => {
  disk = "failed";
  diskProblem = errorText(error);
};

/** Presets deleted here that the disk may still hold: a delete that could not
 * reach the runner must not be undone by the next sync reading the file back. */
const DELETED_KEY = "reline-web:presets:deleted";
const readDeleted = (): string[] => readList(DELETED_KEY);
const writeDeleted = (ids: string[]) => {
  if (ids.length === 0) storage.remove(DELETED_KEY);
  else storage.setJson(DELETED_KEY, ids);
};

export const isUserId = (id: string): boolean => id.startsWith("user-");
let knownFiles = new Set<string>();
let checking = false;

/** User saves always mint a new id. Poll names only, not the entire Drive. */
export const refreshPresets = async (): Promise<void> => {
  if (checking || presetsDisk() !== "synced") return;
  checking = true;
  const address = endpoint();
  try {
    const { entries, enabled } = await diskFiles();
    if (address !== endpoint() || presetsDisk() !== "synced") return;
    const names = entries.filter(
      (name) => isUserId(name) && name.endsWith(".json"),
    );
    if (
      !enabled ||
      names.length !== knownFiles.size ||
      names.some((name) => !knownFiles.has(name))
    )
      await syncPresets();
  } catch (error) {
    if (address === endpoint()) diskFailed(error);
  } finally {
    checking = false;
  }
};

/**
 * Bring the presets and the runner's folder together: what the disk has is
 * added here (its copy wins for the same id), what only this browser has is
 * written to the disk, and what was deleted here is removed from it. A file
 * that was there a moment ago and is gone was deleted by another browser: so is
 * the preset here. Presets the runner cannot read are left alone — never
 * overwritten.
 *
 * Idempotent and safe to repeat; saves and deletes made afterwards go to the
 * disk as they happen (`synced`) until a request fails (`failed`).
 */
export const syncPresets = async (): Promise<void> => {
  if (disk === "syncing") return;
  const address = endpoint();
  if (address !== diskAddress) {
    knownFiles.clear();
    draft = undefined;
  }
  diskAddress = address;
  disk = "syncing";
  diskProblem = undefined;
  try {
    const remote = await listDiskPresets((found) => {
      if (address === endpoint()) draft = found;
    });
    if (address !== endpoint()) {
      disk = "idle";
      return;
    }
    if (!remote.enabled) {
      disk = "off";
      return;
    }
    const deleted = new Set(readDeleted());
    const onDisk = new Set(remote.presets.map((preset) => preset.id));
    const occupied = new Set(remote.skipped);
    draft = remote.presets.find((preset) => preset.id === "draft");
    if (occupied.has("draft.json")) draft = null;

    // An empty folder is most often one that is away: nothing was deleted there.
    if (remote.presets.length + remote.skipped.length === 0) knownFiles.clear();
    const merged = loadUserPresets().filter(
      ({ id }) =>
        !deleted.has(id) &&
        (!knownFiles.has(`${id}.json`) ||
          onDisk.has(id) ||
          occupied.has(`${id}.json`)),
    );
    for (const preset of remote.presets) {
      if (!isUserId(preset.id) || deleted.has(preset.id)) continue;
      const at = merged.findIndex((item) => item.id === preset.id);
      if (at === -1) merged.push(preset);
      else merged[at] = preset;
    }
    writeUserPresets(merged);
    userPresets = merged;

    const unsaved = (draft ? [...merged, draft] : merged).filter(
      (preset) =>
        (!onDisk.has(preset.id) || remote.legacy.has(preset.id)) &&
        !occupied.has(`${preset.id}.json`),
    );
    // apart: what the disk refuses in one does not hold the other
    const sent = await Promise.allSettled([
      inBatches([...deleted].map((id) => () => deleteDiskPreset(id))),
      inBatches(
        unsaved.map(
          (preset) => () =>
            writeDiskPreset(preset, remote.legacy.get(preset.id)),
        ),
      ),
    ]);
    for (const one of sent) if (one.status === "rejected") throw one.reason;
    writeDeleted(readDeleted().filter((id) => !deleted.has(id)));
    knownFiles = new Set([
      ...merged.map(({ id }) => `${id}.json`),
      ...remote.skipped.filter(isUserId),
    ]);
    disk = "synced";
    const changedMeanwhile = userPresets !== merged;
    if (changedMeanwhile) await syncPresets();
  } catch (error) {
    diskFailed(error);
  }
};

/** A change made after a sync goes to the disk right away; before one (no
 * runner known) or after a failure there is nothing to send it to. */
const toDisk = (task: () => Promise<void>) => {
  if (presetsDisk() !== "synced") return;
  task().catch(diskFailed);
};

export const saveDraft = async (
  nodes: StackNode[],
  changedAt: number,
): Promise<boolean> => {
  if (presetsDisk() !== "synced") return false;
  try {
    const preset: ConfigPreset = {
      id: "draft",
      name: "draft",
      description: "panel.presets.description.user",
      nodes,
      changedAt,
    };
    await writeDiskPreset(preset);
    draft = preset;
    return true;
  } catch (error) {
    diskFailed(error);
    return false;
  }
};

export const saveUserPreset = (
  name: string,
  nodes: readonly StackNode[],
): ConfigPreset => {
  const preset: ConfigPreset = {
    id: `user-${Date.now()}`,
    name,
    description: "panel.presets.description.user",
    // JSON round-trip: store items are reactive proxies, not plain objects
    nodes: JSON.parse(JSON.stringify([...nodes])),
  };
  const replaced = allPresets().filter((old) => old.name === name);
  const list = [...loadUserPresets(), preset];
  if (!writeUserPresets(list))
    throw new LocalError(message("panel.presets.saveFailed"));
  userPresets = list;
  toDisk(async () => {
    await writeDiskPreset(preset);
    knownFiles.add(`${preset.id}.json`);
  });
  for (const { id } of replaced) deletePreset(id);
  return preset;
};

/** Deletes a user preset; stock presets are only hidden (recoverable). */
export const deletePreset = (id: string) => {
  if (isUserId(id)) {
    const list = loadUserPresets().filter((p) => p.id !== id);
    writeUserPresets(list);
    userPresets = list;
    // remembered until the disk confirms, so a failed delete is retried by the
    // next sync instead of the file coming back as a "new" preset
    writeDeleted([...new Set([...readDeleted(), id])]);
    toDisk(async () => {
      await deleteDiskPreset(id);
      knownFiles.delete(`${id}.json`);
      writeDeleted(readDeleted().filter((item) => item !== id));
    });
    return;
  }
  const hidden = Array.from(new Set([...hiddenStock, id]));
  storage.setJson(HIDDEN_STOCK_KEY, hidden);
  hiddenStock = hidden;
};

export const presetById = (id: string): ConfigPreset | undefined =>
  allPresets().find((preset) => preset.id === id);
