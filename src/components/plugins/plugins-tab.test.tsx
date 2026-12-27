import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setLocale, t } from "~/lib/i18n";
import { sha384 } from "~/lib/plugins/loader";
import { PLUGIN_API_VERSION, type Capability } from "~/lib/plugins/manifest";
import { setModuleLoader } from "~/lib/plugins/module-loader";
import { pluginRuntime } from "~/lib/plugins/runtime";
import { pluginStore } from "~/lib/plugins/store";
import { PluginsTab } from "./plugins-tab";

/** What the user is asked and told in the Plugins tab, with a fake web under
 * the real runtime. */

let files: Map<string, string>;
/** URLs whose answer waits for the test. */
let held: Map<string, Promise<void>>;

const urlOf = (id: string) => `https://plugins.example/${id}/plugin.json`;

const publish = async (
  id: string,
  version: string,
  caps: Capability[],
  sandbox?: "worker",
) => {
  const code = `// ${id} ${version}`;
  files.set(
    urlOf(id),
    JSON.stringify({
      id,
      name: id,
      version,
      api: PLUGIN_API_VERSION,
      entry: "index.js",
      integrity: await sha384(code),
      caps,
      sandbox,
    }),
  );
  files.set(new URL("index.js", urlOf(id)).href, code);
};

/** The site of a plugin does not answer until the returned function is called. */
const hold = (id: string) => {
  const { promise, resolve } = Promise.withResolvers<void>();
  held.set(urlOf(id), promise);
  return resolve;
};

/** The editor opened in one more tab: its own memory over the same storage. */
const anotherTab = async () => {
  vi.resetModules();
  return {
    ...(await import("~/lib/plugins/runtime")),
    ...(await import("~/lib/plugins/store")),
  };
};

const install = async (id: string, granted: Capability[]) =>
  pluginRuntime.install(await pluginRuntime.preview(urlOf(id)), granted);

const button = (within: Element, text: string) =>
  [...within.querySelectorAll("button")].find((b) => b.textContent === text)!;

/** The row of an installed plugin. */
const row = (tab: Element, id: string) =>
  [...tab.querySelectorAll("li[data-state]")].find((li) =>
    li.textContent?.includes(id),
  )!;

const card = (tab: Element) =>
  tab.querySelector("section[aria-label='This plugin asks for access']");

/** The permissions on the card as `[name, ticked, marked as new]`. */
const ticks = (tab: Element) =>
  [...card(tab)!.querySelectorAll("li")].map((li) => [
    li.querySelector("strong")!.textContent,
    li.querySelector("input")!.checked,
    li.textContent?.endsWith("NEW"),
  ]);

setModuleLoader(async () => ({ default: { activate: () => {} } }));

beforeEach(() => {
  setLocale("en");
  files = new Map();
  held = new Map();
  vi.stubGlobal(
    "fetch",
    vi.fn(async (input: URL | string) => {
      const url = String(input);
      await held.get(url);
      const body = files.get(url);
      return new Response(body ?? "nope", {
        status: body === undefined ? 404 : 200,
      });
    }),
  );
});
afterEach(() => {
  cleanup();
  for (const plugin of pluginStore.list())
    pluginRuntime.remove(plugin.manifest.id);
  vi.unstubAllGlobals();
});

