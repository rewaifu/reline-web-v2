import * as v from "valibot";
import { runKey, stopKey } from "~/lib/run-client";
import { storage } from "~/lib/storage";

/** What this browser keeps of the stack of one address. */
const StackRecordSchema = v.object({
  /** Not there after a reset: the default ones are opened. */
  nodes: v.optional(v.unknown()),
  changedAt: v.fallback(v.number(), -1),
  /** The last change that a runner's disk has. */
  savedAt: v.fallback(v.number(), -1),
  usedAt: v.fallback(v.number(), 0),
});
export type StackRecord = v.InferOutput<typeof StackRecordSchema>;

const PREFIX = "reline-web:stack:";
const KEPT_FOR_MS = 30 * 24 * 60 * 60 * 1000;

export const stackKey = (address: string): string => PREFIX + address;

const read = (key: string): StackRecord | undefined => {
  const parsed = v.safeParse(StackRecordSchema, storage.getJson(key));
  return parsed.success ? parsed.output : undefined;
};

export const readStack = (address: string): StackRecord | undefined =>
  read(stackKey(address));

/** A new address begins with the stack that was changed last. */
export const openStack = (address: string): StackRecord => {
  const own = readStack(address);
  // what earlier versions kept: one stack for all the addresses
  let last = v.parse(StackRecordSchema, {
    nodes: storage.getJson("reline-web:config"),
    changedAt: storage.getJson("reline-web:changedAt"),
    savedAt: storage.getJson("reline-web:savedAt"),
  });
  for (const key of storage.keys(PREFIX)) {
    const stack = read(key);
    if (stack && stack.changedAt > last.changedAt) last = stack;
    if ((stack?.usedAt ?? 0) >= Date.now() - KEPT_FOR_MS) continue;
    const unused = key.slice(PREFIX.length);
    for (const kept of [stackKey, runKey, stopKey])
      storage.remove(kept(unused));
  }
  return own ?? last;
};
