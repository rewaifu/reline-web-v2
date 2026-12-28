import { computed, onCleanup, Show, signal, useContext } from "reze-js";
import { highlightJson } from "~/lib/highlight-json";
import {
  AnalysisContext,
  NodesContext,
  NodesDispatchContext,
} from "~/context/contexts";
import { NodesActionType } from "~/types/actions";
import type { Component } from "~/types/component";
import { allPresets, presetById } from "~/lib/presets";
import { copyText } from "~/lib/clipboard";
import { parseConfig } from "~/lib/config";
import { errorText, LocalError } from "~/lib/local-error";
import {
  modelsStale,
  modelUrl,
  preloadModelNames,
  resolveModelName,
} from "~/lib/model-db";
import {
  convertToStack,
  isLegacyConfig,
  type LegacyMigration,
} from "~/lib/convert";
import { unlinkedModels } from "~/lib/convert/upscale";
import { sanitizeNodes } from "~/lib/node-shape";
import type { PureConfig, PureNode, StackNode } from "~/types/node";
import { message, render as localText, t, type LocalText } from "~/lib/i18n";
import { Icon, UiSelect } from "~/components/ui";
import styles from "../config-panel.module.scss";

/** Pipeline JSON, tokenized by sugar-high's JSON grammar (lang entry only —
 * the full registry would pull in every language for one format) and rendered
 * as lean markup by `highlightJson`. */
const HighlightedJson: Component<{ code: string }> = (props) => {
  const html = computed(highlightJson(props.code));
  return (
    <pre class={styles.codeView}>
      {/* `highlightJson` escapes the source (`<` → `&lt;`) and the input is our
       * own pretty-printed config, so the generated markup is safe here. */}
      <code innerHTML={html} />
    </pre>
  );
};

/** Editable code view: a transparent textarea stacked on the highlight layer,
 * so the caret and selection live in the field while the glyphs come from
 * sugar-high. Both layers share one grid cell and one scroll container. The
 * layer gives the height: its extra newline makes a last empty line count. */
const CodeEditor: Component<{
  value: string;
  onInput: (value: string) => void;
}> = (props) => {
  return (
    <div class={styles.codeStack}>
      <HighlightedJson code={`${props.value}\n`} />
      <textarea
        class={styles.codeInput}
        value={props.value}
        onInput={(e) => props.onInput(e.currentTarget.value)}
        spellcheck={false}
        aria-label={t("panel.code.json")}
      />
    </div>
  );
};

/** What a legacy import rewrote, for the status line (nothing when the config
 * was already current).
 *
 * The details are joined into the message when the import finishes: they
 * describe one past action, and the line they appear on is replaced by the
 * next action — unlike a journal line, which stays readable for the session. */
const legacyNotice = (
  migration: LegacyMigration | undefined,
): LocalText | undefined => {
  if (migration === undefined) return undefined;
  const parts: string[] = [];
  if (migration.models.length > 0) {
    parts.push(
      t("panel.legacy.models", {
        names: migration.models.map((m) => `${m.to}`).join(", "),
      }),
    );
  }
  if (migration.downloads.length > 0) {
    const urls = migration.downloads.filter((n) => modelUrl(n) !== undefined);
    const missing = migration.downloads.filter(
      (n) => modelUrl(n) === undefined,
    );
    if (urls.length > 0) {
      parts.push(t("panel.legacy.urls", { names: urls.join(", ") }));
    }
    if (missing.length > 0 && !modelsStale()) {
      parts.push(t("panel.legacy.missing", { names: missing.join(", ") }));
    }
  }
  if (migration.unarchives.length > 0) {
    parts.push(
      t("panel.legacy.unarchives", {
        names: migration.unarchives.join(", "),
      }),
    );
  }
  if (parts.length === 0) return undefined;
  return message("panel.legacy.notice", { details: parts.join("; ") });
};

/** A config read against the model list as it is now, and the models of a
 * legacy one that list gave no link for. */
const readNodes = (config: PureConfig | PureNode[]) => {
  const found: { migration?: LegacyMigration } = {};
  const nodes = convertToStack(config, {
    urlOf: modelUrl,
    onLegacy: (m) => (found.migration = m),
  });
  const unlinked = unlinkedModels(
    isLegacyConfig(config) ? sanitizeNodes(nodes) : [],
  );
  return { nodes, migration: found.migration, unlinked };
};

let waiting = signal(false);
let status = signal<{ ok: boolean; parts: LocalText[] } | undefined>(undefined);
let attempt = 0;
let editing = signal(false);
let draft = signal<string | undefined>(undefined);
let draftBase = "";

