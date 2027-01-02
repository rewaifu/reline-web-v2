import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { crashReport, errorDetail, runReport } from "~/lib/error-report";
import { failureHint, failureLine, readFailure } from "~/lib/failure";
import { message, setLocale } from "~/lib/i18n";
import { setLinkReport } from "~/lib/link-status";
import type { RunMessage, RunTrouble } from "~/lib/run-client";
import { stackKey } from "~/lib/stack-record";
import { endpoint } from "~/lib/ws";
import type { PureConfig } from "~/types/node";

const CONFIG: PureConfig = {
  nodes: [
    { type: "folder_reader", options: { path: "/content/raws" } },
    { type: "folder_writer", options: { path: "/content/out" } },
  ],
  preprocess: [
    {
      type: "download",
      options: { url: "https://user:pass@files.example/m.pth?token=SECRET#x" },
    },
  ],
};

const troubleOf = (kind: RunTrouble["kind"], wire: object): RunTrouble => {
  const failure = readFailure(wire, "path not found: /content/raws");
  if (failure === undefined) throw new Error("not a failure");
  return {
    kind,
    text: failureLine(failure),
    hint: failureHint(failure),
    failure,
  };
};

const FAILED = troubleOf("error", {
  code: "path_not_found",
  params: { path: "/content/raws" },
  at: { section: "nodes", index: 0, node: "folder_reader" },
  detail: "Traceback (most recent call last):\n  File …\nFileNotFoundError",
  env: { version: "0.2.0", torch: "2.10.0" },
});

const line = (
  kind: RunMessage["kind"],
  text: RunMessage["text"],
): RunMessage => ({ at: Date.UTC(2026, 0, 2, 3, 4, 5), kind, text });

const reportFor = (
  url: string,
  messages: RunMessage[] = [line("error", FAILED.text)],
  troubles: RunTrouble[] = [FAILED],
) =>
  runReport({
    troubles,
    messages,
    record: { url, runId: "a1b2c3", config: CONFIG },
    current: { nodes: [], preprocess: [] },
  });

const LOCAL = "ws://127.0.0.1:8000/run";

beforeEach(() => setLocale("en"));
afterEach(() => vi.unstubAllGlobals());

describe("runReport", () => {
  it("says what failed, where, with what and on what", () => {
    const report = reportFor(LOCAL);
    expect(report).toContain(
      [
        "## error: path_not_found",
        "Folder or file not found: /content/raws",
        "runner says: path not found: /content/raws",
        'at: {"section":"nodes","index":0,"node":"folder_reader"}',
        'params: {"path":"/content/raws"}',
        "Traceback (most recent call last):",
      ].join("\n"),
    );
    expect(report).toContain(`runner: ${LOCAL}`);
    expect(report).toContain("runner env: version 0.2.0, torch 2.10.0");
    expect(report).toContain("run: a1b2c3");
    expect(report).toContain("\nlanguage: en\n");
    expect(report).toContain(navigator.userAgent);
    expect(report).toContain("03:04:05 error Folder or file not found");
  });

  it("carries the config as it was sent, still readable as JSON", () => {
    const report = reportFor(LOCAL);
    const text = report.slice(report.indexOf("## config as sent\n") + 18);
    expect(JSON.parse(text)).toMatchObject({ nodes: CONFIG.nodes });
  });

  it("shows the stack instead when the run was started elsewhere", () => {
    const report = runReport({
      troubles: [FAILED],
      messages: [],
      record: { url: LOCAL, runId: "a1b2c3" },
      current: { nodes: [{ type: "level", options: {} }], preprocess: [] },
    });
    expect(report).toContain('## config in the editor now\n{"nodes":[\n{"type');
    expect(report).not.toContain("config as sent");
  });

  it("lists the warnings after the failure", () => {
    const skipped = troubleOf("warn", {
      code: "images_skipped",
      params: { path: "/content/raws", count: 2, names: ["a", "b"] },
    });
    const report = reportFor(LOCAL, [], [FAILED, skipped]);
    expect(report.indexOf("## warning: images_skipped")).toBeGreaterThan(
      report.indexOf("## error: path_not_found"),
    );
  });

  it("tells what the runner runs on from /health when the failure does not", () => {
    setLinkReport({
      state: "online",
      url: LOCAL,
      env: { version: "0.3.0" },
      at: 0,
    });
    const bare = troubleOf("error", { code: "internal" });
    expect(reportFor(LOCAL, [], [bare])).toContain("runner env: version 0.3.0");
    // an answer about another address says nothing about this one
    expect(reportFor("ws://other.example/run", [], [bare])).not.toContain(
      "runner env",
    );
  });

  it("survives a config JSON cannot carry", () => {
    const loop: Record<string, unknown> = {};
    loop.self = loop;
    const report = runReport({
      troubles: [FAILED],
      messages: [],
      record: {
        url: LOCAL,
        config: { nodes: [{ type: "level", options: loop }], preprocess: [] },
      },
      current: { nodes: [], preprocess: [] },
    });
    expect(report).toContain("not serialisable");
  });
});

