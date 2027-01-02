import {
  For,
  Show,
  computed,
  effect,
  onCleanup,
  signal,
  store,
  untrack,
} from "reze-js";
import {
  definePlugin,
  type LocalText,
  type MessageParams,
  type PureConfig,
  type RunOutcome,
  type RunProgress,
  type StackNode,
} from "@reline/plugin-sdk";
import { createDragReorder } from "../../../src/hooks/use-drag-reorder";
import { flipReorder } from "../../../src/hooks/use-flip-reorder";
import { resultsOf, withResults, type Places } from "./results";
import { STYLES } from "./styles";
import { WORDS } from "./words";

type StepStatus =
  | "pending"
  | "running"
  | "ok"
  | "failed"
  | "cancelled"
  | "skipped";

interface Step {
  id: string;
  name: string;
  enabled: boolean;
  config: PureConfig;
  status: StepStatus;
  /** Why the step failed. */
  note?: LocalText;
  /** How far the last run of it got, `7/20`. */
  reached?: string;
}

interface Run {
  step: string;
  number: string;
  /** It was asked to stop, and nobody waited for its end. */
  stopped?: boolean;
}

interface State {
  steps: Step[];
  stopOnError: boolean;
  /** The step the editor shows; every change of the stack goes into it. */
  open?: string;
  /** What the editor showed before a step was opened. */
  own?: StackNode[];
  /** The stack as the open step last saw it. */
  seen?: string;
  /** The runs of steps that are going or were lost sight of, the oldest first. */
  runs?: Run[];
  /** Where the runner put the results of the steps that are done. */
  results?: [string, string][];
}

interface Ended extends Pick<Step, "status" | "note" | "reached"> {
  /** The queue must not go on, whatever the user chose for failures. */
  over?: boolean;
  /** The run may be going still. */
  lost?: boolean;
  /** The runner does not know how the run ended. */
  forgotten?: boolean;
}

const STORAGE_KEY = "state";
const SAVE_MS = 300;
const TOAST_MS = 2000;
const TOAST_GAP = 6;
const ROW = "[data-flip-key]";
/** The parts of the Queue tab with nothing of their own to click. */
const EMPTY = ".rq, .rq-actions, .rq-run";

const copy = <T,>(value: T): T => JSON.parse(JSON.stringify(value)) as T;
const textOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error);

const countOf = (progress: RunProgress | undefined): string | undefined => {
  if (progress === undefined) return undefined;
  // a download counts bytes, not images
  if (progress.stage === "download") return `${Math.round(progress.percent)}%`;
  const { done = 0, total = 0 } = progress;
  return total > 0 ? `${Math.round(done)}/${Math.round(total)}` : undefined;
};

/** A skipped step is done as well: that is what the user decided about it. */
const isDone = ({ status }: Pick<Step, "status">) =>
  status === "ok" || status === "skipped";

/** JSON that does not depend on the order of the keys. */
const canonical = (value: unknown): string =>
  JSON.stringify(value, (_key, part: unknown) =>
    typeof part === "object" && part !== null && !Array.isArray(part)
      ? Object.fromEntries(
          Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1)),
        )
      : part,
  );

export default definePlugin<
  "ui" | "storage" | "run" | "config" | "store" | "i18n"
