import { signal } from "reze-js";
import {
  failureHint,
  failureLine,
  readFailure,
  readWarnings,
  type Failure,
} from "~/lib/failure";
import { message, raw, type LocalText } from "~/lib/i18n";
import { storage } from "~/lib/storage";
import { newUid } from "~/lib/uid";
import type { PureConfig } from "~/types/node";
import {
  PROTOCOL_VERSION,
  STOP_HOLD_MS,
  STOP_WATCHDOG_MS,
} from "~/lib/ws/protocol";
import {
  endpoint,
  openConnection,
  type Connection,
  type Frame,
} from "~/lib/ws";
import {
  isFinalLinkState,
  probeLink,
  type LinkProbe,
  type LinkReport,
  type LinkState,
} from "~/lib/link-probe";
import { linkReport, setLinkReport } from "~/lib/link-status";

export type RunPhase =
  | "idle"
  | "connecting"
  | "running"
  | "stopping"
  | "recovering";

/** Stages the runner reports in `progress` (WS_API.md). A newer backend may
 * invent a stage; those frames are decoded with the stage dropped rather than
 * putting an unknown word in the UI. */
export type RunStage = "download" | "unarchive" | "read" | "process" | "write";

/** The phase a `progress` frame belongs to. Each phase owns the bar from 0 %:
 * the preprocessors fill it, then the image loop starts its own scale, so a
 * long download cannot eat the bar the images are drawn on. */
export type ProgressPhase = "preprocess" | "process";

/** One `progress` frame, with the wire's snake_case keys decoded to camelCase.
 * Every field except `percent` is optional: `total: 0` means "size unknown",
 * `eta`/`rate` appear only after the first measurement. */
export interface RunProgress {
  percent: number;
  phase?: ProgressPhase;
  stage?: RunStage;
  label?: string;
  node?: string;
  done?: number;
  total?: number;
  elapsed?: number;
  rate?: number;
  eta?: number;
  bytesDone?: number;
  bytesTotal?: number;
}

/** One line of the run journal. A failed run reports through several frames
 * (`error` and then a failed `done`, WS_API.md), so the UI keeps a log instead
 * of a single status slot — and the log outlives the run itself. */
export interface RunMessage {
  at: number;
  kind: "info" | "ok" | "warn" | "error";
  /** A key, not formatted text: the journal outlives the run, so its lines
   * follow the language the user is reading right now. */
  text: LocalText;
}

/** Something the last run has to explain: why it failed or what it warned about.
 * The journal has the same `text` as a line; this is the rest of the story. */
export interface RunTrouble {
  kind: "warn" | "error";
  /** What happened. */
  text: LocalText;
  /** What to do about it. */
  hint?: LocalText;
  /** The runner's own description, when it sent one. */
  failure?: Failure;
}

/** The last run as it was asked for: what a report about it needs once the run
 * itself is forgotten. */
export interface RunRecord {
  url: string;
  runId?: string;
  /** The number it was asked for with, until the runner has answered. */
  startId?: string;
  /** The config as it was sent; absent for a run this page only watched. */
  config?: PureConfig;
  /** The nodes of the editor's stack it was made of; absent for any other config. */
  uids?: readonly string[];
}

/** Newest journal lines kept; older ones are dropped so a long session (or a
 * stream of errors) cannot grow the array without bound. */
const MAX_MESSAGES = 50;

/** `done.output` is a whole run log; the journal shows its head only. */
const MAX_OUTPUT = 400;

export const RUN_ID_KEY = "reline-web:runId";
/** The run that was asked to stop and has not ended: a reload must not forget
 * it. Holds the run's number, and means nothing for any other run. */
const RUN_STOP_KEY = "reline-web:runStop";

/** The run we follow across reconnects and reloads: written on `accepted`,
 * refreshed by every snapshot (`status`/`attached`), cleared on `done`.
 * A tab that slept through the whole run still knows which `run_id` to ask
 * about instead of repeating `start` blindly. */
const storedRunId = (): string | undefined => storage.get(RUN_ID_KEY);
const rememberRunId = (runId: string | undefined) => {
  // storage unavailable: the id lives for this page load
  if (runId === undefined) storage.remove(RUN_ID_KEY);
  else storage.set(RUN_ID_KEY, runId);
};
const rememberStop = (runId: string | undefined) => {
  if (runId === undefined) storage.remove(RUN_STOP_KEY);
  else storage.set(RUN_STOP_KEY, runId);
};

/** How a run ended. `ok` is a run that completed; `cancelled` is one the user
 * stopped, however it ended after that. Both when it completed all the same. */
export interface RunOutcome {
  ok: boolean;
  cancelled: boolean;
  /** The journal line the end left behind. */
  text: LocalText;
  /** What the runner warned about on the way. */
  warnings: Failure[];
  /** We stopped watching before the runner told how it ended: it may be busy
   * with this run still, and refuse the next one. */
  lost: boolean;
  /** The runner does not know this run (any more), so nobody knows how it ended. */
  forgotten: boolean;
}

