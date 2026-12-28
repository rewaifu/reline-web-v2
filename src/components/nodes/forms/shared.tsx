import {
  For,
  Show,
  createUniqueId,
  effect,
  onCleanup,
  signal,
  useContext,
} from "reze-js";
import { DiagnosticList } from "~/components/diagnostics/diagnostic-list";
import { FieldFindingsContext, NodesDispatchContext } from "~/context/contexts";
import { NodesActionType } from "~/types/actions";
import type { NodeOptions, StackNode } from "~/types/node";
import type { Component } from "~/types/component";
import {
  Icon,
  Input,
  Label,
  UiSwitch,
  UiCombobox,
  UiSelect,
  UiSlider,
} from "~/components/ui";
import { render as localText, t, type LocalText } from "~/lib/i18n";
import { errorText } from "~/lib/local-error";
import { lsClient } from "~/lib/ls-client";
import {
  modelNames,
  modelsLoaded,
  resolveModelName,
  type MdbModel,
} from "~/lib/model-db";
import styles from "./forms.module.scss";

export interface NodeForm {
  options: () => NodeOptions;
  set: (patch: Partial<NodeOptions>) => void;
}

/** Shared per-node form state: typed read + immutable CHANGE dispatch.
 * Receives the row's node object (from <For>) instead of re-finding it by
 * id on every read. */
export const useNodeForm = (node: () => StackNode): NodeForm => {
  const dispatch = useContext(NodesDispatchContext);

  return {
    options: () => node().options as NodeOptions,
    set: (patch) => {
      dispatch({
        type: NodesActionType.CHANGE,
        payload: { uid: node().uid, options: patch },
      });
    },
  };
};

export const FieldFindings: Component<{ option?: string }> = (props) => {
  const findings = useContext(FieldFindingsContext)(props.option);
  return <DiagnosticList items={findings()} class={styles.findings} />;
};

