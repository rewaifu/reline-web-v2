import { computed, effect, onCleanup, signal, store, untrack } from "reze-js";
import type { Component } from "~/types/component";
import { sanitizeNodes } from "~/lib/node-shape";
import { storage } from "~/lib/storage";
import { seedModelNames } from "~/lib/model-db";
import {
  openStack,
  readStack,
  stackKey,
  type StackRecord,
} from "~/lib/stack-record";
import { createDefaultNodes } from "~/lib/nodes";
import { locale } from "~/lib/i18n";
import { RUN_ID_KEY, runClient } from "~/lib/run-client";
import { faviconStatusFor, syncFavicon } from "~/lib/favicon-status";
import type { StackNode } from "~/types/node";
import { NodesActionType } from "~/types/actions";
import { notifyObservers } from "~/context/actions";
import { createNodesDispatch } from "~/context/reducer";
import { pluginRuntime } from "~/lib/plugins/runtime";
import { bindStore } from "~/context/store-bridge";
import { persist } from "~/hooks/use-persist";
import {
  AnalysisContext,
  NodesContext,
  NodesDispatchContext,
} from "~/context/contexts";
import { analyze } from "~/lib/config";
import { endpoint, endpointConfigured } from "~/lib/ws";
import {
  diskDraft,
  presetsDisk,
  refreshPresets,
  saveDraft,
  syncPresets,
} from "~/lib/presets";
import { Errored } from "~/components/errored/errored";
import { Crash } from "~/components/crash/crash";
import {
  createWatchdog,
  rememberErrors,
  rememberedError,
  showHaltOverlay,
  type Watchdog,
} from "~/lib/ui-watchdog";
import { Workspace } from "~/routes/workspace/workspace";
import "~/styles/global.scss";

const loadNodes = (saved: unknown): StackNode[] => {
  // Every entry is parsed, not trusted: a tree written by an older build,
  // truncated by a full quota or hand-edited carries shapes the forms read
  // during render, and a throw there would break the render.
  // Unreadable storage and corrupt JSON both come back as `undefined`.
  const nodes = sanitizeNodes(saved);
  const emptied = Array.isArray(saved) && saved.length === 0;
  return nodes.length > 0 || emptied ? nodes : createDefaultNodes();
};

/** What a change is judged by: folding a card is not one. */
const contentOf = (nodes: readonly StackNode[]): string =>
  JSON.stringify(
    nodes.map((node) => ({ ...node, uid: undefined, collapsed: undefined })),
  );

