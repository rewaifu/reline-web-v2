# Reline plugins

**English** · [Русский](PLUGINS.ru.md)

A plugin is one ES module with a `plugin.json` next to it. A user installs it **by link** to
`plugin.json`; the editor shows what the plugin asks for, checks the code hash, keeps the install
in `localStorage` and starts the plugin on every load. A plugin can add and change nodes, the UI,
pipeline stages (import, validation, export, run), store actions and requests to the runner.

- [For users](#for-users)
- [Quick start](#quick-start)
- [Local development](#local-development)
- [Manifest](#manifest)
- [API](#api)
- [Pipeline stages](#pipeline-stages)
- [Security — what is and is not guaranteed](#security)
- [Building and publishing](#building-and-publishing)
- [Getting into the catalog](#getting-into-the-catalog)
- [Examples](#examples)
- [Testing a plugin](#testing-a-plugin)
- [Author checklist](#author-checklist)

## For users

**Installing.** The "Plugins" tab → paste a link to `plugin.json` → "Check". The editor downloads
the manifest and the code, computes SHA-384 and shows a card: source, version, hash, where the
plugin runs and which permissions it asks for (each can be taken away). "Install" — and the plugin
runs. A link like `https://editor/?plugin=<link to plugin.json>` opens the same card; **nothing is
installed by a link alone**.

**Updating.** "Update" on an installed plugin opens the same card with your earlier choice: a
permission you took away stays away until you tick it, and one the installed version did not ask for is
ticked and marked `NEW`. The same mark stands by the place when an isolated plugin moves to the
editor's page. A plugin that is switched off stays off.

**Catalog.** Below the installed list there is a collapsed "Verified plugins" section: a list read
from `plugins/index.json`, which is served next to the editor (`public/plugins/index.json`). It is
loaded on first expand and has a search (name, id, description in any language, permissions).
"Install" fills in the entry's link, opens the same card and scrolls to it; the rest is exactly
the manual flow. "Verified" means: the entry names the SHA-384 of the code, and the manifest it
points to must pin that same hash — otherwise the install is refused ("the plugin no longer
matches its catalog entry"). The catalog is a shop window, not a gate: installing by link works
without it. If the file is missing or broken, the tab still works and the section says "The list
is unavailable" with "Retry".

**Description.** A plugin's description is shown in the interface language when the author wrote
`descriptions.en` / `descriptions.ru`; otherwise `description`, otherwise whichever exists.

**What is remembered.** In `localStorage`: the installed list (`reline-web:plugins`), the verified
code (`reline-web:plugin-code:<id>` — the plugin starts from the cache, no network), the plugin's
own data (`reline-web:plugin:<id>:…`, at most 256 KB per plugin).

**Switching off and removing.** The switch on a plugin turns it off at once, without a reload:
everything it registered (nodes, tabs, hooks, actions) is taken away. Its data stays. Nodes of its
types stay in the config as they are ("orphans") and come back to life when the plugin is switched
on again.

**Several tabs.** The installed list is common to all open tabs: a change made in one shows in the
others at once. A plugin already running in another tab goes on as it was started there until that tab
is reloaded, even if you switched it off, removed it or took a permission away.

**If something breaks.**

- `?plugins=off` in the address — safe mode: no plugin is loaded.
- If the page freezes, an
  overlay offers "Disable plugins and reload".
- If the previous run never got to "the page is alive" (the tab was killed, the page froze), the
  plugins that started then are switched off at the next open, and the Plugins tab says so. For its
  first 15 seconds such a run is taken for another tab that is still opening.
- A hook that throws 3 times in a row is disabled; failures are listed in the Plugins tab.

**Restricting sources.** `localStorage["reline-web:plugins:allow"] = ["https://plugins.example"]` —
then plugins can be installed only from there (empty = from anywhere, under the rules below).

## Quick start

```ts
// src/index.tsx
import { definePlugin } from "@reline/plugin-sdk";

export default definePlugin<"nodes" | "i18n">({
  activate(api) {
    api.i18n.add("en", { name: "Border" });
    api.i18n.add("ru", { name: "Рамка" });
    api.nodes.define({
      type: "acme.border.add", // <plugin id>.<name>
      label: api.i18n.text("name"),
      defaults: () => ({ width: 8 }),
      // Form, schema, toPure, fromPure, validate… — all optional
    });
  },
});
```

```ts
// vite.config.ts
import reze from "@rezejs/vite-plugin";
import { defineConfig } from "vite";
import { relinePlugin } from "@reline/plugin-sdk/vite"; // sdk/vite.ts in this repository

export default defineConfig({
  plugins: [
    relinePlugin({
      manifest: {
        id: "acme.border",
        name: "Border",
        version: "1.0.0",
        caps: ["nodes", "i18n"],
      },
    }),
    reze(),
  ],
  build: { outDir: "dist", lib: { entry: "src/index.tsx", formats: ["es"] } },
});
```

`vite build` puts the module and a `plugin.json` with the hash into `dist/`. Publish both over
https — the link to `plugin.json` is the install link.

No build is fine too: a plain ES module without imports, `export default { activate(api) {…} }`,
plus a `plugin.json` with a hash (`scripts/pin-plugin.mjs`). Without a build there is no Reze: use only `api`.

## Local development

1. Put the built plugin into `public/plugins/<name>/` of the editor repository (`plugin.json` and
   the module side by side) and run `pnpm dev`. The install link is
   `http://localhost:3000/plugins/<name>/plugin.json`. For `localhost` a hash is optional and
   `http:` is allowed.
2. "Plugins" tab → paste the link → "Check" → "Install". Or open
   `http://localhost:3000/?plugin=<link to plugin.json>`: the card appears by itself, but you still
   install by hand.
3. After a rebuild the hash changes: press "Update" on the plugin (or check the link again) — the
   editor shows an update card. Bump the manifest `version` on every release, otherwise users with
   a cached copy will not see a difference.
4. Your own server on another port works if it sends CORS (`Access-Control-Allow-Origin`) and the
   module lives on the same origin as the manifest (a different origin requires `integrity`).
5. If something breaks so badly the page will not open — `?plugins=off` in the address.

A plugin's log (`api.log`) and hook failures are visible in the Plugins tab.

## Manifest

```jsonc
{
  "id": "acme.border", // a.b[.c…], lower-case, [a-z0-9-]; prefix of everything the plugin owns
  "name": "Border",
  "version": "1.0.0",
  "api": 2, // generation of the editor API; incompatible plugins are refused
  "description": "…", // one language; the fallback for every reader
  "descriptions": { "ru": "…", "en": "…" }, // optional, either; shown in the reader's language
  "entry": "border.js", // relative to the manifest
  "integrity": "sha384-…", // required, except on a local development server
  "caps": ["nodes", "ui"], // what it asks for
  "requires": { "acme.base": "1.2.0" }, // other plugins (id → minimum version), started first
  "sandbox": "page", // or "worker" (see below)
}
```

Loading rules: only `https:` (or `http://localhost`); code on another origin is accepted only with
`integrity`; manifest ≤ 64 KB, code ≤ 1 MB; no cookies and no cache; exactly the hashed code runs
(imported from a Blob, not re-fetched by link).

**Permissions (`caps`)**: `nodes`, `ui`, `pipeline`, `store`, `ws`, `i18n`, `storage`, `run`,
`config`. The `api` object contains **only** the namespaces that were granted; there are no others.

## API

`activate(api)` is called once; it may be `async` (up to 5 s) and may return a cleanup function.
Everything registered through `api.*` is removed when the plugin is switched off. Always present:
`api.id`, `api.version`, `api.log(...)`, `api.onDispose(fn)`. Reze comes from `reze-js` in the plugin source;
the build rewrites that import to the editor's own copy (a copy bundled into the plugin is not used).

Names owned by a plugin start with its id: node types `<id>.<name>`, store actions `<id>:<name>`,
WS methods `x.<id>.<name>`; hooks get the `<id>:` prefix automatically.

### `api.nodes`

`define(def)` · `patch(type, changes)` · `hide(type)` · `get` · `list` · `create(type)`.
`NodeDef` is the single description of a type: `defaults()`, `schema` (valibot), `normalize`,
`Form`, `doc`, `toPure`/`fromPure` (how a node becomes the runner config and back), `validate`,
`prepare` (the last chance to change a node before a run). Neither of the last two is called for a
switched-off node. `patch` changes **any** type, built-ins included. Nodes of a type that has no
definition are not lost: they are kept as they are, and when a definition appears their options are
brought to its schema.

### `api.ui`

- `slot(name, Component, {order})` — `topbar` (the toolbar above the stack, its right side:
  badges and small buttons), `stack.summary` (the same toolbar, after the number of nodes), `stack.footer` (below the node list), `run.controls` (the Run tab, under its
  buttons; receives `{ addressReady, applyAddress }`: whether the address is complete, and putting it to use), `preset.actions` (a preset's row, before its ×; receives `{ preset }`),
  `code.actions` (the buttons of the Code tab; receives `{ text }`, a function that returns the config shown), `node.card.header` and
  `node.card.footer` (the last two receive `{ node }`). Every contribution has its own error boundary.
- `override(id, wrap)` — replace or wrap `NodeCard`, `NodeBody`, `AddNodeMenu`: `wrap` receives the
  previous component and returns the new one. If the new one throws while rendering, the previous
  one is drawn.
- `panelTab({id, label, Component, order, scroll})` — a tab of the right panel (the built-in tabs
  use orders 10–50). The panel scrolls a plugin tab's content itself (`scroll` defaults to
  `true`); `scroll: false` if the tab manages scrolling on its own.
- `kit` — the editor's own controls as components: `Button` (`variant="primary"`), `IconButton`
  (`icon`, `label` — both the aria-label and the tooltip), `Switch`, `Input`, `Icon` (icon names
  are `IconName`, for example `plus`, `trash`, `pencil`, `arrow-up`, `refresh`, `play`). Use them
  instead of your own `<button>`s and checkboxes: the plugin's panel looks like the other tabs, and
  density, touch sizes and tokens come from the editor.
- `styles(css)` — global CSS after the editor's; may change tokens (`:root{--color-…}`). Keep your
  own selectors under your own class.

An error **inside an effect** (not in a render) is handled where it happens: wrap effect code in `try/catch`.

### `api.pipeline`

`use(stage, fn, {id, before, after, timeoutMs})` — a stage hook (below). `failures()` — failures of
your hooks.

### `api.store`

`nodes()` (the live stack, reactive), `dispatch(action)`, `action(type, reducer)` — your own
actions, `observe(fn)` (an import with `origin: "disk"` was made by the editor, not the user). A node can carry data: `CHANGE` with `ext: { "<id>": … }` (merged by key);
it travels with the node into the storage, the export (`meta.ext`) and the import.

### `api.ws`

`method({name, request, response, timeoutMs})` (valibot schemas; name `x.<id>.<name>`),
`call(name, data)` — request and response are checked against the schemas, `request`,
`on(method, fn)` — server pushes, `open()`. Frames can be intercepted with the `ws.send` /
`ws.receive` hooks.

### `api.i18n`

`add(locale, {key: string})`, `text(key, params)` — a `LocalText` for labels, diagnostics and tabs,
`t(key, params)` — a string now (reactive in JSX), `render(text)` — the same for any `LocalText` of the
editor: how a run ended, a diagnostic. Lookup order: interface language → en → any → the key.

### `api.storage`

`get/set/remove/getJson/setJson` under the plugin's prefix, 256 KB quota (`set` returns `false`).

### `api.run` and `api.config`

`run.start(config)` → `Promise<{ok, cancelled, text, warnings, lost, forgotten}>` when the run ends (rejects if a run
is already going), `run.stop()`, `run.stopAsked()`, `run.phase()`, `run.progress()`, `run.record()` (the current or the last run: `runId`, and
`startId` until the runner answers; if this page started it, also `config`, and for a start from the editor `uids`, the nodes of the stack it was made of), `run.recover(number)` (watch a run again), `run.onFinish(fn)`.
`config.analyze(nodes)` → `{config, text, diagnostics, errors}`, `toPure`, `fromPure`,
`parse(text)`, `sanitize(nodes)` (stored nodes, a preset for one, as an import would take them), `replaceStack(nodes)`.

In the result of a run `cancelled` is `true` whenever the run was asked to stop, together with
`ok: true` if it completed all the same: do not start the next run after it. `lost: true` means that the
editor stopped watching before it learned how the run ended: the runner may be busy with it still and
refuse the next one. `forgotten: true` means that the runner does not know this run: it was restarted, for one.

### The worker tier (`"sandbox": "worker"`)

A worker plugin gets a smaller `api`: `id`, `version`, `log(...)` and one hook,
`api.pipeline.beforeRun(fn)`, where `fn(config)` returns the config (or a promise of it). There is
no Reze, no DOM, no other namespace. Write it as a plain ES module — see
`examples/writer-suffix/writer-suffix.js`:

```js
export default {
  activate(api) {
    api.pipeline.beforeRun((config) => ({
      ...config /* change what you need */,
    }));
  },
};
```

The manifest must ask for `pipeline`, the permission for the run config, and for nothing else. Without
that permission the code does not start. If the user takes it away, or the plugin was installed before
this rule and never asked for it, the plugin stays in the list and its row says why it is not running.

## Pipeline stages

| Stage                    | In → out                           | When                                   |
| ------------------------ | ---------------------------------- | -------------------------------------- |
| `import.parse`           | parsed JSON → JSON                 | config pasted/opened, before parsing   |
| `import.sanitize`        | `unknown[]` of nodes → `unknown[]` | any import, before the built-in checks |
| `validate`               | stack → `Diagnostic[]`             | always; **an error blocks the run**    |
| `toPure.node`            | `PureNode[]`, node → `PureNode[]`  | building the config, per node          |
| `toPure.config`          | config, stack → config             | building the whole config              |
| `beforeRun`              | config → config (**async**)        | right before sending to the runner     |
| `export.serialize`       | text, config → text                | the Code tab, copy, file               |
| `ws.send` / `ws.receive` | frame → frame / `null`             | every frame (heartbeat excluded)       |
| `store.action`           | action → action / `null`           | every action on the stack              |

A hook that returns nothing leaves the value as is (mutate it in place if you like); one that
returns a value of the right shape replaces it. A wrong shape, an exception, a hang (`beforeRun`:
10 s), a promise in a synchronous stage — a failure: it is recorded, the hook is skipped, the value
goes on. Three in a row and the hook is disabled. Order is by registration, refined with
`before`/`after` (another plugin's hook id is `<plugin id>:<hook id>`).

`validate` returns `Diagnostic { code, severity: "error"|"warn", message: LocalText, uid?, path?, fix? }`.
`path` is the option it is about: the message stands under its field where the form has a place for
it, otherwise at the top of the card.
`fix: { label, options }` adds a button that puts these options into the node `uid`.

## Security

**A `page` plugin (the default) is code on the editor's page with the same rights.** It sees your
configs and `localStorage` and can send requests to the runner (and the runner can clean folders and
delete sources). The `caps` list and the card are **information for the user**, not a sandbox: the
`api` object holds nothing extra, but a plugin that wants to will reach `localStorage` directly.
The protection is the user's consent, the pinned hash (what was approved is what runs; swapping the
code behind a link does not work), allowed sources, safe mode and rollback after a crash. Install
only what you would trust as code.

**A `"sandbox": "worker"` plugin** runs in a Web Worker: no DOM, no `localStorage`, none of the
editor's objects. The only input is the run config that arrives in its `beforeRun`; the only output
is the config it returns. Its only permission is `pipeline`: a manifest asking for anything else, or not
asking for it, is refused, and without the user's consent to it the code does not start. This is the
only tier where the limits are **enforced**. But a worker can still reach
the network and sees the configs it is given — isolation limits what a plugin can _get_, not what it
does with what it received. Hooks of other stages cannot be moved into a worker: they are synchronous
and run inside a `memo`, which cannot wait for a message.

## Building and publishing

- `relinePlugin()` (`sdk/vite.ts`) rewrites the `reze-js` imports into reads from `globalThis.__RELINE__`
  (the editor's copies: `reze-js`, `reze-js/internal/reactivity`, `reze-js/internal/runtime`)
  and, after the build, writes `plugin.json` with the SHA-384. The names are in `sdk/host-exports.json`; after a
  Reze update run `pnpm sdk:exports` (`sdk/sdk.test.ts` fails when the list is stale).
- A built plugin must not be formatted or edited by hand: the hash is pinned byte for byte
  (`public/plugins/**` is excluded from `oxfmt` and `oxlint`).
- In this repository: `pnpm plugin:build` builds Queue and refreshes the catalog
  `public/plugins/index.json`; `pnpm plugin:pin` publishes the no-build Writer suffix example to
  `public/plugins/examples/writer-suffix/` (**outside the catalog**); `pnpm plugin:catalog` only
  rebuilds the catalog. CI rebuilds everything and requires `public/plugins` to stay unchanged.
- Publishing: any static host over https. `http://localhost` is enough for development (the hash is
  optional). An update is a new `version` and a new hash; the editor shows an update card and
  highlights the **new** permissions.

## Bundling plugins into a deployment (Tauri, company builds)

A deployer can ship plugins preinstalled instead of asking each user to install them. After `pnpm build`:

```bash
pnpm plugin:bundle dist/client ../my-plugin/dist public/plugins/queue
```

Each directory holds a pinned `plugin.json` and its entry (a `vite build` output with `relinePlugin()`, or
`pnpm plugin:pin`); the script refuses a pin that does not match the code. It copies them to
`<site>/plugins/bundled/<id>/` and rewrites `<site>/plugins/bundled.json`, which names exactly the directories given.

At every start the host reads that list and installs what it names, with every capability the manifest asks for
(the deployer's consent replaces the consent card), refreshes a plugin whose manifest or code changed, and removes one the list
dropped. The user can switch a bundled plugin off (it stays off through updates) but not remove it; it shows a
"built-in" chip. A plugin the user installed by hand under the same id is left alone. `?plugins=off` installs nothing.
A list or manifest that cannot be read is reported in the Plugins tab: the plugin in question stays as it was, the others
still start. An isolated plugin whose manifest does not ask for `pipeline` is installed but not started, its row says why.

Bundled files are trusted as the app's own: they are fetched from the page's own scheme and host only (so `tauri://localhost`
and `http://tauri.localhost` work), without the `https`/pin rules of a link install. Tauri:

```json
{
  "build": {
    "frontendDist": "../dist/client",
    "beforeBuildCommand": "pnpm build && pnpm plugin:bundle dist/client ../my-plugin/dist"
  }
}
```

A page-tier plugin runs from a Blob, so a CSP you set in `tauri.conf.json` must allow `script-src blob:`.

## Getting into the catalog

The catalog is `public/plugins/index.json` in the editor repository, and it is not maintained by hand.

1. Build the plugin so that `public/plugins/<name>/` holds the module and a `plugin.json` **with a
   hash** (`relinePlugin()` does it).
2. Write the description: `description` and, optionally, `descriptions: { ru, en }`.
3. `pnpm plugin:catalog` — the entry appears in the catalog (id, name, version, descriptions,
   permissions, hash).
4. `pnpm test` checks that the catalog matches the manifests and that the hash is the hash of the
   real file.

Plugins in deeper subdirectories (`public/plugins/examples/…`) are not seen by the catalog: that is
where samples that must not be recommended live.

## Examples

### Queue (in the catalog)

`examples/queue/` (built into `public/plugins/queue/`, installed with the link
`./plugins/queue/plugin.json`). Queues several configs and runs them one after another.

Permissions: `ui` (the "Queue" tab and buttons on the Run, Presets and Code tabs), `storage` (steps survive a
reload), `run` (starting a step and waiting for its end), `config` (reading, validating and opening the
steps' configs), `store` (take the current stack and follow it while a step is open), `i18n` (ru/en).

- **A step** = a full config. Sources: the queue icon above the stack, next to "+" (the current stack), the queue icon of a preset and of
  the Code tab (takes the text shown, even if the edit is not applied), "Import configs…" (several files; read by the same import as the Code tab, so the legacy format works too).
- **Editing**: a click on a step opens it in the editor, and every change of the stack is saved into the
  step. The stack that was there is set aside. The name of the open step is shown
  above the stack; the × beside it, a click on an empty place of the Queue tab, removing the open step
  and switching the plugin off give your stack back.
  When the stack changed without the plugin (a later draft was opened from the runner's disk, for one), the
  step is closed as it was, and the plugin asks before it replaces such a stack.
- **Order and content**: a step is dragged by the grip on its left, like a node card: with the mouse, a
  finger or ↑/↓; a switch per step, removal, "Clear queue" (removes the steps that were not run),
  the name is edited in the open step.
- **Running**: the queue's buttons are on both the Run tab and the Queue tab. Only enabled steps run, strictly one at a time. Steps added or moved
  meanwhile count. Before starting, a step is validated (`config.analyze`); with an error it is `failed`
  and is not sent to the runner. "Stop at the first failure" (on by default) or carry on. "Skip" stops the
  step and begins the next one, "Stop" stops the whole queue. The queue also ends when the runner may be
  busy with a step still (`lost`). A step's row tells how many images are done: `7/20`.
- **Going on**: "Resume queue" is enabled when something is done and something is left. It waits for what the runner is
  doing and goes on: the done and the skipped steps are not repeated, the failed and the stopped ones start anew. It
  works after a reload of the page and after a lost link, too.
- **One step**: the play button in its row. A step gets its status that way, and also when it is open in the editor and
  started from the Run tab. "Reset queue", next to "Resume queue", makes every step waiting again.
- When the runner puts the result of a step into `output_1` (`output` had files already), the steps
  after it read `output_1`. For the same reason steps do not gather their results in one folder: give
  each its own, `output/ch1` and `output/ch2`, and read them one by one as well.
- While a run started from the Run tab is going, the queue cannot be started from the beginning, and "Resume queue" waits for that run to end.

The UI is built from `ui.kit`, so it looks like the native tabs.

The source is a model for your own plugins: it uses `store`, `ui.slot`, `ui.panelTab`, `ui.styles`,
`store.observe` and an ru/en dictionary. Dragging comes from the editor's `src/hooks`: outside this
repository you have to write your own.

### Writer suffix (example only)

`examples/writer-suffix/` — a sample of the `worker` tier: a plain ES module without a build that, in
`beforeRun`, appends `-sandboxed` to every writer's folder. It is not in the catalog; install it with
`./plugins/examples/writer-suffix/plugin.json` (after `pnpm plugin:pin`).

## Testing a plugin

The contract is checked against the real API: `createPluginApi` plus a real stack; only `runClient`
is replaced (see `examples/queue/queue.test.tsx`). For install checks there are
`setModuleLoader` and `setWorkerFactory` (jsdom cannot import a Blob and has no Worker).

## Author checklist

- `id` like `acme.border`; everything the plugin owns starts with it (node types, actions `<id>:…`,
  WS methods `x.<id>.…`, `localStorage` keys — through `api.storage`).
- Only the `caps` you need. If `pipeline` is enough — make it `"sandbox": "worker"`.
- Reze comes from the host only: the build rewrites `reze-js` imports. A plugin's own Reze copy never updates the page.
- Every effect: one function. Read reactive values in its body; side effects go in `untrack(...)`; wrap the body in `try/catch`.
- Do not serialise a large store from an effect over the whole `store` (thousands of subscriptions):
  save from a change counter instead.
- UI from `api.ui.kit`; colours and spacing from the tokens `--color-*`, `--space-*`, `--radius-*`;
  your selectors under your own class; icon-only buttons with a `label`.
- Every string through `api.i18n` in ru and en; the plugin description as `description` +
  `descriptions`.
- Every `validate` diagnostic gets a readable `message` (`LocalText`) and a `severity`.
- Bump the version on every release, rebuild the hash, check the update with "Update".
- Test: the contract against the real `createPluginApi` (see "Testing a plugin").
