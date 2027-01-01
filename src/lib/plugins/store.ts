import { signal } from "reze-js";
import * as v from "valibot";
import { storage } from "~/lib/storage";
import {
  CAPABILITIES,
  Integrity,
  PluginManifestObject,
  type Capability,
  type PluginManifest,
} from "./manifest";

/** What the user installed, as it is kept in `localStorage`. */
const InstalledSchema = v.object({
  /** Its shape only. What a plugin may ask for is checked when it is fetched: a
   * record from before a rule stays listed and says why it does not run. */
  manifest: PluginManifestObject,
  manifestUrl: v.string(),
  entryUrl: v.string(),
  /** SHA-384 of the entry as it was installed. The code that runs must hash to
   * this, whether it comes from the cache or from the network. */
  integrity: Integrity,
  grantedCaps: v.array(v.picklist(CAPABILITIES)),
  enabled: v.boolean(),
  installedAt: v.number(),
  updatedAt: v.number(),
  /** Set when the host switched the plugin off, not the user. */
  disabledReason: v.optional(v.picklist(["crash", "error"])),
  /** Shipped with this deployment (`plugins/bundled.json`): installed and kept
   * current by the host at every start, not removable, all caps granted. */
  bundled: v.optional(v.boolean()),
});

export type InstalledPlugin = v.InferOutput<typeof InstalledSchema>;

const REGISTRY_KEY = "reline-web:plugins";
const CODE_PREFIX = "reline-web:plugin-code:";
/** Cached entries above this are not kept: `localStorage` has ~5 MB for
 * everything, and a plugin that does not fit is simply refetched. */
const MAX_CACHED_CODE = 200 * 1024;

const load = (): InstalledPlugin[] => {
  const stored = storage.getJson(REGISTRY_KEY);
  if (!Array.isArray(stored)) return [];
  // entry by entry: one corrupt record must not take the others with it
  return stored.flatMap((item) => {
    const parsed = v.safeParse(InstalledSchema, item);
    return parsed.success ? [parsed.output] : [];
  });
};

// The list answers immediately: `put` is followed at once by a `get`, so the
// array is the source of truth. The signal only tells subscribers to ask again.
let current: readonly InstalledPlugin[] = load();
let revision = signal(0);

const persist = (next: readonly InstalledPlugin[]): void => {
  current = next;
  revision += 1;
  storage.setJson(REGISTRY_KEY, next);
};

window.addEventListener("storage", (event) => {
  if (event.key !== REGISTRY_KEY) return;
  current = load();
  revision += 1;
});

export const pluginStore = {
  /** Installed plugins, in install order. Reactive. */
  list(): readonly InstalledPlugin[] {
    void revision;
    return current;
  },

  get(id: string): InstalledPlugin | undefined {
    void revision;
    return current.find((p) => p.manifest.id === id);
  },

  /** Add a plugin or replace the one with the same id. */
  put(plugin: InstalledPlugin): void {
    const all = current;
    const at = all.findIndex((p) => p.manifest.id === plugin.manifest.id);
    persist(
      at === -1 ? [...all, plugin] : all.map((p, i) => (i === at ? plugin : p)),
    );
  },

  patch(id: string, changes: Partial<Omit<InstalledPlugin, "manifest">>): void {
    persist(
      current.map((p) => (p.manifest.id === id ? { ...p, ...changes } : p)),
    );
  },

  remove(id: string): void {
    persist(current.filter((p) => p.manifest.id !== id));
    storage.remove(`${CODE_PREFIX}${id}`);
  },

  /** Keep the verified code so the plugin loads offline and at once. Returns
   * `false` when it is too big or the storage is full — the plugin still works,
   * it is just fetched on each start. */
  cacheCode(id: string, code: string): boolean {
    if (code.length > MAX_CACHED_CODE) {
      storage.remove(`${CODE_PREFIX}${id}`);
      return false;
    }
    return storage.set(`${CODE_PREFIX}${id}`, code);
  },

  cachedCode(id: string): string | undefined {
    return storage.get(`${CODE_PREFIX}${id}`);
  },
};

export type { Capability, PluginManifest };
