import { computed, effect, onCleanup, signal, store, untrack } from "reze-js";
import type { Component } from "~/types/component";
import { sanitizeNodes } from "~/lib/node-shape";
import { storage } from "~/lib/storage";
import { seedModelNames } from "~/lib/model-db";
import { STORAGE_KEY } from "~/constants";
import { createDefaultNodes } from "~/lib/nodes";
import { locale } from "~/lib/i18n";
import { RUN_ID_KEY, runClient } from "~/lib/run-client";
import { faviconStatusFor, syncFavicon } from "~/lib/favicon-status";
import type { StackNode } from "~/types/node";
import { NodesActionType } from "~/types/actions";
import { createNodesDispatch } from "~/context/reducer";
import { pluginRuntime } from "~/lib/plugins/runtime";
import { bindStore } from "~/context/store-bridge";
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

const loadNodes = (): StackNode[] => {
  // Every entry is parsed, not trusted: a tree written by an older build,
  // truncated by a full quota or hand-edited carries shapes the forms read
  // during render, and a throw there would break the render.
  // Unreadable storage and corrupt JSON both come back as `undefined`.
  const nodes = sanitizeNodes(storage.getJson(STORAGE_KEY));
  return nodes.length > 0 ? nodes : createDefaultNodes();
};

export const App: Component = () => {
  const nodes = store(loadNodes());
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

  // Single write path for persistence: any store change lands in localStorage.
  // The compute must read through the store: a snapshot taken here would only
  // persist the initial state. The write is debounced: serialisation subscribes
  // to every option leaf, so typing in a number field would otherwise block the
  // main thread once per keystroke.
  let saveTimer: number | undefined;
  effect(() => {
    const json = JSON.stringify(nodes);
    untrack(() => {
      clearTimeout(saveTimer);
      saveTimer = window.setTimeout(() => {
        // a full or blocked storage keeps the app usable: the write is lost
        storage.set(STORAGE_KEY, json);
      }, 300);
    });
  });
  onCleanup(() => clearTimeout(saveTimer));
  const refresh = window.setInterval(() => {
    if (!document.hidden) void refreshPresets();
  }, 5000);
  onCleanup(() => clearInterval(refresh));

  // Never send the browser's saved presets to an arbitrary ?api= URL.
  const initial = JSON.stringify(nodes);
  let saved = initial;
  let restored = false;
  effect(() => {
    const url = endpoint();
    const disk = presetsDisk();
    const auto =
      endpointConfigured() &&
      /^(wss:\/\/[a-f0-9]{16}\.kuma\.pics|wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?)\/run$/.test(
        url,
      );
    if (auto && (disk === "idle" || disk === "failed")) {
      const retry = window.setTimeout(
        () => void syncPresets(),
        disk === "idle" ? 0 : 10000,
      );
      onCleanup(() => clearTimeout(retry));
      return;
    }
    if (disk !== "synced") return;
    const json = JSON.stringify(nodes);
    if (!restored) {
      restored = true;
      const draft = diskDraft();
      // The first remote read can finish after the user has started typing.
      if (draft && json === initial && draft.nodes.length) {
        untrack(() => {
          dispatch({ type: NodesActionType.IMPORT, payload: draft.nodes });
          saved = JSON.stringify(nodes);
        });
        return;
      }
    }
    if (saved === json) return;
    const timer = window.setTimeout(() => {
      const previous = saved;
      saved = json;
      void saveDraft(JSON.parse(json)).then((ok) => {
        if (!ok && saved === json) saved = previous;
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