export interface NumberRowProps {
  label: string;
  option?: string;
  value: number | undefined;
  onInput: (value: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  fractions?: boolean;
}

export interface NumberFieldProps {
  /** Id for the label's `for`. */
  id?: string;
  /** Named in the steppers' aria-labels. */
  label: string;
  value: number | undefined;
  onInput: (value: number | undefined) => void;
  min?: number;
  max?: number;
  step?: number;
  fractions?: boolean;
  class?: string;
  /** Pale, non-editable field (the switch next to it owns the row). */
  disabled?: boolean;
}

/** Decimals of a step (0.1 → 1, 128 → 0) so stepped values never carry float
 * residue (0.2 + 0.1 must store 0.3, not 0.30000000000000004). */
function roundToStep(value: number, step: number): number {
  const decimals = (step.toString().split(".")[1] || "").length;
  const factor = Math.pow(10, decimals);
  return Math.round(value * factor) / factor;
}

/** Next grid line from a possibly off-grid value: typing 500 with a 128 step
 * steps to 512, not 628 — the deviation does not survive the arrows. */
const snapToStep = (value: number, step: number, dir: 1 | -1): number => {
  const ratio = value / step;
  const line =
    dir > 0 ? Math.floor(ratio + 1e-9) + 1 : Math.ceil(ratio - 1e-9) - 1;
  return roundToStep(line * step, step);
};

/** Numeric entry with ▲/▼ steppers, clamped to the limits it is given.
 *
 * While focused the field holds a local string draft: "-1" and "1." are
 * intermediate states a number round-trip through the store would reject
 * mid-typing (rewriting the field under the caret). Edits that already sit
 * inside the limits commit as they are typed — a slider bound to the same value
 * then follows along — while a half-typed or out-of-range value waits for blur
 * or Enter and lands clamped. A number outside `min`/`max` is never stored, and
 * the steppers never step past the ends. */
export const NumberField: Component<NumberFieldProps> = (props) => {
  let draft = signal<string | undefined>(undefined);
  /** Something was typed since the last commit: a field that was only passed
   * through must not have its value clamped behind the user's back. */
  let edited = false;
  let valueBeforeEdit: number | undefined;
  const takesMinus = () => props.min === undefined || props.min < 0;
  const takesFractions = () =>
    props.fractions || !Number.isInteger(props.step ?? 1);
  const canBeEntered = (text: string) => {
    if (!takesMinus() && text.includes("-")) return false;
    if (!takesFractions() && /[.,]/.test(text)) return false;
    return /^-?\d*([.,]\d*)?$/.test(text.replace(/\s/g, ""));
  };
  const readNumber = (text: string) =>
    canBeEntered(text)
      ? Number.parseFloat(text.replace(/\s/g, "").replace(",", "."))
      : Number.NaN;
  const clamp = (value: number) => {
    let v = value;
    if (props.min !== undefined) v = Math.max(props.min, v);
    if (props.max !== undefined) v = Math.min(props.max, v);
    return v;
  };
  const step = (dir: 1 | -1) => {
    draft = undefined;
    edited = false;
    props.onInput(
      clamp(snapToStep(props.value ?? props.min ?? 0, props.step ?? 1, dir)),
    );
  };
  const shown = () => {
    const d = draft;
    if (d !== undefined) return d;
    return props.value === undefined ? "" : String(props.value);
  };
  // the committed value is read from the element: a blur landing right after
  // the last keystroke must commit what the field shows, not a stale draft
  const commit = (value: string) => {
    draft = undefined;
    if (!edited) return;
    edited = false;
    const typed = readNumber(value);
    const next = Number.isNaN(typed) ? valueBeforeEdit : clamp(typed);
    if (next !== props.value) props.onInput(next);
  };

  return (
    <div class={[styles.stepper, props.class]}>
      <Input
        id={props.id}
        inputmode={
          takesMinus() ? "text" : takesFractions() ? "decimal" : "numeric"
        }
        class={styles.stepInput}
        value={shown()}
        disabled={props.disabled}
        onBeforeInput={(e) => {
          if (e.data === null) return;
          const { value, selectionStart, selectionEnd } = e.currentTarget;
          const before = value.slice(0, selectionStart ?? 0);
          const after = value.slice(selectionEnd ?? 0);
          if (!canBeEntered(before + e.data + after)) e.preventDefault();
        }}
        onInput={(e) => {
          const raw = e.currentTarget.value;
          if (!edited) valueBeforeEdit = props.value;
          draft = raw;
          edited = true;
          const typed = readNumber(raw);
          // inside the limits: follow as it is typed. Outside or incomplete:
          // keep the draft (the store keeps the old value) until commit.
          if (typed === clamp(typed)) props.onInput(typed);
        }}
        onBlur={(e) => commit(e.currentTarget.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter") {
            e.currentTarget.blur();
          }
          if (e.key === "ArrowUp" || e.key === "ArrowDown") {
            e.preventDefault();
            commit(e.currentTarget.value);
            step(e.key === "ArrowUp" ? 1 : -1);
          }
        }}
      />
      <div class={styles.spinners}>
        <button
          type="button"
          class={styles.stepBtn}
          tabindex="-1"
          disabled={props.disabled}
          aria-label={t("ui.increase", { label: props.label })}
          onClick={() => step(1)}
        >
          <Icon name="chevron-up" size={12} />
        </button>
        <button
          type="button"
          class={styles.stepBtn}
          tabindex="-1"
          disabled={props.disabled}
          aria-label={t("ui.decrease", { label: props.label })}
          onClick={() => step(-1)}
        >
          <Icon name="chevron-down" size={12} />
        </button>
      </div>
    </div>
  );
};

