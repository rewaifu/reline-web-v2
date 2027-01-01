import {
  For,
  Portal,
  Show,
  createUniqueId,
  onCleanup,
  splitProps,
  signal,
} from "reze-js";
import type { Component } from "~/types/component";
import { Icon, type IconName } from "../icon";
import styles from "./select.module.scss";
import { createDismissOnOutside } from "../create-dismiss-on-outside";
import { createMenuPosition } from "../menu-position";
import { t } from "~/lib/i18n";

export interface UiSelectProps {
  value: string | null;
  onChange: (value: string) => void;
  items: readonly string[];
  placeholder?: string;
  /** Accessible name for the trigger — use when the visible label lives outside. */
  ariaLabel?: string;
  /** Set to link an external <label for> to this trigger. */
  id?: string;
  class?: string;
  /** Pale, non-interactive trigger (the switch next to it owns the row). */
  disabled?: boolean;
  /** `icon`: a square button instead of a field showing the value. Needs
   * `ariaLabel`. */
  variant?: "field" | "icon";
  /** The picture of an `icon` trigger, a burger when not given. */
  icon?: IconName;
  /** Text shown (and typed-ahead) for an item, when it is not the item itself:
   * the items stay the wire values. */
  itemLabel?: (item: string) => string;
  /** Receives the trigger element. */
  ref?: (el: HTMLButtonElement) => void;
}

/** Single-value dropdown over the raw wire strings. Focus stays on the
 * trigger while the menu is open (roving `aria-activedescendant`); arrows
 * move, Enter commits, Escape closes, printable characters typeahead. */
export const UiSelect: Component<UiSelectProps> = (props) => {
  const [, rest] = splitProps(props, [
    "onChange",
    "value",
    "items",
    "placeholder",
    "ariaLabel",
    "id",
    "class",
    "disabled",
    "variant",
    "icon",
    "itemLabel",
    "ref",
  ]);
  const label = (item: string) => props.itemLabel?.(item) ?? item;
  let open = signal(false);
  let highlight = signal(-1);
  const listId = `${createUniqueId()}-listbox`;
  let triggerEl = signal<HTMLButtonElement | undefined>(undefined);
  let contentEl = signal<HTMLDivElement | undefined>(undefined);
  let listEl = signal<HTMLUListElement | undefined>(undefined);
  let typeTimer: number | undefined;
  let typeBuf = "";
  onCleanup(() => clearTimeout(typeTimer));

  createDismissOnOutside(
    () => open,
    (value) => (open = value),
    () => [triggerEl, contentEl],
  );
  createMenuPosition(
    () => open,
    () => triggerEl,
    () => contentEl,
    () => (props.variant === "icon" ? "bottom-end" : "bottom-start"),
  );

  const scrollHighlight = () => {
    requestAnimationFrame(() => {
      listEl
        ?.querySelector("[data-highlighted]")
        ?.scrollIntoView({ block: "nearest" });
    });
  };

  const openMenu = (fromTop = true) => {
    if (props.items.length === 0) return;
    typeBuf = "";
    const selected = props.items.indexOf(props.value ?? "");
    highlight = selected >= 0 ? selected : fromTop ? 0 : props.items.length - 1;
    open = true;
  };

  const closeMenu = (refocus = false) => {
    open = false;
    highlight = -1;
    typeBuf = "";
    if (refocus) triggerEl?.focus();
  };

  const commit = (index: number) => {
    const value = props.items[index];
    if (value === undefined) return;
    closeMenu();
    triggerEl?.focus();
    props.onChange(value);
  };

  const move = (delta: number) => {
    const count = props.items.length;
    if (count === 0) return;
    // clamp, not wrap: wrapping teleports the highlight across the whole list
    highlight = Math.min(count - 1, Math.max(0, highlight + delta));
    scrollHighlight();
  };

  const typeahead = (key: string) => {
    typeBuf = (typeBuf + key).toLowerCase();
    clearTimeout(typeTimer);
    typeTimer = window.setTimeout(() => {
      typeBuf = "";
    }, 500);
    const at = props.items.findIndex((item) =>
      label(item).toLowerCase().startsWith(typeBuf),
    );
    if (at >= 0) {
      highlight = at;
      scrollHighlight();
    }
  };

  const onTriggerClick = () => {
    if (props.disabled) return;
    if (open) closeMenu();
    else openMenu(true);
  };

  const onTriggerKeyDown = (e: KeyboardEvent) => {
    if (props.disabled) return;
    if (e.key === "Tab") {
      closeMenu();
      return;
    }
    if (e.key === "ArrowDown" || e.key === "ArrowUp") {
      e.preventDefault();
      if (!open) openMenu(e.key === "ArrowDown");
      else move(e.key === "ArrowDown" ? 1 : -1);
      return;
    }
    if (!open) {
      if (e.key === "Enter" || e.key === " ") {
        e.preventDefault();
        openMenu(true);
      } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
        openMenu(true);
        typeahead(e.key);
      }
      return;
    }
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      commit(highlight);
    } else if (e.key === "Home") {
      e.preventDefault();
      highlight = 0;
      scrollHighlight();
    } else if (e.key === "End") {
      e.preventDefault();
      highlight = props.items.length - 1;
      scrollHighlight();
    } else if (e.key.length === 1 && !e.ctrlKey && !e.metaKey) {
      typeahead(e.key);
    }
  };

  return (
    <>
      <button
        {...rest}
        ref={(el) => {
          triggerEl = el;
          props.ref?.(el);
        }}
        type="button"
        id={props.id}
        class={[
          props.variant === "icon" ? styles.iconTrigger : styles.trigger,
          props.class,
        ]}
        disabled={props.disabled}
        aria-label={props.ariaLabel}
        title={props.variant === "icon" ? props.ariaLabel : undefined}
        aria-haspopup="listbox"
        aria-expanded={open ? "true" : "false"}
        aria-controls={open ? listId : undefined}
        aria-activedescendant={
          open && highlight >= 0 ? `${listId}-${highlight}` : undefined
        }
        onClick={onTriggerClick}
        onKeyDown={onTriggerKeyDown}
      >
        <Show
          when={props.variant !== "icon"}
          fallback={<Icon name={props.icon ?? "menu-2"} size={16} />}
        >
          <span
            class={styles.value}
            data-placeholder-shown={props.value == null ? "" : undefined}
          >
            {props.value == null
              ? (props.placeholder ?? t("ui.select"))
              : label(props.value)}
          </span>
          <span class={styles.icon} aria-hidden="true">
            <Icon name="chevron-down" size={14} />
          </span>
        </Show>
      </button>
      <Show when={open}>
        <Portal>
          <div
            ref={(el) => (contentEl = el)}
            class={styles.content}
            style={{ position: "fixed", left: "0px", top: "0px" }}
          >
            <ul
              ref={(el) => (listEl = el)}
              id={listId}
              attr:role="listbox"
              class={styles.listbox}
              aria-label={props.ariaLabel}
            >
              <For each={props.items}>
                {(item, index) => (
                  <li
                    attr:role="option"
                    id={`${listId}-${index}`}
                    aria-selected={item === props.value ? "true" : "false"}
                    data-selected={item === props.value ? "" : undefined}
                    data-highlighted={index === highlight ? "" : undefined}
                    class={styles.item}
                    onClick={() => commit(index)}
                    onPointerMove={() => (highlight = index)}
                    onPointerDown={(e) => e.preventDefault()}
                  >
                    {label(item)}
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Portal>
      </Show>
    </>
  );
};