export const App: Component = () => {
  let address = endpoint();
  const kept = openStack(address);
  const nodes = store(loadNodes(kept.nodes));
  const dispatch = createNodesDispatch(nodes);
  // code outside the component tree (plugins) reaches the stack through this
  onCleanup(bindStore(nodes, dispatch));
  // `analyze` never throws for node data, so a bad node cannot break the
  // computed that every panel reads
  const analysis = computed(analyze([...nodes]));

  // the probe: a signal written by a timer and rendered into one hidden node
  let beat = signal(0);
  let beats = 0;
  let probe: HTMLSpanElement | undefined;

  // Startup work runs once the first render is in the DOM: a plugin that
  // misbehaves on start cannot hold up the first paint.
  let watchdog: Watchdog | undefined;
  queueMicrotask(() => {
    // seed the model index from the localStorage copy: model completion and
    // name resolution read it synchronously, so a reload completes at once.
    // The runner is not dialled for it here — it is asked when first needed.
    seedModelNames();
    // the stack is bound above, so a plugin's activation sees it
    void pluginRuntime.start();
    // A reload in the middle of a run must not orphan it: the server keeps
    // the job detached and the run id survived in storage, so ask the server
    // where it stands instead of leaving a dead bar behind.
    if (storage.get(RUN_ID_KEY) !== undefined) runClient.recover();
    // A halt is invisible: the page paints, the inputs ignore the keyboard, and
    // the error that caused it is already behind us. The watchdog watches for
    // exactly that; the error listener keeps the cause for the overlay.
    watchdog = createWatchdog({
      beat: () => {
        beats += 1;
        beat = beats;
        return String(beats);
      },
      rendered: () => probe?.textContent ?? null,
      onStall: () => {
        // a plugin is the likeliest cause of a halt it can be switched off for:
        // the overlay offers that way out only when there is something to turn off
        showHaltOverlay(rememberedError(), {
          onDisablePlugins: pluginRuntime.hasEnabled()
            ? () => pluginRuntime.disableAllStored()
            : undefined,
        });
      },
      // the plugins that started are not what stops the page
      onHealthy: () => pluginRuntime.confirmHealthy(),
    });
    watchdog.start();
  });
  onCleanup(() => watchdog?.stop());
  onCleanup(rememberErrors());

  // The document language drives hyphenation, spell-check and which voice a
  // screen reader uses — a Russian page announced as English is unreadable
  // with a screen reader, so it follows the switcher.
  effect(() => {
    const lang = locale();
    untrack(() => {
      document.documentElement.lang = lang;
    });
  });
  // Tab-icon run status: the panda stays only while idle — a busy run draws
  // a progress ring over it, a finished one a green check, a failed one a
  // red cross. The journal outlives the run, so the outcome badge survives
  // until the next start.
  effect(() => {
    const phase = runClient.phase();
    const percent = runClient.progress()?.percent;
    const last = runClient.messages().at(-1)?.kind;
    untrack(() => syncFavicon(faviconStatusFor(phase, percent, last)));
  });

  let changedAt = signal(kept.changedAt);
  let savedAt = signal(kept.savedAt);
  /** The change that another tab with this address made: that tab saves it. */
  let takenAt = signal<number | undefined>(undefined);
  // Single write path for persistence: any store change lands in localStorage.
  // The compute must read through the store: a snapshot taken here would only
  // persist the initial state. The write is debounced: serialisation subscribes
  // to every option leaf, so typing in a number field would otherwise block the
  // main thread once per keystroke.
  persist(
    () => stackKey(endpoint()),
    () =>
      changedAt === takenAt
        ? undefined
        : { nodes, changedAt, savedAt, usedAt: Date.now() },
  );

  const refresh = window.setInterval(() => {
    if (!document.hidden) void refreshPresets();
  }, 5000);
  onCleanup(() => clearInterval(refresh));

  // The stack on the runner's disk is opened, unless this browser has a later
  // change that no disk has yet.
  const initial = contentOf(nodes);
  const stack = computed(contentOf(nodes));
  let dated = initial;
  effect(() => {
    if (stack === dated) return;
    dated = stack;
    // the draft may come from a computer whose clock is ahead
    const draftAt = diskDraft()?.changedAt ?? 0;
    changedAt = Math.max(Date.now(), changedAt + 1, draftAt + 1);
  });

  /** The change that gave way to the draft: no news when another tab writes it. */
  let replacedAt: number | undefined;
  const show = (stored: StackRecord) => {
    nodes.splice(0, nodes.length, ...loadNodes(stored.nodes));
    dated = stack;
    changedAt = stored.changedAt;
    savedAt = stored.savedAt;
  };
  const takeFromOtherTabs = () => {
    const stored = readStack(endpoint());
    if (!stored || stored.changedAt <= changedAt) return;
    if (stored.changedAt === replacedAt) return;
    show(stored);
    takenAt = changedAt;
    asked = current();
  };
  window.addEventListener("storage", takeFromOtherTabs);
  onCleanup(() => window.removeEventListener("storage", takeFromOtherTabs));

  // Never send the browser's saved presets to an arbitrary ?api= URL.
  const current = () => ({ at: changedAt, stack });
  let asked = untrack(current);
  let opened = false;
  effect(() => {
    const url = endpoint();
    if (url !== address) {
      address = url;
      opened = false;
      takenAt = undefined;
      const own = readStack(url);
      if (own)
        untrack(() => {
          show(own);
          notifyObservers({
            type: NodesActionType.IMPORT,
            payload: own.nodes,
            origin: "disk",
          });
          dated = stack;
        });
    }
    const disk = presetsDisk();
    const auto =
      endpointConfigured() &&
      /^(wss:\/\/[a-f0-9]{16}\.kuma\.pics|wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?)\/run$/.test(
        url,
      );
    const draft = diskDraft();
    // the draft is opened as soon as it is there: the presets may take long
    const waiting = disk !== "synced" && (opened || !draft);
    // what is typed while it is being read gives way to a later one
    if (waiting && draft !== null) asked = untrack(current);
    if (auto && (disk === "idle" || disk === "failed")) {
      const retry = window.setTimeout(
        () => void syncPresets(),
        disk === "idle" ? 0 : 10000,
      );
      onCleanup(() => clearTimeout(retry));
      return;
    }
    if (waiting) return;
    let draftAt = draft ? (draft.changedAt ?? 0) : -1;
    // one that cannot be read is replaced only by a change made after that
    if (draft === null) draftAt = asked.at;
    const isNew = (at: number) => at > draftAt && (!draft || at > savedAt);
    if (!opened) {
      opened = true;
      if (
        draft?.nodes.length &&
        !isNew(asked.at) &&
        contentOf(draft.nodes) !== asked.stack
      ) {
        untrack(() =>
          dispatch({
            type: NodesActionType.IMPORT,
            payload: draft.nodes,
            origin: "disk",
          }),
        );
        dated = stack;
        replacedAt = changedAt;
        changedAt = draftAt;
      }
    }
    // opened just now, or saved by a page that did not get the answer
    if (draft && draftAt === changedAt) savedAt = draftAt;
    const at = changedAt;
    if (!isNew(at) || at === takenAt) return;
    const timer = window.setTimeout(() => {
      void saveDraft(JSON.parse(JSON.stringify(nodes)), at).then((ok) => {
        if (ok && url === address) savedAt = at;
      });
    }, 750);
    onCleanup(() => clearTimeout(timer));
  });

  return (
    <NodesContext value={nodes}>
      <NodesDispatchContext value={dispatch}>
        <AnalysisContext value={() => analysis}>
          <main>
            <h1 class="visually-hidden">reline-web</h1>
            {/* An uncaught error in the workspace is shown in place of it, and
              the rest of the page (the boundary's fallback) stays usable. */}
            <Errored
              fallback={(error) => {
                console.error("workspace crashed", error());
                return <Crash error={error} />;
              }}
            >
              <Workspace />
            </Errored>
            {/* read by the watchdog: if this stops following the timer, the
              reactive system is gone and nothing else on the page will move */}
            <span ref={(el) => (probe = el)} hidden>
              {beat}
            </span>
          </main>
        </AnalysisContext>
      </NodesDispatchContext>
    </NodesContext>
  );
};
