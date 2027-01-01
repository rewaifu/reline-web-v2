import {
  For,
  computed,
  effect,
  splitProps,
  onCleanup,
  signal,
  untrack,
  type JSX,
} from "reze-js";
import type { Component } from "~/types/component";
import { Tabs } from "@rebase-ui/reze/tabs";
import { render, t, type LocalText } from "~/lib/i18n";
import { UiSelect } from "../select/select";
import { fitTabs } from "./fit";
import styles from "./tabs.module.scss";

export interface UiTabDef {
  value: string;
  /** Not formatted text: the label has to follow the language, and a tab list
   * is often a module-level constant. A dictionary key, or `raw()` for a
   * plugin's. */
  label: LocalText;
}

export interface UiTabsProps {
  value: string;
  onChange: (value: string) => void;
  tabs: readonly UiTabDef[];
  /** Tabs that leave a narrow row last, the first the very last. */
  keep?: readonly string[];
  content: (value: string) => JSX.Element;
  /** A button after the tabs and their menu, there whatever tab is open. */
  rowEnd?: JSX.Element;
  class?: string;
}

const sameSet = (a: ReadonlySet<number> | undefined, b: ReadonlySet<number>) =>
  a !== undefined && a.size === b.size && [...b].every((i) => a.has(i));

/**
 * One row of tabs. What does not fit (plugins add their own, the panel is
 * narrow) moves into a burger menu at the end of the row; the selected tab
 * always stays on the row, so choosing one from the menu swaps it in. Tabs are
 * measured at their natural width while all of them stay mounted — the ones
 * in the menu are only taken out of the flow, so they keep their place in the
 * tab list for the roving focus and the panel wiring.
 */
export const UiTabs: Component<UiTabsProps> = (props) => {
  const [, rest] = splitProps(props, [
    "value",
    "onChange",
    "tabs",
    "keep",
    "content",
    "rowEnd",
    "class",
  ]);
  // indexes kept on the row; undefined until measured (everything shows)
  let kept = signal<ReadonlySet<number> | undefined>(undefined);
  let strip: HTMLDivElement | undefined;
  let list: HTMLDivElement | undefined;
  let burger: HTMLButtonElement | undefined;

  const onRow = (index: number) => kept?.has(index) ?? true;
  const overflow = computed(
    props.tabs.flatMap((tab, i) => (onRow(i) ? [] : [tab])),
  );
  const labelOf = (value: string) => {
    const tab = props.tabs.find((candidate) => candidate.value === value);
    return tab === undefined ? value : render(tab.label);
  };

  const indexOf = (value: string) =>
    props.tabs.findIndex((tab) => tab.value === value);

  const measure = () => {
    if (strip === undefined || list === undefined || burger === undefined)
      return;
    const triggers = [...list.querySelectorAll<HTMLElement>('[role="tab"]')];
    const gap = parseFloat(getComputedStyle(list).columnGap) || 0;
    const end = burger.nextElementSibling?.getBoundingClientRect().width;
    const next = fitTabs({
      widths: triggers.map((trigger) => trigger.offsetWidth),
      active: indexOf(props.value),
      keep: (props.keep ?? []).map(indexOf).filter((index) => index !== -1),
      available: strip.clientWidth - (end === undefined ? 0 : end + gap),
      gap,
      menu: burger.offsetWidth,
    });
    if (!sameSet(kept, next)) kept = next;
  };

  // the strip or a tab changes size (window, fonts, wording), a tab comes or goes
  const observer = new ResizeObserver(measure);
  onCleanup(() => observer.disconnect());

  // a tab chosen from the menu comes to the row; a click on one that is there
  // must not move the tabs under the pointer
  effect(() => {
    const selected = indexOf(props.value);
    untrack(() => {
      if (!onRow(selected)) measure();
    });
  });

  return (
    <Tabs.Root
      {...rest}
      class={[styles.tabs, props.class]}
      value={props.value}
      onValueChange={(value) => props.onChange(value)}
    >
      <div
        ref={(el) => {
          strip = el;
          observer.observe(el);
        }}
        class={styles.strip}
      >
        <Tabs.List ref={(el) => (list = el)} class={styles.list}>
          <For each={props.tabs}>
            {(tab, index) => (
              <Tabs.Tab
                ref={(el) => observer.observe(el, { box: "border-box" })}
                value={tab.value}
                class={styles.trigger}
                // out of the flow, unfocusable and skipped by the arrow keys
                disabled={!onRow(index)}
                data-overflow={onRow(index) ? undefined : ""}
              >
                {/* the tab reads its children once: the fragment's binding is
                    what follows a language switch */}
                <>{render(tab.label)}</>
              </Tabs.Tab>
            )}
          </For>
        </Tabs.List>
        <UiSelect
          ref={(el) => (burger = el)}
          variant="icon"
          // measured while idle, so it stays in the DOM and only leaves the flow
          data-idle={overflow.length === 0 ? "" : undefined}
          value={null}
          items={overflow.map((tab) => tab.value)}
          itemLabel={labelOf}
          onChange={props.onChange}
          ariaLabel={t("ui.moreTabs")}
        />
        {props.rowEnd}
      </div>
      <Tabs.Panel value={props.value} class={styles.content}>
        {/* the panel reads its children once: the fragment's own binding is what
            follows the selected value */}
        <>{props.content(props.value)}</>
      </Tabs.Panel>
    </Tabs.Root>
  );
};
