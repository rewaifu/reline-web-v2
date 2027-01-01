import { expect, it } from "vitest";
import type { LinkProbe, LinkReport, LinkState } from "~/lib/link-probe";
import { checkLink, linkReport, refreshLink } from "~/lib/link-status";

const URL = "ws://runner/run";
const answer =
  (state: LinkState, busy?: boolean): LinkProbe =>
  async (url) => ({ state, url, busy, at: 0 });

it.each<[string, LinkProbe, LinkProbe, Partial<LinkReport>]>([
  [
    "a new answer counts",
    answer("online", false),
    answer("online", true),
    { state: "online", busy: true },
  ],
  [
    "a failure leaves a good answer, but not what the runner was doing",
    answer("online", false),
    answer("noNetwork"),
    { state: "online", busy: undefined },
  ],
  [
    "a failure takes the place of another",
    answer("noNetwork"),
    answer("offline"),
    { state: "offline" },
  ],
])("asked in passing: %s", async (_name, before, now, expected) => {
  await checkLink(URL, before);
  await refreshLink(URL, now);
  expect(linkReport()).toMatchObject(expected);
});

it("asked in passing: what is known of another address does not stay", async () => {
  await checkLink("ws://old/run", answer("online"));
  await refreshLink(URL, answer("noNetwork"));
  expect(linkReport()?.state).toBe("noNetwork");
});

it("asked in passing: a newer question is not pushed out", async () => {
  await Promise.all([
    refreshLink("ws://old/run", answer("online")),
    checkLink(URL, answer("online")),
  ]);
  expect(linkReport()?.url).toBe(URL);
});