export const NumberRow: Component<NumberRowProps> = (props) => {
  const id = createUniqueId();
  return (
    <div class={styles.row}>
      <Label
        for={id}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(id)?.focus();
        }}
      >
        {props.label}
      </Label>
      <NumberField
        id={id}
        label={props.label}
        value={props.value}
        min={props.min}
        max={props.max}
        step={props.step}
        fractions={props.fractions}
        onInput={props.onInput}
      />
      <FieldFindings option={props.option} />
    </div>
  );
};

export interface SliderRowProps {
  label: string;
  option?: string;
  value: number | undefined;
  onInput: (value: number) => void;
  min?: number;
  max?: number;
  step?: number;
  fractions?: boolean;
}

/** Label + slider + numeric entry with steppers, all three on one value.
 *
 * The arrows are the keyboard-free way to land on an exact number (gamma 1.4,
 * width 2000); the entry and the steppers clamp to `min`/`max`, so the slider's
 * range is also the range of everything that can reach the store. */
export const SliderRow: Component<SliderRowProps> = (props) => {
  const id = createUniqueId();
  const value = () => props.value ?? props.min ?? 0;
  let beforeTouch = 0;
  return (
    <div class={styles.row}>
      <Label
        for={id}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(id)?.focus();
        }}
      >
        {props.label}
      </Label>
      <div class={styles.sliderLine}>
        <UiSlider
          id={id}
          value={value()}
          min={props.min}
          max={props.max}
          step={props.step}
          // the slider interpolates along its track: without rounding a 0.1
          // step lands 0.30000000000000004 in the store
          onChange={(next) =>
            props.onInput(
              props.step === undefined ? next : roundToStep(next, props.step),
            )
          }
          onPointerDown={() => (beforeTouch = value())}
          // the thumb jumps to the finger before the browser sees a scroll
          onPointerCancel={() => props.onInput(beforeTouch)}
        />
        <NumberField
          class={styles.sliderValue}
          label={props.label}
          value={value()}
          min={props.min}
          max={props.max}
          step={props.step}
          fractions={props.fractions}
          onInput={(next) => props.onInput(next ?? value())}
        />
      </div>
      <FieldFindings option={props.option} />
    </div>
  );
};

export interface ComboboxRowProps {
  label: string;
  value: string;
  items: readonly string[];
  onChange: (value: string) => void;
}

export const ComboboxRow: Component<ComboboxRowProps> = (props) => {
  const id = createUniqueId();
  return (
    <div class={styles.row}>
      <Label
        for={id}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(id)?.focus();
        }}
      >
        {props.label}
      </Label>
      <UiCombobox
        id={id}
        value={props.value}
        items={props.items}
        onChange={props.onChange}
      />
    </div>
  );
};

export interface SelectRowProps {
  label: string;
  value: string;
  items: readonly string[];
  onChange: (value: string) => void;
}

export const SelectRow: Component<SelectRowProps> = (props) => {
  const id = createUniqueId();
  return (
    <div class={styles.row}>
      <Label
        for={id}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(id)?.click();
        }}
      >
        {props.label}
      </Label>
      <UiSelect
        id={id}
        value={props.value}
        items={props.items}
        onChange={props.onChange}
      />
    </div>
  );
};

export interface CheckRowProps {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
  disabled?: boolean;
}

export const CheckRow: Component<CheckRowProps> = (props) => {
  const id = createUniqueId();
  return (
    <div class={styles.row}>
      <Label
        for={id}
        onClick={(e) => {
          e.preventDefault();
          if (!props.disabled) props.onChange(!props.checked);
        }}
      >
        {props.label}
      </Label>
      <UiSwitch
        id={id}
        checked={props.checked}
        disabled={props.disabled}
        onChange={props.onChange}
      />
    </div>
  );
};

export interface PathRowProps {
  label: string;
  option?: string;
  placeholder?: string;
  value: string;
  onInput: (value: string) => void;
  /** fired when a candidate is picked (mdb mode): carries the entry plus
   * its metadata, e.g. the mdb download url */
  onPick?: (value: string, meta: { url?: string }) => void;
  /** candidates: dirs = only folders (folder fields), weights = folders +
   * weight files (own model path), mdb = remote model names (non-own model) */
  source?: "dirs" | "weights" | "mdb";
}

