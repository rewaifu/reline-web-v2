---
name: reline-web
description: >
  Project rules for reline-web (Reze: reze-js + @rezejs/vite-plugin, @rebase-ui/reze UI kit,
  SCSS modules, Vite, pnpm 12). Use when editing src/**, running the lint/typecheck/build
  gates, touching the node reducer/store, WebSocket clients, persistence, or verifying UI
  behaviour in a browser. Contains the review-derived invariants (uid identity, selector-based
  selection, in-place store updates) that are easy to break.
---

# reline-web — project practices

Stack: **Reze** (`reze-js` 0.1, compiled by `@rezejs/vite-plugin`). For framework patterns the
`reze-patterns` skill is canonical; this file records the project-specific decisions and the
traps this codebase has hit. Migration history and findings: `docs/reze-migration.md`.

## Gates (run them before calling anything done)

| Command          | What it is                                                                                                         |
| ---------------- | ------------------------------------------------------------------------------------------------------------------ |
| `pnpm lint`      | `oxlint --type-aware --type-check` (type-aware: it type-checks test files too, so a failing `tsc` also fails lint) |
| `pnpm typecheck` | `tsc --noEmit`                                                                                                     |
| `pnpm format`    | `oxfmt` (house standard; `.oxfmtrc.json` pins printWidth 80)                                                       |
| `pnpm test`      | vitest: convert round-trip + reducer invariants                                                                    |
| `pnpm build`     | plain `vite build`; output `dist/client`                                                                           |

Compiler diagnostics are not a gate command: the Reze plugin writes them to
`node_modules/.cache/reze-diagnostics.jsonl` during dev and build (see **Diagnostics workflow**).

Package manager: **pnpm 12.3.4**, pinned via `packageManager` in `package.json` (pnpm self-manages that version) —
install with `pnpm install`, never bun/npm; `bun.lock` and `package-lock.json` must never reappear. pnpm 12 keeps
its settings in `pnpm-workspace.yaml` (non-auth `.npmrc` keys are ignored).
What is load-bearing in `pnpm-workspace.yaml` now: `allowBuilds` for `@parcel/watcher` (`false`); a
`minimumReleaseAgeExclude` for `sugar-high@2.4.0`, `@rebase-ui/core@0.1.1` and `@rebase-ui/reze@0.1.2`;
and `patchedDependencies` for `@rebase-ui/reze@0.1.2` (`patches/@rebase-ui__reze@0.1.2.patch`: `const ref`
→ `let ref`, because the production compiler emits `ref = el` and the build fails with
`ILLEGAL_REASSIGNMENT` without it). Dropping the patch brings that build failure back; upgrading
`@rebase-ui/reze` means re-checking the patch.

## Identity: `uid` is the only node identity

`StackNode` has **no `id`**. Position comes from `<For>`'s `index` (a signal read by name in identity mode); everything
that addresses a node (CHANGE/DELETE payloads, `selectedUid`, `data-node-id`,
preprocessor `meta.parents`) uses `uid` (`src/lib/uid.ts`).

Rules that keep keyed rendering cheap (measured before/after in the 2026-09-10 review):

- **Never clone survivors** in MOVE/DELETE. `filter`/`splice` keep references; `<For>` is
  reference-keyed, so survivors' DOM (and their form state, popovers, signals) survives.
  A reindex `.map(node => ({...node, id: index}))` once remounted the whole list per edit.
- New nodes mint uids at construction (`newUid()`); `IMPORT` runs `withFreshUids` so a
  preset applied twice can never share identity; storage/legacy loads use `ensureUids`.
- `StackNodeDraft = Omit<StackNode, "uid">` is the converters' type — uid is minted once
  in `convertPureList`. Don't add uid fields to converters.
- Options merge **in place** through the store proxy (`Object.assign(state[i].options, patch)`)
  — swapping the item reference remounts the card and drops input focus.

## Selection: `selector`, not per-row comparison

`Workspace` (src/routes/workspace/workspace.tsx) owns `let selectedUid = signal<string | null>(null)`
and `const isSelected = selector(() => selectedUid)`. Rows call `isSelected(node.uid)` — one click
recomputes only the entering/leaving rows. Never compare `props.selectedUid() === node.uid` inside
every row (that is O(n) per click).

## Node types are an open registry (`src/lib/nodes`)

`NodeType` is a const of the built-in ids and `type NodeType = string` — **not an enum**; the set of
types is open (plugins add their own). Everything that is "per node type" lives in one `NodeDef`
(`src/lib/nodes/types.ts`): `defaults()` (a factory — never a shared object), `runnerDefaults` (what the
runner takes for an option that a config leaves out: the import fills it in), `schema` (valibot),
`normalize`, `Form`, `doc`, `toPure`/`fromPure`, `prepare` (pre-run hook). Built-ins are defined in
`src/nodes/builtin.ts` (data + converters) and get their forms from `src/nodes/builtin-ui.ts`
(imported by `NodeOptionsForm`) — through the same `nodeRegistry.define/patch/hide` a plugin uses.
Import the registry from `~/lib/nodes` (it registers the built-ins); `~/lib/nodes/registry` alone is empty.

- Adding a node = one `NodeDef` + its form + i18n keys + guide. No enum member, no mapper tables.
- **Orphans**: a node whose type has no definition is kept with its options verbatim and exported as
  it came (`sanitizeNode`, `convertToStack`, `convertToPure`); `NodeOptionsForm` shows a note. Never
  drop an unknown type — that deletes part of a pipeline whose plugin is merely off.
- `sanitizeNode` merges defaults, runs `normalize`, then resets each field the schema rejects to its
  default (`repairOptions`). `convertToPure(nodes, onIssue)` never throws when given `onIssue`
  (use `exportConfig`) — it is called inside the `analyze` computed, where an exception would take the
  analysis down with it. A node that fails is written through unchanged and reported; the run refuses
  to start on any issue.
- Registry state is a module-level `let revision = signal(0)` bumped by each write; readers touch
  `revision` and then read the plain list (see **Plugins**). Plugins define types from inside their own
  `root` (`runtime.ts`).
- All `localStorage` access goes through `src/lib/storage.ts` (`get/set/remove/getJson/setJson`).

## Pipeline stages and diagnostics (`src/lib/pipeline`)

`pipeline.use(stage, fn, {id, before, after})` — stages `import.parse`, `import.sanitize`, `validate`,
`toPure.node`, `toPure.config`, `beforeRun` (the only async one), `export.serialize`, `ws.send`,
`ws.receive`. The runner treats every hook as untrusted: throw / wrong shape / hang / a promise in a
sync stage is caught, recorded in `pipeline.failures()` and skipped; three strikes switch the hook
off (`reenable`). `apply`, `collect`, `applyAsync` and `frame` never throw, which is what makes them
safe inside a computed or effect. Hook results are checked with valibot (`ACCEPTS` in `hooks.ts`).

`analyze(nodes)` (`src/lib/config.ts`) is the one pass that serialises _and_ validates; App owns the
computed and provides it as `AnalysisContext` — Code tab, node cards (`data-diagnostics`, inset edge
stripe, `DiagnosticList`) and Run tab read it, nobody re-serialises. A row with `option` shows the findings about
that option under its field (`FieldFindingsContext`), the card lists the rest. A finding is a `Diagnostic`
(`code`, `severity`, `message: LocalText`, `uid?`, `path?`, `fix?`: a button with new options); built-in rules live in
`pipeline/validate.ts`, a node type adds its own through `NodeDef.validate` (the built-in ones:
`src/nodes/builtin-rules.ts`), called for switched-on nodes only, like `prepare`. **Errors refuse a run**
(`RunTab.connect` re-analyses after `prepare`, journals each reason, sends nothing); warnings do not.
A node the schema already flags is not reported again as `node.convert`. The starter stack and every
stock preset must stay free of findings (`validate.test.ts` — it caught `sharp.diapason_*` being
`min 0` while the form and the default use `-1`).

The runner works from a reader to the first writer below it and skips the rest without a word. `pipeline/order.ts`
marks the skipped nodes and gives "+" the place where a new node runs (an `ADD` without `index` appends). The marks
are judged on the finished config, not on the stack: only there is a plugin's reader a `folder_reader`. `owners` of
`exportConfig` lead from an entry back to its node; an entry that a hook put in place of another has no owner and
gets no mark. A skipped node is a warning; a reader or a writer without a pair is an error, the runner refuses such a run.

## Plugins (`src/lib/plugins`, `sdk/`; author-facing docs: `docs/PLUGINS.en.md` / `docs/PLUGINS.ru.md`; the AI skill for writing plugins is `reline-plugin-author`)

A plugin = ES module + `plugin.json` (id, caps, `integrity` sha384, `sandbox`). Installed **by link to the
manifest**, after a consent card (`PluginsTab`); the registry lives in `localStorage`
(`reline-web:plugins`), verified code is cached (`reline-web:plugin-code:<id>`) and imported from a Blob —
never re-fetched from its URL after the hash check. `?plugin=<url>` only opens the card; nothing installs on
sight. Pieces:

- **Plugin ABI**: `exposeHost()` (runtime.ts, at module load) sets `globalThis.__RELINE__ = { apiVersion,
"reze-js", "reze-js/internal/reactivity", "reze-js/internal/runtime" }`. `relinePlugin()` (`sdk/vite.ts`)
  compiles a plugin with the Reze compiler and rewrites imports of those three specifiers to a shim
  that reads `globalThis.__RELINE__[specifier]` (throws "Reline host not found" when loaded outside Reline).
  A plugin therefore shares the host's reactive graph; a second copy of `reze-js` would not see the host's
  signals. Export names come from `sdk/host-exports.json` (`pnpm sdk:exports` regenerates it).
- `loader.ts` (fetch + policy: https or loopback, pin required except loopback, origin allow-list
  `reline-web:plugins:allow`, size limits), `store.ts` (persisted list; `current` is a plain variable and
  the source of truth, `revision` is a signal that only tells subscribers to read again — the array answers
  at once, so `put` then `get` returns the new list; a `storage` event makes it read the list again, or this tab's next
  write would undo what another one changed — code already running is left alone; the same shape is in `i18n/plugin-dict.ts`,
  `lib/nodes/registry.ts`, `lib/ui/registry.ts`, `lib/pipeline/hooks.ts`), `runtime.ts` (activate/deactivate/boot,
  per-plugin `root(...)` with a disposer list, 5 s activate timeout, late registrations after teardown are
  undone), `api.ts` (`createPluginApi`: namespaces exist only for granted
  caps; names must carry the plugin id — node types `<id>.x`, actions `<id>:x`, WS `x.<id>.x`, hook ids
  `<id>:…`; `ws.*`/`store.action` stages need the `ws`/`store` cap), `worker-host.ts` (sandbox tier: Web
  Worker, `pipeline` cap only, `beforeRun` only — the one async stage; `activate` does not start it without that
  cap).
- `caps` are **consent information, not a sandbox** for the `page` tier; only `sandbox: "worker"` is enforced.
- An update never gives back what the user took away: the card starts from `preview.deniedCaps`, `install` keeps
  `enabled`. Rules for a manifest go to `PluginManifestSchema` (checked when it is fetched); the stored record is read
  with `PluginManifestObject`, or a new rule would drop installed plugins from the list without a word.
- Recovery: `?plugins=off`; boot flag `reline-web:plugins:booting` written by `start()`, cleared by the
  watchdog's `onHealthy` (3 ticks the DOM followed, and every plugin has started) or, until then, by `pagehide` and
  `visibilitychange`; a flag older than 15 s found on a start switches those plugins off (`disabledReason: "crash"`),
  a recent one may be of another tab; the halt overlay offers "disable plugins and reload".
- UI registry (`lib/ui/registry.ts`, typed by `SlotContext` / `OverrideProps`): `<Slot name>` and
  `overridable(id, Base)` wrap each contribution in `Errored` (an override falls back to the component under
  it; a tab or a node form that throws leaves a `BrokenPart` — a line and the report — never an empty place);
  panel tabs are registered like plugin tabs (`config-panel/builtin-tabs.ts`, orders 10–50). **`ConfigPanel`'s
  `active` must stay a `computed`**: `value` is read inside the `UiTabs` content, and a plain function re-ran
  them — remounting the open tab and dropping its state — on every registry change.
- Store: `createNodesDispatch` runs `store.action` hooks → reducer (builtin or `storeActions`) → observers; a
  throwing reducer/hook is recorded (`pipeline.report`), never propagated. `StackNode.ext` (per plugin id)
  travels as `meta.ext`. `bindStore` (called in `App`) lets non-component code reach the stack, and re-checks
  orphan nodes (`NORMALIZE`) when their type gets defined.
- **Bundled plugins** (`bundled.ts`, `scripts/bundle-plugins.mjs`): a deployment (Tauri) lists plugins in `plugins/bundled.json`;
  `start()` runs `syncBundled()` (after the safe-mode check, before the enabled list is picked): installs with all manifest caps,
  `bundled: true`, refreshes on any change of the manifest or pin, keeps a user's off/crash state, prunes dropped ones only after a fully clean read, leaves a
  user's own same-id install alone. `fetchManifest(..., { shipped: true })` requires the page's own scheme+host (compare `protocol`+`host`;
  `URL.origin` is `"null"` for `tauri://`), skips https/pin rules and checks only the shape of the manifest: a refused one leaves
  the old record running with what it was granted. `remove()` refuses a bundled plugin.
- Example plugins: `examples/queue` (built with `relinePlugin()` → `public/plugins/queue`, contract test
  `examples/queue/queue.test.tsx` runs the real source against the real API), `examples/writer-suffix`
  (worker tier, pinned by `scripts/pin-plugin.mjs` into `public/plugins/examples/` — **not in the catalog**). `public/plugins/**` is excluded from oxfmt/oxlint — the hash
  pins bytes; CI rebuilds and `git diff --exit-code`s it. After a reze-js upgrade run `pnpm sdk:exports`.
- Tests that need a fresh module graph use `vi.resetModules()` + stubbed `localStorage`; jsdom cannot import Blob
  URLs or make Workers — use `setModuleLoader` / `setWorkerFactory`. `@rezejs/testing-library` does not
  auto-clean: call `cleanup()` in `afterEach`.

## Untrusted nodes and the reactive scheduler

- **An effect error does not halt the app** (F5, `docs/reze-migration.md`): the error is thrown out of the
  current flush, the rest of that flush is dropped until the next write, and the system keeps running. The
  symptom is a missing update, not a frozen page: the next write works again. Read the first error in the
  console (`pageerror` / `window.onerror`) before blaming a handler.
- **`Errored` catches render errors and later binding errors** (it is `catchError` based), those of a function
  child (`Show`, `dynamic`, a ternary) included, on its first render too. Use the JSX
  form (`<Errored fallback={…}><Workspace/></Errored>`). A failure of the build itself reaches the fallback
  through a plain variable, not a signal: written there, a signal left the effect stale, and the first click
  in the fallback rebuilt it and was lost.
- **Node data from outside the app is parsed at the door**: `sanitizeNodes` /
  `sanitizeNode` (`src/lib/node-shape.ts`, valibot) run in `App.loadNodes` and in
  the reducer's ADD/IMPORT. They drop non-nodes, fill options the type declares
  but the payload lacks, and mint missing uids — the store is rendered directly,
  so an unchecked shape (a stale tree, `options: null`, a hand-edited config) is
  a throw in JSX.
- **Enum maps indexed by stored values need a fallback** (`CHANNELS[mode] ??
CHANNELS[default]` in `screentone.tsx`): an unknown member returns `undefined`
  and reaches `<For>`, which throws during render.
- **The watchdog** (`src/lib/ui-watchdog.ts`, `createWatchdog`) guards the one thing an error boundary
  cannot: a stuck DOM. A signal `beat` is bumped on a 1 s timer and one hidden probe (`<span ref hidden>`)
  renders it; a tick where the probe does not follow counts a strike (3 strikes = stall, stop, `onStall`
  once); a late tick (> 2× interval) counts as neither miss nor keeps a prior miss; 3 healthy ticks call
  `onHealthy`. Only a confirmed stall shows the plain-DOM `showHaltOverlay` (built without the reactive
  system on purpose), with the last `error`/`unhandledrejection` text from `rememberErrors()` and a reload
  button (plus "disable plugins and reload" when plugins are enabled). Tests: `ui-watchdog.test.ts`,
  `crash.test.tsx`, `node-shape.test.ts`.

## Reze traps hit in this repo

- **Signal writes are visible at once**; DOM and effects update on a microtask. Tests call `tick()`
  (`@rezejs/testing-library` — see **Tests**) after a write before asserting on the DOM.
- **An `effect` runs synchronously when created**, before the JSX below it exists, and refs are unset then.
  There is no mount hook. Keep the element in a signal set by `ref={(el) => (node = el)}` and
  read that signal in the effect, or defer the DOM work with `queueMicrotask` inside it. Startup work in
  `App` (`seedModelNames`, plugin start, run recovery) runs in a `queueMicrotask` after the first render.
- **`props.children` is read once by `@rebase-ui/reze` components (F2)**: a reactive single-expression child
  (`{render(label)}`) freezes. Wrap it in a fragment at the call site (`<>{expr}</>`), e.g. `UiTabs` tab
  labels and panel content. Verify the value updates after a language flip.
- **Rows must be DOM nodes or arrays of nodes, not functions (F1)**: a `For` row whose value is a function
  (`Show`, `dynamic`, a ternary, and in dev the `hotComponent` proxies) rebuilds on every list
  change. `NodeStack` therefore reads `resolveOverride(id, Base)` where it builds the list. Regression test:
  `node-card/reorder-identity.test.tsx`. Verify list identity against the **production build**
  (`pnpm build` + `pnpm serve`), not `pnpm dev` — dev HMR proxies are function rows.
- **Read props where they are used.** Destructured props and `const x = props.y` copies are compiler
  diagnostics (`PROPS_DESTRUCTURED`, `SIGNAL_READ_ONCE`), not style.
- **`role` is `attr:role` (F6)**: the compiler flags `role` as `UNKNOWN_ATTRIBUTE` although it is typed.
- **Module state outlives a view.** The panel renders its tabs through a `Switch`, so leaving a tab unmounts
  it — an object created in the component body (the run client did this) closed its WebSocket on the way
  out, and the server read that as a disconnect and cancelled the job. `runClient` is now a module-level
  singleton (`run-client.ts`) and `RunTab` only borrows it; the socket, the progress and the journal survive
  any tab switch.
- **Cleanup belongs to the effect.** `onCleanup` is allowed inside `effect`; subscribe to event listeners by
  returning/registering the unsubscribe there (`onCleanup(() => off())`). A listener that is only attached and
  never released leaks across tab switches.
- Async continuations capture props they need before the first `await`/`.then`
  (see `PathRow.lookup`/`onBlur`): reads of reactive values after an `await` are untracked and hide bugs.
- Module-level reactive state is private to its module (R1): export accessor **functions** (`locale()`,
  `endpoint()`), not signals, unless a Reze component consumes the signal directly.
- Always capture console/pageerror on a fresh load before believing "the handler is broken".

## Diagnostics workflow (dev)

`vite.config.ts` has `reze({ analyze: ["@rebase-ui/reze"], diagnostics: { jsonl: "node_modules/.cache/reze-diagnostics.jsonl" } })`.
The compiler writes one line per finding to that file. Codes that must not appear in app code (migration
gate P6.3): `SIGNAL_READ_ONCE`, `PROPS_DESTRUCTURED`, `INLINE_EACH`, `KEY_ON_ELEMENT`, `UNKNOWN_ATTRIBUTE`,
`EVENT_NAME_LOWERCASE`, `FLOW_PARAM_CALLED`. Review the file after a UI change; it is the fastest way to find
a read that is not tracked. Upstream `@rebase-ui/reze` findings are reported upstream, not patched around
except through `patches/@rebase-ui__reze@0.1.2.patch`.

## UI verification cheatsheet (headless browser)

- `@rebase-ui/reze` controls (Base UI based) need dispatched pointer events, not `el.click()`:
  `pointerdown` + `pointerup` + `click` (all `bubbles`, `pointerId: 1`, `isPrimary: true`).
- The add-node combobox is `aside input[role='combobox']`; plain `aside input` matches the
  hidden `Switch.Input` checkboxes first (role `switch`).
- `blur()` only fires on a focused element — `el.focus()` before testing commit paths.
- `NumberRow` clamps typed values on commit (`min`/`max`); the stepper buttons clamp too.
- localStorage (`reline-web:stack:<runner address>`) holds the stack of each address, see
  `src/lib/stack-record.ts`; it is written debounced (300 ms), so poll after ~500 ms before
  asserting persistence. Closing or hiding the page writes at once (`persist` in
  `src/hooks/use-persist.ts`, the panel layout goes through it too).
- `browser.open({ viewport })` ignores `isMobile`/`hasTouch` and `tab.screenshot({ path })`
  does not always write the file — for phone emulation and screenshots use raw Puppeteer
  inside `tab.run`: `page.setViewport({ …, isMobile: true, hasTouch: true })`,
  `page.screenshot({ path })`. `Page.captureScreenshot` intermittently times out when called
  repeatedly — one screenshot per cell.
- CDP `Input.dispatchTouchEvent` is not available in this harness (times out); test touch
  behaviour with synthetic `PointerEvent`s (`pointerType: "touch"`) plus a check of the
  computed `touch-action` on the gesture surface.
- A real `page.mouse.click` is the only way to move a caret into a textarea — synthetic
  `MouseEvent`s do not move it, so a caret assertion built on them proves nothing.

## Layout / data conventions

- **Icon buttons get `@include hit-area`** (`src/styles/_mixins.scss`): a 13px icon
  paints a 17px button, so most of a 38px header strip looks clickable and is not.
  The mixin overlays a transparent `::after`, so nothing moves or resizes. Keep the
  insets at or below half the neighbour gap (`--space-2` = 8px → 4px horizontal):
  expanded buttons then meet at the border instead of covering each other. Verify
  with `document.elementFromPoint` a few px outside the button box, not by eye.
- **Gestures do not rename.** Renaming is the pencil button. A single click
  anywhere on the card's header strip — the name and the wide empty stretch beside
  it included — selects _and_ folds the node; the grip is the one exception (a drop
  must not fold the card it just dropped, and it is marked `data-drag-handle`, not
  detected by tag). Do not give the title its own handler: a zone handler has to
  `stopPropagation` to keep its zone, which is exactly what made the first click
  dead (the header's fold never ran) and made the old double-click-to-rename
  swallow the fold.
- **A whole row as drag source needs no selector list**: `createDragReorder`'s
  `ownsPress` walks from the press target up to the source and refuses the press
  when any step is a control or _wraps_ one — the visible parts of a switch
  are plain divs, so matching the target alone misses them.
- **Numeric entry is one component**: `NumberField` (input + ▲/▼ steppers) backs both
  `NumberRow` and `SliderRow`, so limits behave the same everywhere — in-range edits
  commit while typing, out-of-range or half-typed ones clamp on blur/Enter, and the
  steppers never step past `min`/`max`.
- Design tokens only from `src/styles/_tokens.scss`; semantic names must stay semantic
  (`--color-success` green, `--color-danger` red). Hover and selected states must differ by
  more than hue (border tint vs background tint) — they are adjacent states on one element.
- Instructions live in `src/instructions/*.md` (plain Markdown + `marked`), keyed by node
  type, rendered through `import.meta.glob` in `ConfigPanel`.
- The Code tab's JSON view is `sugar-high` (`sugar-high/core` + `sugar-high/lang/json`, not the
  full registry — one format must not pull 29 grammars). It escapes its input and returns an
  HTML string, so it needs an `innerHTML` write (the only one in the app; keep it that way). Facts that cost real debugging time: its line spans are separated by **literal newlines** and
  `white-space: pre-wrap` breaks them — never set `display: block` on `.sh__line`, that renders
  the newline _and_ a block box, doubling the line pitch.
- Editing is a transparent `<textarea>` stacked on the highlight layer in one grid cell
  (`grid-area: 1 / 1`) inside a single scrolling `.codeStack`. Rules for that overlay:
  - every text metric (font, size, line-height, padding, `white-space`, `overflow-wrap`,
    `tab-size`) must be identical on both layers, and the field must be `position: relative`
    with a `z-index` (the layer below is positioned by `scroll-y` and would otherwise swallow
    clicks);
  - the highlight layer needs `overflow: hidden` **and a reset of what `column-scroll` adds**
    (gutter, margins, left padding): a box of another width wraps its lines unlike the field
    and clips the tail of the code;
  - CSS alone gives the height, a hidden panel measures 0: the row is `max-content`, the layer ends
    with one more newline, its `<code>` inherits the font;
  - selection tint must stay neutral (`--color-text-muted` at ~35%): the accent tint swallows
    the red string token underneath.
    Verify alignment numerically: `textarea.scrollHeight === pre.scrollHeight`, equal
    `clientWidth`, and a click at a known pixel of line _n_ must put the caret at line _n_.
    Re-highlighting is a single memo over a sub-millisecond parse — no debounce, no cache: do not
    reintroduce either.
- `Ui*` = `@rebase-ui/reze`-backed control wrapper (Base UI; `UiSelect`, `UiCombobox`, `UiSwitch`, `UiTabs`,
  `UiSlider`); plain names = static primitives (`Input`, `Label`, `Icon`). Wording comes from
  the dictionaries — see **i18n** below. Node names are `nodeRegistry.get(type).label` rendered
  through `nodeLabel(type)`; nothing matches a node by its display name.
- Icons come from `src/components/ui/icon.tsx` (inline Tabler paths, 24×24 grid, stroke 2) —
  never a text glyph: `⤓` and `↓` in one toolbar were indistinguishable at 16px and only
  differed by a tray line. Icon-only buttons are 32×32 (`.action`), 16px glyph, and carry
  both `aria-label` and `title`. Keep import/export opposite in direction: import = `upload`
  (arrow out of the tray), download = `download` (arrow into it). Remove a path from
  `PATHS` when its last use goes — `IconName` is derived from it, so a stale entry is silently
  dead weight. Text buttons with a leading symbol (`▶ Запустить`, `■ Стоп`) are labels, not
  icon-only controls, and may stay.
- **One transport layer, `src/lib/ws/`** (import from `~/lib/ws`): `openConnection` is one socket —
  MessagePack envelope (`codec.ts`), the heartbeat (`protocol.ts`: echo 5 s / silence 45 s, handshake limit 12 s → `closed("timeout")`) and
  the `ws.send` / `ws.receive` plugin stages; no reconnect, no request matching. Policies sit on
  top: `run-client.ts` owns a connection per run and its own resume FSM (`status` → `attach`;
  every `start` comes after `version`: a runner whose number is lower than `PROTOCOL_VERSION` in `protocol.ts`, or that
  does not know the question, gets no run; raise the number here and in the runner together, see `WS_API.md`;
  only a drop before `accepted` repeats `start`, with the same `run_id`, which the client makes up: a runner that
  knows the number answers for that run instead of doing the work twice; a `busy` is about somebody else's run and is
  never attached to; “Resume” asks about an unanswered `start` by that number too; every address has a run of its own:
  `find()` looks for it when the page opens or its address changes, `followOtherTabs()` takes a start and a stop from
  the tabs with the same address; retries are bounded by _time_ — 10 min for a followed run, 30 s for a dial that never
  reached the runner — with backoff 1/2/4/8 s then 10 s, and from the second failure `lib/link-probe.ts` asks
  `GET /health` what the link is (online / notStarted / unknown / expired / closed / offline / unreachable / localDown / noNetwork …,
  `X-Krot-Link` verdicts): a _final_ state ends the run at once, the rest is waited for; the Run tab shows the same
  state under the address field via `lib/link-status.ts`); `createHub` / `wsHub` is the shared lazy connection (`ls`, plugin calls)
  with `request` (matched by id + reply method, queued while connecting, typed `WsRequestError`; an `error` frame with the request's id rejects it as `kind: "remote"` at once instead of timing out, with the runner's `failure` when it sent one),
  `call` (declared methods, `wsMethods.define`, valibot-checked request and reply), `on` (pushes)
  and `open`. Never open a `WebSocket` or `encode`/`decode` anywhere else, and never copy the echo
  logic. `WebSocket` is looked up at call time (tests stub the global). Long-lived timers are
  always cleared on settle (request timeouts, echo, stop watchdog).
- The run protocol is `WS_API.md` (repo root, shared with the Python runner). Two rules
  there were paid for in bugs: `start.d.pipeline` is a **MessagePack structure**
  (`convertToPure(nodes)`), never a JSON string — a double-encoded config; and a failed run
  ends with `done {ok:false, error}`, never a success `done` after an `error` frame.
- Path bases belong to the deployment, not to the UI: the runner takes `--root` / `--models`
  (or `RELINE_ROOT` / `RELINE_MODELS_DIR`), reports them on `GET /health`, and resolves
  relative config paths against them (absolute or already-under-root paths are left alone, so
  old configs keep working). The client sends `{pipeline, run_id}` and nothing else — no `root`/
  `models` in `start`, no `root` in `ls`. The run tab has exactly one setting: the address.
- That address lives in `src/lib/ws/endpoint.ts` as a module signal both clients read
  (`endpoint()`, `setEndpoint()`): `run` and `ls` dial the same value, and the next request
  closes the `ls` socket still pointing at the previous host. Every browser tab keeps its own in
  `?api=`; localStorage has the last one used, for a page opened without `?api=`. What is
  typed in the field counts once it is a whole address and is pasted, entered or left.
- Path completion asks for `./name` when the field holds a bare name
  (`PathRow.lookup` in `forms/shared.tsx`): the runner splits the resolved path into
  directory + prefix, so a bare name gives an _empty_ directory, and a runner
  without the `directory = directory or "."` fallback answers an empty list —
  the field looks dead until a slash appears. `./raws` and `raws` must list the
  same thing on the current runner.
- The run UI keeps a **journal** (`RunMessage[]`: `{at, kind, text}`, capped at 50), not a
  single status line: the next run and another address clear it (so does its own button), every `error` frame / dead
  socket / unconfirmed stop / warning appends, and nothing else removes a line. A one-slot notice is what made an error look like
  it "vanished instantly" — the success line of the same run overwrote it.
- `progress` is detailed: `percent` (monotone, one scale per run), `stage`
  (`download|unarchive|read|process|write`), `label` (what runs now), `node` (wire type — the
  editor's own label wins over the runner's `label`), `done/total`, `rate` (images/s; bytes/s
  for `download`), `eta`, `elapsed`, `bytes_done/bytes_total`. Stage line and chips are built
  in the pure `src/lib/run-format.ts` (every formatter is total: garbage → `undefined` →
  chip hidden), so the JSX only picks which chips exist. `rx` bars are 8px; a frame with
  neither stage nor percent shows an indeterminate sweep instead of a strip frozen at 0%.

## Errors: what the user reads, what the developer gets

A failure answers three questions on screen — what, where, what to do — and leaves a report behind.

- **The runner names it with a code**: `failure` of `done`/`error`, a `warning` frame while the run goes
  on (tables in `WS_API.md`, «Описание ошибки»). `lib/failure.ts` narrows it and turns it into words; the
  texts are `failure.code.<code>.{title,hint}` in `messages/failure.ts`. Every part but the code is
  optional — the two are deployed apart — and an unknown code is shown in the runner's own words, an
  unknown warning by the code itself. A new code goes into three places: `errors.py` of the runner, the
  table, the dictionary in both languages (`failure.test.ts` compares the last two). `pages_ready` only looks
  like a warning: `run-client.ts` writes it as an ordinary line, so it is in neither of them.
- `attached` and `done` repeat all the warnings of the run; `run-client.ts` tells only the new ones.
- **What the editor throws for a user is a `LocalError`** (`lib/local-error.ts`; `WsRequestError` is one):
  it carries a `LocalText`, shown through `errorText(error)`. `error.message` is for the console.
- `RunTroubles` (Run tab) shows the failure and the warnings of the run, also while it is going,
  `Crash` / `BrokenPart` what the page itself broke on. All of them end in `CopyReport`; the text is built
  in `lib/error-report.ts`. Production drops `console.*`, so the report is all a developer gets: labels in
  English, the traceback, the versions, the journal, the config as sent — without the runner's address and
  the logins or keys of links.
- Copy through `copyText` (`lib/clipboard.ts`): `navigator.clipboard` does not exist on plain http.
- **A wait has an end and a refusal has a line** where the user is looking: a field, a card, the journal.
- All entries of a switched-off node, its helpers too (`cleandir`, `unarchive`, `download`,
  `psd_postprocess`), go out with `meta.disabled`; without it the runner empties the folder of a writer
  nobody wanted to run.

## i18n (ru / en)

Node names and parameter labels are translated. The **values inside a select are not** —
they stay the raw wire strings (`gray`, `slinear4`, `exact`), the same in both languages, as
the original editor showed them: a list half-translated into Russian («По ширине», «Без
тайлинга») next to library names (Lanczos, Box) reads as a bug, and those are the strings the
runner parses. `src/lib/i18n/`:

- `locale.ts` — `locale()` / `setLocale()` / `LOCALES` / `LOCALE_NAMES`; the choice lives in
  `reline-web:locale`, is detected from `navigator.languages`, and defaults to **ru**.
- `index.ts` — `t(key, params)` (`{name}` placeholders), `render`/`raw`/`message` + the
  `LocalText` type, `MessageKey`, `MessageParams`.
- `messages/{common,nodes,forms,chrome,panel,run,diagnostics,failure}.ts` — one file per area, each with `ru` and
  `en: typeof ru` so a missing or misspelled English key is a compile error;
  `messages/index.ts` merges them. No new wording without both languages.

Rules that the implementation depends on:

- `t()` is typed by the **dotted path** of the merged dictionary — `t("form.upscale.own")`.
  A bad key fails `tsc` (verified: `t("node.upscale.typo")` → TS2345), so there is no runtime
  fallback to chase.
- Never hoist a `t(...)` result into a module constant — it freezes one language for the
  session. Keep the key in the constant (`TABS`, `COLUMN_LABEL_KEYS`, `UiTabDef.labelKey`)
  and call `t` where it renders. `t` reads `locale()` internally, so JSX re-renders on a flip
  with no subscription bookkeeping.
- Option lists are **derived from the enum** — `items={Object.values(ResizeType)}` — never a
  hand-listed set of members; the declaration order in `src/types/enums.ts` is the menu order,
  so adding a member is a one-line change in the enum (plus a line in the node's guide).
  `UiSelect`/`UiCombobox` render `item.rawValue`; there is no option dictionary and nothing to
  keep in sync.
- **Field labels come from the node guides.** `src/instructions/ru/<node>.md` is the reference
  for a parameter's name («Развороты», «Метод тайлинга», «Нижний порог входа» — not «Разброс»,
  «Тайлинг», «Нижний вход»), and the EN guide mirrors it with the EN label. When a label and a
  guide disagree, the guide wins and the label moves: fixing the label alone leaves the doc
  lying, fixing the doc alone leaves the UI lying.
- Never match or compare a node by its display name: `nodeRegistry.get(type).label` +
  `nodeLabel(type)`, and `useAddNode(type: NodeType)` takes the type. Menus resolve a picked
  text back through `nodeMenuEntries()` (the same list the text came from; two types with one
  label are told apart as `Label (type)`), never by `find(nodeLabel(t) === text)`.
- Text that is stored (the run journal) keeps a **key**, not formatted text: `RunMessage.text`
  is `LocalText`, so lines written in Russian re-read in English after a switch (`render()`);
  server text goes through `raw()` and is never looked up as a key. Same for preset
  descriptions (`LocalText`; an old Russian string stored before i18n renders as itself,
  because `t` falls back to the key text).
- Instructions are per language: `src/instructions/{ru,en}/<node_type>.md`, compiled to HTML at build time and
  bundled into the main file by the `import.meta.glob` map in `tabs/instructions-tab.tsx` keyed `"locale/type"`:
  a chunk per guide that failed to load once stayed empty until a reload.
- Placeholders that show an **example wire value** stay identical in both languages:
  `/content/drive/MyDrive/raws`, `/content/models/...`, `1, 2, 3`. A placeholder that is
  wording (`Add node`, `Model name`) is a key like any other label.
- `<html lang>` follows the switcher from an App effect; the prerendered shell ships
  `lang="ru"` (the shell cannot know the visitor). The language is chosen with the
  button after the tabs of the right column (`config-panel.tsx`, a `UiSelect` over `LOCALE_NAMES`); its name is in
  both languages at once, for whoever cannot read the current one.
- Tests: `setLocale()` is an ordinary signal write, but the DOM and effects update on a microtask, so a test
  that reads a message after a switch calls `tick()` from `@rezejs/testing-library` — `src/lib/i18n/i18n.test.ts`
  and `run-format.test.ts` both wrap it in a `use(locale)` helper. `i18n.test.ts` also asserts the
  two dictionaries have identical key sets and no empty strings.

## Workspace layout (no top bar)

There is no bar across the window. `StackToolbar` (`components/stack-toolbar`) is the first row _inside_ the
stack panel: left outline toggle (desktop only), `N nodes · M enabled`, the `stack.summary` plugin slot, fold-all/unfold-all (one button, the icon
shows the next action); the **`+` add-node button** (`AddNode`, the overridable `AddNodeMenu`: an icon button that opens a `UiSearchMenu` — a
popover whose search field takes focus as it opens; `createMenuPosition`'s `onPlaced` is the moment focus can move);
right: the `topbar` plugin slot, settings toggle (desktop only). The left outline has the same `+` in its header.
Everything a large config needs lives on the stack itself: every card has the enable switch (all widths). Card
header, left to right: drag handle, enable switch, rename, name — then plugin slot, swap, delete, fold chevron (a
phone keeps swap and delete in the open card).
Popover components can be tested in jsdom only with `@floating-ui/dom` mocked (its autoUpdate spins on zero-size boxes). The node outline (left column) is a second view, **closed
by default** (`DEFAULT_LAYOUT.hidden.left`); the stack is never hidden (`hidden.middle` is forced `false` on load,
`toggleHidden` takes only `left`/`right`). The layout is stored under `reline-web:layout:v2` — bump the suffix when a
default changes, or stored layouts keep the old one. A phone keeps its fixed bottom switcher (rendered only
when `phone()`), so the toolbar has no panel toggles there.

### Plugin catalog & UI kit

`public/plugins/index.json` is generated (`pnpm plugin:catalog`, also run by `plugin:build`/`plugin:pin`) from the
`plugin.json` files; `catalog.test.ts` fails when it drifts from manifests or code hashes. The catalog section is closed by default, loads
on first open and has a search (`searchCatalog`); it sits below the installed list. Descriptions: `description` +
optional `descriptions: {ru,en}`, read through `pluginDescription(source, locale())`. A panel tab registered by a plugin
gets `scroll: true` (the panel scrolls it); host tabs that scroll themselves leave it off. Keep effects to what they
mean to track: `untrack` the rest, and persist big stores from a revision counter rather than serialising the whole
store on every write. Puppeteer's console type for `console.warn` is
`warn`, not `warning` — filter on both or you will miss them. `lib/plugins/catalog.ts`
reads it (valibot schema, manifest links resolved against the catalog URL); `CatalogSection` in the Plugins tab
fills the URL field and calls `pluginRuntime.preview(url, pin)` — `pin` must equal the manifest's integrity or the
install is refused. A plugin's panel is built from `api.ui.kit` (`Button`, `IconButton`, `Switch`, `Input`,
`Icon` — host components), never its own `<button>`/checkbox styling. Icon-only buttons take `label` (aria-label + title).

### Column splitter

The 10px gap between columns is the handle: a 2px line, horizontally centred, `--handle-y` (set from
`onPointerMove`, removed on a hover-leave without buttons) puts it at the pointer's height — it stays there through a
drag because the pointer is captured. Visible at rest (`--color-border-strong`), accent + taller on hover/focus/drag.

### Tab strip overflow

`UiTabs` is one row, never wrapped or scrolled sideways. Tabs that do not fit go into a burger `UiSelect`
(`variant="icon"`, `itemLabel`) after them; the button in `rowEnd` stands last and takes its room first; the
selected tab always stays on the row, and those of `keep` leave it last (`fitTabs` in
`components/ui/tabs/fit.ts`, pure + tested). Every tab stays mounted: the overflowed ones get `data-overflow` +
`disabled` (out of flow, `visibility:hidden`, skipped by arrow keys) so their natural widths stay measurable;
the idle burger is `position:absolute` for the same reason. Re-fit runs from a `ResizeObserver` (strip + tabs)
and when a tab is chosen that is not on the row: a click on one that is there must not move the others under the
pointer. Tabs have natural width — never give them `flex-grow`, the measurement would include the growth.

## Phones & touch

Three widths are supported and they are _not_ the same rule:

| width                                                                     | layout                                                           |
| ------------------------------------------------------------------------- | ---------------------------------------------------------------- |
| > 860px                                                                   | three side-by-side columns, resizable splitters                  |
| 701–860px                                                                 | columns stacked in one scroll container, the stack at least 60vh |
| ≤ 700px, **or** coarse pointer with `max-height: 500px` (landscape phone) | one panel at a time + fixed bottom switcher                      |

- The phone branch is `PHONE_QUERY = "(max-width: 700px), (pointer: coarse) and (max-height: 500px)"` in
  `workspace.tsx` and the **same query text** must stay in `workspace.module.scss` — `createMediaQuery`
  (`src/hooks/use-media-query.ts`) drives the JS side: `shown()` returns one column, `hidden(key)` becomes
  "not the active panel", the bottom nav sets `phonePanel`, and its buttons are never `disabled` (a switcher always has
  exactly one active item).
- A phone shows **two** panels — `PHONE_COLUMN_KEYS = ["middle", "right"]`: the node list is a second view of
  the same stack, so it is dropped and what was unique to it moved onto the stack panel, phone-only, driven by
  a `phone` prop (never by CSS alone):
  - the `+` add-node button in the stack toolbar (always on screen, never inside the scroller);
  - the enable switch in the node card header (`useToggleEnabled` from `src/hooks/use-node-actions.ts`, shared
    with the node list so the "never disable the last enabled node" rule cannot drift);
  - swap and delete out of the always-visible header (no room for the name, and a stray thumb used to cost a node)
    and into the expanded card, at the two ends of a 40px row; rename stays as the pencil.
    Result: header = grip, enable, pencil, name, chevron. Measured name width: 172px on 390px, 102px on 320px; a
    longer name wraps.
- Nav height uses `grid-auto-flow: column` / `grid-auto-columns` so the same bar fills with two or three buttons.
- The nav is `position: fixed` (z-index 10, under the 50/60 popper layers) and `.columns` reserves it with
  `padding-bottom: calc(var(--nav-h) + var(--safe-bottom))` — `--nav-h` is defined once on `.workspace`.
  Heights use `dvh`, edges use `--safe-*` (from `env(safe-area-inset-*)`, 0 where there is no cutout), and
  `index.html` must keep `viewport-fit=cover` for those insets to be non-zero.
- `@media (pointer: coarse)` is the touch switch, never a width query: `--font-size-field` becomes 16px
  (iOS zooms the page on focusing anything smaller and never zooms back), `--touch-min` (40px) sizes every
  control, the number steppers go from stacked to side by side, and a slider moves under its label and number.
  Coarse rules also apply on a tablet that keeps the desktop layout.
- Component reflow is `@container panel (max-width: 460px)` — `.column` is `container: panel / inline-size`,
  so a 220px desktop side column and a 390px phone panel take the same branch (single-column `grid2`/`grid3`,
  full-width preset trigger). Never duplicate those rules as media queries.
- Reordering is pointer-based (`use-drag-reorder.ts`): HTML5 drag-and-drop **never fires on a touch screen**.
  The gesture is captured on the handle (`touch-action: none` there and only there, so lists still scroll),
  starts after a 6px threshold (a tap must still select the row), and the same handle handles
  ArrowUp/ArrowDown for keyboard moves. `dropIndex` stays the raw insertion index (0..n, placeholder before
  the row at that index); `from`/`to` for the reducer are computed at drop.
- Verification that actually proves a phone layout (headless): `page.setViewport({width, height, isMobile: true,
hasTouch: true})` — `browser.open({viewport})` drops `isMobile`/`hasTouch`, so `(pointer: coarse)` stays
  false and every coarse rule silently does not apply. Clear `reline-web:layout:v2` before the sweep, or hidden
  columns from an earlier run make "no page scroll / one column" pass for the wrong reason.

## Remote model list (mdb)

The list comes from the **runner** (`models` method, `WS_API.md`); the runner fetches
`https://mdb.yor.ovh/v1/files`, keeps a disk copy and refreshes it, so reachability is the deployment's
property, not the visitor's. `src/lib/model-db.ts` keeps it in memory for the whole session:

- `seedModelNames()` runs from `App` at startup (in a `queueMicrotask` after the first render) and fills the index from the `reline-web:mdb:v2` localStorage
  copy with **no network** — the page must not dial the runner (a public page probing `127.0.0.1`) before anyone
  needs the list. `modelNames()` asks the runner when nothing is loaded, and serves a copy older than
  `CACHE_TTL_MS` (6 h) while refreshing behind the caller. `preloadModelNames()` (seed + ask when missing or old,
  never rejects) is for the legacy-config import, which needs download links synchronously.
- `modelsLoaded()` / `modelUrl(name)` read the index synchronously; `modelNames()` is the async
  view. A failed request clears the in-flight promise so the next call retries — never cache a
  rejection. A request is shared only while its address is the one in use: after an edit the next call asks
  the new runner at once, a late answer of the old one is dropped, and whoever waited for it gets the new list.
  A reply is validated with `ModelsReply` (`lib/ws/core.ts`); another shape is an error.
- Model completion must never wait on the network: `PathRow` skips its 250 ms debounce when
  `source === "mdb" && modelsLoaded()` (measured focus → populated list: ~5 ms vs a fetch plus
  250 ms before). Keep the debounce for `ls` sources — it exists to spare the runner.
- `modelUrl` looks into the loaded list, `findModel` asks the runner when the name is not there. A name
  that is not listed stays as typed: the card warns, and the runner has the last word.

## Legacy configs (pre-preprocess format)

A top-level **array** (instead of `{nodes, preprocess}`) is the old shape: `download` /
`unarchive` sit inline in the pipeline and models are addressed as
`/content/models/<name>.pth`. Import migrates it in `src/lib/convert/index.ts`:

- `importContext(nodes, preprocess, options)` absorbs inline preprocessors into the _same_
  context as the `preprocess` section (inline ones are additionally reported), so a legacy
  `unarchive{path: <dir>}` becomes the reader's `unarchive: true` flag and the same folder on
  the way out; a legacy `download{name}` makes the upscale an mdb model.
- The download link is looked up by name through `StackImportOptions.urlOf` — pass
  `modelUrl` from `model-db.ts`. `convertToStack`/`stringToNodes` take `{urlOf, onLegacy}`.
  The Code tab parses first; only a legacy config (`isLegacyConfig`) whose nodes still lack a link (`unlinkedModels`),
  with no fresh list (`modelsStale()`), waits for `preloadModelNames()`, says so, and is converted again. A current
  config never waits.
  `LegacyMigration` is rendered as the status notice.
- **Oldness check** = `isLegacyConfig`: a bare list, or helpers still among the nodes. Only there is a
  `/content/models/…` path looked up in the model list; in a current config it is an own model, so the result
  never depends on whether the list is loaded. The notice needs a `LegacyMigration` with a non-empty list
  (re-importing the app's own export says just «Конфиг применён»).
- Don't invent models: a bare name with no download entry stays `is_own_model: true`, and a
  legacy path the database does not know keeps its path and stays an own model (nothing is
  rewritten, so nothing is reported).
- Rules are covered by `src/lib/convert/legacy.test.ts` (both user-supplied configs).

## Tests

- `src/lib/convert/roundtrip.test.ts` — pure ↔ stack symmetry; keep passing through any
  convert or preset change.
- `src/lib/convert/legacy.test.ts` — legacy array → current config: path→name, link from the
  database, reader unarchive flag, re-export shape, and the "not legacy" negative case.
- `src/context/reducer.test.ts` — uid identity invariants (CHANGE-by-uid, survivor
  identity, MOVE without cloning, ADD, IMPORT fresh uids). Extend it when you touch
  `src/context/reducer.ts`; it is the fastest way to prove no remount storm was reintroduced.
- Component tests use `@rezejs/testing-library` (`mount`, `fire`, `settle`, `tick`, `cleanup`); `afterEach(cleanup)`.
  The old `flush()` is gone: a write is visible at once, the DOM needs `tick()`.

## Presets on the runner's disk

`RELINE_PRESETS_DIR` on the runner (`--presets-dir`) is where presets live; the page uses `config_list` (with
`enabled`) / `config_read` / `config_write` / `config_delete` (`lib/ws/core.ts`, `lib/presets-disk.ts`), one
`user-<n>.json` per preset. `lib/presets.ts`: `syncPresets()` merges (disk wins on equal id, browser-only presets are
uploaded, unreadable files are never overwritten, only `user-*` ids are taken), later saves/deletes go to the disk
while the state is `synced`; a delete that could not reach the runner is remembered (`reline-web:presets:deleted`) so
the next sync does not resurrect it. The Presets tab syncs on open **only when the user chose a runner**
(`endpointConfigured()`) — never dial the default address uninvited. localStorage stays the cache.

For a trusted address (`wss://<16 hex digits>.kuma.pics/run`, localhost) `App.tsx` syncs on its own when the page
opens, tries again 10 s after a failure and asks for the file names every 5 s (`refreshPresets`): a preset whose file is
gone is deleted here too, unless the whole folder is suddenly empty. Each file is sent with its runnable `pipeline`,
which the runner keeps in `pipelines/`.

`draft.json` is the stack on the screen, written 750 ms after a change with the time of the change (`changed_at`; in
the browser the record of the address has `changedAt`, and `savedAt` for the last change a disk has). At the first
sync of an address the draft is read before the presets and opened at once, unless this browser has a later change that
no disk has yet. Folding a card is not a change.
An address seen for the first time begins with the stack changed last in this browser, or with the nodes of the tab
where it was entered. Tabs with the same address take each other's changes from the `storage` event; the tab where the
change was made is the one that saves it.
A later draft, or one that cannot be read, is never overwritten until something is changed here.
