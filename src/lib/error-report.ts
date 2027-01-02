import type { Failure } from "~/lib/failure";
import { locale, render, type LocalText } from "~/lib/i18n";
import { linkReport } from "~/lib/link-status";
import { pluginStore } from "~/lib/plugins/store";
import type { RunMessage, RunRecord, RunTrouble } from "~/lib/run-client";
import { stackKey } from "~/lib/stack-record";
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

/** Stands for the address of a runner: whoever knows it can run things there. */
const RUNNER = "<runner>";

/** The scheme and the ending tell a developer what is wrong with an address. */
const runnerText = (address: string): string =>
  /^\w+:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?(\/run)?\/?$/iu.test(address)
    ? address
    : address.replace(
        /^((?:ws|http)s?:\/\/)?.+?(\/run\/?)?$/isu,
        `$1${RUNNER}$2`,
      );

const withoutAddress = (text: LocalText): string =>
  render(
    typeof text === "object" && "params" in text
      ? { ...text, params: { ...text.params, url: RUNNER } }
      : text,
  );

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
      // the runner may be on the same host
      page: `${window.location.protocol}//…${window.location.pathname}`,
      language: locale(),
      browser: navigator.userAgent,
      plugins: pluginStore
        .list()
        .map(
          ({ manifest, enabled }) =>
            `${manifest.id}@${manifest.version}${enabled ? "" : " (off)"}`,
        )
        .join(", "),
      runner: runnerText(runner),
      "runner env": known && envText(known),
      link: current?.state,
      run: record?.runId,
    }),
  );
};

const troubleText = ({ kind, text, failure }: RunTrouble): string => {
  const head = section(
    `${kind === "warn" ? "warning" : "error"}${failure === undefined ? "" : `: ${failure.code}`}`,
    withoutAddress(text),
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

/** Links may carry a login or a key. */
const hideKeys = (text: string): string =>
  text.replace(
    LINK,
    (_link, scheme: string, authority: string, path: string, rest: string) =>
      `${scheme}://${authority.slice(authority.lastIndexOf("@") + 1)}${path}${rest === "" ? "" : "?…"}`,
  );

const report = (sections: readonly string[]): string =>
  hideKeys(
    [`reline-web report, ${new Date().toISOString()}`, ...sections].join(
      "\n\n",
    ),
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
  return report([
    ...troubles.map(troubleText),
    environment(runner, record, env),
    section(
      "journal",
      messages
        .map(
          ({ at, kind, text }) =>
            `${new Date(at).toISOString().slice(11, 19)} ${kind} ${withoutAddress(text)}`,
        )
        .join("\n"),
    ),
    record?.config === undefined
      ? section("config in the editor now", configText(current))
      : section("config as sent", configText(record.config)),
  ]);
};

/** What an error says and where: `stack` has no message in Safari and Firefox.
 * Every address but those of our scripts is cut: the runner's may be there. */
export const errorDetail = (error: unknown): string => {
  let text = String(error);
  if (error instanceof Error && error.stack !== undefined)
    text = error.stack.includes(error.message)
      ? error.stack
      : `${text}\n${error.stack}`;
  return hideKeys(text)
    .replaceAll(new URL("/", window.location.href).href, "/")
    .replace(/(:\/\/\s*)[^\s"')]+/gu, "$1…");
};

/** A report about the page itself: what threw, and the nodes it was showing. */
export const crashReport = (error: unknown): string =>
  report([
    section("interface error", errorDetail(error)),
    environment(endpoint().trim()),
    section("nodes as saved", storage.get(stackKey(endpoint())) ?? "none"),
  ]);