const WEIGHT_EXTS = ["pth", "pt", "safetensors", "safetensor"];

/** Sooner, the line about waiting would flash under quick answers. */
const SLOW_ANSWER_MS = 750;

/** Directory part of a path, through the last slash (`/content/raw` →
 * `/content/`, a bare `raws` → ``). Focusing a field lists this whole
 * directory; the last-segment prefix filters only once editing starts. */
const dirOf = (value: string): string =>
  value.slice(0, value.lastIndexOf("/") + 1);

/** Text input with path completion: debounced `ls` lookups populate a
 * dropdown; picking an entry completes the last path segment, directories
 * get a trailing slash so browsing continues deeper. `mdb` completes against
 * the remote model database instead of the filesystem. */
export const PathRow: Component<PathRowProps> = (props) => {
  const id = createUniqueId();
  const listId = createUniqueId();
  let entries = signal<string[]>([]);
  let allNames: string[] = [];
  let lastSource: PathRowProps["source"];
  let dirs = signal<ReadonlySet<string>>(new Set());
  let open = signal(false);
  let active = signal(0);
  /** Why there is nothing to complete with, while the field is in use. */
  let problem = signal<"waiting" | LocalText | undefined>(undefined);
  let lastDir = "";
  let mdbHits: MdbModel[] = [];
  let timer: number | undefined;
  // monotonically increasing per lookup: a slow older response (fast typing
  // across the debounce boundary, mdb + ls interleaved) must never overwrite
  // the results of a newer query
  let seq = 0;
  let dismissed = false;
  // element refs are read from event handlers and async continuations only
  let inputEl: HTMLInputElement | undefined;
  let listEl: HTMLUListElement | undefined;

  onCleanup(() => clearTimeout(timer));

  // At the edge of the panel, what opens under the field would be out of sight.
  // The field comes last: a low window has no room for both.
  effect(() => {
    if (open ? entries.length === 0 : problem === undefined) return;
    queueMicrotask(() => {
      const opened = inputEl?.parentElement?.lastElementChild;
      opened?.scrollIntoView({ block: "nearest" });
      inputEl?.scrollIntoView({ block: "nearest" });
    });
  });

  /** The list did not come: say why in place of the menu. The rows of an earlier
   * answer go too — the arrows would pick from a folder that is not on screen. */
  const explain = (why: "waiting" | LocalText) => {
    clearTimeout(timer);
    entries = [];
    allNames = [];
    open = false;
    if (document.activeElement === inputEl) problem = why;
  };

  const dismiss = () => {
    clearTimeout(timer);
    seq++;
    dismissed = true;
    open = false;
  };

  /** The list is of another folder: picking from it would give `raws/raws/`. */
  const staleList = () =>
    dirOf(props.value) !== lastDir || props.source !== lastSource;

  const show = (rows: string[]) => {
    active = active > 0 ? Math.max(0, rows.indexOf(entries[active])) : 0;
    entries = rows;
  };

  const narrow = (value: string) => {
    const typed = value.slice(dirOf(value).length);
    const fit = staleList()
      ? []
      : allNames.filter((n) => n.startsWith(typed)).slice(0, 8);
    if (fit.length > 0) show(fit);
    else active = -1;
  };

  const lookup = (value: string) => {
    clearTimeout(timer);
    if (problem === "waiting") problem = undefined;
    const mine = ++seq;
    dismissed = false;
    // capture the props the async continuation needs before it runs
    const source = props.source;
    const query = () => {
      const stale = () => mine !== seq;
      timer = window.setTimeout(() => {
        if (!open || staleList()) explain("waiting");
      }, SLOW_ANSWER_MS);
      if (source === "mdb") {
        modelNames()
          .then((all) => {
            if (stale()) return;
            clearTimeout(timer);
            // the whole database is already in memory — show every match
            const q = (value.split("/").pop() ?? "").toLowerCase();
            const hits = all.filter((m) => m.name.toLowerCase().includes(q));
            mdbHits = hits;
            problem = undefined;
            entries = hits.map((m) => m.name);
            allNames = [];
            lastSource = source;
            lastDir = dirOf(value);
            dirs = new Set<string>();
            active = 0;
            open = hits.length > 0;
            if (listEl !== undefined) listEl.scrollTop = 0;
          })
          .catch((error: unknown) => {
            if (!stale()) explain(errorText(error));
          });
        return;
      }
      mdbHits = [];

      // a bare name ("raws") means "complete in the folder we are in", but
      // splitting it gives an *empty* directory name: runner builds that do
      // not turn that into "." list nothing. `./raws` names the same folder,
      // keeps the same last-segment prefix the server matches on.
      lsClient
        .ls(
          value.includes("/") ? value : `./${value}`,
          source === "weights" ? { ext: WEIGHT_EXTS } : {},
        )
        .then((r) => {
          if (stale()) return;
          clearTimeout(timer);
          const listed = new Set(r.dirs);
          // server returns raw readdir order — sort for a stable list
          let names = r.entries.slice().sort();
          if (source === "dirs") names = names.filter((n) => listed.has(n));
          allNames = names;
          names = names.slice(0, 8);
          problem = undefined;
          dirs = listed;
          // fresh directory starts at the top; a re-listing of the same dir
          // (e.g. after arrow-reopen) keeps the highlighted row
          const dir = dirOf(value);
          if (dir !== lastDir) active = 0;
          show(names);
          lastDir = dir;
          lastSource = source;
          open = names.length > 0;
          // rows were replaced: keep the highlighted row inside the viewport
          const ul = listEl;
          const el = document.getElementById(`${listId}-${active}`);
          if (ul !== undefined && el !== null) {
            if (
              el.offsetTop < ul.scrollTop ||
              el.offsetTop + el.offsetHeight > ul.scrollTop + ul.clientHeight
            ) {
              ul.scrollTop = el.offsetTop;
            }
          }
        })
        .catch((error: unknown) => {
          if (!stale()) explain(errorText(error));
        });
    };
    // A warm model index answers from memory, so the debounce (which exists
    // to spare the runner from one `ls` per keystroke) only delays the user.
    if (source === "mdb" && modelsLoaded()) {
      query();
      return;
    }
    timer = window.setTimeout(query, 250);
  };

  const complete = (name: string) => {
    if (staleList()) return;
    const head = dirOf(props.value);
    const isDir = dirs.has(name);
    const next = head + name + (isDir ? "/" : "");
    props.onInput(next);
    if (isDir) {
      // a directory completes into itself: keep the menu open and list the
      // folder contents right away, no extra keystrokes needed
      lookup(next);
    } else {
      if (props.source === "mdb") {
        const hit = mdbHits.find((m) => m.name === name);
        props.onPick?.(next, { url: hit?.url });
      }
      dismiss();
    }
  };

  const move = (delta: number) => {
    const count = entries.length;
    if (count === 0) return;
    // clamp, not wrap: wrapping teleports the selection across the whole list
    const next = Math.min(count - 1, Math.max(0, active + delta));
    active = next;
    // keep the highlighted row inside the capped menu (it can hold ~6 rows)
    const ul = listEl;
    const el = document.getElementById(`${listId}-${next}`);
    if (ul !== undefined && el !== null) {
      if (el.offsetTop < ul.scrollTop) ul.scrollTop = el.offsetTop;
      else if (
        el.offsetTop + el.offsetHeight >
        ul.scrollTop + ul.clientHeight
      ) {
        ul.scrollTop = el.offsetTop + el.offsetHeight - ul.clientHeight;
      }
    }
  };

  return (
    <div class={styles.row}>
      <Label
        for={id}
        onClick={(e) => {
          e.preventDefault();
          document.getElementById(id)?.focus();
        }}
      >
        {props.label}
      </Label>
      <div class={styles.pathWrap}>
        <Input
          id={id}
          ref={(el) => (inputEl = el)}
          type="text"
          attr:role="combobox"
          aria-expanded={open ? "true" : "false"}
          aria-controls={listId}
          aria-activedescendant={
            open && active >= 0 ? `${listId}-${active}` : undefined
          }
          autocomplete="off"
          placeholder={props.placeholder}
          value={props.value}
          onInput={(e) => {
            props.onInput(e.currentTarget.value);
            narrow(e.currentTarget.value);
            lookup(e.currentTarget.value);
          }}
          // entering the field lists the whole directory; the last-segment
          // prefix filters only once the user starts editing
          onFocus={() => lookup(dirOf(props.value))}
          onBlur={() => {
            dismiss();
            problem = undefined;
            if (props.source !== "mdb") return;
            const typed = props.value;
            const { onInput, onPick } = props;
            // leaving the field with a not-exact model name snaps it to the
            // closest mdb entry — an invalid model must never survive
            void resolveModelName(typed)
              .then((hit) => {
                if (hit === undefined) return;
                // refocused meanwhile: the user is typing again, don't fight it
                if (document.activeElement === inputEl) return;
                if (props.value !== typed || props.source !== "mdb") return;
                if (hit.name !== typed) onInput(hit.name);
                onPick?.(hit.name, { url: hit.url });
              })
              // An unreachable mdb (offline, CDN hiccup, CORS) must not escape
              // as an unhandled rejection. The typed name stands and the next
              // focus retries the lookup.
              .catch(() => undefined);
          }}
          onKeyDown={(e) => {
            if (e.key === "Escape") {
              dismiss();
              problem = undefined;
            }
            if (e.key === "ArrowDown" || e.key === "ArrowUp") {
              // no candidates yet: arrows keep their normal caret semantics
              if (!open && (entries.length === 0 || staleList())) {
                if (dismissed) lookup(props.value);
                return;
              }
              // preventDefault stops the caret jump; reopen the menu if it
              // was closed (Esc / fresh focus) and refresh a stale listing
              e.preventDefault();
              if (!open) {
                open = true;
                lookup(props.value);
              }
              move(e.key === "ArrowDown" ? 1 : -1);
            } else if (open && (e.key === "Tab" || e.key === "Enter")) {
              e.preventDefault();
              const picked = entries[active];
              if (picked !== undefined) complete(picked);
            }
          }}
        />
        <FieldFindings option={props.option} />
        <Show when={open}>
          <div class={styles.pathMenu}>
            <ul
              id={listId}
              ref={(el) => (listEl = el)}
              class={styles.pathMenuList}
              attr:role="listbox"
            >
              <For each={entries}>
                {(name, index) => (
                  <li>
                    <button
                      id={`${listId}-${index}`}
                      type="button"
                      class={index === active ? styles.active : undefined}
                      onMouseDown={(e) => e.preventDefault()}
                      onClick={() => complete(name)}
                    >
                      {name}
                      {dirs.has(name) ? "/" : ""}
                    </button>
                  </li>
                )}
              </For>
            </ul>
          </div>
        </Show>
        <Show when={problem}>
          {(reason) => (
            <div class={[styles.pathMenu, styles.pathProblem]}>
              <p attr:role="status">
                {reason === "waiting"
                  ? t(
                      props.source === "mdb"
                        ? "ui.waitingModels"
                        : "ui.waitingFolder",
                    )
                  : t("ui.noSuggestions", { reason: localText(reason) })}
              </p>
            </div>
          )}
        </Show>
      </div>
    </div>
  );
};