const dropImport = () => {
  attempt += 1;
  waiting = false;
};

/** An edit that is not applied: a run goes without it. */
export const codeEdited = () => draft !== undefined;

const closeEditor = () => {
  editing = false;
  draft = undefined;
};

/** A `stackKey` with the model names the editor settles on: once the list is
 * there it replaces a typed name by the nearest one, which is no edit. */
const settledKey = async (key: string): Promise<string> => {
  if (modelsStale()) return key;
  const stack = JSON.parse(key) as Pick<StackNode, "options">[];
  for (const { options } of stack)
    if (options.is_own_model === false && typeof options.model === "string")
      options.model = (await resolveModelName(options.model))?.name;
  return JSON.stringify(stack);
};

export const CodeTab: Component = () => {
  const nodes = useContext(NodesContext);
  const dispatch = useContext(NodesDispatchContext);
  // one-time snapshot: the select below reads allPresets() reactively
  let presetId = signal(allPresets()[0]?.id ?? "");
  let copied = signal(false);
  // the line is about the visit it appeared in, unless an import is still going
  onCleanup(() => {
    if (!waiting) status = undefined;
  });

  // the app-wide analysis: the same text the run sends, and the report of a
  // node that could not be built — it must show next to the code too
  const analysis = useContext(AnalysisContext);
  const code = () => analysis().text;
  const shownText = () => draft ?? code();

  const stackKey = () =>
    JSON.stringify(
      nodes.map((node) => ({
        ...node,
        collapsed: undefined,
        options: { ...node.options, model_url: undefined },
      })),
    );
  const convertFailures = () =>
    analysis().diagnostics.filter(
      (d) => d.code === "node.convert" && d.severity === "error",
    );

  const applyPreset = (id: string) => {
    const preset = presetById(id);
    if (!preset) return;
    if (codeEdited() && !window.confirm(t("panel.code.dropAsk"))) return;
    dropImport();
    presetId = id;
    dispatch({
      type: NodesActionType.IMPORT,
      payload: preset.nodes.map((n) => structuredClone(n)),
    });
    closeEditor();
    status = {
      ok: true,
      parts: [message("panel.status.presetApplied", { name: preset.name })],
    };
  };

  /** Parses and dispatches a config, migrating the pre-preprocess format on
   * the way: a legacy one names its models by path and keeps the download /
   * unarchive nodes inside the pipeline, so their links have to come from the
   * model list. Only a legacy config with a link still to find waits for that
   * list, and only while there is no fresh one; it is converted again after. */
  const importConfig = async (
    read: () => string | Promise<string>,
    success: (migration: LegacyMigration | undefined) => LocalText[],
  ) => {
    dropImport();
    const mine = attempt;
    try {
      const text = await read();
      if (mine !== attempt) return;
      const config = parseConfig(text);
      let imported = readNodes(config);
      if (imported.nodes.length === 0)
        throw new LocalError(message("panel.status.noNodes"));
      const lacksLink =
        imported.unlinked.downloaded.length + imported.unlinked.mounted.length >
        0;
      if (lacksLink && modelsStale()) {
        const before = stackKey();
        status = undefined;
        waiting = true;
        await preloadModelNames();
        const [was, is] = [
          await settledKey(before),
          await settledKey(stackKey()),
        ];
        if (mine !== attempt) return;
        waiting = false;
        if (is !== was)
          throw new LocalError(message("panel.legacy.stackChanged"));
        imported = readNodes(config);
      }
      dispatch({ type: NodesActionType.IMPORT, payload: imported.nodes });
      closeEditor();
      const parts = success(imported.migration);
      if (modelsStale()) {
        const { downloaded, mounted } = imported.unlinked;
        if (downloaded.length > 0)
          parts.push(
            message("panel.legacy.linkAtRun", { names: downloaded.join(", ") }),
          );
        if (mounted.length > 0)
          parts.push(
            message("panel.legacy.noList", { names: mounted.join(", ") }),
          );
      }
      status = { ok: true, parts };
    } catch (error) {
      if (mine !== attempt) return;
      status = { ok: false, parts: [errorText(error)] };
    }
  };

  const startEdit = () => {
    dropImport();
    status = undefined;
    editing = true;
  };

  /** The status line: what happened, then what the import rewrote. */
  const statusParts = (
    head: LocalText,
    migration: LegacyMigration | undefined,
  ): LocalText[] => {
    const notice = legacyNotice(migration);
    return notice === undefined ? [head] : [head, notice];
  };

  const applyDraft = () => {
    const nodesChanged = codeEdited() && stackKey() !== draftBase;
    if (nodesChanged && !window.confirm(t("panel.code.replaceAsk"))) return;
    draftBase = stackKey();
    return importConfig(shownText, (migration) =>
      statusParts("panel.status.applied", migration),
    );
  };

  const importFile = (file: File) => {
    if (codeEdited() && !window.confirm(t("panel.code.dropAsk"))) return;
    return importConfig(
      () => file.text(),
      (migration) =>
        statusParts(
          message("panel.status.imported", { name: file.name }),
          migration,
        ),
    );
  };

  const copyCode = async () => {
    copied = await copyText(shownText());
    if (!copied) {
      status = { ok: false, parts: ["panel.status.copyFailed"] };
      return;
    }
    // an old failure is no news after a copy that worked; what an import
    // rewrote still is
    if (status?.ok === false) status = undefined;
    setTimeout(() => (copied = false), 2000);
  };

  const downloadCode = () => {
    const blob = new Blob([shownText()], { type: "application/json" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = "config.json";
    a.click();
    URL.revokeObjectURL(url);
  };

  return (
    <div class={styles.code}>
      <div class={styles.codeHeader}>
        <div class={styles.presetSelect}>
          <span class={styles.presetLabel}>{t("panel.presets.label")}</span>
          <UiSelect
            class={styles.presetTrigger}
            ariaLabel={t("panel.presets.aria")}
            value={presetId}
            items={allPresets().map((p) => p.id)}
            itemLabel={(id) => presetById(id)?.name ?? ""}
            onChange={applyPreset}
          />
        </div>
        <div class={styles.actions}>
          <Show
            when={!editing}
            fallback={
              <>
                <button
                  type="button"
                  class={styles.action}
                  aria-label={t("panel.code.apply")}
                  title={t("panel.code.apply")}
                  onClick={applyDraft}
                >
                  <Icon name="check" size={16} />
                </button>
                <button
                  type="button"
                  class={styles.action}
                  aria-label={t("panel.code.cancel")}
                  title={t("panel.code.cancel")}
                  onClick={() => {
                    dropImport();
                    closeEditor();
                    status = undefined;
                  }}
                >
                  <Icon name="x" size={16} />
                </button>
              </>
            }
          >
            <button
              type="button"
              class={styles.action}
              aria-label={t("panel.code.edit")}
              title={t("panel.code.edit")}
              onClick={startEdit}
            >
              <Icon name="pencil" size={16} />
            </button>
          </Show>
          <label
            class={styles.action}
            aria-label={t("panel.code.import")}
            title={t("panel.code.importTitle")}
          >
            <Icon name="upload" size={16} />
            <input
              type="file"
              accept=".json,application/json"
              hidden
              onInput={(e) => {
                const file = e.currentTarget.files?.[0];
                if (file) void importFile(file);
                e.currentTarget.value = "";
              }}
            />
          </label>
          <button
            type="button"
            class={styles.action}
            aria-label={t("panel.code.copy")}
            title={t("panel.code.copy")}
            onClick={copyCode}
          >
            {copied ? (
              <Icon name="check" size={16} />
            ) : (
              <Icon name="copy" size={16} />
            )}
          </button>
          <button
            type="button"
            class={styles.action}
            aria-label={t("panel.code.download")}
            title={t("panel.code.downloadTitle")}
            onClick={downloadCode}
          >
            <Icon name="download" size={16} />
          </button>
        </div>
      </div>
      <Show
        when={editing}
        fallback={
          <div class={styles.codeShell}>
            <HighlightedJson code={code()} />
          </div>
        }
      >
        <div class={styles.codeShell}>
          <CodeEditor
            value={shownText()}
            onInput={(v) => {
              dropImport();
              if (draft === undefined) draftBase = stackKey();
              draft = v === code() ? undefined : v;
            }}
          />
        </div>
      </Show>
      <Show when={convertFailures().length > 0}>
        <p class={[styles.status, styles.err]}>
          {t("panel.code.issues", {
            nodes: convertFailures()
              .map((d) => localText(d.message))
              .join("; "),
          })}
        </p>
      </Show>
      <Show when={waiting}>
        <p class={styles.status} attr:role="status">
          {t("panel.legacy.waiting")}
        </p>
      </Show>
      <Show when={status}>
        {(s) => (
          <p
            class={{
              [styles.status]: true,
              [styles.ok]: s.ok,
              [styles.err]: !s.ok,
            }}
          >
            {s.parts.map(localText).join(" — ")}
          </p>
        )}
      </Show>
    </div>
  );
};
