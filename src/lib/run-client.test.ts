import { decode, encode } from "notepack.io";
import { tick } from "@rezejs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { render, setLocale, t } from "~/lib/i18n";
import {
  createRunClient,
  runKey,
  stopKey,
  type RunClient,
  type RunOutcome,
} from "~/lib/run-client";
import type { LinkProbe, LinkReport, LinkState } from "~/lib/link-probe";
import { linkReport, setLinkReport } from "~/lib/link-status";
import { setEndpoint } from "~/lib/ws";
import { PROTOCOL_VERSION } from "~/lib/ws/protocol";
import type { PureConfig } from "~/types/node";

/** Frames travel as JSON here.
 *
 * The real codec is exercised in `run-endpoint.test.ts` (and by the app in a
 * browser, where notepack resolves to its browser build). Under jsdom vitest
 * loads the Node build, whose `decode` mangles a plain `Uint8Array` — exactly
 * the type a browser socket hands over with `binaryType = "arraybuffer"` — so
 * using it here would test that quirk instead of this client's logic. */
vi.mock("notepack.io", () => ({
  encode: (value: unknown) => new TextEncoder().encode(JSON.stringify(value)),
  decode: (input: Uint8Array) =>
    JSON.parse(new TextDecoder().decode(input)) as unknown,
}));

/** Resuming is the behaviour of this file: a socket that dies mid-run must
 * not end the run, and must never repeat `start` — the job survives detached
 * on the server (WS_API.md), so the client asks `status` and `attach`es by
 * `run_id`. jsdom has no WebSocket, and a real one cannot be made to die on
 * demand — this stands in for it, records every frame the client sends, and
 * lets a test drop the pipe without a close handshake. */
interface Frame {
  m: string;
  id?: number;
  d?: Record<string, unknown>;
}

class FakeSocket {
  static readonly CONNECTING = 0;
  static readonly OPEN = 1;
  static readonly CLOSING = 2;
  static readonly CLOSED = 3;
  /** Every socket ever dialled, oldest first — the reconnect count. */
  static readonly all: FakeSocket[] = [];
  /** Answer `version` by itself, like a runner of today, and leave it out of
   * `sent`. */
  static upToDate = true;

  readyState = FakeSocket.CONNECTING;
  binaryType = "";
  readonly sent: Frame[] = [];
  onopen: (() => void) | null = null;
  onclose: (() => void) | null = null;
  onerror: (() => void) | null = null;
  onmessage: ((ev: { data: ArrayBuffer }) => void) | null = null;

  constructor(readonly url: string) {
    FakeSocket.all.push(this);
  }

  send(payload: Uint8Array): void {
    const frame = decode(payload) as Frame;
    if (frame.m === "version" && FakeSocket.upToDate)
      this.server({ m: "version", d: { protocol: PROTOCOL_VERSION } });
    else this.sent.push(frame);
  }

  close(): void {
    this.readyState = FakeSocket.CLOSED;
  }

  /** The server accepted the upgrade. */
  open(): void {
    this.readyState = FakeSocket.OPEN;
    this.onopen?.();
  }

  /** The pipe died: a close event, no close frame. */
  drop(): void {
    this.readyState = FakeSocket.CLOSED;
    this.onclose?.();
  }

  /** One frame from the runner. A real socket with `binaryType = "arraybuffer"`
   * hands over an ArrayBuffer, so the fake does too — a Buffer would decode to
   * something else entirely (`new Uint8Array(buffer)` reinterprets it). */
  server(frame: Frame): void {
    const bytes = encode(frame);
    this.onmessage?.({
      data: bytes.buffer.slice(
        bytes.byteOffset,
        bytes.byteOffset + bytes.byteLength,
      ) as ArrayBuffer,
    });
  }

  methods(): string[] {
    return this.sent.map((frame) => frame.m);
  }

  static reset(): void {
    FakeSocket.all.length = 0;
    FakeSocket.upToDate = true;
  }
}

/** What the link says when the client asks — a test sets the verdict. The real
 * probe talks HTTP and is tested on its own (`link-probe.test.ts`). */
let verdict: LinkState = "offline";
const asked: string[] = [];
const probe: LinkProbe = async (url) => {
  asked.push(url);
  return { state: verdict, url, at: Date.now() } satisfies LinkReport;
};

const PIPELINE = { nodes: [], preprocess: [] } as unknown as PureConfig;

/** What the journal reads right now, rendered in the current language. */
const journal = (client: RunClient): string[] =>
  client.messages().map((message) => render(message.text));

/** What the panel advises about the troubles of the run. */
const hints = (client: RunClient): string[] =>
  client.troubles().map(({ hint }) => (hint === undefined ? "" : render(hint)));

const last = (): FakeSocket => FakeSocket.all[FakeSocket.all.length - 1];

/** Start a run and let the socket open, the way the panel does. The server
 * answers `accepted {run_id}`; every later frame carries the same id. */
const RUN_ID = "a1b2c3d4e5f6";
const startRun = (
  client: RunClient,
  url = "ws://runner/run",
  runId = RUN_ID,
): FakeSocket => {
  client.start(url, PIPELINE);
  tick();
  const socket = last();
  socket.open();
  socket.server({ m: "accepted", id: 1, d: { run_id: runId } });
  tick();
  return socket;
};