describe("PluginsTab", () => {
  it("an update opens with the user's earlier choice, only what is new is marked", async () => {
    await publish("acme.up", "1.0.0", ["ui", "store"]);
    await install("acme.up", ["ui"]);
    await publish("acme.up", "1.1.0", ["ui", "store", "run"]);
    const { el } = mount(() => <PluginsTab />);

    fire(button(row(el, "acme.up"), "Update"), "click");
    await vi.waitFor(() => expect(card(el)).not.toBeNull());
    expect(ticks(el)).toEqual([
      ["ui", true, false],
      ["store", false, false],
      ["run", true, true],
    ]);

    fire(button(card(el)!, "Update"), "click");
    await vi.waitFor(() => expect(card(el)).toBeNull());
    expect(pluginStore.get("acme.up")).toMatchObject({
      manifest: { version: "1.1.0" },
      grantedCaps: ["ui", "run"],
    });
  });

  it("two updates asked for in a row: the card is of the last, with its own ticks", async () => {
    for (const [id, granted] of [
      ["acme.one", "ui"],
      ["acme.two", "store"],
    ] as const) {
      await publish(id, "1.0.0", ["ui", "store"]);
      await install(id, [granted]);
    }
    const answerTwo = hold("acme.two");
    const { el } = mount(() => <PluginsTab />);

    fire(button(row(el, "acme.one"), "Update"), "click");
    fire(button(row(el, "acme.two"), "Update"), "click");
    await settle();
    answerTwo();
    await vi.waitFor(() => expect(card(el)?.textContent).toContain("acme.two"));
    expect(ticks(el)).toEqual([
      ["ui", false, false],
      ["store", true, false],
    ]);
  });

  it("a failure of the plugin asked for before is not shown and does not end the check", async () => {
    for (const id of ["acme.one", "acme.two"]) {
      await publish(id, "1.0.0", ["ui"]);
      await install(id, ["ui"]);
    }
    const answerOne = hold("acme.one");
    const answerTwo = hold("acme.two");
    const { el } = mount(() => <PluginsTab />);
    const checking = () =>
      el.querySelector("form button")!.matches(":disabled");

    fire(button(row(el, "acme.one"), "Update"), "click");
    fire(button(row(el, "acme.two"), "Update"), "click");
    files.delete(urlOf("acme.one"));
    answerOne();
    await settle();
    expect(el.querySelector("[role=alert]")).toBeNull();
    expect(checking()).toBe(true);

    answerTwo();
    await vi.waitFor(() => expect(card(el)?.textContent).toContain("acme.two"));
    expect(checking()).toBe(false);
  });

  it("a change here does not give back what another open tab has taken away", async () => {
    for (const id of ["acme.less", "acme.other"]) {
      await publish(id, "1.0.0", ["ui", "store"]);
      await install(id, ["ui", "store"]);
    }
    const { el } = mount(() => <PluginsTab />);

    const { pluginRuntime: there } = await anotherTab();
    await there.install(await there.preview(urlOf("acme.less")), ["ui"]);
    // a browser tells this to every tab but the one that wrote
    window.dispatchEvent(
      new StorageEvent("storage", { key: "reline-web:plugins" }),
    );
    await settle();
    expect(row(el, "acme.less").textContent).not.toContain("store");

    pluginRuntime.disable("acme.other");
    const { pluginStore: later } = await anotherTab();
    expect(later.get("acme.less")?.grantedCaps).toEqual(["ui"]);
  });

  it("the card warns of the page's rights only a plugin that runs there, and marks a move there", async () => {
    await publish("acme.box", "1.0.0", ["pipeline"], "worker");
    await install("acme.box", []);
    const { el } = mount(() => <PluginsTab />);
    const update = async (version: string) => {
      fire(button(row(el, "acme.box"), "Update"), "click");
      await vi.waitFor(() =>
        expect(card(el)?.textContent).toContain(`becomes ${version}`),
      );
      return card(el)!.textContent;
    };

    const isolated = await update("1.0.0");
    expect(isolated).not.toContain(t("plugins.consent.warning"));
    expect(isolated).not.toContain("NEW");

    await publish("acme.box", "1.1.0", ["pipeline"]);
    const onPage = await update("1.1.0");
    expect(onPage).toContain(t("plugins.consent.warning"));
    expect(onPage).toContain(`${t("plugins.consent.inPage")} NEW`);
    setLocale("ru");
    await settle();
    expect(el.textContent).toContain(`${t("plugins.consent.inPage")} НОВОЕ`);
  });

  it("the row of an isolated plugin without its permission says why it is not started", async () => {
    await publish("acme.box", "1.0.0", ["pipeline"], "worker");
    await install("acme.box", []);
    const { el } = mount(() => <PluginsTab />);
    for (const language of ["en", "ru"] as const) {
      setLocale(language);
      await settle();
      expect(row(el, "acme.box").textContent).toContain(
        t("plugins.pipelineDenied"),
      );
    }
  });
});
