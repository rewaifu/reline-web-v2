import { For, Show, computed, useContext } from "reze-js";
import { UiButton } from "~/components/ui";
import { NodesDispatchContext } from "~/context/contexts";
import { NodesActionType } from "~/types/actions";
import type { Component } from "~/types/component";
import { render } from "~/lib/i18n";
import type { Diagnostic } from "~/lib/pipeline";
import styles from "./diagnostic-list.module.scss";

export interface DiagnosticListProps {
  items: readonly Diagnostic[];
  class?: string;
  /** Names the node a finding is about, for lists that span nodes. */
  nameOf?: (uid: string) => string | undefined;
}

const FixButton: Component<{
  uid: string;
  fix: NonNullable<Diagnostic["fix"]>;
}> = (props) => {
  const dispatch = useContext(NodesDispatchContext);
  const apply = () => {
    const payload = { uid: props.uid, options: props.fix.options };
    if (document.activeElement instanceof HTMLElement)
      document.activeElement.blur();
    dispatch({ type: NodesActionType.CHANGE, payload });
  };
  return (
    <UiButton
      class={styles.fix}
      onMouseDown={(e) => e.preventDefault()}
      onClick={apply}
    >
      {render(props.fix.label)}
    </UiButton>
  );
};

/** The findings of the validator, errors first. Severity is carried by a
 * data attribute and by a text marker, never by colour alone. */
export const DiagnosticList: Component<DiagnosticListProps> = (props) => {
  const sorted = computed(
    [...props.items].sort(
      (a, b) => Number(b.severity === "error") - Number(a.severity === "error"),
    ),
  );
  return (
    <Show when={props.items.length > 0}>
      <ul class={[styles.list, props.class]} attr:role="list">
        <For each={sorted}>
          {(item) => (
            <li class={styles.item} data-severity={item.severity}>
              <span class={styles.mark} aria-hidden="true">
                {item.severity === "error" ? "✕" : "!"}
              </span>
              <span class={styles.text}>
                <Show when={item.uid !== undefined && props.nameOf?.(item.uid)}>
                  {(name) => <strong class={styles.node}>{name}: </strong>}
                </Show>
                {render(item.message)}
                <Show when={item.uid !== undefined && item.fix}>
                  {(fix) => <FixButton uid={item.uid!} fix={fix} />}
                </Show>
              </span>
            </li>
          )}
        </For>
      </ul>
    </Show>
  );
};
