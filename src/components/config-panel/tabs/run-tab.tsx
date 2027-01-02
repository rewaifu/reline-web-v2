import { effect, For, onCleanup, Show, signal, useContext } from "reze-js";
import {
  AnalysisContext,
  NodesContext,
  NodesDispatchContext,
} from "~/context/contexts";
import { NodesActionType } from "~/types/actions";
import type { Component } from "~/types/component";
import { analyze, type Analysis } from "~/lib/config";
import { pipeline, type Diagnostic } from "~/lib/pipeline";
import { DiagnosticList } from "~/components/diagnostics/diagnostic-list";
import { nodeLabel, nodeRegistry } from "~/lib/nodes";
import {
  locale,
  message,
  render as localText,
  t,
  type MessageDescriptor,
} from "~/lib/i18n";
import { errorText } from "~/lib/local-error";
import { Slot } from "~/components/slot/slot";
import { Icon } from "~/components/ui";
import { runClient, type RunMessage } from "~/lib/run-client";
import { healthUrl, isFinalLinkState, type LinkState } from "~/lib/link-probe";
import {
  checkLink,
  linkChecking,
  linkReport,
  refreshLink,
} from "~/lib/link-status";
import { endpoint, setEndpoint } from "~/lib/ws";
import {
  describeStage,
  formatDownloadProgress,
  formatPhase,
  formatElapsed,
  formatEta,
  formatProgressCounters,
  formatRate,
} from "~/lib/run-format";
import { codeEdited } from "./code-tab";
import { RunTroubles } from "./run-troubles";
import styles from "../config-panel.module.scss";

/** Journal line colour per kind. Module styles are static, so the lookup is
 * built once instead of being recomputed for every line. */
const LOG_LINE_CLASS: Record<RunMessage["kind"], string> = {
  info: styles.runLogInfo,
  ok: styles.runLogOk,
  warn: styles.runLogWarn,
  error: styles.runLogError,
};

/** The click on "Run" that is still being got ready: the runner is asked for
 * the model names, which can take as long as its own network does. The client
 * knows of no run yet, so this is what keeps the panel from looking idle. Owned
 * by the module like the client: the tab may be closed and opened meanwhile. */
let preparing = signal<AbortController | undefined>(undefined);

const CODE_EDITED: Diagnostic[] = [
  { code: "code.edited", severity: "warn", message: "panel.run.codeEdited" },
];

/** Two presses closer than this are one: nobody has read the new label yet. */
const SAME_PRESS_MS = 700;

/** Somebody is back at the page, or the network is. */
const RETURNS = ["visibilitychange", "focus", "online"];

/** How a link state is drawn: the dot's colour says whether to wait, to act or
 * that all is well. */
const linkTone = (state: LinkState): "ok" | "wait" | "bad" | "unsure" => {
  if (state === "online") return "ok";
  if (isFinalLinkState(state)) return "bad";
  if (state === "unverified") return "unsure";
  return "wait";
};

