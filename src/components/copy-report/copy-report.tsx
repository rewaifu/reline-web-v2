import { computed, signal } from "reze-js";
import type { Component } from "~/types/component";
import { Icon, UiButton } from "~/components/ui";
import { copyText } from "~/lib/clipboard";
import { t } from "~/lib/i18n";
import styles from "./copy-report.module.scss";

export interface CopyReportProps {
  /** Called when the text is needed: what it describes may still be changing. */
  report: () => string;
}

const COPIED_MS = 2000;

/** How a failure gets to the developer: one button that copies the report, and
 * the report itself — to read before it is sent, and to select by hand where
 * the browser does not let a page copy. */
export const CopyReport: Component<CopyReportProps> = (props) => {
  let open = signal(false);
  let copied = signal(false);
  let refused = signal(false);
  let textEl: HTMLPreElement | undefined;
  const text = computed(open ? props.report() : "");

  const copy = async () => {
    copied = await copyText(props.report());
    refused = !copied;
    if (copied) {
      window.setTimeout(() => (copied = false), COPIED_MS);
      return;
    }
    open = true;
    // the text is on the page only after the writes above have been rendered
    await Promise.resolve();
    if (textEl !== undefined) getSelection()?.selectAllChildren(textEl);
  };

  return (
    <div class={styles.report}>
      <UiButton onClick={copy}>
        <Icon name={copied ? "check" : "copy"} size={14} />
        <span>{copied ? t("failure.copied") : t("failure.copyReport")}</span>
      </UiButton>
      <p class={styles.note} data-refused={refused} attr:role="status">
        {refused ? t("failure.copyFailed") : t("failure.reportNote")}
      </p>
      <details
        class={styles.details}
        open={open}
        onToggle={(e) => (open = e.currentTarget.open)}
      >
        <summary class={styles.summary}>{t("failure.details")}</summary>
        <pre class={styles.text} ref={(el) => (textEl = el)}>
          {text}
        </pre>
      </details>
    </div>
  );
};
