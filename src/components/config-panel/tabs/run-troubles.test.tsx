import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { AnalysisContext } from "~/context/contexts";
import { copyText } from "~/lib/clipboard";
import { analyze } from "~/lib/config";
import { failureHint, failureLine, readFailure } from "~/lib/failure";
import { setLocale, t } from "~/lib/i18n";
import type { RunRecord, RunTrouble } from "~/lib/run-client";
import { RunTroubles } from "./run-troubles";

vi.mock("~/lib/clipboard", () => ({ copyText: vi.fn(async () => true) }));

const run = vi.hoisted(() => ({
  troubles: [] as RunTrouble[],
  record: undefined as RunRecord | undefined,
}));
vi.mock("~/lib/run-client", () => ({
  runClient: {
    troubles: () => run.troubles,
    messages: () => [],
    record: () => run.record,
  },
}));

const troubleOf = (kind: RunTrouble["kind"], wire: object): RunTrouble => {
  const failure = readFailure(wire);
  if (failure === undefined) throw new Error("not a failure");
  return {
    kind,
    text: failureLine(failure),
    hint: failureHint(failure),
    failure,
  };
};

const SKIPPED = troubleOf("warn", {
  code: "images_skipped",
  params: { path: "/raws", count: 7, names: ["a.png", "b.png"] },
  at: { section: "nodes", index: 0, node: "folder_reader" },
});

const show = () => {
  const analysis = analyze([]);
  return mount(() => (
    <AnalysisContext value={() => analysis}>
      <RunTroubles />
    </AnalysisContext>
  )).el;
};

/** The lines of one trouble, without its mark. */
const lines = (el: Element | undefined) =>
  [...(el?.querySelectorAll("p") ?? [])].map((p) => p.textContent);

beforeEach(() => {
  setLocale("en");
  run.troubles = [];
  run.record = undefined;
});
afterEach(cleanup);

describe("RunTroubles", () => {
  it("takes no place while there is nothing to explain", () => {
    expect(show().textContent).toBe("");
  });

  it("says what failed, where, why and what to do", () => {
    run.record = {
      url: "ws://127.0.0.1:8000/run",
      config: {
        nodes: [
          { type: "folder_reader", options: {} },
          { type: "upscale", options: {}, meta: { name: "First pass" } },
        ],
        preprocess: [],
      },
    };
    run.troubles = [
      troubleOf("error", {
        code: "node_failed",
        params: { reason: "ValueError: bad shape" },
        at: {
          section: "nodes",
          index: 1,
          node: "upscale",
          image: "ch01/003",
          done: 2,
          total: 40,
        },
      }),
      SKIPPED,
    ];
    const el = show();
    const alert = el.querySelector('[role="alert"]');
    expect(alert).not.toBeNull();
    const [failure, warning] = alert?.querySelectorAll("[data-kind]") ?? [];
    expect(lines(failure)).toEqual([
      "The node could not process an image",
      "First pass (node 2) · image ch01/003 · 2 of 40 done",
      "Cause: ValueError: bad shape",
      t("failure.code.node_failed.hint"),
    ]);
    expect(lines(warning)).toEqual([
      "Some images were skipped: /raws",
      "Folder Reader (node 1)",
      "Files: 7",
      "For example: a.png, b.png",
      t("failure.code.images_skipped.hint"),
    ]);
  });

  it("is not an alarm when the run went through", () => {
    run.troubles = [SKIPPED];
    const el = show();
    expect(el.querySelector('[role="alert"]')).toBeNull();
    expect(el.querySelector("section")?.getAttribute("role")).toBe("status");
  });

  it("shows a trouble the runner did not describe", () => {
    run.troubles = [
      { kind: "error", text: "run.noStopAck", hint: "run.noStopAckHint" },
    ];
    expect(lines(show().querySelector("[data-kind] [data-kind]")!)).toEqual([
      t("run.noStopAck"),
      t("run.noStopAckHint"),
    ]);
  });

  it("hands over a report about it", async () => {
    run.troubles = [troubleOf("error", { code: "disk_full" })];
    fire(show().querySelector("button") as Element, "click");
    await settle();
    expect(vi.mocked(copyText).mock.lastCall?.[0]).toContain(
      "## error: disk_full",
    );
  });
});
