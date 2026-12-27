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
import { STOP_WATCHDOG_MS } from "~/lib/ws/protocol";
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
  type LinkState,
} from "~/lib/link-probe";
import { setLinkReport } from "~/lib/link-status";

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

/** Something the last run has to explain: why it failed, or what it left out.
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
  /** The config as it was sent; absent for a run this page only watched. */
  config?: PureConfig;
}

/** Newest journal lines kept; older ones are dropped so a long session (or a
 * stream of errors) cannot grow the array without bound. */
const MAX_MESSAGES = 50;

/** `done.output` is a whole run log; the journal shows its head only. */
const MAX_OUTPUT = 400;

export const RUN_ID_KEY = "reline-web:runId";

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

/** How a run ended. `ok` is a run that completed; a run the user stopped is
 * `cancelled` and not `ok`. */
export interface RunOutcome {
  ok: boolean;
  cancelled: boolean;
  /** The journal line the end left behind. */
  text: LocalText;
}

export interface RunClient {
  readonly phase: () => RunPhase;
  readonly progress: () => RunProgress | undefined;
  readonly messages: () => RunMessage[];
  /** What went wrong with the last run, the failure first and then the
   * warnings. Empty for a run that is going or went well. */
  readonly troubles: () => RunTrouble[];
  readonly record: () => RunRecord | undefined;
  /** The run we watch, if any — shown in the panel so a resume is expected. */
  readonly runId: () => string | undefined;
  /** Begin a run. `false` when one is already going or there is no address. */
  start(url: string, pipeline: PureConfig): boolean;
  stop(): void;
  /** Ask the server what our run is doing and re-attach when it is alive. */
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

/** How a run ended, as the journal and the panel tell it. */
interface Ending extends Omit<RunTrouble, "kind"> {
  kind: RunMessage["kind"];
  cancelled?: boolean;
}

/** The end of a run from its `done` payload. Cancellation is tested first: a run
 * stopped by the user reports `ok: false, cancelled: true` (WS_API.md), and
 * "stopped" is not an error. */
const endingOf = (d: Record<string, unknown>): Ending => {
  if (d.cancelled === true)
    return { kind: "ok", text: "run.stopped", cancelled: true };
  if (d.ok === true) {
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

/** The refusals the client acts on, as runners older than the codes word them. */
const SPOKEN_CODES: readonly (readonly [text: string, code: string])[] = [
  ["worker busy", "busy"],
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
/** The link is asked about from the second failed attempt on: the first retry
 * is for a blip and costs nothing, a second failure deserves a diagnosis. */
const PROBE_FROM_ATTEMPT = 2;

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
  /** Retries spent on the current drop; reset by a successful `onopen`. */
  let attempt = 0;
  /** When the current drop began; the retry window is measured from here. */
  let droppedAt: number | undefined;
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
   * work twice. An older runner gives a number of its own in `accepted`. */
  let startId = "";
  /** The runner has confirmed, on this socket, that it follows a run for us.
   * Until then an `error` is a refusal: no `done` will come after it. */
  let following = false;
  /** The run as the user asked for it, so a reconnect can resume it. */
  let runUrl = "";
  let runPipeline: PureConfig | undefined;
  let phase = signal<RunPhase>("idle");
  let progress = signal<RunProgress | undefined>(undefined);
  let messages = signal<RunMessage[]>([]);
  let troubles = signal<RunTrouble[]>([]);
  let record = signal<RunRecord | undefined>(undefined);
  const finishListeners = new Set<(outcome: RunOutcome) => void>();
  /** The run we watch. Survives a dropped socket; cleared when the run ends. */
  let runId = signal<string | undefined>(
    typeof window === "undefined" ? undefined : storedRunId(),
  );
  /** The run we stopped watching without learning how it ended. It may still be
   * going, so `recover` asks about it — until the page is reloaded: a runner
   * that is gone for good must not be dialled on every load. */
  let leftBehind: { id: string; url: string } | undefined;
  /** We are asking about that run at a new address. A tunnel that moved leads to
   * the same runner; any other runner has never heard of it, and then the
   * question is what that one is doing. */
  let moved = false;
  /** The last run this page started: when it is met again after the watch was
   * lost, its config is still known. */
  let sent: { id: string; config: PureConfig } | undefined;

  const rememberRun = (id: string | undefined) => {
    runId = id;
    rememberRunId(id);
    if (id === undefined) return;
    // a config still waiting to be accepted: this is the id it got
    if (runPipeline !== undefined) sent = { id, config: runPipeline };
    record = {
      url: runUrl,
      runId: id,
      config: sent?.id === id ? sent.config : undefined,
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
    { kind, cancelled = false, ...trouble }: Ending,
    over = false,
  ) => {
    const { text } = trouble;
    // a `start` that got no answer may have been taken up under our number
    const id = runId ?? (startsSent > 0 ? startId : undefined);
    leftBehind = over || id === undefined ? undefined : { id, url: runUrl };
    watching = false;
    // a retry in flight (or a socket callback on its way) must not resurrect
    // the run we are closing here
    ticket += 1;
    window.clearTimeout(retryTimer);
    runPipeline = undefined;
    attempt = 0;
    droppedAt = undefined;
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
      cancelled,
      text,
    };
    for (const listener of finishListeners) {
      try {
        listener(outcome);
      } catch {
        // a listener's bug must not undo the end of the run
      }
    }
  };

  /** The run is over, live or as a snapshot tells it: what it left out first,
   * then how it ended — the last journal line is the outcome. */
  const conclude = (d: Record<string, unknown>) => {
    const warnings = readWarnings(d.warnings).map((warning): RunTrouble => ({
      kind: "warn",
      ...troubleOf(warning, "run.unknown"),
    }));
    for (const { text } of warnings) log("warn", text);
    troubles = warnings;
    finish(endingOf(d), true);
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
      setLinkReport(report);
      if (report.state !== lastLink) {
        lastLink = report.state;
        log(
          "info",
          message("run.linkState", { state: linkText(report.state) }),
        );
      }
      if (isFinalLinkState(report.state)) {
        finish({
          kind: "error",
          text: message("run.linkLost", { state: linkText(report.state) }),
          hint: `link.hint.${report.state}`,
        });
        return;
      }
    }
    connect();
  };

  /** What to say when the retries ran out. */
  const gaveUp = (ms: number): Ending => {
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
    if (reason !== undefined) log("info", reason);
    const now = Date.now();
    droppedAt ??= now;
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

  /** What the fresh socket asks for once it opens: a new run starts it, a
   * known run checks its status first (the server may have finished it while
   * we were away — then there is nothing to attach to). */
  const hello = () => {
    if (watchMode === "start") {
      startsSent += 1;
      send("start", { pipeline: runPipeline, run_id: startId });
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
      case "accepted": {
        const id = readText(d.run_id);
        rememberRun(id);
        runPipeline = undefined;
        following = true;
        phase = "running";
        log("info", "run.accepted");
        break;
      }
      case "status": {
        const named = readText(d.run_id);
        // found here: if this runner forgets the run later, it was restarted, and
        // what it is doing then is not our run
        moved = false;
        if (named !== undefined) rememberRun(named);
        if (readText(d.status) === "idle") {
          finish({ kind: "info", text: "run.nothingToRecover" }, true);
          return;
        }
        if (!applySnapshot(d)) return;
        const id = runId;
        log("info", "run.recovered");
        phase = "running";
        send("attach", id === undefined ? {} : { run_id: id });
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
        phase = "running";
        break;
      }
      case "progress":
        if (readText(d.run_id) !== undefined && runId === undefined)
          rememberRun(readText(d.run_id));
        progress = readProgress(d);
        break;
      case "done":
        conclude(d);
        break;
      case "error": {
        const failure = refusalOf(d);
        const busyWith = readText(d.run_id);
        // An older runner cannot know the number our `start` went out with, and is
        // asked about any run, as one at a new address is. A newer one answers for
        // the number itself (`own`): what it is doing is not our run.
        if (
          failure?.code === "unknown_run" &&
          runId === startId &&
          d.own !== false
        )
          moved = true;
        // The gate is busy with a run. After a `start` that got no answer (the
        // socket dropped first) that run is ours: attach instead of arguing.
        // On the first `start` it is somebody else's, and taking it for our own
        // would show a stranger's progress — and put it under our Stop button.
        // A runner that knows our run by its number says so itself (`own`).
        if (
          failure?.code === "busy" &&
          busyWith !== undefined &&
          startsSent > 1 &&
          d.own !== false
        ) {
          rememberRun(busyWith);
          runPipeline = undefined;
          phase = "recovering";
          send("attach", { run_id: busyWith });
          log("info", "run.recovered");
          return;
        }
        if (failure?.code === "unknown_run" && moved) {
          moved = false;
          rememberRun(undefined);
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
        finish(
          {
            // a run the runner has forgotten is not known to have failed
            kind: failure?.code === "unknown_run" ? "warn" : "error",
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
          if (attempt > 0) log("info", "run.reconnected");
          attempt = 0;
          droppedAt = undefined;
          lastLink = undefined;
          if (watchMode === "recover") phase = "recovering";
          else phase = "running";
          hello();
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
          if (current()) handleFrame(msg);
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

  const start = (url: string, pipeline: PureConfig): boolean => {
    if (phase !== "idle" || !url) return false;
    window.clearTimeout(retryTimer);
    progress = undefined;
    // a new run gets a fresh journal; the previous run's lines are its own
    clearMessages();
    // kept while the socket is down: the retry resumes this exact run
    runUrl = url;
    runPipeline = pipeline;
    rememberRun(undefined);
    leftBehind = undefined;
    moved = false;
    record = { url, config: pipeline };
    startsSent = 0;
    // as long as the runner's own numbers: the panel shows it
    startId = newUid().slice(-12);
    sent = { id: startId, config: pipeline };
    watching = true;
    attempt = 0;
    droppedAt = undefined;
    lastLink = undefined;
    connect();
    return true;
  };

  /** Ask the server about the run we remember (or any run at all) without
   * starting anything: a tab that was asleep, a reload, a copied `run_id`.
   * Needs only the address — the socket says hello with `status`. */
  const recover = (url?: string, id?: string) => {
    if (phase !== "idle") return;
    const address = (url ?? endpoint()).trim();
    if (!address) return;
    runUrl = address;
    runPipeline = undefined;
    startsSent = 0;
    moved =
      id === undefined &&
      leftBehind !== undefined &&
      leftBehind.url !== address;
    troubles = [];
    record = { url: address };
    if (id !== undefined) rememberRun(id);
    else if (runId === undefined) rememberRun(leftBehind?.id ?? storedRunId());
    watching = true;
    progress = undefined;
    attempt = 0;
    droppedAt = undefined;
    lastLink = undefined;
    connect();
  };

  // If the server never answers `done`, the UI would sit in `stopping`
  // forever — start disabled, stop disabled, escape only by reload.
  // A watchdog forces the run back to idle when the stop goes unconfirmed.
  const stop = () => {
    if (phase !== "running" && phase !== "connecting" && phase !== "recovering")
      return;
    if (phase === "connecting" || phase === "recovering") {
      finish(
        // a `start` that got no answer may have been taken up all the same
        runId === undefined && startsSent === 0
          ? { kind: "ok", text: "run.cancelledEarly", cancelled: true }
          : {
              // the runner cannot be told: saying "stopped" would be a lie
              kind: "warn",
              text: "run.stopNotSent",
              hint: "run.stopNotSentHint",
              cancelled: true,
            },
      );
      return;
    }
    phase = "stopping";
    const id = runId;
    send("stop", id === undefined ? {} : { run_id: id });
    window.clearTimeout(stopWatchdog);
    stopWatchdog = window.setTimeout(() => {
      if (phase === "stopping")
        finish({
          kind: "error",
          text: "run.noStopAck",
          hint: "run.noStopAckHint",
        });
    }, STOP_WATCHDOG_MS);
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
    start,
    stop,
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
