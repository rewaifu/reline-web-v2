import { signal } from "reze-js";
import { storage } from "~/lib/storage";

const RUN_ENDPOINT_KEY = "reline-web:runEndpoint";
const DEFAULT_ENDPOINT = "ws://127.0.0.1:8000/run";

const asWebSocket = (address: string): string =>
  address.trim().replace(/^http/, "ws");

const apiEndpointFromUrl = (): string =>
  asWebSocket(new URLSearchParams(window.location.search).get("api") ?? "");

/** ?api= wins, then the last address used in any browser tab. */
const given = apiEndpointFromUrl() || storage.get(RUN_ENDPOINT_KEY);
let configured = Boolean(given);

/** The user pointed the page at a runner (a `?api=` link, or an address typed
 * in the run tab) — as opposed to the built-in default nobody chose. What the
 * page may do with the runner on its own (sync presets) is gated on this. */
export const endpointConfigured = (): boolean => configured;

/** The address the runner is reached at, as one live setting.

 * The run tab edits it, the shared connection (`ls`, plugin calls) dials it.
 * Every browser tab keeps its own in `?api=`, or a reload would bring the one
 * that another tab has used since.
 */
let current = signal(given || DEFAULT_ENDPOINT);
export const endpoint = (): string => current;
/** A runner in a notebook or on this computer. The page turns to any other one,
 * which a link may name, only when the user asks. */
export const endpointTrusted = (): boolean =>
  configured &&
  /^(wss:\/\/[a-f0-9]{16}\.kuma\.pics|wss?:\/\/(127\.0\.0\.1|localhost)(:\d+)?)\/run$/.test(
    current,
  );
export const setEndpoint = (value: string) => {
  current = asWebSocket(value);
  configured = true;
  storage.set(RUN_ENDPOINT_KEY, current);
  setApiParam();
};

const setApiParam = () => {
  if (current === apiEndpointFromUrl()) return;
  try {
    const url = new URL(window.location.href);
    url.searchParams.set("api", current);
    url.search = url.search.replaceAll("%3A", ":").replaceAll("%2F", "/");
    window.history.replaceState({}, "", url);
  } catch {
    // no history (or an opaque origin): the address lasts until a reload
  }
};
if (configured) setApiParam();