export const RunTab: Component = () => {
  const nodes = useContext(NodesContext);
  const dispatch = useContext(NodesDispatchContext);
  // the client belongs to the module, not to this component: the tab unmounts
  // whenever the user looks at another one, and the socket is the only thing
  // that closes on the way out — the run itself survives detached on the
  // server (WS_API.md) and the client re-attaches by run_id
  const run = runClient;
  const analysis = useContext(AnalysisContext);

  /** “Upscale (node 2)”: two nodes of one type have to be told apart. */
  const nameOf = (uid: string | undefined): string | undefined => {
    const index = nodes.findIndex((node) => node.uid === uid);
    if (index === -1) return undefined;
    const { name, type } = nodes[index];
    return t("failure.place.node", {
      name: name ?? nodeLabel(type),
      number: index + 1,
    });
  };

  let typed = signal(endpoint());
  const complete = () => healthUrl(typed) !== undefined;
  const applyAddress = () => {
    if (!complete()) return;
    setEndpoint(typed);
    typed = endpoint();
  };

  const connect = async () => {
    applyAddress();
    const url = endpoint();
    // what the last run left behind says nothing about this one
    run.clearMessages();
    const mine = new AbortController();
    preparing = mine;
    try {
      await launch(url, mine.signal);
    } finally {
      if (preparing === mine) preparing = undefined;
    }
  };

  /** Each node type may adjust its node before the run (the upscale looks up the
   * link of its model); the store is updated too, so the corrected value stays
   * visible.
   * A failed preparation (mdb unreachable) must not block the run: the node goes
   * out with what is typed, and `notes` tells the journal so. */
  const prepareNodes = async (cancelled: AbortSignal) => {
    // what is typed during the preparation is for the next run
    const list = nodes.map((node) => ({
      ...node,
      options: { ...node.options },
    }));
    const notes: { kind: "info" | "warn"; text: MessageDescriptor }[] = [];
    for (const node of list) {
      const prepare = nodeRegistry.get(node.type)?.prepare;
      if (prepare === undefined || node.enabled === false) continue;
      const name = nameOf(node.uid) ?? nodeLabel(node.type);
      try {
        const patch = await prepare(node, (finding) => {
          const text = message("diag.at", {
            node: name,
            finding: typeof finding === "string" ? message(finding) : finding,
          });
          notes.push({ kind: "info", text });
        });
        // taken back meanwhile: the stack is left as it is
        if (cancelled.aborted) break;
        if (patch === undefined) continue;
        const now = nodes.find(({ uid }) => uid === node.uid)?.options;
        const untouched = Object.entries(node.options).every(
          ([key, value]) => now?.[key] === value,
        );
        if (untouched)
          dispatch({
            type: NodesActionType.CHANGE,
            payload: { uid: node.uid, options: patch },
          });
        Object.assign(node.options, patch);
      } catch (error) {
        const detail = errorText(error);
        const text = message("run.prepareFailed", { node: name, detail });
        notes.push({ kind: "warn", text });
      }
      if (cancelled.aborted) break;
    }
    return { list, notes };
  };

  /** An error stops the run here, each reason in the journal. */
  const refuse = ({ errors, diagnostics }: Analysis) => {
    run.report("error", message("run.refused", { count: String(errors) }));
    for (const { severity, uid, message: finding } of diagnostics) {
      if (severity !== "error") continue;
      const node = nameOf(uid);
      run.report(
        "error",
        node === undefined
          ? finding
          : message("diag.at", {
              node,
              finding: typeof finding === "string" ? message(finding) : finding,
            }),
      );
    }
  };

  const launch = async (url: string, cancelled: AbortSignal) => {
    const { list, notes } = await prepareNodes(cancelled);
    if (cancelled.aborted) return;
    const checked = analyze(list);
    const refused = checked.errors > 0;
    if (!refused) {
      // last word to plugins: they may rewrite the config on its way out
      const config = await pipeline.applyAsync(checked.config, list);
      if (cancelled.aborted) return;
      const uids = list.map(({ uid }) => uid);
      if (!run.start(url, config, uids)) {
        run.report("error", "run.overtaken");
        return;
      }
    }
    // after the start, which empties the journal
    for (const { kind, text } of notes) run.report(kind, text);
    if (refused) refuse(checked);
  };

  let lastPress = -Infinity;
  const stop = (click: MouseEvent) => {
    // The second half of a double click or a double tap on “Stop” is not a
    // change of mind. By the clock: `detail` is always 1 in Safari on iOS. A
    // press that is ignored counts too, or a series of them gets through.
    const again = click.timeStamp - lastPress < SAME_PRESS_MS;
    lastPress = click.timeStamp;
    if (run.stopAsked()) {
      if (!again) run.giveUp();
      return;
    }
    if (preparing === undefined) {
      run.stop();
      return;
    }
    preparing.abort();
    preparing = undefined;
    run.report("ok", "run.cancelledEarly");
  };

  const phase = run.phase;
  const busy = () =>
    phase() === "connecting" ||
    phase() === "running" ||
    phase() === "recovering" ||
    phase() === "stopping";
  const taken = () => preparing !== undefined || busy();
  const canMoveToNewAddress = () =>
    (phase() === "connecting" || phase() === "recovering") &&
    typed.trim() !== run.record()?.url;
  // The link is asked about while the tab is open: when it opens, as the
  // address is typed (after a pause — a keystroke is not a question), and when
  // a run ends. While a run is going the client asks it itself, on every retry.
  effect(() => {
    const url = typed.trim();
    if (!url || (busy() && !canMoveToNewAddress())) return;
    const timer = window.setTimeout(() => void checkLink(url), 700);
    onCleanup(() => window.clearTimeout(timer));
  });
  // meanwhile a run may have been started or stopped from another device
  let returned = 0;
  const onReturn = () => {
    window.clearTimeout(returned);
    returned = window.setTimeout(() => {
      const url = typed.trim();
      if (url && !taken() && !document.hidden) void refreshLink(url);
    }, 700);
  };
  for (const event of RETURNS) window.addEventListener(event, onReturn);
  onCleanup(() => {
    window.clearTimeout(returned);
    for (const event of RETURNS) window.removeEventListener(event, onReturn);
  });
  /** The newest report, if it is about the address in the field. */
  const link = () => {
    const report = linkReport();
    return report !== undefined && report.url === typed.trim()
      ? report
      : undefined;
  };
  /** Off while there is nothing to go back to. Only the runner can tell that: one
   * that is out of reach may have a run. */
  const canResume = () => {
    const report = link();
    const free =
      report === undefined ||
      (report.state === "online" && report.busy === false);
    return canMoveToNewAddress() || (!taken() && (run.leftBehind() || !free));
  };

  const stageText = () => {
    // the runner may still be working, or be out of reach: the click was heard
    if (run.stopAsked()) return t("run.stopping");
    if (phase() === "connecting" || phase() === "recovering")
      return t("panel.run.connecting");
    const current = run.progress();
    return current === undefined ? t("run.preparing") : describeStage(current);
  };
  // a bar with neither a percent nor a stage yet is "working, size unknown":
  // a strip frozen at 0 % would read as "stuck"
  const indeterminate = () => {
    const current = run.progress();
    return (
      current === undefined ||
      (current.percent === 0 && current.stage === undefined)
    );
  };
  const chips = () => {
    const current = run.progress();
    if (current === undefined) return [];
    // a download counts bytes, every other stage counts items
    const counters =
      formatDownloadProgress(current) ?? formatProgressCounters(current);
    return [
      // the phase first: the bar restarts when it changes, and the chip is
      // what says why (preprocessors done, images begin)
      formatPhase(current),
      counters,
      formatRate(current),
      formatEta(current),
      formatElapsed(current),
    ].filter((chip): chip is string => chip !== undefined);
  };

  return (
    <div class={styles.run}>
      <label class={styles.runLabel} for="run-endpoint">
        {t("panel.run.address")}
      </label>
      <input
        id="run-endpoint"
        class={styles.runInput}
        value={typed}
        onInput={(e) => {
          typed = e.currentTarget.value;
          if (e.inputType === "insertFromPaste") applyAddress();
        }}
        onBlur={() => {
          if (typed.trim() !== endpoint()) applyAddress();
        }}
        onKeyDown={(e) => {
          if (e.key === "Enter") e.currentTarget.blur();
        }}
        spellcheck={false}
      />
      <div class={styles.runControls}>
        <button
          type="button"
          class={styles.runBtn}
          disabled={taken() || !complete()}
          onClick={connect}
        >
          {t("panel.run.start")}
        </button>
        <button
          type="button"
          class={styles.runBtn}
          disabled={!canResume() || !complete()}
          onClick={() => {
            applyAddress();
            run.recover();
          }}
        >
          {t("panel.run.resume")}
        </button>
        <button
          type="button"
          class={[styles.runBtn, styles.runStop]}
          disabled={!taken()}
          data-wide={t("panel.run.giveUp")}
          // a held Enter presses over and over, at the pace set in the system
          onKeyDown={(e) => {
            if (e.key === "Enter" && e.repeat) e.preventDefault();
          }}
          onClick={stop}
        >
          {run.stopAsked() ? t("panel.run.giveUp") : t("panel.run.stop")}
        </button>
      </div>
      <Slot
        name="run.controls"
        context={{ addressReady: complete, applyAddress }}
      />
      <div
        class={styles.runLink}
        data-tone={link() === undefined ? "none" : linkTone(link()!.state)}
        attr:role="status"
      >
        <span class={styles.runLinkDot} aria-hidden="true" />
        <div class={styles.runLinkText}>
          <Show
            when={link()}
            fallback={
              <span class={styles.runLinkState}>
                {linkChecking() ? t("link.checking") : t("link.unchecked")}
              </span>
            }
          >
            {(report) => (
              <>
                <span class={styles.runLinkState}>
                  {t(`link.state.${report.state}`)}
                </span>
                <Show
                  when={report.state === "online" && report.busy === true}
                  fallback={
                    <Show when={report.state !== "online"}>
                      <span class={styles.runLinkHint}>
                        {t(`link.hint.${report.state}`)}
                      </span>
                    </Show>
                  }
                >
                  <span class={styles.runLinkHint}>
                    {t("link.busy", { run: report.runId ?? "" })}
                  </span>
                </Show>
              </>
            )}
          </Show>
        </div>
        <button
          type="button"
          class={styles.runLinkCheck}
          disabled={linkChecking() || !typed.trim()}
          aria-label={t("link.check")}
          title={t("link.check")}
          onClick={() => void checkLink(typed.trim())}
        >
          <Icon name="refresh" size={14} />
        </button>
      </div>
      <Show when={!taken() && codeEdited()}>
        <DiagnosticList items={CODE_EDITED} />
      </Show>
      <Show when={!taken() && analysis().diagnostics.length > 0}>
        <div class={styles.runFindings}>
          <p class={styles.runFindingsTitle}>
            {t("diag.title")}
            <Show when={analysis().errors > 0}>
              {" · "}
              {t("diag.errors", { count: analysis().errors })}
            </Show>
            <Show when={analysis().warnings > 0}>
              {" · "}
              {t("diag.warnings", { count: analysis().warnings })}
            </Show>
          </p>
          <DiagnosticList items={analysis().diagnostics} nameOf={nameOf} />
        </div>
      </Show>
      <Show when={run.runId() !== undefined}>
        <p class={styles.runId}>
          {t("panel.run.runId", { run: run.runId() ?? "" })}
        </p>
      </Show>
      <Show when={preparing !== undefined}>
        <p class={styles.runStage}>{t("run.preparing")}</p>
      </Show>
      <Show when={busy()}>
        <div
          class={{
            [styles.runBar]: true,
            [styles.runBarIndeterminate]: indeterminate(),
          }}
          attr:role="progressbar"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={run.progress()?.percent ?? 0}
          aria-valuetext={stageText()}
        >
          <div
            class={styles.runBarFill}
            style={{ width: `${run.progress()?.percent ?? 0}%` }}
          />
        </div>
        <p class={styles.runStage}>{stageText()}</p>
        <Show when={chips().length > 0}>
          <div class={styles.runMetrics}>
            <For each={chips()} keyed={false}>
              {(chip) => <span class={styles.runChip}>{chip}</span>}
            </For>
          </div>
        </Show>
      </Show>
      <Show when={run.messages().length > 0}>
        <div class={styles.runLogBox}>
          <div class={styles.runLogHead}>
            <span class={styles.runLogTitle}>{t("panel.run.journal")}</span>
            <button
              type="button"
              class={styles.runLogClear}
              aria-label={t("panel.run.clearJournal")}
              onClick={() => run.clearMessages()}
            >
              <Icon name="x" size={13} />
            </button>
          </div>
          <div class={styles.runLog}>
            <div>
              <For each={run.messages()}>
                {(message) => (
                  <p class={[styles.runLogLine, LOG_LINE_CLASS[message.kind]]}>
                    <span class={styles.runLogTime}>
                      {new Date(message.at).toLocaleTimeString(
                        locale() === "ru" ? "ru-RU" : "en-GB",
                      )}
                    </span>
                    {localText(message.text)}
                  </p>
                )}
              </For>
            </div>
          </div>
        </div>
      </Show>
      <RunTroubles />
    </div>
  );
};
