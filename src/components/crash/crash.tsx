import { CopyReport } from "~/components/copy-report/copy-report";
import type { Component } from "~/types/component";
import { crashReport, errorDetail } from "~/lib/error-report";
import { t } from "~/lib/i18n";
import { readStack, stackKey } from "~/lib/stack-record";
import { storage } from "~/lib/storage";
import { endpoint } from "~/lib/ws";
import styles from "./crash.module.scss";

/** Rendered by the workspace error boundary.
 *
 * An uncaught error costs one subtree, and this screen names it — the stack is
 * what makes the next report fixable.
 *
 * There is no "try again" button: a reset only rebuilds what can be rebuilt,
 * and a component that threw on its own state does not come back that way. A
 * reload always does. */
export interface CrashProps {
  error: () => unknown;
}

export interface BrokenPartProps extends CrashProps {
  /** What the user is left without, and what still works. */
  text: string;
}

/** Stands where a part of the page threw — a tab, a node's form — while the
 * rest of the page goes on. An empty place would say nothing to the user and
 * give nothing to the developer. */
export const BrokenPart: Component<BrokenPartProps> = (props) => (
  <div class={styles.part} attr:role="alert">
    <p class={styles.partText}>{props.text}</p>
    <CopyReport report={() => crashReport(props.error())} />
  </div>
);

/** Drop the saved tree: a crashed workspace is most often crashed *by* the
 * config it loaded, and a plain reload would only crash again. Exported
 * without the reload so a test can check what it clears. */
export const clearStoredNodes = (): void => {
  const now = Date.now();
  const last = readStack(endpoint())?.changedAt ?? 0;
  // storage unavailable (private mode): the reload still gets a fresh tree
  storage.setJson(stackKey(endpoint()), {
    // or the same tree would come back from the runner's disk
    changedAt: Math.max(now, last + 1),
    usedAt: now,
  });
  // the page takes it too, or it may still write the old tree on its way out
  window.dispatchEvent(new Event("storage"));
};

export const Crash: Component<CrashProps> = (props) => {
  const resetNodes = () => {
    if (!window.confirm(t("chrome.crash.resetNodesAsk"))) return;
    clearStoredNodes();
    window.location.reload();
  };

  return (
    <div class={styles.crash} attr:role="alert">
      <p class={styles.title}>{t("chrome.crash.title")}</p>
      <p class={styles.hint}>{t("chrome.crash.hint")}</p>
      <pre class={styles.detail}>{errorDetail(props.error())}</pre>
      <div class={styles.actions}>
        <button
          type="button"
          class={styles.button}
          onClick={() => window.location.reload()}
        >
          {t("chrome.crash.reload")}
        </button>
        <button type="button" class={styles.button} onClick={resetNodes}>
          {t("chrome.crash.resetNodes")}
        </button>
      </div>
      <CopyReport report={() => crashReport(props.error())} />
    </div>
  );
};
