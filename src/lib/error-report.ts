import { STORAGE_KEY } from "~/constants";
import type { Failure } from "~/lib/failure";
import { locale, render } from "~/lib/i18n";
import { isLoopback } from "~/lib/link-probe";
import { linkReport } from "~/lib/link-status";
import { pluginStore } from "~/lib/plugins/store";
import type { RunMessage, RunRecord, RunTrouble } from "~/lib/run-client";
import { storage } from "~/lib/storage";
import { endpoint } from "~/lib/ws";
import type { PureConfig } from "~/types/node";

/**
 * The text a user sends to a developer when something failed: everything that
 * tells what happened, so the answer does not begin with ten questions.
 *
 * Labels are English in every language of the page — whoever reads the report
 * knows where to look — while the words the user saw stay as they were seen.
 */

/** `label: value` lines, without the ones that have nothing to say. */
const fields = (values: Record<string, string | undefined>): string =>
  Object.entries(values)
    .flatMap(([label, value]) =>
      value === undefined || value === "" ? [] : [`${label}: ${value}`],
    )
    .join("\n");

const section = (title: string, body: string): string => `## ${title}\n${body}`;

/** JSON of something a user or a plugin made. The report is the last resort: it
 * must not fail over a value JSON cannot carry. */
const json = (value: unknown): string => {
  try {
    return JSON.stringify(value) ?? "";
  } catch (error) {
    return `not serialisable: ${String(error)}`;
  }
};

/** One line per node: short enough for a chat, still JSON the Code tab reads. */
const configText = (config: PureConfig): string =>
  `{${Object.entries(config)
    .map(([name, value]) =>
      Array.isArray(value)
        ? `${json(name)}:[\n${value.map(json).join(",\n")}\n]`
        : `${json(name)}:${json(value)}`,
    )
    .join(",\n")}}`;

const envText = (env: Readonly<Record<string, string>>): string =>
  Object.entries(env)
    .map(([name, value]) => `${name} ${value}`)
    .join(", ");

const environment = (
  runner: string,
  record?: RunRecord,
  env?: Failure["env"],
): string => {
  const link = linkReport();
  const current = link?.url === runner ? link : undefined;
  const known = env ?? current?.env;
  return section(
    "environment",
    fields({
      editor: import.meta.env.VITE_COMMIT,
      page: `${window.location.origin}${window.location.pathname}`,
      language: locale(),
      browser: navigator.userAgent,
      plugins: pluginStore
        .list()
        .map(
          ({ manifest, enabled }) =>
            `${manifest.id}@${manifest.version}${enabled ? "" : " (off)"}`,
        )
        .join(", "),
      runner,
      "runner env": known && envText(known),
      link: current?.state,
      run: record?.runId,
    }),
  );
};

const troubleText = ({ kind, text, failure }: RunTrouble): string => {
  const head = section(
    `${kind === "warn" ? "warning" : "error"}${failure === undefined ? "" : `: ${failure.code}`}`,
    render(text),
  );
  if (failure === undefined) return head;
  const { said, at, params, detail } = failure;
  const known = (values: object) => {
    const line = json(values);
    return line === "{}" ? undefined : line;
  };
  return [
    head,
    fields({ "runner says": said, at: known(at), params: known(params) }),
    detail,
  ]
    .filter((part) => part !== undefined && part !== "")
    .join("\n");
};

/** `scheme://`, login and host, path, whatever follows the path. */
const LINK =
  /\b([a-z][a-z\d+.-]*):\/\/([^/?#\s"'<>\\]*)([^?#\s"'<>\\]*)([^\s"'<>\\]*)/giu;

/** The host of an address part: no login, no port. */
const hostOf = (authority: string): string =>
  authority
    .slice(authority.lastIndexOf("@") + 1)
    .replace(/:\d*$/u, "")
    .toLowerCase();

/** How the runner's host can appear in a text: as it was typed and as the
 * browser writes it (an international name turns into `xn--…`). An address
 * without its `wss://` does not open, but gives the host away all the same. */
const runnerNames = (runner: string): string[] => {
  const typed = [...runner.matchAll(LINK)][0]?.[2];
  if (typed === undefined)
    return [runner, runner.split(/[/?#]/u)[0]]
      .filter((name) => name !== "")
      .map((name) => name.toLowerCase());
  const host = hostOf(typed);
  // the runner on the user's own machine is no secret
  if (host === "" || isLoopback(host)) return [];
  try {
    return [...new Set([host, new URL(runner).hostname])];
  } catch {
    return [host];
  }
};

/** Hides what a report must not give away: the address of the runner — whoever
 * knows it can run things there — and the part of any link that carries a login
 * or a key. */
const hideAddresses = (text: string, runner: string): string => {
  const names = runnerNames(runner);
  const links = text.replace(
    LINK,
    (
      _link,
      scheme: string,
      authority: string,
      path: string,
      rest: string,
    ): string => {
      const query = rest === "" ? "" : "?…";
      const place = authority.slice(authority.lastIndexOf("@") + 1);
      if (!names.includes(hostOf(authority)))
        return `${scheme}://${place}${path}${query}`;
      // a tunnel may keep its key in the path: only the end is the runner's
      const end = /\/(?:run|health)\/?$/u.exec(path)?.[0];
      return `${scheme}://<runner>${end ?? (path.length > 1 ? "/…" : path)}${query}`;
    },
  );
  // a name without a dot is a machine on the local network: of no use to an
  // outsider, and as a bare word it could be any word of the report
  return names
    .filter((name) => name.includes("."))
    .reduce(
      (current, name) =>
        current.replace(
          new RegExp(
            name.replace(/[$()*+.?[\\\]^{|}]/gu, String.raw`\$&`),
            "giu",
          ),
          "<runner>",
        ),
      links,
    );
};

const report = (sections: readonly string[], runner: string): string =>
  hideAddresses(
    [`reline-web report, ${new Date().toISOString()}`, ...sections].join(
      "\n\n",
    ),
    runner,
  );

export interface RunReportSource {
  /** The failure first, then the warnings. */
  troubles: readonly RunTrouble[];
  messages: readonly RunMessage[];
  record?: RunRecord;
  /** The stack as it stands, for a run this page did not start itself. */
  current: PureConfig;
}

/** A report about the last run. */
export const runReport = ({
  troubles,
  messages,
  record,
  current,
}: RunReportSource): string => {
  const runner = record?.url ?? endpoint().trim();
  const env = troubles.find(({ failure }) => failure?.env !== undefined)
    ?.failure?.env;
  return report(
    [
      ...troubles.map(troubleText),
      environment(runner, record, env),
      section(
        "journal",
        messages
          .map(
            ({ at, kind, text }) =>
              `${new Date(at).toISOString().slice(11, 19)} ${kind} ${render(text)}`,
          )
          .join("\n"),
      ),
      record?.config === undefined
        ? section("config in the editor now", configText(current))
        : section("config as sent", configText(record.config)),
    ],
    runner,
  );
};

/** A report about the page itself: what threw, and the nodes it was showing. */
export const crashReport = (error: string): string => {
  const runner = endpoint().trim();
  return report(
    [
      section("interface error", error),
      environment(runner),
      section("nodes as saved", storage.get(STORAGE_KEY) ?? "none"),
    ],
    runner,
  );
};