export interface RunClient {
  readonly phase: () => RunPhase;
  readonly progress: () => RunProgress | undefined;
  readonly messages: () => RunMessage[];
  /** What went wrong with the last run, the failure first and then the
   * warnings. A run that is still going may have warnings already. */
  readonly troubles: () => RunTrouble[];
  readonly record: () => RunRecord | undefined;
  /** The run we watch, if any — shown in the panel so a resume is expected. */
  readonly runId: () => string | undefined;
  /** “Stop” was pressed and the run has not ended yet. Unlike the `stopping`
   * phase it lasts through a reconnect and a reload. */
  readonly stopAsked: () => boolean;
  /** We stopped watching a run without learning how it ended. */
  readonly leftBehind: () => boolean;
  /** Begin a run. `false` when one is already going or there is no address. */
  start(url: string, pipeline: PureConfig, uids?: readonly string[]): boolean;
  /** Asking again changes nothing. */
  stop(): void;
  /** Do not wait any longer for a run that was asked to stop. */
  giveUp(): void;
  /** Ask the server what our run is doing and re-attach when it is alive. With
   * the link down, go on at another address. */
  recover(url?: string, id?: string): void;
  /** Empty the journal, and the troubles with it. */
  clearMessages(): void;
  /** Told when a run ends, however it ends (done, failed, stopped, given up on).
   * What a sequence of runs waits for. */
  onFinish(listener: (outcome: RunOutcome) => void): () => void;
  /** Put a line in the journal without a run behind it — a run that could not
   * even start still has to leave a reason where the user looks. */
  report(kind: RunMessage["kind"], text: LocalText): void;
}

/** Render an unknown server payload (MessagePack `error`/`message`) for a
 * user-facing message without falling back to `[object Object]`. Server text
 * stays verbatim — only the "nothing at all" case has a translation. */
const describePayload = (value: unknown): LocalText => {
  if (typeof value === "string") return raw(value);
  if (value === undefined || value === null) return "run.unknown";
  const json = JSON.stringify(value);
  return json === undefined ? "run.unknown" : raw(json);
};

/** The stages this UI can name (WS_API.md). Frames naming anything else are
 * shown without a stage rather than with a word nobody has seen before. */
const STAGES: Record<string, RunStage | undefined> = {
  download: "download",
  unarchive: "unarchive",
  read: "read",
  process: "process",
  write: "write",
};

/** Same for the phase: an unknown name keeps the percent and the stage, and
 * only the phase chip goes missing. */
const PHASES: Record<string, ProgressPhase | undefined> = {
  preprocess: "preprocess",
  process: "process",
};

/** A number, or nothing: msgpack decides the wire type, and a frame carrying
 * a string where a counter belongs must not become "NaN" in the UI. */
const readNumber = (value: unknown): number | undefined =>
  typeof value === "number" && Number.isFinite(value) ? value : undefined;

/** Non-empty text, or nothing — the wire omits a field rather than sending
 * `""`, so an empty string is a missing value, not a value. */
const readText = (value: unknown): string | undefined =>
  typeof value === "string" && value.length > 0 ? value : undefined;

/** One `progress` payload → the shape the UI formats. Unknown stages and
 * malformed fields are dropped; a frame never throws. */
const readProgress = (d: Record<string, unknown>): RunProgress => {
  const percent = readNumber(d.percent);
  return {
    // percent drives the bar and `aria-valuenow`: a frame outside 0..100 is
    // clamped instead of trusted
    percent: percent === undefined ? 0 : Math.min(100, Math.max(0, percent)),
    phase: typeof d.phase === "string" ? PHASES[d.phase] : undefined,
    stage: typeof d.stage === "string" ? STAGES[d.stage] : undefined,
    label: readText(d.label),
    node: readText(d.node),
    done: readNumber(d.done),
    total: readNumber(d.total),
    elapsed: readNumber(d.elapsed),
    rate: readNumber(d.rate),
    eta: readNumber(d.eta),
    bytesDone: readNumber(d.bytes_done),
    bytesTotal: readNumber(d.bytes_total),
  };
};

/** A failure in words. A runner older than the codes sends only its own text,
 * which `spoken` wraps. */
const troubleOf = (
  failure: Failure | undefined,
  spoken: LocalText,
): Omit<RunTrouble, "kind"> =>
  failure === undefined
    ? { text: spoken, hint: "failure.legacyHint" }
    : { text: failureLine(failure), hint: failureHint(failure), failure };

/** Comes like a warning, but nothing is wrong: an ordinary line of the journal. */
const PAGES_READY = "pages_ready";

/** How a run ended, as the journal and the panel tell it. */
interface Ending extends Omit<RunTrouble, "kind"> {
  kind: RunMessage["kind"];
  cancelled?: boolean;
  forgotten?: boolean;
}