beforeEach(() => {
  // jsdom reports an English browser, so the Russian journal below names its
  // own language instead of inheriting one
  setLocale("ru");
  // the run a test leaves going is not the next one's to resume
  localStorage.clear();
  FakeSocket.reset();
  verdict = "offline";
  asked.length = 0;
  vi.useFakeTimers();
  vi.stubGlobal("WebSocket", FakeSocket);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe("run lifecycle", () => {
  it("sends the config and follows the server", () => {
    const client = createRunClient(probe);
    const socket = startRun(client);

    expect(client.phase()).toBe("running");
    expect(client.runId()).toBe(RUN_ID);
    expect(socket.methods()).toEqual(["start"]);
    expect(socket.sent[0]?.d).toEqual({
      pipeline: PIPELINE,
      run_id: expect.stringMatching(/^[\w-]{12}$/),
    });

    socket.server({
      m: "progress",
      id: 1,
      d: {
        percent: 40,
        phase: "preprocess",
        stage: "download",
        label: "4x_a",
        run_id: RUN_ID,
      },
    });
    tick();
    expect(client.progress()?.percent).toBe(40);
    expect(client.progress()?.phase).toBe("preprocess");

    // a phase the UI does not know keeps the numbers, drops the chip
    socket.server({
      m: "progress",
      id: 1,
      d: { percent: 55, phase: "nonsense", run_id: RUN_ID },
    });
    tick();
    expect(client.progress()?.percent).toBe(55);
    expect(client.progress()?.phase).toBeUndefined();

    socket.server({ m: "done", id: 1, d: { ok: true, run_id: RUN_ID } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.runId()).toBeUndefined();
    expect(journal(client)).toContain("Завершено");
  });
});
describe("reconnect", () => {
  it("asks status and attaches after a drop instead of repeating start", () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    first.server({
      m: "progress",
      id: 1,
      d: { percent: 40, phase: "process", run_id: RUN_ID },
    });
    tick();

    first.drop();
    tick();
    // the run is not over: the bar keeps its value and the journal says why
    expect(client.phase()).toBe("recovering");
    expect(client.runId()).toBe(RUN_ID);
    expect(client.progress()?.percent).toBe(40);
    expect(journal(client).at(-1)).toBe("Переподключение, попытка 1…");
    expect(FakeSocket.all).toHaveLength(1);

    vi.advanceTimersByTime(1000);
    const second = last();
    expect(second).not.toBe(first);

    second.open();
    tick();
    // the fresh socket asks where the run stands — it never repeats `start`
    // (that would write the outputs twice and earn `worker busy` anyway)
    expect(client.phase()).toBe("recovering");
    expect(second.methods()).toEqual(["status"]);
    expect(second.sent[0]?.d).toEqual({ run_id: RUN_ID });

    second.server({
      m: "status",
      id: 2,
      d: {
        run_id: RUN_ID,
        status: "running",
        progress: { percent: 40, phase: "process", run_id: RUN_ID },
      },
    });
    tick();
    expect(second.methods()).toEqual(["status", "attach"]);
    expect(second.sent[1]?.d).toEqual({ run_id: RUN_ID });

    second.server({
      m: "attached",
      id: 3,
      d: { run_id: RUN_ID, status: "running" },
    });
    tick();
    expect(client.phase()).toBe("running");
    expect(journal(client)).toContain("Подключено к прогону, кадры идут");

    // the retry counter resets: the next drop gets a full set of attempts
    second.server({
      m: "progress",
      id: 1,
      d: { percent: 80, phase: "process", run_id: RUN_ID },
    });
    tick();
    expect(client.progress()?.percent).toBe(80);
    second.drop();
    tick();
    expect(journal(client).at(-1)).toBe("Переподключение, попытка 1…");
  });

  /** The link dropped after `start` went out and before `accepted`: what the
   * first socket sent, and the second one with the repeat on its way. */
  const repeatStart = (client: RunClient): [Frame, FakeSocket] => {
    client.start("ws://runner/run", PIPELINE);
    tick();
    const first = last();
    first.open();
    first.drop();
    tick();
    vi.advanceTimersByTime(1000);
    const second = last();
    second.open();
    tick();
    return [first.sent[0], second];
  };

  it("repeats a lost start under the same number, so the run is not done twice", () => {
    const client = createRunClient(probe);
    const [asked, second] = repeatStart(client);
    const runId = asked.d?.run_id;
    expect(runId).toEqual(expect.any(String));
    expect(second.sent).toMatchObject([{ m: "start", d: { run_id: runId } }]);

    // the runner did it all while we were away
    second.server({ m: "accepted", id: 1, d: { run_id: runId } });
    second.server({ m: "done", id: 1, d: { ok: true, run_id: runId } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe("Завершено");
    expect(client.record()?.runId).toBe(runId);

    // the same config again is a run of its own
    client.start("ws://runner/run", PIPELINE);
    tick();
    last().open();
    tick();
    expect(last().sent[0]?.d?.run_id).not.toBe(runId);
  });

  it("tells its number and its nodes before the runner answers", () => {
    const client = createRunClient(probe);
    client.start("ws://runner/run", PIPELINE, ["n1", "n2"]);
    const startId = client.record()?.startId;
    expect(startId).toEqual(expect.any(String));
    expect(client.record()?.runId).toBeUndefined();
    expect(client.record()?.uids).toEqual(["n1", "n2"]);
    tick();
    last().open();
    last().server({ m: "accepted", id: 1, d: { run_id: startId } });
    tick();
    expect(client.record()).toEqual({
      url: "ws://runner/run",
      runId: startId,
      config: PIPELINE,
      uids: ["n1", "n2"],
    });
  });

  it("does not take over somebody else's run for its own", () => {
    const client = createRunClient(probe);
    const [, second] = repeatStart(client);
    second.server({
      m: "error",
      id: 1,
      d: {
        message: "worker busy",
        failure: { code: "busy" },
        run_id: "theirs",
      },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(second.methods()).toEqual(["start"]);
    expect(journal(client).at(-1)).toBe(t("failure.code.busy.title"));
    expect(client.record()?.runId).toBeUndefined();
  });

  describe("resuming a run that got no answer", () => {
    /** The link dropped before `accepted`, the user gave the run up, and then
     * pressed “Resume”: the number its `start` had, and the new socket. */
    const resume = (client: RunClient): [string, FakeSocket] => {
      client.start("ws://runner/run", PIPELINE);
      tick();
      const first = last();
      first.open();
      first.drop();
      tick();
      client.stop();
      expect(journal(client).at(-1)).toBe(t("run.stopNotSent"));
      client.recover("ws://runner/run");
      tick();
      last().open();
      tick();
      return [first.sent[0].d?.run_id as string, last()];
    };
    const UNKNOWN = {
      message: "unknown run_id",
      failure: { code: "unknown_run" },
    };

    it("asks about that very run", () => {
      const client = createRunClient(probe);
      const [runId, socket] = resume(client);
      expect(socket.sent).toMatchObject([{ m: "status" }]);
      expect(socket.sent[0]?.d).toEqual({ run_id: runId });
      socket.server({ m: "status", d: { run_id: runId, status: "running" } });
      tick();
      expect(client.phase()).toBe("running");
      // it is the run we sent, and a report on it has its config
      expect(client.record()).toEqual({
        url: "ws://runner/run",
        runId,
        config: PIPELINE,
      });
    });

    it("does not take what the runner is doing for a run it never had", () => {
      const client = createRunClient(probe);
      const [, socket] = resume(client);
      socket.server({ m: "error", id: 1, d: UNKNOWN });
      tick();
      expect(client.phase()).toBe("idle");
      expect(socket.methods()).toEqual(["status"]);
      expect(journal(client).at(-1)).toBe(t("failure.code.unknown_run.title"));

      // that is settled: the next question is what the runner is doing
      client.recover("ws://runner/run");
      tick();
      last().open();
      tick();
      expect(last().sent[0]?.d).toEqual({});
    });

    it("has nothing to ask about when `start` never went out", () => {
      const client = createRunClient(probe);
      client.start("ws://slow/run", PIPELINE);
      tick();
      client.stop();
      client.recover("ws://runner/run");
      tick();
      last().open();
      tick();
      expect(last().sent[0]?.d).toEqual({});
    });
  });

  it("ends the watch when the run finished while we were away", () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    first.drop();
    tick();
    vi.advanceTimersByTime(1000);
    const second = last();
    second.open();
    tick();
    second.server({
      m: "status",
      id: 2,
      d: { run_id: RUN_ID, status: "done", result: { ok: true } },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.runId()).toBeUndefined();
    expect(journal(client)).toContain("Завершено");
    expect(second.methods()).toEqual(["status"]);
  });

  it("retries an address that never answered instead of going quiet", () => {
    const client = createRunClient(probe);
    // a typo, a wrong port, a runner that is down: the socket dies before the
    // upgrade, so `onopen` never ran. This used to end the run in silence —
    // no retry, no journal line, and the panel looking idle as if nothing had
    // been pressed.
    client.start("ws://dead/run", PIPELINE);
    tick();
    expect(client.phase()).toBe("connecting");
    expect(last().methods()).toEqual([]);

    // a second press while the dial is in flight must not start a second run
    client.start("ws://dead/run", PIPELINE);
    tick();
    expect(FakeSocket.all).toHaveLength(1);

    last().drop();
    tick();
    expect(client.phase()).toBe("connecting");
    expect(journal(client).at(-1)).toBe("Переподключение, попытка 1…");

    vi.advanceTimersByTime(1000);
    expect(FakeSocket.all).toHaveLength(2);
    last().drop();
    tick();
    expect(journal(client).at(-1)).toBe("Переподключение, попытка 2…");
  });

  it("gives up on a dial that never reached the runner within half a minute", async () => {
    const client = createRunClient(probe);
    client.start("ws://dead/run", PIPELINE);
    tick();
    for (let i = 0; i < 12 && client.phase() !== "idle"; i += 1) {
      last().drop();
      tick();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(client.phase()).toBe("idle");
    const line = journal(client).at(-1) ?? "";
    // one line, naming the address and what the link said
    expect(line).toContain("Не удалось подключиться");
    expect(line).toContain("ws://dead/run");
    expect(line).toContain("Раннер не на связи");
    // and what to do about it, for the panel
    expect(hints(client)).toEqual([t("link.hint.offline")]);
  });

  it("does not call the link fine when only the socket cannot be opened", async () => {
    verdict = "online";
    const client = createRunClient(probe);
    client.start("wss://proxy.example/run", PIPELINE);
    tick();
    for (let i = 0; i < 12 && client.phase() !== "idle"; i += 1) {
      last().drop();
      tick();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    expect(journal(client).at(-1)).toBe(
      t("run.noWebSocket", { url: "wss://proxy.example/run" }),
    );
    expect(hints(client)).toEqual([t("run.noWebSocketHint")]);
  });

  it("backs off 1 s, 2 s, 4 s, 8 s and then every 10 s", async () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    first.drop();
    tick();

    vi.advanceTimersByTime(999);
    expect(FakeSocket.all).toHaveLength(1);
    vi.advanceTimersByTime(1);
    expect(FakeSocket.all).toHaveLength(2);

    for (const wait of [2000, 4000, 8000, 10_000, 10_000]) {
      last().drop();
      tick();
      await vi.advanceTimersByTimeAsync(wait - 1);
      const before = FakeSocket.all.length;
      await vi.advanceTimersByTimeAsync(1);
      expect(FakeSocket.all).toHaveLength(before + 1);
    }
  });

  it("keeps a followed run for ten minutes, then says what the link last said", async () => {
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();

    let waited = 0;
    while (client.phase() !== "idle" && waited < 12 * 60_000) {
      await vi.advanceTimersByTimeAsync(10_000);
      waited += 10_000;
      if (client.phase() !== "idle") last().drop();
      tick();
    }
    // far beyond the old fifteen seconds, and not an hour of retries either
    expect(waited).toBeGreaterThan(9 * 60_000);
    expect(waited).toBeLessThanOrEqual(11 * 60_000);
    expect(client.phase()).toBe("idle");
    const line = journal(client).at(-1) ?? "";
    expect(line).toContain("Связь не восстановилась за 10 мин");
    expect(line).toContain("Раннер не на связи");
    expect(hints(client)[0]).toContain("нажмите «Продолжить»");
  });

  it.each([
    ["after a sleep", 2 * 60 * 60_000, false],
    ["behind a tunnel that opens sockets for nobody", 0, true],
  ])("keeps a followed run for ten minutes %s", async (_name, slept, opens) => {
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();
    vi.setSystemTime(Date.now() + slept);
    for (let i = 0; i < 72 && client.phase() !== "idle"; i += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      if (opens) last().open();
      last().drop();
      tick();
    }
    expect(journal(client).at(-1)).toContain(
      "Связь не восстановилась за 10 мин",
    );
  });

  it("asks the link only from the second failed attempt", async () => {
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();
    await vi.advanceTimersByTimeAsync(1000);
    expect(asked).toEqual([]);
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(2000);
    expect(asked).toEqual(["ws://runner/run"]);
  });

  it("shows the link as good again once the runner answers", async () => {
    setLinkReport({ state: "online", url: "ws://other/run", at: 0 });
    const socket = startRun(createRunClient(probe));
    expect(linkReport()?.url).toBe("ws://runner/run");
    socket.drop();
    await vi.advanceTimersByTimeAsync(1000);
    last().drop();
    await vi.advanceTimersByTimeAsync(2000);
    expect(linkReport()?.state).toBe("offline");
    last().open();
    last().server({ m: "status", id: 1, d: { status: "running" } });
    expect(linkReport()?.state).toBe("online");
  });

  it("knows the runner as free once the run has ended", () => {
    const socket = startRun(createRunClient(probe));
    const url = "ws://runner/run";
    setLinkReport({ state: "online", url, busy: true, at: 0 });
    socket.server({ m: "done", d: { ok: true, run_id: RUN_ID } });
    expect(linkReport()?.busy).toBe(false);
  });

  it("writes a change of the link's state into the journal once", async () => {
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();
    await vi.advanceTimersByTimeAsync(1000);
    for (let i = 0; i < 3; i += 1) {
      last().drop();
      tick();
      await vi.advanceTimersByTimeAsync(10_000);
    }
    const states = journal(client).filter((l) =>
      l.startsWith("Связь с раннером"),
    );
    expect(states).toEqual(["Связь с раннером: Раннер не на связи"]);

    verdict = "online";
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(10_000);
    expect(
      journal(client).filter((l) => l.startsWith("Связь с раннером")),
    ).toEqual([
      "Связь с раннером: Раннер не на связи",
      "Связь с раннером: Раннер на связи",
    ]);
  });

  it.each([
    ["unknown", "Ссылка не найдена"],
    ["expired", "Ссылка просрочена"],
    ["closed", "Ссылка закрыта"],
  ] as const)(
    "stops at once when the link says %s — waiting cannot fix it",
    async (state, label) => {
      verdict = state;
      const client = createRunClient(probe);
      startRun(client).drop();
      tick();
      await vi.advanceTimersByTimeAsync(1000);
      last().drop();
      tick();
      await vi.advanceTimersByTimeAsync(2000);

      expect(client.phase()).toBe("idle");
      const line = journal(client).at(-1) ?? "";
      expect(line).toContain(label);
      expect(line.startsWith("Прогон недоступен")).toBe(true);
      expect(hints(client)).toEqual([t(`link.hint.${state}`)]);
      // and nothing dials again
      const dialled = FakeSocket.all.length;
      await vi.advanceTimersByTimeAsync(60_000);
      expect(FakeSocket.all).toHaveLength(dialled);
    },
  );

  it("treats a runner that is merely away as worth waiting for", async () => {
    for (const state of [
      "offline",
      "unreachable",
      "localDown",
      "noNetwork",
    ] as const) {
      FakeSocket.reset();
      verdict = state;
      const client = createRunClient(probe);
      startRun(client).drop();
      tick();
      await vi.advanceTimersByTimeAsync(1000);
      last().drop();
      tick();
      await vi.advanceTimersByTimeAsync(2000);
      expect(client.phase()).toBe("recovering");
      client.stop();
      client.giveUp();
    }
  });

  it("redials a handshake that never finished instead of sitting in connecting", async () => {
    const client = createRunClient(probe);
    client.start("ws://slow/run", PIPELINE);
    tick();
    expect(FakeSocket.all).toHaveLength(1);
    // the TCP connection is up, the upgrade never completes
    await vi.advanceTimersByTimeAsync(12_000);
    expect(journal(client)).toContain("Сервер не ответил на подключение");
    await vi.advanceTimersByTimeAsync(1000);
    expect(FakeSocket.all).toHaveLength(2);
  });

  it("survives a quiet runner: no echo for 20 s is not a dead socket", async () => {
    const client = createRunClient(probe);
    startRun(client);
    await vi.advanceTimersByTimeAsync(40_000);
    tick();
    expect(client.phase()).toBe("running");
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("drops a silent socket and dials instead of ending the run", () => {
    const client = createRunClient(probe);
    startRun(client);

    // no echo reply for 45 s: the watchdog fires, closes the socket, retries
    vi.advanceTimersByTime(50_000);
    tick();
    expect(client.phase()).toBe("recovering");
    expect(journal(client)).toContain(
      "Соединение потеряно: раннер не отвечает",
    );
  });

  it("does not retry a run the user stopped", () => {
    const client = createRunClient(probe);
    const socket = startRun(client);

    client.stop();
    tick();
    expect(client.phase()).toBe("stopping");
    expect(socket.methods()).toEqual(["start", "stop"]);
    expect(socket.sent[1]?.d).toEqual({ run_id: RUN_ID });

    socket.server({ m: "done", id: 2, d: { ok: false, cancelled: true } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client)).toContain("Остановлено");

    vi.advanceTimersByTime(30_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("cancels a pending retry when the user does not wait for the stop", () => {
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();
    client.stop();
    tick();
    // remembered: the link may be back in a second
    expect(client.phase()).toBe("recovering");
    expect(client.stopAsked()).toBe(true);

    client.giveUp();
    tick();
    expect(client.phase()).toBe("idle");
    // the runner was never told: its run goes on, and the panel says so
    expect(journal(client).at(-1)).toBe(t("run.stopNotSent"));
    expect(hints(client)).toEqual([t("run.stopNotSentHint")]);

    vi.advanceTimersByTime(30_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("calls a run off before the runner heard of it", () => {
    const client = createRunClient(probe);
    client.start("ws://slow/run", PIPELINE);
    tick();
    client.stop();
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe("Отменено до подключения");
    expect(client.troubles()).toEqual([]);
  });

  it("does not call a run off that the runner may have taken", () => {
    const client = createRunClient(probe);
    client.start("ws://runner/run", PIPELINE);
    tick();
    last().open();
    tick();
    // `start` went out, the answer never came
    last().drop();
    tick();
    client.stop();
    tick();
    expect(journal(client).at(-1)).toBe(t("run.stopNotSent"));
  });

  it("a run that ended before the attach is over, not going", () => {
    const client = createRunClient(probe);
    startRun(client).drop();
    vi.advanceTimersByTime(1000);
    tick();
    const socket = last();
    socket.open();
    socket.server({ m: "status", d: { run_id: RUN_ID, status: "running" } });
    socket.server({
      m: "attached",
      d: { run_id: RUN_ID, status: "done", result: { ok: true } },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe("Завершено");
  });

  /** The link is gone for good: the client stops waiting for its run. */
  const loseLink = async (client: RunClient) => {
    verdict = "expired";
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(1000);
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(2000);
    expect(client.phase()).toBe("idle");
  };

  it("leaves a run behind until it learns how the run ended", async () => {
    const client = createRunClient(probe);
    startRun(client);
    expect(client.leftBehind()).toBe(false);
    await loseLink(client);
    expect(client.leftBehind()).toBe(true);
    client.recover("ws://runner/run");
    tick();
    last().open();
    last().server({
      m: "status",
      d: { run_id: RUN_ID, status: "done", result: { ok: true } },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.leftBehind()).toBe(false);
  });

  it("asks about any run when it knows of none", () => {
    const client = createRunClient(probe);
    client.recover("ws://runner/run");
    tick();
    last().open();
    tick();
    expect(last().sent).toMatchObject([{ m: "status", d: {} }]);
    last().server({ m: "status", id: 1, d: { status: "idle" } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe("На сервере нет активного прогона");
  });

  it("resumes the run it gave up on by its id", async () => {
    verdict = "expired";
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();
    await vi.advanceTimersByTimeAsync(1000);
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(2000);
    expect(client.phase()).toBe("idle");

    client.recover("ws://runner/run");
    tick();
    last().open();
    tick();
    expect(last().sent).toMatchObject([{ m: "status", d: { run_id: RUN_ID } }]);
    expect(client.record()).toEqual({
      url: "ws://runner/run",
      runId: RUN_ID,
      config: PIPELINE,
    });
  });
});

describe("the run of an address", () => {
  const HOME = "ws://127.0.0.1:8000/run";
  const OTHER = "ws://127.0.0.1:9000/run";
  const STRANGER = "wss://stranger.example/run";

  const runnerSays =
    (doing: Partial<LinkReport>): LinkProbe =>
    async (url) => {
      asked.push(url);
      return { state: "online", url, at: 0, ...doing };
    };

  const open = async (client: RunClient, address: string) => {
    setEndpoint(address);
    void client.find();
    await vi.advanceTimersByTimeAsync(0);
  };

  const openTab = async (address: string) => {
    const client = createRunClient(probe);
    await open(client, address);
    return client;
  };

  /** What the newest socket asks for once it is open. */
  const question = () => {
    last().open();
    return last().sent.map(({ m, d }) => [m, d]);
  };

  const attach = () => {
    const d = { run_id: RUN_ID, status: "running" };
    last().server({ m: "status", d });
    last().server({ m: "attached", d });
  };

  it("is found after a reload, whatever was started at another one", async () => {
    startRun(await openTab(HOME), HOME);
    startRun(await openTab(OTHER), OTHER, "other");
    await openTab(HOME);
    expect(last().url).toBe(HOME);
    expect(question()).toEqual([["status", { run_id: RUN_ID }]]);
  });

  it.each([
    ["that did not start it", undefined],
    ["that remembers one that has ended", "ended"],
  ])("is found by a page %s", async (_name, kept) => {
    if (kept !== undefined) localStorage.setItem(runKey(HOME), kept);
    const client = createRunClient(runnerSays({ busy: true, runId: RUN_ID }));
    await open(client, HOME);
    expect(question()).toEqual([["status", { run_id: RUN_ID }]]);
  });

  it.each<[string, Partial<LinkReport>]>([
    ["is free", { busy: false }],
    ["is out of reach", { state: "notStarted" }],
  ])("nothing is said when the runner %s", async (_name, doing) => {
    const client = createRunClient(runnerSays(doing));
    await open(client, HOME);
    expect(asked).toEqual([HOME]);
    expect(FakeSocket.all).toHaveLength(0);
    expect(client.messages()).toEqual([]);
  });

  it("is not looked for where only a link has led", async () => {
    const client = createRunClient(runnerSays({ busy: true, runId: RUN_ID }));
    await open(client, STRANGER);
    expect(asked).toEqual([]);
    expect(FakeSocket.all).toHaveLength(0);

    startRun(client, STRANGER);
    await openTab(STRANGER);
    expect(question()).toEqual([["status", { run_id: RUN_ID }]]);
  });

  it("is not shown at another one when the answer is late", async () => {
    const { promise, resolve } = Promise.withResolvers<LinkReport>();
    const client = createRunClient(() => promise);
    await open(client, HOME);
    await open(client, STRANGER);
    resolve({ state: "online", url: HOME, at: 0, busy: true, runId: RUN_ID });
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.all).toHaveLength(0);
  });

  it("is not looked for any longer once one was started here", async () => {
    const { promise, resolve } = Promise.withResolvers<LinkReport>();
    const client = createRunClient(() => promise);
    await open(client, HOME);
    startRun(client, HOME).server({ m: "done", d: { ok: true } });
    resolve({ state: "online", url: HOME, at: 0, busy: true, runId: RUN_ID });
    await vi.advanceTimersByTimeAsync(0);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("goes on without a page that has moved to another one", async () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    await open(client, HOME);
    const socket = startRun(client, HOME);
    await open(client, OTHER);
    expect(socket.readyState).toBe(FakeSocket.CLOSED);
    expect(client.phase()).toBe("idle");
    expect(client.runId()).toBeUndefined();
    expect(client.leftBehind()).toBe(false);
    expect(client.messages()).toEqual([]);
    expect(outcomes).toMatchObject([
      { ok: false, cancelled: false, lost: true },
    ]);

    startRun(client, OTHER, "other");
    client.stop();
    await open(client, HOME);
    expect(client.stopAsked()).toBe(false);
    expect(question()).toEqual([["status", { run_id: RUN_ID }]]);
    await open(client, OTHER);
    expect(client.stopAsked()).toBe(true);
  });

  it("does not take along what was left behind at the former one", async () => {
    const client = await openTab(HOME);
    startRun(client, HOME).drop();
    client.stop();
    client.giveUp();
    expect(client.leftBehind()).toBe(true);
    await open(client, OTHER);
    expect(client.leftBehind()).toBe(false);
    client.recover();
    expect(question()).toEqual([["status", {}]]);
  });

  it("is shown in every tab, with a journal of its own", async () => {
    const [here, there] = [await openTab(HOME), await openTab(HOME)];
    startRun(there, HOME, "earlier").server({ m: "done", d: { ok: true } });
    startRun(here, HOME);
    there.followOtherTabs();
    expect(there.messages()).toEqual([]);
    expect(there.runId()).toBe(RUN_ID);
    expect(question()).toEqual([["status", { run_id: RUN_ID }]]);
  });

  it("is shown where a start was refused because of it", async () => {
    const [here, there] = [await openTab(HOME), await openTab(HOME)];
    there.start(HOME, PIPELINE);
    const socket = last();
    socket.open();
    startRun(here, HOME);
    socket.server({ m: "error", d: { failure: { code: "busy" } } });
    expect(there.runId()).toBe(RUN_ID);
    expect(journal(there)).toEqual([t("failure.code.busy.title")]);
  });

  it("is not touched by what else the other tabs save", async () => {
    const client = await openTab(HOME);
    startRun(client, HOME).server({ m: "done", d: { ok: true } });
    client.followOtherTabs();
    expect(client.phase()).toBe("idle");
    client.start(HOME, PIPELINE);
    client.followOtherTabs();
    expect(client.phase()).toBe("connecting");
  });

  it("is shown once in a tab where it has ended", async () => {
    const [here, there] = [await openTab(HOME), await openTab(HOME)];
    startRun(here, HOME);
    there.followOtherTabs();
    last().open();
    const d = { run_id: RUN_ID, status: "done", result: { ok: true } };
    last().server({ m: "status", d });
    expect(there.phase()).toBe("idle");
    localStorage.setItem(runKey(HOME), RUN_ID);
    there.followOtherTabs();
    expect(there.phase()).toBe("idle");
  });

  it("is not left for another one that is asked about meanwhile", async () => {
    const client = await openTab(HOME);
    startRun(client, HOME).drop();
    client.recover(undefined, "other");
    expect(client.runId()).toBe(RUN_ID);
  });

  it("is found again by every tab that stopped waiting for it", async () => {
    const [here, there] = [await openTab(HOME), await openTab(HOME)];
    startRun(here, HOME);
    there.followOtherTabs();
    for (const client of [here, there]) {
      client.stop();
      client.giveUp();
      expect(client.leftBehind()).toBe(true);
    }
    here.recover();
    there.followOtherTabs();
    expect(there.runId()).toBe(RUN_ID);
  });

  it("is stopped in every tab, and no other run is", async () => {
    const [here, there] = [await openTab(HOME), await openTab(HOME)];
    startRun(here, HOME);
    localStorage.setItem(stopKey(HOME), "other");
    there.followOtherTabs();
    last().open();
    attach();
    there.followOtherTabs();
    expect(there.stopAsked()).toBe(false);
    here.stop();
    there.followOtherTabs();
    expect(there.stopAsked()).toBe(true);
    expect(last().methods()).toEqual(["status", "attach", "stop"]);
  });

  it("gives way to the next one that another tab began meanwhile", async () => {
    const client = await openTab(HOME);
    startRun(client, HOME).drop();
    localStorage.setItem(runKey(HOME), "next");
    vi.advanceTimersByTime(1000);
    last().open();
    const d = { run_id: RUN_ID, status: "done", result: { ok: true } };
    last().server({ m: "status", d });
    expect(question()).toEqual([["status", { run_id: "next" }]]);

    client.stop();
    client.giveUp();
    localStorage.setItem(runKey(HOME), "after");
    client.recover();
    expect(question()).toEqual([["status", { run_id: "after" }]]);
  });
});

describe("a runner that may be out of date", () => {
  beforeEach(() => {
    FakeSocket.upToDate = false;
  });

  const answer = (socket: FakeSocket, protocol: number) => {
    socket.server({ m: "version", d: { protocol } });
    tick();
  };

  const dial = (client: RunClient): FakeSocket => {
    client.start("ws://runner/run", PIPELINE);
    last().open();
    tick();
    return last();
  };

  const redial = async (socket: FakeSocket): Promise<FakeSocket> => {
    socket.drop();
    await vi.advanceTimersByTimeAsync(2000);
    last().open();
    tick();
    return last();
  };

  it.each([PROTOCOL_VERSION, PROTOCOL_VERSION + 1])(
    "is asked for its version before the run starts: %i is enough",
    (protocol) => {
      const client = createRunClient(probe);
      const socket = dial(client);
      expect(socket.methods()).toEqual(["version"]);
      expect(client.phase()).toBe("connecting");
      answer(socket, protocol);
      expect(socket.methods()).toEqual(["version", "start"]);
      expect(client.phase()).toBe("running");
    },
  );

  it.each([
    [
      "does not know the question",
      { m: "error", d: { message: "unknown method 'version'" } },
    ],
    [
      "refuses it with a code",
      { m: "error", d: { failure: { code: "unknown_method" } } },
    ],
    [
      "has a lower number",
      { m: "version", d: { protocol: PROTOCOL_VERSION - 1 } },
    ],
    ["names no number", { m: "version", d: {} }],
  ])("gets no run when it %s", (_name, frame) => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    const socket = dial(client);
    socket.server(frame);
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client)).toEqual([t("run.oldRunner")]);
    expect(client.troubles()).toMatchObject([{ kind: "error" }]);
    expect(hints(client)).toEqual([t("run.oldRunnerHint")]);
    expect(outcomes).toMatchObject([
      { ok: false, cancelled: false, lost: false },
    ]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expect(socket.methods()).toEqual(["version"]);
  });

  it("is asked again after a drop", async () => {
    const client = createRunClient(probe);
    const first = await redial(dial(client));
    expect(first.methods()).toEqual(["version"]);
    answer(first, PROTOCOL_VERSION);
    const second = await redial(first);
    expect(second.methods()).toEqual(["version"]);
    answer(second, PROTOCOL_VERSION);
    expect(second.sent[1]).toMatchObject({ m: "start", d: first.sent[1].d });
  });

  it("may have taken the place of one that has our run", async () => {
    const client = createRunClient(probe);
    const first = dial(client);
    answer(first, PROTOCOL_VERSION);
    const second = await redial(first);
    second.server({ m: "error", d: { message: "unknown method 'version'" } });
    tick();
    client.recover();
    last().open();
    const { run_id } = first.sent[1].d ?? {};
    expect(last().sent).toMatchObject([{ m: "status", d: { run_id } }]);
  });

  it("is not asked about a run that is already going", () => {
    const client = createRunClient(probe);
    client.recover("ws://runner/run", RUN_ID);
    last().open();
    expect(last().methods()).toEqual(["status"]);
  });

  it("starts nothing when the run is called off before it has answered", async () => {
    const client = createRunClient(probe);
    const first = dial(client);
    client.stop();
    answer(first, PROTOCOL_VERSION);
    expect(first.methods()).toEqual(["version"]);
    expect(journal(client)).toEqual([t("run.cancelledEarly")]);

    // the first `start` may have been taken up: that cannot be called off
    const second = dial(client);
    answer(second, PROTOCOL_VERSION);
    const third = await redial(second);
    client.stop();
    answer(third, PROTOCOL_VERSION);
    expect(third.methods()).toEqual(["version"]);
    expect(journal(client).at(-1)).toBe(t("run.stopNotSent"));
  });

  it("is given up on when the link dies on every start", async () => {
    FakeSocket.upToDate = true;
    const client = createRunClient(probe);
    dial(client);
    for (let i = 0; i < 20 && client.phase() !== "idle"; i += 1) {
      last().drop();
      await vi.advanceTimersByTimeAsync(10_000);
      if (client.phase() !== "idle") last().open();
      tick();
    }
    expect(client.phase()).toBe("idle");
    expect(FakeSocket.all.length).toBeLessThan(8);
  });
});

describe("a stop the runner has not confirmed", () => {
  /** Lose the socket and let the next one open. */
  const redial = (socket: FakeSocket): FakeSocket => {
    socket.drop();
    tick();
    vi.advanceTimersByTime(1000);
    last().open();
    tick();
    return last();
  };

  /** The run is still going, and the client is back on it. */
  const reattach = (socket: FakeSocket) => {
    const d = { run_id: RUN_ID, status: "running" };
    socket.server({ m: "status", d });
    socket.server({ m: "attached", d });
    tick();
  };

  /** Dial and send `start`; the runner has not answered yet. */
  const dial = (client: RunClient): FakeSocket => {
    client.start("ws://runner/run", PIPELINE);
    tick();
    last().open();
    tick();
    return last();
  };

  /** Time passes on a link that works: the heartbeat is answered. */
  const alive = (ms: number) => {
    for (let left = ms; left > 0; left -= 5000) {
      vi.advanceTimersByTime(Math.min(left, 5000));
      last().server({ m: "echo" });
    }
    tick();
  };

  /** A run started after all this is nobody's business but its own. */
  const expectFreshRun = (client: RunClient) => {
    expect(client.stopAsked()).toBe(false);
    const socket = startRun(client);
    expect(client.phase()).toBe("running");
    expect(socket.methods()).toEqual(["start"]);
  };

  it("goes out again once the run is found after a drop", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    const first = startRun(client);
    client.stop();
    tick();
    first.drop();
    tick();
    // the link is waited for, and the panel can tell what for
    expect(client.phase()).toBe("recovering");
    expect(client.stopAsked()).toBe(true);

    vi.advanceTimersByTime(1000);
    const second = last();
    second.open();
    second.server({ m: "status", d: { run_id: RUN_ID, status: "running" } });
    tick();
    expect(client.phase()).toBe("stopping");
    second.server({ m: "attached", d: { run_id: RUN_ID, status: "running" } });
    tick();
    expect(second.methods()).toEqual(["status", "attach", "stop"]);
    expect(second.sent[2]?.d).toEqual({ run_id: RUN_ID });
    expect(client.phase()).toBe("stopping");

    second.server({ m: "done", d: { ok: false, cancelled: true } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe("Остановлено");
    expect(outcomes).toMatchObject([{ ok: false, cancelled: true }]);
    expectFreshRun(client);
  });

  it("is waited for anew after the reconnect", async () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    client.stop();
    first.drop();
    tick();
    // the link is away for longer than a stop may go unconfirmed
    await vi.advanceTimersByTimeAsync(1000);
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(2000);
    last().drop();
    tick();
    await vi.advanceTimersByTimeAsync(4000);
    expect(client.phase()).toBe("recovering");
    // the wait that began on the first socket has not cut a dial short
    expect(FakeSocket.all).toHaveLength(4);
    expect(journal(client)).not.toContain(t("run.noStopAck"));

    last().open();
    reattach(last());
    vi.advanceTimersByTime(4999);
    expect(client.phase()).toBe("stopping");
  });

  it("goes out however late the runner takes the run up", () => {
    const client = createRunClient(probe);
    const first = dial(client);
    client.stop();
    alive(20_000);
    expect(client.phase()).toBe("stopping");
    first.server({ m: "accepted", id: 1, d: { run_id: RUN_ID } });
    tick();
    expect(first.methods()).toEqual([
      "start",
      ...Array(4).fill("echo"),
      "stop",
    ]);

    // the same with a reconnect: `status` is answered, `attached` takes its time
    const second = redial(first);
    second.server({ m: "status", d: { run_id: RUN_ID, status: "running" } });
    alive(20_000);
    second.server({ m: "attached", d: { run_id: RUN_ID, status: "running" } });
    tick();
    expect(second.methods().at(-1)).toBe("stop");
    expect(client.phase()).toBe("stopping");
  });

  it.each([
    ["`start`", (client: RunClient) => void dial(client)],
    ["`status`", (client: RunClient) => void redial(startRun(client))],
    [
      "`status` on a new link",
      (client: RunClient) => {
        const socket = startRun(client);
        client.stop();
        redial(socket);
      },
    ],
  ])(
    "does not wait forever for a runner that answers echo but not %s",
    (_name, begin) => {
      const client = createRunClient(probe);
      begin(client);
      client.stop();
      alive(55_000);
      expect(client.phase()).toBe("stopping");
      alive(5000);
      expect(client.phase()).toBe("idle");
      expect(last().methods()).not.toContain("stop");
      expect(journal(client).at(-1)).toBe(t("run.noStopAck"));
    },
  );

  it("dials again when the runner does not answer it", () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    client.stop();
    // the socket is open and dead: nothing says so but the silence
    vi.advanceTimersByTime(5000);
    tick();
    expect(client.phase()).toBe("recovering");
    expect(client.stopAsked()).toBe(true);
    vi.advanceTimersByTime(1000);
    const second = last();
    expect(second).not.toBe(first);
    second.open();
    reattach(second);
    expect(second.methods()).toEqual(["status", "attach", "stop"]);

    // a link that works each time but for this answer is not the link's fault
    vi.advanceTimersByTime(6000);
    last().open();
    reattach(last());
    vi.advanceTimersByTime(5000);
    tick();
    expect(FakeSocket.all).toHaveLength(3);
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(t("run.noStopAck"));
    expectFreshRun(client);
  });

  it("waits for the end as long as it takes once the runner has answered", () => {
    const client = createRunClient(probe);
    const socket = startRun(client);
    client.stop();
    socket.server({ m: "ok", id: 2 });
    // one step can take minutes, and the run stops after it
    alive(180_000);
    expect(client.phase()).toBe("stopping");
    expect(FakeSocket.all).toHaveLength(1);
    socket.server({ m: "done", d: { ok: false, cancelled: true } });
    tick();
    expect(journal(client).at(-1)).toBe("Остановлено");
  });

  it("survives a reload, for the run it was about", () => {
    const before = createRunClient(probe);
    startRun(before);
    before.stop();

    const client = createRunClient(probe);
    client.recover("ws://runner/run");
    tick();
    expect(client.stopAsked()).toBe(true);
    const socket = last();
    socket.open();
    reattach(socket);
    expect(socket.methods()).toEqual(["status", "attach", "stop"]);
    expect(socket.sent[2]?.d).toEqual({ run_id: RUN_ID });

    // another run is not the one that was stopped
    const other = createRunClient(probe);
    other.recover("ws://runner/run", "other");
    tick();
    expect(other.stopAsked()).toBe(false);

    socket.server({ m: "done", d: { run_id: RUN_ID, cancelled: true } });
    tick();
    const later = createRunClient(probe);
    later.recover("ws://runner/run", RUN_ID);
    tick();
    expect(later.stopAsked()).toBe(false);
  });

  it("pressed while the link is down goes out when it is back", () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    first.drop();
    client.stop();
    // asking twice is asking once
    client.stop();
    tick();
    expect(client.phase()).toBe("recovering");
    // and a reload in the meantime does not forget it
    const reloaded = createRunClient(probe);
    reloaded.recover("ws://runner/run");
    expect(reloaded.stopAsked()).toBe(true);
    reloaded.giveUp();

    vi.advanceTimersByTime(1000);
    last().open();
    reattach(last());
    expect(last().methods()).toEqual(["status", "attach", "stop"]);
    expect(client.phase()).toBe("stopping");
  });

  it.each([
    [
      "before `status` is answered",
      "run.noStopAck",
      (client: RunClient) => {
        redial(startRun(client));
        client.stop();
      },
    ],
    [
      "after the runner has taken it",
      "run.stopHeard",
      (client: RunClient) => {
        const socket = startRun(client);
        client.stop();
        socket.server({ m: "ok", id: 2 });
      },
    ],
    [
      "after the runner has taken it and the link dropped",
      "run.stopHeard",
      (client: RunClient) => {
        const socket = startRun(client);
        client.stop();
        socket.server({ m: "ok", id: 2 });
        socket.drop();
      },
    ],
  ] as const)(
    "is told as it is when nobody waits for it %s",
    (_name, line, begin) => {
      const client = createRunClient(probe);
      const outcomes: RunOutcome[] = [];
      client.onFinish((outcome) => outcomes.push(outcome));
      begin(client);
      client.giveUp();
      tick();
      expect(client.phase()).toBe("idle");
      expect(journal(client).at(-1)).toBe(t(line));
      expect(hints(client)).toEqual([t(`${line}Hint`)]);
      // a queue of runs must not go on to the next one
      expect(outcomes).toMatchObject([{ ok: false, cancelled: true }]);
    },
  );

  it.each([
    ["stopped", "cancelled", { ok: false, cancelled: true }, "Остановлено"],
    ["finished", "done", { ok: true }, "Завершено"],
  ])(
    "is not repeated to a run that has %s meanwhile",
    (_name, status, result, line) => {
      const client = createRunClient(probe);
      const first = startRun(client);
      client.stop();
      const second = redial(first);
      second.server({ m: "status", d: { run_id: RUN_ID, status, result } });
      tick();
      expect(client.phase()).toBe("idle");
      expect(second.methods()).toEqual(["status"]);
      expect(journal(client).at(-1)).toBe(line);
      expect(client.troubles()).toEqual([]);
    },
  );

  it("waits for the run to get its number", () => {
    const client = createRunClient(probe);
    const socket = dial(client);
    client.stop();
    tick();
    expect(client.phase()).toBe("stopping");
    // a `stop` without a number ends whatever the runner is busy with
    expect(socket.methods()).toEqual(["start"]);

    socket.server({ m: "accepted", id: 1, d: { run_id: RUN_ID } });
    tick();
    expect(client.phase()).toBe("stopping");
    expect(socket.methods()).toEqual(["start", "stop"]);
    expect(socket.sent[1]?.d).toEqual({ run_id: RUN_ID });
  });

  it("does not start the run again when the link dropped before its number", () => {
    const client = createRunClient(probe);
    const socket = dial(client);
    client.stop();
    socket.drop();
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(t("run.stopNotSent"));
    expect(hints(client)).toEqual([t("run.stopNotSentHint")]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
    expectFreshRun(client);
  });

  it.each([
    [
      "before",
      (client: RunClient, drop: () => void) => (client.stop(), drop()),
    ],
    ["after", (client: RunClient, drop: () => void) => (drop(), client.stop())],
  ])(
    "does not start it again when only a frame has brought the number, pressed %s the drop",
    (_name, both) => {
      const client = createRunClient(probe);
      const socket = dial(client);
      // `progress` overtook `accepted`
      socket.server({ m: "progress", d: { percent: 1, run_id: RUN_ID } });
      both(client, () => socket.drop());
      tick();
      expect(client.phase()).toBe("idle");
      expect(journal(client).at(-1)).toBe(t("run.stopNotSent"));
      vi.advanceTimersByTime(60_000);
      expect(FakeSocket.all).toHaveLength(1);
    },
  );

  it("leaves alone a run of somebody else", () => {
    const client = createRunClient(probe);
    const socket = dial(client);
    client.stop();
    const failure = { code: "busy" };
    socket.server({ m: "error", id: 1, d: { failure, run_id: "theirs" } });
    tick();
    expect(socket.methods()).toEqual(["start"]);
    expect(journal(client).at(-1)).toBe(t("failure.code.busy.title"));
  });

  it("is not passed on to another run", () => {
    const client = createRunClient(probe);
    const first = startRun(client);
    client.stop();
    const socket = redial(first);
    // restarted meanwhile: whatever it is doing now, it is not our run
    socket.server({
      m: "error",
      id: 1,
      d: { message: "unknown run_id", failure: { code: "unknown_run" } },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(socket.methods()).toEqual(["status"]);
    expect(journal(client).at(-1)).toBe(t("failure.code.unknown_run.title"));
  });

  it("says that the runner may not know when the link never came back", async () => {
    const client = createRunClient(probe);
    const socket = startRun(client);
    client.stop();
    socket.drop();
    for (let i = 0; i < 70 && client.phase() !== "idle"; i += 1) {
      await vi.advanceTimersByTimeAsync(10_000);
      if (client.phase() !== "idle") last().drop();
      tick();
    }
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(t("run.stopLost"));
    expect(hints(client)).toEqual([t("run.stopLostHint")]);
    expectFreshRun(client);
  });

  it("says the same when the link is gone for good, and what to do about it", async () => {
    verdict = "expired";
    const client = createRunClient(probe);
    const socket = startRun(client);
    client.stop();
    socket.drop();
    await vi.advanceTimersByTimeAsync(1000);
    last().drop();
    await vi.advanceTimersByTimeAsync(2000);
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(t("run.stopLost"));
    expect(hints(client)).toEqual([t("link.hint.expired")]);
  });

  it.each([
    [
      "forgot the run",
      { m: "error", d: { message: "?", failure: { code: "unknown_run" } } },
      "failure.code.unknown_run.title",
    ],
    ["is idle", { m: "status", d: { status: "idle" } }, "run.nothingToRecover"],
    [
      "failed the run",
      { m: "done", d: { ok: false, failure: { code: "no_images" } } },
      "failure.code.no_images.title",
    ],
  ] as const)(
    "ends a sequence too when the runner %s meanwhile",
    (_name, answer, text) => {
      const client = createRunClient(probe);
      const outcomes: RunOutcome[] = [];
      client.onFinish((outcome) => outcomes.push(outcome));
      const socket = startRun(client);
      client.stop();
      redial(socket).server(answer);
      tick();
      expect(client.phase()).toBe("idle");
      expect(journal(client).at(-1)).toBe(t(text));
      expect(outcomes).toMatchObject([{ ok: false, cancelled: true }]);
    },
  );

  it("ends a sequence too when the run completed all the same", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    const socket = startRun(client);
    socket.drop();
    client.stop();
    vi.advanceTimersByTime(1000);
    last().open();
    const d = { run_id: RUN_ID, status: "done", result: { ok: true } };
    last().server({ m: "status", d });
    tick();
    expect(outcomes).toMatchObject([
      { ok: true, cancelled: true, lost: false },
    ]);
    expect(journal(client).at(-1)).toBe(t("run.done"));
    expect(client.troubles()).toEqual([]);

    // the next run was not stopped: a sequence goes on after it
    startRun(client).server({ m: "done", d: { ok: true } });
    tick();
    expect(outcomes[1]).toMatchObject({ ok: true, cancelled: false });
  });

  it("can be given up on while the link is down", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    const socket = startRun(client);
    client.stop();
    socket.drop();
    client.giveUp();
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(t("run.stopLost"));
    expect(outcomes).toMatchObject([
      { ok: false, cancelled: true, lost: true },
    ]);
    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });
});

describe("what went wrong", () => {
  const FAILURE = {
    code: "path_not_found",
    params: { path: "/content/raws" },
    at: { section: "nodes", index: 0, node: "folder_reader" },
    detail: "Traceback …",
    env: { version: "0.2.0" },
  };
  const NOT_FOUND = "Папка или файл не найдены: /content/raws";
  const SKIPPED = {
    code: "images_skipped",
    params: { path: "/content/raws", count: 1, names: ["ch01/003.png"] },
    at: { section: "nodes", index: 0, node: "folder_reader" },
  };
  const TAKEN = {
    code: "output_exists",
    params: { path: "/content/raws/out", result: "/content/raws/out_1" },
    at: { section: "nodes", index: 1, node: "folder_writer" },
  };
  const REDIRECTED = "Папка out уже есть, результат будет записан в out_1";

  /** Dial and stop short of `accepted`: the runner has the config, no more. */
  const dial = (client: RunClient): FakeSocket => {
    client.start("ws://runner/run", PIPELINE);
    tick();
    last().open();
    tick();
    return last();
  };

  it("explains a failed run by the runner's code", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    startRun(client).server({
      m: "done",
      id: 1,
      d: { ok: false, error: "path not found", failure: FAILURE },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(NOT_FOUND);
    expect(client.troubles()).toMatchObject([
      { kind: "error", failure: { ...FAILURE, said: "path not found" } },
    ]);
    expect(hints(client)).toEqual([t("failure.code.path_not_found.hint")]);
    // the config and the id stay for the report, though the run is forgotten
    expect(client.runId()).toBeUndefined();
    expect(client.record()).toEqual({
      url: "ws://runner/run",
      runId: RUN_ID,
      config: PIPELINE,
    });
    expect(outcomes).toMatchObject([{ ok: false, cancelled: false }]);
  });

  it("repeats what an older runner says and asks to update it", () => {
    const client = createRunClient(probe);
    startRun(client).server({
      m: "done",
      id: 1,
      d: { ok: false, error: "No such file: /x" },
    });
    tick();
    expect(journal(client).at(-1)).toBe("Ошибка: No such file: /x");
    expect(hints(client)).toEqual([t("failure.legacyHint")]);
  });

  it("tells what a finished run left out, and still ends with the outcome", () => {
    const client = createRunClient(probe);
    startRun(client).server({
      m: "done",
      id: 1,
      d: { ok: true, warnings: [SKIPPED, "garbage", { params: {} }] },
    });
    tick();
    expect(client.messages().slice(-2)).toMatchObject([
      { kind: "warn" },
      { kind: "ok" },
    ]);
    expect(journal(client).at(-1)).toBe("Завершено. Предупреждений: 1");
    expect(client.troubles()).toMatchObject([
      { kind: "warn", failure: { code: "images_skipped" } },
    ]);
  });

  it("tells of a warning at once and does not repeat it at the end", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    const socket = startRun(client);
    socket.server({ m: "warning", id: 1, d: { ...TAKEN, run_id: RUN_ID } });
    tick();
    expect(client.messages().at(-1)?.kind).toBe("warn");
    expect(journal(client).at(-1)).toBe(REDIRECTED);
    expect(client.troubles()).toMatchObject([{ kind: "warn", failure: TAKEN }]);
    expect(client.phase()).toBe("running");
    socket.server({
      m: "done",
      id: 1,
      d: { ok: true, warnings: [TAKEN, SKIPPED] },
    });
    tick();
    expect(journal(client).slice(-3)).toEqual([
      REDIRECTED,
      "Пропущены изображения: ch01/003.png",
      "Завершено. Предупреждений: 2",
    ]);
    expect(client.troubles()).toMatchObject([
      { failure: TAKEN },
      { failure: SKIPPED },
    ]);
    expect(outcomes).toMatchObject([{ warnings: [TAKEN, SKIPPED] }]);
  });

  it("catches up on the warnings sent while the link was down", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    const socket = startRun(client);
    socket.server({ m: "warning", id: 1, d: { ...TAKEN, run_id: RUN_ID } });
    // cleared by the user: what was there does not come back
    client.clearMessages();
    socket.drop();
    tick();
    vi.advanceTimersByTime(1000);
    last().open();
    const state = { run_id: RUN_ID, status: "running" };
    const warnings = [TAKEN, SKIPPED];
    last().server({ m: "status", id: 2, d: { ...state, warnings } });
    last().server({ m: "attached", id: 3, d: { ...state, warnings } });
    tick();
    expect(client.troubles()).toMatchObject([{ failure: SKIPPED }]);
    expect(journal(client).at(-1)).toBe("Пропущены изображения: ch01/003.png");
    last().server({ m: "done", id: 3, d: { ok: true, warnings } });
    expect(outcomes).toMatchObject([{ warnings }]);
  });

  it("does not take the line about the ready pages for a warning", () => {
    const READY = {
      code: "pages_ready",
      params: { path: "/content/raws/out", count: 120, total: 300 },
      at: { section: "nodes", index: 1, node: "folder_writer" },
    };
    const line = "Уже готово страниц: 120 из 300. Осталось: 180";
    const client = createRunClient(probe);
    startRun(client).server({ m: "warning", id: 1, d: READY });
    tick();
    expect(client.messages().at(-1)?.kind).toBe("info");
    expect(journal(client).at(-1)).toBe(line);

    // the page is reloaded in the middle of the run
    const reloaded = createRunClient(probe);
    reloaded.recover("ws://runner/run", RUN_ID);
    last().open();
    const state = { run_id: RUN_ID, status: "running", warnings: [READY] };
    last().server({ m: "status", id: 2, d: state });
    last().server({ m: "attached", id: 3, d: state });
    const warnings = [READY, SKIPPED];
    last().server({ m: "done", id: 3, d: { ok: true, warnings } });
    tick();
    expect(journal(reloaded).slice(-4)).toEqual([
      "Подключено к прогону, кадры идут",
      line,
      "Пропущены изображения: ch01/003.png",
      "Завершено. Предупреждений: 1",
    ]);
    expect(reloaded.troubles()).toMatchObject([{ failure: SKIPPED }]);
  });

  it("does not take a run that was lost for a warning of the runner", () => {
    const client = createRunClient(probe);
    const outcomes: RunOutcome[] = [];
    client.onFinish((outcome) => outcomes.push(outcome));
    startRun(client).drop();
    tick();
    vi.advanceTimersByTime(1000);
    last().open();
    last().server({
      m: "error",
      id: 2,
      d: { message: "unknown run_id", failure: { code: "unknown_run" } },
    });
    tick();
    expect(client.troubles()).toMatchObject([{ kind: "warn" }]);
    expect(outcomes).toMatchObject([{ ok: false, warnings: [] }]);
  });

  it("tells of the warnings of every run anew", () => {
    const client = createRunClient(probe);
    // the second one on a runner that lists them only at the end
    for (const old of [false, true]) {
      const socket = startRun(client);
      if (!old) socket.server({ m: "warning", id: 1, d: TAKEN });
      socket.server({ m: "done", id: 1, d: { ok: true, warnings: [TAKEN] } });
      tick();
      expect(client.troubles()).toMatchObject([{ failure: TAKEN }]);
    }
    client.recover("ws://runner/run", RUN_ID);
    tick();
    last().open();
    last().server({
      m: "status",
      id: 1,
      d: {
        run_id: RUN_ID,
        status: "done",
        result: { ok: true, warnings: [TAKEN] },
      },
    });
    tick();
    expect(client.troubles()).toMatchObject([{ failure: TAKEN }]);
  });

  it("does not count the warnings when the run was stopped", () => {
    const client = createRunClient(probe);
    const socket = startRun(client);
    socket.server({ m: "warning", id: 1, d: TAKEN });
    socket.server({
      m: "done",
      id: 1,
      d: { ok: false, cancelled: true, warnings: [TAKEN] },
    });
    tick();
    expect(journal(client).at(-1)).toBe("Остановлено");
  });

  it("puts the failure before the warnings", () => {
    const client = createRunClient(probe);
    startRun(client).server({
      m: "done",
      id: 1,
      d: { ok: false, failure: FAILURE, warnings: [SKIPPED] },
    });
    tick();
    expect(client.troubles().map(({ kind }) => kind)).toEqual([
      "error",
      "warn",
    ]);
    expect(journal(client).at(-1)).toBe(NOT_FOUND);
  });

  it("finds the same in the snapshot of a run that failed while we were away", () => {
    const client = createRunClient(probe);
    startRun(client).drop();
    tick();
    vi.advanceTimersByTime(1000);
    last().open();
    tick();
    last().server({
      m: "status",
      id: 2,
      d: {
        run_id: RUN_ID,
        status: "failed",
        result: { ok: false, failure: FAILURE, warnings: [SKIPPED] },
      },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.troubles()).toMatchObject([
      { kind: "error", failure: FAILURE },
      { kind: "warn", failure: SKIPPED },
    ]);
  });

  it("does not wait for the end of a run that was refused", () => {
    const client = createRunClient(probe);
    const socket = dial(client);
    // not fatal: the socket stays, but no `done` ever follows a refused start
    socket.server({
      m: "error",
      id: 1,
      d: { message: "path not found", fatal: false, failure: FAILURE },
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(NOT_FOUND);
    expect(client.troubles()).toHaveLength(1);

    vi.advanceTimersByTime(60_000);
    expect(FakeSocket.all).toHaveLength(1);
  });

  it("keeps an error inside a run as a line until the run ends", () => {
    const client = createRunClient(probe);
    const socket = startRun(client);
    socket.server({ m: "error", id: 1, d: { message: "one image failed" } });
    tick();
    expect(client.phase()).toBe("running");
    expect(journal(client).at(-1)).toBe("Ошибка раннера: one image failed");
    expect(client.troubles()).toEqual([]);

    // but not when the runner hangs up right after it
    socket.server({ m: "error", id: 1, d: { message: "bye", fatal: true } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.troubles()).toHaveLength(1);
  });

  it("leaves somebody else's run alone", () => {
    const client = createRunClient(probe);
    const socket = dial(client);
    setLinkReport({
      state: "online",
      url: "ws://runner/run",
      busy: false,
      at: 0,
    });
    const failure = { code: "busy" };
    socket.server({ m: "error", id: 1, d: { failure, run_id: "theirs" } });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.runId()).toBeUndefined();
    expect(socket.methods()).toEqual(["start"]);
    expect(journal(client).at(-1)).toBe(t("failure.code.busy.title"));
    // the report must not call it ours either
    expect(client.record()?.runId).toBeUndefined();
    expect(linkReport()).toMatchObject({ busy: true, runId: "theirs" });
  });

  it.each([
    ["with a code", { message: "?", failure: { code: "unknown_run" } }],
    ["of an older runner", { message: "unknown run_id" }],
  ])("a run the runner forgot is not a failed one: %s", (_name, refusal) => {
    const client = createRunClient(probe);
    client.recover("ws://runner/run", "deadbeef");
    tick();
    last().open();
    tick();
    last().server({ m: "error", id: 1, d: refusal });
    tick();
    expect(client.phase()).toBe("idle");
    expect(client.messages().at(-1)?.kind).toBe("warn");
    expect(hints(client)).toEqual([t("failure.code.unknown_run.hint")]);
  });

  it("asking about the run again keeps the config it was sent with", () => {
    const client = createRunClient(probe);
    startRun(client);
    client.stop();
    client.giveUp();
    tick();
    expect(journal(client).at(-1)).toBe(t("run.noStopAck"));
    expect(hints(client)).toEqual([t("run.noStopAckHint")]);

    const resume = (runId: string, asked: Record<string, unknown>) => {
      client.recover("ws://runner/run");
      tick();
      expect(client.troubles()).toEqual([]);
      last().open();
      tick();
      expect(last().sent[0]?.d).toEqual(asked);
      last().server({
        m: "status",
        id: 1,
        d: { run_id: runId, status: "done", result: { ok: true } },
      });
      tick();
    };
    resume(RUN_ID, { run_id: RUN_ID });
    expect(client.record()?.config).toBe(PIPELINE);
    // that run is over, so the next question is about any run — and the one the
    // runner is on by now is not what we sent
    resume("other", {});
    expect(client.record()).toEqual({ url: "ws://runner/run", runId: "other" });
  });

  it("clears the last run's troubles with its journal", () => {
    const client = createRunClient(probe);
    dial(client).server({ m: "error", id: 1, d: { failure: FAILURE } });
    tick();
    expect(client.troubles()).toHaveLength(1);
    client.clearMessages();
    expect(client.troubles()).toEqual([]);

    dial(client).server({ m: "error", id: 1, d: { failure: FAILURE } });
    tick();
    client.start("ws://runner/run", PIPELINE);
    tick();
    expect(client.troubles()).toEqual([]);
    client.stop();
  });

  it.each([
    [
      "a malformed address",
      new DOMException("invalid URL", "SyntaxError"),
      "Некорректный адрес раннера: nonsense",
      "badAddress",
    ],
    [
      "an address the page may not dial",
      new DOMException("insecure", "SecurityError"),
      "Браузер блокирует адрес",
      "blocked",
    ],
  ] as const)("says what is wrong with %s", (_name, thrown, line, state) => {
    vi.stubGlobal(
      "WebSocket",
      class {
        constructor() {
          throw thrown;
        }
      },
    );
    const client = createRunClient(probe);
    client.start("nonsense", PIPELINE);
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client)).toEqual([line]);
    expect(hints(client)).toEqual([t(`link.hint.${state}`)]);
  });

  it("says that something else answers at the address", () => {
    const client = createRunClient(probe);
    dial(client).onmessage?.({
      data: new TextEncoder().encode("hello").buffer as ArrayBuffer,
    });
    tick();
    expect(client.phase()).toBe("idle");
    expect(journal(client).at(-1)).toBe(t("run.badFrame"));
    expect(hints(client)).toEqual([t("run.badFrameHint")]);
  });
});