describe("what a report hides", () => {
  it("logins and keys in links", () => {
    const report = reportFor(LOCAL);
    expect(report).toContain("https://files.example/m.pth?…");
    expect(report).not.toContain("SECRET");
    expect(report).not.toContain("user:pass");
  });

  it.each([
    "wss://k3y.tunnel.example/run",
    "wss://me:k3y@tunnel.example:8443/k3y/run?key=k3y",
    "https://k3y.tunnel.example",
    "k3y.tunnel.example:8443/run",
    "wss:://k3y.tunnel.example/run?token=k3y",
    "wss:// k3y.tunnel.example/run",
    "ws://127.0.0.1:8000/runwss://k3y.tunnel.example/run",
    "/?api=wss%3A%2F%2Fk3y.tunnel.example%2Frun",
  ])("the address of a runner, the present or an earlier one: %s", (url) => {
    for (const present of [url, "wss://k3y.other.example/run"]) {
      const report = reportFor(
        present,
        [line("error", message("run.dialFailed", { url, state: "?" }))],
        [{ kind: "error", text: message("run.badAddress", { url }) }],
      );
      expect(report).not.toMatch(/k3y|tunnel/u);
      expect(report).toContain("Could not connect · <runner> — ?");
      expect(report).toContain("Invalid runner address: <runner>");
    }
  });

  it("not how the address begins and ends", () => {
    expect(reportFor("wss://tunnel.example/k3y/run")).toContain(
      "runner: wss://<runner>/run\n",
    );
    expect(reportFor("tunnel.example/run/")).toContain(
      "runner: <runner>/run/\n",
    );
  });

  it("the host of the page: the runner may be there too", () => {
    const { host } = window.location;
    expect(reportFor(LOCAL)).not.toContain(host);
    const said = "TypeError: null is not an object (evaluating 'a.b')";
    expect(crashReport(`${said}\nForm@http://${host}/a.js:1:2`)).toContain(
      `${said}\nForm@/a.js:1:2`,
    );
  });

  it.each([
    "wss:://k3y.tunnel.example/run?token=k3y is not a valid URL.",
    "The URL 'wss:// k3y.tunnel.example/run' is invalid.",
    `Cannot open '${window.location.origin}/?api=wss%3A%2F%2Fk3y.tunnel.example%2Frun'.`,
  ])("the address in the words of a browser: %s", (said) => {
    expect(crashReport(`SyntaxError: ${said}`)).not.toMatch(/k3y|tunnel/u);
  });
});

describe("crashReport", () => {
  it("carries the error and the nodes that were on screen", () => {
    vi.stubGlobal("localStorage", {
      getItem: (key: string) =>
        key === stackKey(endpoint())
          ? '{"nodes":[{"uid":"a","type":"level"}]}'
          : null,
    });
    const report = crashReport("TypeError: x is undefined\n    at Form");
    expect(report).toContain(
      "## interface error\nTypeError: x is undefined\n    at Form",
    );
    expect(report).toContain(
      '## nodes as saved\n{"nodes":[{"uid":"a","type":"level"}]}',
    );
  });
});

describe("errorDetail", () => {
  const failed = (stack: string) =>
    Object.assign(new TypeError("x is undefined"), { stack });

  it("adds what happened to a stack without it, as in Safari", () => {
    expect(errorDetail(failed("Form@index.js:1:2"))).toBe(
      "TypeError: x is undefined\nForm@index.js:1:2",
    );
  });

  it("does not say it twice, as in Chrome", () => {
    const stack = "TypeError: x is undefined\n    at Form (index.js:1:2)";
    expect(errorDetail(failed(stack))).toBe(stack);
  });
});