/** The end of a run from its `done` payload. Cancellation is tested first: a run
 * stopped by the user reports `ok: false, cancelled: true` (WS_API.md), and
 * "stopped" is not an error. */
const endingOf = (d: Record<string, unknown>, warnings: number): Ending => {
  if (d.cancelled === true)
    return { kind: "ok", text: "run.stopped", cancelled: true };
  if (d.ok === true) {
    if (warnings > 0)
      return {
        kind: "ok",
        text: message("run.doneWarnings", { count: warnings }),
      };
    const output = readText(d.output);
    return {
      kind: "ok",
      text:
        output === undefined
          ? "run.done"
          : message("run.doneOutput", { output: output.slice(0, MAX_OUTPUT) }),
    };
  }
  return {
    kind: "error",
    ...troubleOf(
      readFailure(d.failure, readText(d.error)),
      message("run.error", { detail: describePayload(d.error) }),
    ),
  };
};

/** How far a stop got: `asked` of us, `sent` to the runner, `heard` by it. */
type StopState = "asked" | "sent" | "heard";

/** The link was lost before the stop went out. */
const STOP_NOT_SENT: Ending = {
  // the runner cannot be told: saying "stopped" would be a lie
  kind: "warn",
  text: "run.stopNotSent",
  hint: "run.stopNotSentHint",
  cancelled: true,
};

/** The link was lost with the stop on its way. */
const STOP_LOST: Ending = {
  kind: "warn",
  text: "run.stopLost",
  hint: "run.stopLostHint",
};

/** The link is there, and the runner does not confirm the stop. */
const NO_STOP_ACK: Ending = {
  kind: "error",
  text: "run.noStopAck",
  hint: "run.noStopAckHint",
};

/** The runner knows, and what became of the run was not waited for. */
const STOP_HEARD: Ending = {
  kind: "warn",
  text: "run.stopHeard",
  hint: "run.stopHeardHint",
};

const OLD_RUNNER: Ending = {
  kind: "error",
  text: "run.oldRunner",
  hint: "run.oldRunnerHint",
};

/** The refusals the client acts on, as runners older than the codes word them. */
const SPOKEN_CODES: readonly (readonly [text: string, code: string])[] = [
  ["unknown method", "unknown_method"],
  ["unknown run_id", "unknown_run"],
];

/** The failure an `error` frame carries. */
const refusalOf = (d: Record<string, unknown>): Failure | undefined => {
  const said = readText(d.message);
  const spoken = SPOKEN_CODES.find(([text]) => said?.includes(text));
  return (
    readFailure(d.failure, said) ??
    (spoken === undefined ? undefined : readFailure({ code: spoken[1] }, said))
  );
};

/** Backoff between redials: 1 s, 2 s, 4 s, 8 s, then every 10 s. Long enough
 * for a tunnel or a proxy to come back, short enough that the user watches it
 * happen instead of reopening the tab. */
const RECONNECT_BASE_MS = 1000;
const RECONNECT_MAX_MS = 10_000;
/** How long a run we are following is waited for. A run is hours of work on the
 * server and a tunnel that restarts is minutes; four attempts over fifteen
 * seconds used to give up on a perfectly healthy run. */
const RECONNECT_WINDOW_RUN_MS = 10 * 60_000;
/** How long a dial that never reached the runner is retried: a typo or a dead
 * address should say so soon, not after ten minutes of "reconnecting". */
const RECONNECT_WINDOW_DIAL_MS = 30_000;
/** A longer gap between two retries means that the computer slept: a hidden tab
 * alone still retries about once a minute. */
const SLEPT_MS = 120_000;
/** The link is asked about from the second failed attempt on: the first retry
 * is for a blip and costs nothing, a second failure deserves a diagnosis. */
const PROBE_FROM_ATTEMPT = 2;
/** A `stop` left without an answer this many times is not a matter of the link. */
const STOP_TRIES = 3;

/** Journal lines for retries are thinned out — ten minutes of every-ten-second
 * retries would push the lines that matter out of the capped journal. */
const logsAttempt = (attempt: number): boolean =>
  attempt <= 3 || attempt % 6 === 0;

