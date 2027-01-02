import {
  For,
  Show,
  effect,
  selector,
  signal,
  untrack,
  useContext,
} from "reze-js";
import { NodesContext, NodesDispatchContext } from "~/context/contexts";
import { NodesActionType } from "~/types/actions";
import type { Component } from "~/types/component";
import {
  allPresets,
  saveUserPreset,
  deletePreset,
  hiddenStockCount,
  isUserId,
  presetById,
  presetsDisk,
  presetsDiskProblem,
  restoreStockPresets,
  syncPresets,
  type ConfigPreset,
} from "~/lib/presets";
import { endpointConfigured } from "~/lib/ws";
import { render as localText, t, type LocalText } from "~/lib/i18n";
import { errorText } from "~/lib/local-error";
import { Slot } from "~/components/slot/slot";
import { Icon } from "~/components/ui";
import styles from "../config-panel.module.scss";

export const PresetsTab: Component = () => {
  const nodes = useContext(NodesContext);
  const dispatch = useContext(NodesDispatchContext);
  let presetId = signal<string>();
  let name = signal("");
  let problem = signal<LocalText | undefined>(undefined);
  const isActive = selector(() => presetId);

  // Opening the tab brings the presets and the runner's folder together — but
  // only for a runner the user chose: a page that dialled the default address
  // unasked would knock on 127.0.0.1 of every visitor.
  effect(() => {
    untrack(() => {
      if (endpointConfigured() && presetsDisk() === "idle") void syncPresets();
    });
  });

  // A failed disk is asked again on its own: the failure stays until the
  // answer, or the list below it would jump every time.
  let shown = signal({ disk: presetsDisk(), problem: presetsDiskProblem() });
  effect(() => {
    const now = { disk: presetsDisk(), problem: presetsDiskProblem() };
    untrack(() => {
      if (now.disk !== "syncing" || shown.disk !== "failed") shown = now;
    });
  });

  const applyPreset = (id: string) => {
    const preset = presetById(id);
    if (!preset) return;
    presetId = id;
    dispatch({
      type: NodesActionType.IMPORT,
      payload: preset.nodes.map((n) => ({ ...n })),
    });
  };

  const saveCurrent = () => {
    const trimmed = name.trim();
    if (!trimmed) return;
    const taken = allPresets().some((preset) => preset.name === trimmed);
    if (taken && !window.confirm(t("panel.presets.overwriteAsk"))) return;
    try {
      presetId = saveUserPreset(trimmed, [...nodes]).id;
      name = "";
      problem = undefined;
    } catch (error) {
      problem = errorText(error);
    }
  };

  const remove = (preset: ConfigPreset) => {
    const ask = t("panel.presets.removeAsk", { name: preset.name });
    if (isUserId(preset.id) && !window.confirm(ask)) return;
    deletePreset(preset.id);
  };

  return (
    <div class={styles.presets}>
      <div class={styles.presetSave}>
        <input
          class={styles.presetNameInput}
          placeholder={t("panel.presets.namePlaceholder")}
          aria-label={t("panel.presets.namePlaceholder")}
          value={name}
          onInput={(e) => (name = e.currentTarget.value)}
          onKeyDown={(e) => e.key === "Enter" && saveCurrent()}
        />
        <button
          type="button"
          class={styles.presetSaveBtn}
          disabled={!name.trim()}
          onClick={saveCurrent}
        >
          {t("panel.presets.save")}
        </button>
      </div>
      <Show when={problem}>
        {(text) => <p class={[styles.status, styles.err]}>{localText(text)}</p>}
      </Show>
      <div class={styles.presetDisk} data-state={shown.disk}>
        <span class={styles.presetDiskText}>
          {t(`panel.presets.disk.${shown.disk}`)}
          <Show when={shown.problem}>
            {(problem) => (
              <span class={styles.presetDiskProblem}>{localText(problem)}</span>
            )}
          </Show>
        </span>
        <button
          type="button"
          class={styles.presetDiskSync}
          disabled={presetsDisk() === "syncing"}
          aria-label={t("panel.presets.disk.sync")}
          title={t("panel.presets.disk.sync")}
          onClick={() => void syncPresets()}
        >
          <Icon name="refresh" size={14} />
        </button>
      </div>
      <For each={allPresets()}>
        {(preset) => (
          <div
            class={{
              [styles.preset]: true,
              [styles.active]: isActive(preset.id),
            }}
          >
            <button
              type="button"
              class={styles.presetApply}
              onClick={() => applyPreset(preset.id)}
            >
              <span class={styles.presetName}>{preset.name}</span>
              <span class={styles.presetDesc}>
                {localText(preset.description)}
              </span>
            </button>
            <Slot name="preset.actions" context={{ preset }} />
            <button
              type="button"
              class={styles.presetDelete}
              aria-label={t("panel.presets.removeNamed", {
                name: preset.name,
              })}
              title={t(
                isUserId(preset.id)
                  ? "panel.presets.remove"
                  : "panel.presets.hide",
              )}
              onClick={() => remove(preset)}
            >
              <Icon name="x" size={13} />
            </button>
          </div>
        )}
      </For>
      <Show when={hiddenStockCount() > 0}>
        <button
          type="button"
          class={styles.presetRestore}
          onClick={restoreStockPresets}
        >
          {t("panel.presets.restore", { count: hiddenStockCount() })}
        </button>
      </Show>
    </div>
  );
};