>({
  activate(api) {
    const t = (key: string, params?: MessageParams) => api.i18n.t(key, params);
    const text = (key: string, params?: MessageParams) =>
      api.i18n.text(key, params);
    const render = (line: LocalText) => api.i18n.render(line);
    api.i18n.add("en", WORDS.en);
    api.i18n.add("ru", WORDS.ru);
    if (typeof api.i18n.render !== "function") throw new Error(t("oldEditor"));
    api.ui.styles(STYLES);
    const { Button, IconButton, Input, Icon, Switch } = api.ui.kit;

    // ── state ────────────────────────────────────────────────────────────
    const snapshot = (): PureConfig =>
      untrack(() => copy(api.config.toPure(api.store.nodes())));
    /** The stack itself, not its config: a node is the same before its plugin starts. */
    const stackText = (): string =>
      untrack(() =>
        canonical(
          api.store.nodes().map(({ type, name, enabled, options, ext }) => ({
            type,
            name,
            enabled,
            options,
            ext,
          })),
        ),
      );

    const restore = (): State => {
      const saved = api.storage.getJson(STORAGE_KEY) as
        | Partial<State>
        | undefined;
      const steps = Array.isArray(saved?.steps) ? saved.steps : [];
      // the stack may have changed while the plugin was not there to follow it
      const same = saved?.seen === stackText();
      return {
        steps: steps.map((step) => ({
          ...step,
          status: step.status === "running" ? "pending" : step.status,
        })),
        stopOnError: saved?.stopOnError ?? true,
        open: same ? saved?.open : undefined,
        own: saved?.own,
        seen: same ? saved?.seen : undefined,
        runs: saved?.runs,
        results: saved?.results,
      };
    };
    const state = store<State>(restore());
    // without a storage at all the queue works until the page is closed
    const keeps = api.storage.set(STORAGE_KEY, JSON.stringify(state));
    let full = signal(!keeps);
    let problem = signal<LocalText | undefined>(undefined);
    let running = signal(false);
    let skipping = signal(false);
    /** The steps this run has begun, the current one last. */
    let begun = signal<readonly string[]>([]);
    let verdict = signal<LocalText | undefined>(undefined);
    /** The queue waits for a run that is none of its steps. */
    let waits = signal(false);

    const setState = (change: (draft: State) => void): boolean =>
      untrack(() => {
        change(state);
        const saved = api.storage.set(STORAGE_KEY, JSON.stringify(state));
        full = !saved;
        return saved;
      });
    /** Undoes a change there is no room for: after a reload it would be gone. */
    const keep = (
      change: (draft: State) => void,
      undo: (draft: State) => void,
    ) => {
      if (setState(change) || !keeps) return;
      setState(undo);
      throw new Error(t("noRoom"));
    };
    const patchStep = (id: string, changes: Partial<Step>) =>
      setState((draft) => {
        const step = draft.steps.find((item) => item.id === id);
        if (step !== undefined) Object.assign(step, changes);
      });

    const newId = () =>
      "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()}`;

    const freeName = (): string => {
      const taken = new Set(state.steps.map(({ name }) => name));
      let n = state.steps.length + 1;
      while (taken.has(t("stepName", { n }))) n += 1;
      return t("stepName", { n });
    };

    const addStep = (name: string, config: PureConfig) => {
      const id = newId();
      keep(
        (draft) => {
          draft.steps.push({
            id,
            name,
            enabled: true,
            config,
            status: "pending",
          });
        },
        (draft) => {
          draft.steps = draft.steps.filter((step) => step.id !== id);
        },
      );
    };

    const importFiles = async (files: FileList) => {
      problem = undefined;
      for (const file of Array.from(files)) {
        try {
          const nodes = api.config.parse(await file.text());
          addStep(
            file.name.replace(/\.json$/i, ""),
            copy(api.config.toPure(nodes)),
          );
        } catch (error) {
          problem = text("badFile", { file: file.name, detail: textOf(error) });
        }
      }
    };

    // ── the step in the editor ───────────────────────────────────────────
    let showing = false;
    let unsaved: number | undefined;

    const sync = () => {
      if (unsaved === undefined) return;
      window.clearTimeout(unsaved);
      unsaved = undefined;
      const config = snapshot();
      setState((draft) => {
        const step = draft.steps.find(({ id }) => id === draft.open);
        if (step === undefined) return;
        step.config = config;
        draft.seen = stackText();
      });
    };
    api.store.observe(({ origin }) => {
      if (showing || untrack(() => state.open) === undefined) return;
      window.clearTimeout(unsaved);
      // a later draft took the place of the step: it is no change of the step
      if (origin === "disk") {
        unsaved = undefined;
        setState((draft) => {
          draft.open = undefined;
          draft.seen = undefined;
        });
        return;
      }
      unsaved = window.setTimeout(sync, SAVE_MS);
    });
    window.addEventListener("pagehide", sync);

    const show = (nodes: StackNode[]) => {
      showing = true;
      try {
        const before = api.store.nodes()[0]?.uid;
        // an import of nothing is refused by the editor
        if (nodes.length === 0)
          for (const uid of api.store.nodes().map((node) => node.uid))
            api.store.dispatch({ type: "DELETE", payload: uid });
        else api.config.replaceStack(nodes);
        // otherwise the changes of another stack would go into the step
        if (nodes.length > 0 && api.store.nodes()[0]?.uid === before)
          throw new Error(t("notOpened"));
      } finally {
        showing = false;
      }
    };

    /** With a stack set aside and no step open, the editor holds a third one. */
    const mayReplace = () =>
      state.own === undefined ||
      state.open !== undefined ||
      window.confirm(t("dropAsk"));

    const open = (id: string) =>
      untrack(() => {
        if (state.open === id) return;
        sync();
        const step = state.steps.find((item) => item.id === id);
        if (step === undefined || !mayReplace()) return;
        problem = undefined;
        const forget = (draft: State) => {
          draft.own = undefined;
        };
        const first = state.own === undefined;
        const own = copy(api.store.nodes());
        try {
          // kept before the editor is touched: a stack that is not could not be given back
          if (first)
            keep((draft) => {
              draft.own = own;
            }, forget);
        } catch (error) {
          problem = { raw: textOf(error) };
          return;
        }
        try {
          show(api.config.fromPure(copy(step.config)));
        } catch (error) {
          if (first) setState(forget);
          problem = text("invalid", { detail: textOf(error) });
          return;
        }
        setState((draft) => {
          draft.open = id;
          draft.seen = stackText();
        });
      });

    const close = () =>
      untrack(() => {
        sync();
        if (state.own === undefined || !mayReplace()) return;
        problem = undefined;
        try {
          show(copy(state.own));
        } catch (error) {
          problem = text("invalid", { detail: textOf(error) });
          return;
        }
        setState((draft) => {
          draft.open = undefined;
          draft.own = undefined;
          draft.seen = undefined;
        });
      });

    const remove = (gone: (step: Step) => boolean) => {
      if (state.steps.some((step) => step.id === state.open && gone(step)))
        close();
      setState((draft) => {
        draft.steps = draft.steps.filter((step) => !gone(step));
      });
    };
    const notRun = ({ status }: Step) => status === "pending";

    // ── running ──────────────────────────────────────────────────────────
    const waiting = () =>
      state.steps.filter(({ id, enabled }) => enabled && !begun.includes(id));
    /** Without the steps that were removed meanwhile. */
    const taken = () => state.steps.filter(({ id }) => begun.includes(id));
    const total = () => taken().length + waiting().length;

    const endOf = (outcome: RunOutcome): Ended => {
      const { ok, cancelled, lost, forgotten, text: note } = outcome;
      const reached = countOf(api.run.progress());
      // the runner may be busy with this step still: it would refuse the next
      const over = lost || (cancelled && !skipping);
      const rest = { reached, over, lost, forgotten };
      if (ok) return { status: "ok", ...rest };
      if (lost || !cancelled) return { status: "failed", note, ...rest };
      return { status: skipping ? "skipped" : "cancelled", ...rest };
    };

    /** The config of a step as the runner gets it, or why it does not get it. */
    const check = (step: Step): { config?: PureConfig; note?: LocalText } => {
      try {
        const checked = api.config.analyze(
          api.config.fromPure(copy(step.config)),
        );
        const first = checked.diagnostics.find((d) => d.severity === "error");
        if (first !== undefined) {
          const detail =
            typeof first.message === "string"
              ? { key: first.message }
              : first.message;
          return { note: text("invalid", { detail }) };
        }
        return { config: withResults(checked.config, new Map(state.results)) };
      } catch (error) {
        return { note: text("invalid", { detail: textOf(error) }) };
      }
    };

    const nextOutcome = () =>
      new Promise<RunOutcome>((resolve) => {
        const stop = api.run.onFinish((outcome) => {
          stop();
          resolve(outcome);
        });
      });

    /** The run that decides the status of a step, whoever started it. */
    let watched:
      | { step: string; number?: string; end: Promise<Ended> }
      | undefined;
    const watch = (
      id: string,
      config: PureConfig | undefined,
      run: Promise<RunOutcome>,
      number?: string,
    ): Promise<Ended> => {
      const runs = state.runs ?? [];
      if (number !== undefined && !runs.some((one) => one.number === number))
        setState((draft) => {
          draft.runs = [...runs, { step: id, number }];
        });
      patchStep(id, { status: "running", note: undefined, reached: undefined });
      const settle = async (): Promise<Ended> => {
        let ended: Ended;
        let stopped = false;
        try {
          const outcome = await run;
          stopped = outcome.cancelled;
          ended = endOf(outcome);
          if (config !== undefined) {
            const results: Places = new Map(state.results);
            for (const [folder, place] of resultsOf(config, outcome))
              results.set(folder, place);
            setState((draft) => {
              draft.results = [...results];
            });
          }
        } catch (error) {
          const note = { raw: textOf(error) };
          ended = { status: "failed", note, over: true };
        }
        watched = undefined;
        skipping = false;
        const { status, note, reached, lost } = ended;
        patchStep(id, { status, note, reached });
        setState((draft) => {
          const known = draft.runs?.find((one) => one.number === number);
          if (lost && known !== undefined) known.stopped ||= stopped;
          // a step that is done has no use for its earlier runs
          if (!lost)
            draft.runs = draft.runs?.filter(
              (one) =>
                one.number !== number &&
                !(one.step === id && isDone({ status })),
            );
        });
        return ended;
      };
      const end = settle();
      watched = { step: id, number, end };
      return end;
    };

    const runStep = async (step: Step): Promise<Ended> => {
      const { config, note } = check(step);
      if (config !== undefined) {
        const run = api.run.start(config);
        const number = untrack(() => api.run.record()?.startId);
        return watch(step.id, config, run, number);
      }
      const ended: Ended = { status: "failed", note };
      patchStep(step.id, { ...ended, reached: undefined });
      return ended;
    };

    /** Follows a run of a step that the queue did not start, or lost sight of. */
    const follow = ({ step: id, number }: Run, sent?: PureConfig) => {
      const step = state.steps.find((item) => item.id === id);
      const config = sent ?? (step && check(step).config);
      return watch(id, config, nextOutcome(), number);
    };

    // a run that the queue did not start can be one of its steps, too
    effect(() => {
      const going = api.run.phase() !== "idle";
      const record = api.run.record();
      untrack(() => {
        const number = record?.runId ?? record?.startId;
        if (!going || watched !== undefined || number === undefined) return;
        // after a reload, or “Resume” of the Run tab
        const known = state.runs?.find((run) => run.number === number);
        // “Start” of the Run tab; by now the editor may show another stack
        const shown = api.store
          .nodes()
          .some(({ uid }) => record?.uids?.includes(uid));
        if (known !== undefined) void follow(known, record?.config);
        else if (shown && state.open !== undefined)
          void follow({ step: state.open, number }, record?.config);
      });
    });

    /** What happened to a run since the queue began to wait for it. */
    let seen = { going: false, asked: false, stop: false };
    effect(() => {
      const asked = api.run.stopAsked();
      if (api.run.phase() === "running") seen.going = true;
      if (asked && !seen.asked) seen.stop = true;
      seen.asked = asked;
    });

    const forget = (which: (step: Step) => boolean) => (draft: State) => {
      for (const step of draft.steps)
        if (which(step))
          Object.assign(step, {
            status: "pending",
            note: undefined,
            reached: undefined,
          });
    };
    const reset = () => {
      verdict = undefined;
      setState((draft) => {
        forget(() => true)(draft);
        draft.runs = undefined;
        draft.results = undefined;
      });
    };

    const mustStop = ({ status, over }: Ended) =>
      over === true || (status === "failed" && state.stopOnError);

    const runQueue = async (from: "start" | "stop") => {
      if (running) return;
      sync();
      begun =
        from === "start"
          ? []
          : state.steps
              .filter((step) => step.enabled && isDone(step))
              .map(({ id }) => id);
      if (waiting().length === 0) {
        verdict = text("nothing");
        return;
      }
      running = true;
      if (from === "start") reset();
      else {
        verdict = undefined;
        setState(forget((step) => !isDone(step) && step.status !== "running"));
      }

      /** Learns how the runs ended that began before. False: the queue must not go on. */
      const catchUp = async (): Promise<boolean> => {
        for (;;) {
          const [left] = state.runs ?? [];
          if (watched === undefined && api.run.phase() === "idle") {
            if (left === undefined) return true;
            void follow(left);
            api.run.recover(left.number);
          }
          const { step: id, number, end } = watched ?? {};
          const stopped = state.runs?.some(
            (one) => one.number === number && one.stopped,
          );
          const asked = api.run.stopAsked();
          seen = {
            going: api.run.phase() !== "recovering",
            asked,
            stop: false,
          };
          const ours = state.steps.some((step) => step.id === id);
          if (id !== undefined && ours)
            begun = [...begun.filter((one) => one !== id), id];
          waits = !ours;
          const ended = await (end ?? nextOutcome().then(endOf));
          waits = false;
          // a stop from before “Resume” was for the queue that it ended
          const before =
            asked || stopped || (number !== undefined && !seen.going);
          if (ended.lost || (ended.over && (seen.stop || !before)))
            return false;
          if (!ours || isDone(ended)) continue;
          // nobody knows how it ended, or it did not: it is run again
          if (ended.forgotten || ended.status === "cancelled")
            begun = begun.filter((one) => one !== id);
          else if (mustStop(ended)) return false;
        }
      };

      try {
        if (from === "stop" && !(await catchUp())) return;
        // looked up anew each time: steps are added and moved meanwhile
        for (let step = waiting()[0]; step; step = waiting()[0]) {
          sync();
          begun = [...begun, step.id];
          if (mustStop(await runStep(step))) break;
        }
      } finally {
        const ok = taken().filter(({ status }) => status === "ok").length;
        verdict = text("done", { ok, total: total() });
        running = false;
      }
    };

    const runOne = (step: Step) => {
      sync();
      verdict = undefined;
      void runStep(step);
    };

    const skip = () => {
      skipping = true;
      api.run.stop();
    };
    // the verdict is about the queue, not about a run started after it
    api.run.onFinish(() => {
      if (!running) verdict = undefined;
    });

    // on the page itself: the rows and panels the buttons are in cut it off
    const toast = document.createElement("div");
    toast.className = "rq-toast";
    toast.setAttribute("role", "status");
    document.body.append(toast);
    let toastTimer: number | undefined;
    const announce = (line: string, button: Element, bad = false) => {
      toast.textContent = line;
      toast.toggleAttribute("data-bad", bad);
      const { left, top, bottom } = button.getBoundingClientRect();
      const { width, height } = toast.getBoundingClientRect();
      const below = bottom + TOAST_GAP;
      const fits = below + height + TOAST_GAP <= window.innerHeight;
      const right = window.innerWidth - width - TOAST_GAP;
      toast.style.left = `${Math.max(TOAST_GAP, Math.min(left, right))}px`;
      toast.style.top = `${fits ? below : top - TOAST_GAP - height}px`;
      window.clearTimeout(toastTimer);
      toastTimer = window.setTimeout(() => (toast.textContent = ""), TOAST_MS);
    };

    const enqueue = (
      name: string,
      button: Element,
      read: () => StackNode[],
    ) => {
      try {
        const nodes = read();
        if (nodes.length === 0) throw new Error(render("panel.status.noNodes"));
        addStep(name, copy(api.config.toPure(nodes)));
        problem = undefined;
        announce(t("added", { name }), button);
      } catch (error) {
        announce(textOf(error), button, true);
      }
    };

    api.onDispose(() => {
      window.removeEventListener("pagehide", sync);
      window.clearTimeout(toastTimer);
      toast.remove();
      // nobody would offer the user's own stack back after this
      if (untrack(() => state.open) !== undefined) close();
    });

    // ── the buttons, on the Run tab and on the Queue tab ─────────────────
    const idle = () => !running && api.run.phase() === "idle";
    const hasAddress = () => api.run.endpoint().trim() !== "";
    /** Something was done, something is left: the queue can go on from there. */
    const canResume = () => {
      const on = state.steps.filter(({ enabled }) => enabled);
      return (
        !running &&
        on.some((step) => !isDone(step) && step.status !== "running") &&
        on.some(
          ({ id, status }) =>
            status !== "pending" || state.runs?.some(({ step }) => step === id),
        )
      );
    };

    const QueueControls = (props: {
      addressReady?: () => boolean;
      applyAddress?: () => void;
    }) => (
      <div class="rq-run">
        <div class="rq-actions">
          <Button
            disabled={
              !idle() ||
              state.steps.length === 0 ||
              !(props.addressReady?.() ?? hasAddress())
            }
            onClick={() => {
              props.applyAddress?.();
              void runQueue("start");
            }}
          >
            {t("run")}
          </Button>
          <Button
            disabled={!canResume() || !(props.addressReady?.() ?? hasAddress())}
            onClick={() => {
              props.applyAddress?.();
              void runQueue("stop");
            }}
          >
            {t("resume")}
          </Button>
          <Button
            title={t("resetHint")}
            disabled={
              !idle() || state.steps.every(({ status }) => status === "pending")
            }
            onClick={reset}
          >
            <Icon name="refresh" size={14} />
            {t("reset")}
          </Button>
          <Show when={running && !waits}>
            <Button disabled={api.run.stopAsked()} onClick={skip}>
              {t("skip")}
            </Button>
          </Show>
        </div>
        <Show when={running}>
          <p class="rq-line" attr:role="status">
            {waits
              ? t("waits")
              : t("badge", { at: taken().length, total: total() })}
          </p>
        </Show>
        <Show when={idle() ? verdict : undefined}>
          {(line) => (
            <p class="rq-line" attr:role="status">
              {render(line)}
            </p>
          )}
        </Show>
      </div>
    );

    // ── the Queue tab ────────────────────────────────────────────────────
    const summarize = (config: PureConfig) => {
      const nodes = config.nodes.length;
      try {
        const { errors } = api.config.analyze(
          api.config.fromPure(copy(config)),
        );
        return { nodes, errors };
      } catch {
        return { nodes, errors: 1 };
      }
    };

    const QueueTab = () => {
      let picker: HTMLInputElement | undefined;
      let root = signal<HTMLDivElement | undefined>(undefined);
      const move = (from: number, to: number) =>
        flipReorder(
          root,
          ROW,
          () =>
            setState((draft) => {
              const [step] = draft.steps.splice(from, 1);
              if (step !== undefined) draft.steps.splice(to, 0, step);
            }),
          (el) => el.dataset.flipKey ?? null,
        );
      // the panel around the tab is what scrolls
      const drag = createDragReorder(
        () => root?.parentElement ?? undefined,
        move,
      );

      const StepRow = (props: { step: Step; index: number }) => {
        const summary = computed(summarize(props.step.config));
        const isOpen = () => state.open === props.step.id;
        const busy = () => props.step.status === "running";
        const count = () =>
          busy() ? countOf(api.run.progress()) : props.step.reached;
        const dropAt = () => {
          if (drag.dropIndex() === props.index) return "before";
          const last = props.index === state.steps.length - 1;
          return last && drag.dropIndex() === state.steps.length
            ? "after"
            : undefined;
        };
        return (
          <li
            class="rq-step"
            data-flip-key={props.step.id}
            data-status={props.step.status}
            data-off={props.step.enabled ? undefined : ""}
            data-dragging={drag.dragIndex() === props.index ? "" : undefined}
            data-drop={dropAt()}
            aria-current={isOpen() ? "true" : undefined}
            tabindex="0"
            title={t("open", { name: props.step.name })}
            onKeyDown={(e) => {
              if (e.key === "Enter" && e.target === e.currentTarget)
                open(props.step.id);
            }}
            onClick={(e) => {
              if ((e.target as Element).closest(".rq-own") === null)
                open(props.step.id);
            }}
          >
            <span
              class="rq-own rq-grip"
              attr:role="button"
              tabindex="0"
              aria-label={t("grip")}
              title={t("grip")}
              {...drag.handlers(props.index)}
            >
              <Icon name="drag-drop" size={18} />
            </span>
            <Switch
              class="rq-own"
              checked={props.step.enabled}
              onChange={(enabled) => patchStep(props.step.id, { enabled })}
              ariaLabel={t("enable", { name: props.step.name })}
            />
            <div class="rq-text">
              <div class="rq-name">
                {/* under the field it keeps the width, so the row does not jump */}
                <span aria-hidden={isOpen() ? "true" : undefined}>
                  {props.step.name}
                </span>
                <Show when={isOpen()}>
                  <Input
                    class="rq-own"
                    value={props.step.name}
                    aria-label={t("name")}
                    onInput={(e) =>
                      patchStep(props.step.id, { name: e.currentTarget.value })
                    }
                  />
                </Show>
              </div>
              <p class="rq-meta">
                {t("nodes", { count: summary.nodes })}
                <Show when={summary.errors > 0}>
                  <span class="rq-bad">
                    {" · "}
                    {t("errors", { count: summary.errors })}
                  </span>
                </Show>
                {" · "}
                {t(`status.${props.step.status}`)}
                <Show when={count()}>{(reached) => <> · {reached}</>}</Show>
              </p>
            </div>
            <IconButton
              class="rq-own rq-side rq-play"
              icon="play"
              label={t("runOne")}
              disabled={!idle() || !hasAddress()}
              onClick={() => runOne(props.step)}
            />
            <IconButton
              class="rq-own rq-side rq-remove"
              icon="x"
              label={t("remove")}
              disabled={busy()}
              onClick={() => remove(({ id }) => id === props.step.id)}
            />
            <Show when={props.step.note}>
              {(note) => <p class="rq-note">{render(note)}</p>}
            </Show>
          </li>
        );
      };

      effect(() => {
        const panel = root?.parentElement;
        if (!panel) return;
        const leave = ({ target }: Event) => {
          const empty = target === panel || (target as Element).matches(EMPTY);
          if (empty && state.open !== undefined) close();
        };
        panel.addEventListener("click", leave);
        onCleanup(() => panel.removeEventListener("click", leave));
      });

      return (
        <div class="rq" ref={(el) => (root = el)}>
          <div class="rq-actions">
            <Button onClick={() => picker?.click()}>
              <Icon name="upload" size={14} />
              {t("importFiles")}
            </Button>
            <Button
              disabled={!state.steps.some(notRun)}
              onClick={() => remove(notRun)}
            >
              <Icon name="trash" size={14} />
              {t("clear")}
            </Button>
            <input
              ref={picker}
              type="file"
              accept=".json,application/json"
              multiple
              hidden
              onInput={(e) => {
                const files = e.currentTarget.files;
                if (files !== null && files.length > 0) void importFiles(files);
                e.currentTarget.value = "";
              }}
            />
          </div>

          <Show
            when={state.steps.length > 0}
            fallback={<p class="rq-muted">{t("empty")}</p>}
          >
            <ul class="rq-list">
              <For each={state.steps}>
                {(step, index) => <StepRow step={step} index={index} />}
              </For>
            </ul>
          </Show>

          <Switch
            checked={state.stopOnError}
            onChange={(stopOnError) =>
              setState((draft) => {
                draft.stopOnError = stopOnError;
              })
            }
            label={t("stopOnError")}
          />

          <QueueControls />

          <Show when={problem ?? (full ? text("full") : undefined)}>
            {(line) => (
              <p class="rq-err" attr:role="alert">
                {render(line)}
              </p>
            )}
          </Show>
        </div>
      );
    };

    api.ui.panelTab({
      id: "queue",
      label: text("tab"),
      Component: QueueTab,
      order: 45,
    });

    api.ui.slot("run.controls", (props) => (
      <div class="rq-apart">
        <QueueControls
          addressReady={props.addressReady}
          applyAddress={props.applyAddress}
        />
      </div>
    ));

    const openName = () =>
      state.steps.find(({ id }) => id === state.open)?.name;
    api.ui.slot("stack.summary", () => (
      <Show when={state.own !== undefined}>
        <div class="rq-opened" title={openName() ?? t("aside")}>
          <Icon name="queue" size={14} />
          <span>{openName() ?? t("aside")}</span>
          <IconButton
            class="rq-close"
            icon="x"
            label={t("back")}
            onClick={close}
          />
        </div>
      </Show>
    ));

    api.ui.slot("topbar", () => (
      <IconButton
        icon="queue"
        label={t("add")}
        disabled={api.store.nodes().length === 0}
        onClick={(e) =>
          enqueue(freeName(), e.currentTarget, () => api.store.nodes())
        }
      />
    ));

    api.ui.slot("code.actions", (props) => (
      <IconButton
        class="rq-code"
        icon="queue"
        label={t("addCode")}
        onClick={(e) =>
          enqueue(freeName(), e.currentTarget, () =>
            api.config.parse(props.text()),
          )
        }
      />
    ));

    api.ui.slot("preset.actions", (props) => (
      <IconButton
        class="rq-side rq-preset"
        icon="queue"
        label={t("addNamed", { name: props.preset.name })}
        onClick={(e) => {
          const { name, nodes } = props.preset;
          enqueue(name, e.currentTarget, () =>
            api.config.sanitize(copy(nodes)),
          );
        }}
      />
    ));
  },
});