export const createRunClient = (probe: LinkProbe = probeLink): RunClient => {
  let conn: Connection | undefined;
  let stopWatchdog: number | undefined;
  let retryTimer: number | undefined;
  /** Bumped by every dial and every `finish`: callbacks of a socket (or a
   * retry) that we have moved on from compare their own ticket and go quiet. */
  let ticket = 0;
  /** Retries spent on the current drop; reset by the runner's first answer,
   * `version` aside. */
  let attempt = 0;
  /** When the current drop began, or the computer woke up during it; the retry
   * window is measured from here. */
  let droppedAt = 0;
  let retriedAt = 0;
  /** What the link last said, so a change is journaled and a repeat is not. */
  let lastLink: LinkState | undefined;
  /** Between `start`/`recover` and `finish`: there is a run to dial about. */
  let watching = false;
  /** What the open socket is for: a fresh `start`, or watching a known run. */
  let watchMode: "start" | "recover" = "start";
  /** How many times this run's `start` went out: once more after every drop
   * that came before `accepted`. */
  let startsSent = 0;
  /** The number this run was asked for with. A repeated `start` carries the same
   * one, and a runner that has seen it answers for that run instead of doing the
   * work twice. */
  let startId = "";
  /** The runner has confirmed, on this socket, that it follows a run for us.
   * Until then an `error` is a refusal: no `done` will come after it. */
  let following = false;
  /** “Stop” was pressed and the run has not ended: a new socket has to say it
   * again. Dropped with the run, so the next one never inherits it. */
  let stopState = signal<StopState | undefined>(undefined);
  /** How many times in a row the runner left a `stop` without an answer. */
  let stopsUnheard = 0;
  /** The run as the user asked for it, so a reconnect can resume it. */
  let runUrl = "";
  let runPipeline: PureConfig | undefined;
  let phase = signal<RunPhase>("idle");
  let progress = signal<RunProgress | undefined>(undefined);
  let messages = signal<RunMessage[]>([]);
  let troubles = signal<RunTrouble[]>([]);
  /** The run's warnings that have been told. The runner sends each one as it
   * happens and repeats all of them in `attached` and `done`. */
  let told: Failure[] = [];
  let record = signal<RunRecord | undefined>(undefined);
  const finishListeners = new Set<(outcome: RunOutcome) => void>();
  /** The run we watch. Survives a dropped socket; cleared when the run ends. */
  let runId = signal<string | undefined>(
    typeof window === "undefined" ? undefined : storedRunId(),
  );
  /** The run we stopped watching without learning how it ended. It may still be
   * going, so `recover` asks about it — until the page is reloaded: a runner
   * that is gone for good must not be dialled on every load. */
  let leftBehind = signal<{ id: string; url: string } | undefined>(undefined);
  /** We are asking about that run at a new address. A tunnel that moved leads to
   * the same runner; any other runner has never heard of it, and an older one
   * (no `own`) is then asked what it is doing. */
  let moved = false;
  /** The last run this page started: when it is met again after the watch was
   * lost, its config is still known. */
  let sent:
    | (Pick<RunRecord, "uids"> & { id: string; config: PureConfig })
    | undefined;

  const rememberRun = (id: string | undefined) => {
    runId = id;
    rememberRunId(id);
    if (id === undefined) return;
    // a config still waiting to be accepted: this is the id it got
    if (runPipeline !== undefined) sent = { ...sent, id, config: runPipeline };
    const ours = sent?.id === id ? sent : undefined;
    record = {
      url: runUrl,
      runId: id,
      config: ours?.config,
      uids: ours?.uids,
    };
  };

  /** Append one journal line, dropping the oldest past the cap. Only `start`
   * ever removes lines: everything else that happens to a run — an `error`
   * frame, a dead socket, an unconfirmed stop — has to stay readable after the
   * run goes idle, which is when the user looks. */
  const log = (kind: RunMessage["kind"], text: LocalText) => {
    messages = [...messages, { at: Date.now(), kind, text }].slice(
      -MAX_MESSAGES,
    );
  };

  const closeSocket = () => {
    conn?.close();
    conn = undefined;
  };

  const send = (m: string, d: Record<string, unknown> = {}) => {
    conn?.send(m, d);
  };

  /** Stop watching: drop the socket, the watchdog and any pending retry, and
   * leave one journal line that outlives the busy phase — with the explanation
   * behind it, when the run did not end well. `over` when the runner itself said
   * that there is nothing left to watch. */
  const finish = (
    { kind, cancelled = false, forgotten = false, ...trouble }: Ending,
    over = false,
  ) => {
    const { text } = trouble;
    // a `start` that got no answer may have been taken up under our number
    const id = runId ?? (startsSent > 0 ? startId : undefined);
    leftBehind = over || id === undefined ? undefined : { id, url: runUrl };
    watching = false;
    // However the run ended after “Stop”, a sequence must not go on to its next
    // one: also when this one had completed before the runner heard of the stop.
    const stopped = stopState !== undefined;
    stopState = undefined;
    stopsUnheard = 0;
    rememberStop(undefined);
    // a retry in flight (or a socket callback on its way) must not resurrect
    // the run we are closing here
    ticket += 1;
    window.clearTimeout(retryTimer);
    runPipeline = undefined;
    attempt = 0;
    lastLink = undefined;
    closeSocket();
    window.clearTimeout(stopWatchdog);
    phase = "idle";
    rememberRun(undefined);
    log(kind, text);
    if (kind === "error" || kind === "warn")
      troubles = [{ kind, ...trouble }, ...troubles];
    const outcome: RunOutcome = {
      ok: kind === "ok" && !cancelled,
      cancelled: cancelled || stopped,
      text,
      warnings: told,
      lost: leftBehind !== undefined,
      forgotten,
    };
    for (const listener of finishListeners) {
      try {
        listener(outcome);
      } catch {
        // a listener's bug must not undo the end of the run
      }
    }
  };

  const warn = (warnings: Failure[]) => {
    for (const warning of warnings) {
      if (warning.code === PAGES_READY) {
        const count = Number(warning.params.count);
        const total = Number(warning.params.total);
        const left = total - count;
        log("info", message("run.pagesReady", { count, total, left }));
        continue;
      }
      const trouble = troubleOf(warning, "run.unknown");
      log("warn", trouble.text);
      troubles = [...troubles, { kind: "warn", ...trouble }];
    }
    told = [...told, ...warnings];
  };

  /** The run is over, live or as a snapshot tells it: the warnings first, then
   * how it ended — the last journal line is the outcome. */
  /** The runner itself has just said what it is doing. */
  const noteRunner = (doing: Pick<LinkReport, "busy" | "runId">) => {
    const link = linkReport();
    if (link?.url === runUrl) setLinkReport({ ...link, ...doing });
  };

  const conclude = (d: Record<string, unknown>) => {
    const warnings = readWarnings(d.warnings);
    warn(warnings.slice(told.length));
    noteRunner({ busy: false });
    const troubling = warnings.filter(({ code }) => code !== PAGES_READY);
    finish(endingOf(d, troubling.length), true);
  };

  /** A snapshot (`status` / `attached`) places the bar at once: the progress
   * stream resumes from wherever the run is, not from zero. `done` inside a
   * snapshot (a run that finished while we were away) ends the watch: `false`,
   * there is nothing left to follow. */
  const applySnapshot = (d: Record<string, unknown>): boolean => {
    const status = readText(d.status);
    if (
      d.progress !== undefined &&
      typeof d.progress === "object" &&
      d.progress !== null
    )
      progress = readProgress(d.progress as Record<string, unknown>);
    if (status === "done" || status === "failed" || status === "cancelled") {
      const result = (d.result ?? {}) as Record<string, unknown>;
      conclude({
        ...result,
        ok: status === "done" ? true : result.ok,
        cancelled: status === "cancelled" ? true : result.cancelled,
      });
      return false;
    }
    return true;
  };

  /** How long the link was waited for, as a localised duration. */
  const waited = (ms: number): LocalText =>
    ms >= 60_000
      ? message("run.duration.minutes", {
          value: String(Math.round(ms / 60_000)),
        })
      : message("run.duration.seconds", {
          value: String(Math.round(ms / 1000)),
        });

  /** The link's state as words, for a journal line. A descriptor, not a string:
   * a string parameter is printed as it is, and the journal must follow the
   * language. */
  const linkText = (state: LinkState | undefined) =>
    message(state === undefined ? "link.unchecked" : `link.state.${state}`);

  /** One retry: ask the link what is wrong (from the second failure on), stop
   * for good when the answer is final — a link that was never published or has
   * expired does not come back by waiting — and dial otherwise. */
  const retry = async (mine: number) => {
    if (attempt >= PROBE_FROM_ATTEMPT) {
      const report = await probe(runUrl);
      // the run ended, or a newer dial began, while the question was out
      if (mine !== ticket) return;
      // the panel shows the address in the field, by now it may be another one
      if (runUrl === endpoint().trim()) setLinkReport(report);
      if (report.state !== lastLink) {
        lastLink = report.state;
        log(
          "info",
          message("run.linkState", { state: linkText(report.state) }),
        );
      }
      if (isFinalLinkState(report.state)) {
        const hint = `link.hint.${report.state}` as const;
        finish(
          stopState !== undefined
            ? { ...stopLeft(), hint }
            : {
                kind: "error",
                text: message("run.linkLost", {
                  state: linkText(report.state),
                }),
                hint,
              },
        );
        return;
      }
    }
    connect();
  };

  /** What to say about a stop that is not waited for any longer. */
  const stopLeft = (): Ending => {
    if (stopState === "heard") return STOP_HEARD;
    if (conn?.state() === "open") return NO_STOP_ACK;
    return stopState === "sent" ? STOP_LOST : STOP_NOT_SENT;
  };

  /** What to say when the retries ran out. */
  const gaveUp = (ms: number): Ending => {
    if (stopState !== undefined) return stopLeft();
    const state = linkText(lastLink);
    if (runId !== undefined)
      return {
        kind: "error",
        text: message("run.reconnectFailed", {
          url: runUrl,
          state,
          time: waited(ms),
        }),
        hint: "run.reconnectFailedHint",
      };
    // the runner answers over HTTP and still no socket opens: the state alone
    // would say "all is well" about a run that never began
    if (lastLink === "online")
      return {
        kind: "error",
        text: message("run.noWebSocket", { url: runUrl }),
        hint: "run.noWebSocketHint",
      };
    return {
      kind: "error",
      text: message("run.dialFailed", { url: runUrl, state }),
      hint: lastLink === undefined ? undefined : `link.hint.${lastLink}`,
    };
  };

  /** Dial the server and ask where the run stands. The job survives a dead
   * socket on the server (WS_API.md), so a reconnect is `status` → `attach`.
   * Only a `start` that got no answer goes out again, and under the same number:
   * the runner may have taken the run up, and must not do it twice.
   *
   * Bounded by time, not by a count: a followed run is waited for ten minutes,
   * a dial that never reached the runner thirty seconds. Then the run ends with
   * one honest journal line naming what the link last said. */
  const reconnect = (reason?: LocalText) => {
    if (!watching) return;
    // it timed an answer on the socket that is gone
    window.clearTimeout(stopWatchdog);
    if (reason !== undefined) log("info", reason);
    // Stopped before the runner took the run up: a second `start` would begin
    // what was called off, and a run found there may be somebody else's. The
    // number alone does not tell: `progress` may bring it before `accepted`, and
    // until then a reconnect repeats `start`.
    if (
      stopState !== undefined &&
      (runId === undefined || runPipeline !== undefined)
    ) {
      finish(stopLeft());
      return;
    }
    const now = Date.now();
    if (attempt === 0 || now - retriedAt > SLEPT_MS) droppedAt = now;
    retriedAt = now;
    const budget =
      runId !== undefined ? RECONNECT_WINDOW_RUN_MS : RECONNECT_WINDOW_DIAL_MS;
    if (now - droppedAt >= budget) {
      finish(gaveUp(now - droppedAt));
      return;
    }
    attempt += 1;
    phase = runId !== undefined ? "recovering" : "connecting";
    if (logsAttempt(attempt))
      log("info", message("run.reconnecting", { attempt: String(attempt) }));
    window.clearTimeout(retryTimer);
    const mine = ticket;
    retryTimer = window.setTimeout(
      () => void retry(mine),
      Math.min(RECONNECT_BASE_MS * 2 ** (attempt - 1), RECONNECT_MAX_MS),
    );
  };

  /** What the fresh socket asks for once it opens: a new run asks whether the
   * runner is up to it, a known run checks its status first (the server may have
   * finished it while we were away — then there is nothing to attach to). */
  const hello = () => {
    if (watchMode === "start") {
      send("version");
      return;
    }
    const id = runId;
    send("status", id === undefined ? {} : { run_id: id });
  };

  /** One frame from the runner (heartbeats never get this far: the connection
   * answers them itself). */
  const handleFrame = (msg: Frame) => {
    const d = (msg.d ?? {}) as Record<string, unknown>;
    switch (msg.m) {
      case "version":
        if ((readNumber(d.protocol) ?? 0) < PROTOCOL_VERSION) {
          finish(OLD_RUNNER);
          return;
        }
        phase = "running";
        startsSent += 1;
        send("start", { pipeline: runPipeline, run_id: startId });
        break;
      case "accepted": {
        const id = readText(d.run_id);
        rememberRun(id);
        runPipeline = undefined;
        following = true;
        phase = "running";
        log("info", "run.accepted");
        if (stopState !== undefined) sendStop();
        break;
      }
      case "status": {
        const named = readText(d.run_id);
        // found here: if this runner forgets the run later, it was restarted, and
        // what it is doing then is not our run
        moved = false;
        if (named !== undefined) rememberRun(named);
        if (readText(d.status) === "idle") {
          finish(
            { kind: "info", text: "run.nothingToRecover", forgotten: true },
            true,
          );
          return;
        }
        if (!applySnapshot(d)) return;
        const id = runId;
        log("info", "run.recovered");
        phase = "running";
        send("attach", id === undefined ? {} : { run_id: id });
        if (stopState !== undefined) sendStop();
        break;
      }
      case "attached": {
        const named = readText(d.run_id);
        if (named !== undefined) rememberRun(named);
        // the run may have ended between our `status` and this answer
        if (!applySnapshot(d)) return;
        runPipeline = undefined;
        following = true;
        log("info", "run.reattached");
        warn(readWarnings(d.warnings).slice(told.length));
        phase = "running";
        if (stopState !== undefined) sendStop();
        break;
      }
      case "ok":
        // The answer to `stop`, the only request here that gets one. The run
        // ends after the step it is on, so `done` is waited for without a limit.
        window.clearTimeout(stopWatchdog);
        stopsUnheard = 0;
        if (stopState !== undefined) stopState = "heard";
        break;
      case "progress":
        if (readText(d.run_id) !== undefined && runId === undefined)
          rememberRun(readText(d.run_id));
        progress = readProgress(d);
        break;
      case "warning":
        warn(readWarnings([d]));
        break;
      case "done":
        conclude(d);
        break;
      case "error": {
        const failure = refusalOf(d);
        // `version` is the one request here that an older runner does not know
        if (failure?.code === "unknown_method") {
          finish(OLD_RUNNER);
          return;
        }
        // a stop is about that very run, never about the one found in its place
        if (
          failure?.code === "unknown_run" &&
          moved &&
          d.own !== false &&
          stopState === undefined
        ) {
          moved = false;
          rememberRun(undefined);
          troubles = [];
          told = [];
          record = { url: runUrl };
          send("status");
          return;
        }
        const trouble = troubleOf(
          failure,
          message("run.serverError", { detail: describePayload(d.message) }),
        );
        // Inside a run an error is a journal line: the failed `done` follows.
        // Before the runner has taken the run up it is the answer itself —
        // nothing else will come, and waiting for `done` hung the panel. The
        // same goes for `fatal`: the server hangs up right after sending it.
        if (following && d.fatal !== true) {
          log("error", trouble.text);
          return;
        }
        if (failure?.code === "busy")
          noteRunner({ busy: true, runId: readText(d.run_id) });
        finish(
          {
            // a run the runner has forgotten is not known to have failed
            kind: failure?.code === "unknown_run" ? "warn" : "error",
            forgotten: failure?.code === "unknown_run",
            ...trouble,
          },
          !following,
        );
        break;
      }
    }
  };

  /** One dial: open the socket, say hello on `onopen`, recover on `onclose`.
   * `start`, `recover` and every retry come through here, so there is one
   * place where a connection becomes a watched run. */
  const connect = () => {
    if (!watching) return;
    const mine = ++ticket;
    closeSocket();
    following = false;
    // The config is all a fresh `start` sends: where the runner reads and
    // writes is the deployment's business (`--root` / `--models`, WS_API.md).
    watchMode = runPipeline !== undefined ? "start" : "recover";

    // The dial itself is a busy state, not idle: an address that never answers
    // (typo, wrong port, runner down) used to leave the panel looking idle
    // until the socket opened, so a second click would start a second run and
    // the buttons lied about what was happening.
    if (phase === "idle")
      phase = watchMode === "start" ? "connecting" : "recovering";

    // every callback checks its own ticket: a socket (or a retry) we have moved
    // on from must go quiet
    const current = (): boolean => conn === dialled && ticket === mine;
    let dialled: Connection;
    try {
      dialled = openConnection(runUrl, {
        open: () => {
          if (!current()) return;
          if (watchMode === "recover") phase = "recovering";
          hello();
          if (stopState !== undefined) sendStop();
        },
        closed: (reason) => {
          if (!current()) return;
          conn = undefined;
          // No idle check here: a run that is over already went through
          // `finish`, which bumped the ticket and cleared `watching`, checked
          // inside `reconnect()`. Testing the phase instead made
          // the most common failure silent: a socket that dies *before* it
          // opens never set `running`, so a dead address retried zero times
          // and logged nothing.
          // A silent socket is not necessarily a dead run: reconnect dials
          // again instead of ending the run here.
          reconnect(
            reason === "silent"
              ? "run.echoLost"
              : reason === "timeout"
                ? "run.dialTimeout"
                : undefined,
          );
        },
        badFrame: () => {
          if (current())
            finish({
              kind: "error",
              text: "run.badFrame",
              hint: "run.badFrameHint",
            });
        },
        frame: (msg) => {
          if (!current()) return;
          // not in `open`: a tunnel opens sockets for a runner that is gone, too;
          // nor on `version`: a link that dies on every `start` has to run out of
          // retries
          if (msg.m !== "version") {
            if (attempt > 0) log("info", "run.reconnected");
            attempt = 0;
            lastLink = undefined;
          }
          const link = linkReport();
          const known = link?.state === "online" && link.url === runUrl;
          // the panel may still say why the runner was out of reach
          if (!known && runUrl === endpoint().trim())
            setLinkReport({ state: "online", url: runUrl, at: Date.now() });
          handleFrame(msg);
        },
      });
    } catch (error) {
      // neither a malformed address nor one the browser refuses to dial (ws://
      // from an https page) is fixed by retrying
      const blocked =
        error instanceof DOMException && error.name === "SecurityError";
      finish(
        blocked
          ? {
              kind: "error",
              text: "link.state.blocked",
              hint: "link.hint.blocked",
            }
          : {
              kind: "error",
              text: message("run.badAddress", { url: runUrl }),
              hint: "link.hint.badAddress",
            },
      );
      return;
    }
    conn = dialled;
  };

  const start = (
    url: string,
    pipeline: PureConfig,
    uids?: readonly string[],
  ): boolean => {
    if (phase !== "idle" || !url) return false;
    window.clearTimeout(retryTimer);
    progress = undefined;
    // a new run gets a fresh journal; the previous run's lines are its own
    clearMessages();
    told = [];
    // kept while the socket is down: the retry resumes this exact run
    runUrl = url;
    runPipeline = pipeline;
    rememberRun(undefined);
    leftBehind = undefined;
    moved = false;
    startsSent = 0;
    // as long as the runner's own numbers: the panel shows it
    startId = newUid().slice(-12);
    record = { url, startId, config: pipeline, uids };
    sent = { id: startId, config: pipeline, uids };
    watching = true;
    attempt = 0;
    lastLink = undefined;
    connect();
    return true;
  };

  /** Go on at another address with what was asked for at this one: a run we
   * follow, or a `start` that never went out. */
  const moveTo = (address: string) => {
    window.clearTimeout(retryTimer);
    runUrl = address;
    record = { ...record, url: address };
    // the old address may have taken the `start` up: ask, do not repeat it
    if (startsSent > 0) {
      rememberRun(runId ?? startId);
      runPipeline = undefined;
    }
    attempt = 0;
    connect();
  };

  /** Ask the server about the run we remember (or any run at all) without
   * starting anything: a tab that was asleep, a reload, a copied `run_id`.
   * Needs only the address — the socket says hello with `status`. */
  const recover = (url?: string, id?: string) => {
    const address = (url ?? endpoint()).trim();
    if (!address) return;
    if (phase === "connecting" || phase === "recovering") {
      moveTo(address);
      return;
    }
    if (phase !== "idle") return;
    runUrl = address;
    runPipeline = undefined;
    startsSent = 0;
    moved =
      id === undefined &&
      leftBehind !== undefined &&
      leftBehind.url !== address;
    troubles = [];
    told = [];
    record = { url: address };
    if (id !== undefined) rememberRun(id);
    else if (runId === undefined) rememberRun(leftBehind?.id ?? storedRunId());
    // stopped before a reload, and the runner may have been told already
    if (runId !== undefined && storage.get(RUN_STOP_KEY) === runId)
      stopState = "sent";
    watching = true;
    progress = undefined;
    attempt = 0;
    lastLink = undefined;
    connect();
  };

  /** Tell the runner to stop once it follows our run on this socket. Until then
   * the run may have no number, and a `stop` without one ends whatever the runner
   * is busy with; `accepted` and `attached` come back here.
   *
   * Nothing is waited for blindly. A runner that never takes the run up ends the
   * watch. One that does not answer `stop` is behind a dead link more often than
   * not: dial again, and say it there. */
  const sendStop = () => {
    phase = "stopping";
    rememberStop(runId);
    window.clearTimeout(stopWatchdog);
    if (!following) {
      stopWatchdog = window.setTimeout(() => finish(stopLeft()), STOP_HOLD_MS);
      return;
    }
    const id = runId;
    send("stop", id === undefined ? {} : { run_id: id });
    if (stopState !== "heard") stopState = "sent";
    stopWatchdog = window.setTimeout(() => {
      stopsUnheard += 1;
      if (stopsUnheard >= STOP_TRIES) {
        finish(stopLeft());
        return;
      }
      closeSocket();
      reconnect("run.noStopAck");
    }, STOP_WATCHDOG_MS);
  };

  const stop = () => {
    if (phase === "idle" || stopState !== undefined) return;
    if (
      (phase === "connecting" || phase === "recovering") &&
      (runId === undefined || runPipeline !== undefined)
    ) {
      finish(
        // a `start` that got no answer may have been taken up all the same
        runId === undefined && startsSent === 0
          ? { kind: "ok", text: "run.cancelledEarly", cancelled: true }
          : STOP_NOT_SENT,
      );
      return;
    }
    stopState = "asked";
    // without a link the stop waits for the reconnect
    if (conn?.state() === "open") sendStop();
    else rememberStop(runId);
  };

  const giveUp = () => {
    if (stopState !== undefined) finish(stopLeft());
  };

  const clearMessages = () => {
    messages = [];
    troubles = [];
  };

  return {
    phase: () => phase,
    progress: () => progress,
    messages: () => messages,
    troubles: () => troubles,
    record: () => record,
    runId: () => runId,
    stopAsked: () => stopState !== undefined,
    leftBehind: () => leftBehind !== undefined,
    start,
    stop,
    giveUp,
    recover,
    clearMessages,
    onFinish: (listener) => {
      finishListeners.add(listener);
      return () => {
        finishListeners.delete(listener);
      };
    },
    report: log,
  };
};

/** The panel's run client — one per page, deliberately.
 *
 * Switching a panel tab unmounts `RunTab`, and a client owned by that
 * component would close its socket on the way out. The server reads that as
 * "the user is gone" and cancels the job (WS_API.md), so a glance at another
 * tab killed the run and emptied the bar. Owned by the module, the socket,
 * the progress and the journal all outlive the tab that started them. */
export const runClient = createRunClient();
