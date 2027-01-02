import type { PluginManifestSource } from "../../sdk/vite";

/** What the plugin asks for, and why:
 *  - ui:      the "Queue" tab and buttons on the Run, Presets and Code tabs
 *  - storage: the steps survive a reload
 *  - run:     start each step on the runner and wait for it to end
 *  - config:  read the steps' configs, validate them, open them in the editor
 *  - store:   read the editor's stack and follow its changes while a step is open
 *  - i18n:    its own wording, Russian and English
 */
export const manifest: PluginManifestSource = {
  id: "reline.queue",
  name: "Queue",
  version: "1.0.0",
  description: "Queue several configs and run them one after another.",
  descriptions: {
    ru: "Собирает несколько конфигов в очередь и запускает их один за другим.",
    en: "Queue several configs and run them one after another.",
  },
  caps: ["ui", "storage", "run", "config", "store", "i18n"],
};
