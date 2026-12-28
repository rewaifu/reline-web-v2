import { For, Show, useContext } from "reze-js";
import { CopyReport } from "~/components/copy-report/copy-report";
import { AnalysisContext } from "~/context/contexts";
import { runReport } from "~/lib/error-report";
import { describePlace, failureFacts, failureTitle } from "~/lib/failure";
import { render } from "~/lib/i18n";
import { runClient } from "~/lib/run-client";
import type { Component } from "~/types/component";
import styles from "./run-troubles.module.scss";

/** What went wrong with the last run, in words: what happened, where, what the
 * runner knew about it and what to do. The failure first, then the warnings. The
 * journal above tells the same among all the others; here they stay in sight
 * and come with an explanation. */
export const RunTroubles: Component = () => {
  const run = runClient;
  const analysis = useContext(AnalysisContext);
  const failed = () => run.troubles()[0]?.kind === "error";

  return (
    <Show when={run.troubles().length > 0}>
      <section class={styles.troubles} data-kind={failed() ? "error" : "warn"}>
        <For each={run.troubles()}>
          {(trouble) => (
            <div
              class={styles.trouble}
              data-kind={trouble.kind}
              attr:role={trouble.kind === "error" ? "alert" : "status"}
            >
              <span class={styles.mark} aria-hidden="true">
                {trouble.kind === "error" ? "✕" : "!"}
              </span>
              <div class={styles.body}>
                <p class={styles.title}>
                  {render(
                    trouble.failure
                      ? failureTitle(trouble.failure)
                      : trouble.text,
                  )}
                </p>
                <Show
                  when={
                    trouble.failure &&
                    describePlace(trouble.failure.at, run.record()?.config)
                  }
                >
                  {(place) => <p class={styles.fact}>{place}</p>}
                </Show>
                <For
                  each={trouble.failure ? failureFacts(trouble.failure) : []}
                >
                  {(fact) => <p class={styles.fact}>{fact}</p>}
                </For>
                <Show when={trouble.hint}>
                  {(hint) => <p class={styles.hint}>{render(hint)}</p>}
                </Show>
              </div>
            </div>
          )}
        </For>
        <CopyReport
          report={() =>
            runReport({
              troubles: run.troubles(),
              messages: run.messages(),
              record: run.record(),
              current: analysis().config,
            })
          }
        />
      </section>
    </Show>
  );
};
