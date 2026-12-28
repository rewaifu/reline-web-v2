import {
  catchError,
  effect,
  effectScope,
  signal,
  untrack,
  type JSX,
} from "reze-js";
import type { Component } from "~/types/component";

export interface ErroredProps {
  /** Shown in place of `children` once anything built inside throws. */
  fallback: (error: () => unknown) => JSX.Element;
  children?: JSX.Element;
}

interface Failure {
  error: unknown;
}

/**
 * Shows `children`. An error thrown while they render, or by a binding or
 * effect created inside them later, disposes the body and swaps in `fallback`.
 * The error reaches `fallback` through an accessor.
 */
export const Errored: Component<ErroredProps> = (props) => {
  // A failure of a body that was already on the page. One that happens while
  // the body is being built must not be written here: the closure below is run
  // by the effect that shows it, and a signal written from inside the effect
  // that reads it leaves that effect stale — the first update in the fallback,
  // say a click on its button, would build the fallback anew and lose the click.
  let late = signal<Failure | undefined>(undefined);

  // A child that is a binding (`Show`, `dynamic`, a ternary) builds its nodes
  // when the parent inserts it, after `catchError` below has returned — outside
  // its reach — and `catchError` itself runs untracked, so it cannot simply
  // wrap the evaluation. Each such function is evaluated here instead, by an
  // effect that belongs to the `catchError` scope; the parent inserts what the
  // effect produced.
  const guard = (value: unknown): unknown => {
    if (typeof value === "function") {
      let out = signal<unknown>(undefined);
      effect(() => {
        out = guard((value as () => unknown)());
      });
      return () => out;
    }
    return Array.isArray(value) ? value.map(guard) : value;
  };

  const fallback = ({ error }: Failure): JSX.Element =>
    untrack(() => props.fallback(() => error));

  const view = () => {
    if (late !== undefined) return fallback(late);
    const build: { done: boolean; failure?: Failure } = { done: false };
    let body: JSX.Element;
    const dispose = effectScope(() => {
      body = catchError(
        () => guard(props.children),
        // the first failure is the one that counts: the rest follow from it
        (error) => {
          if (!build.done) build.failure ??= { error };
          // thrown inside a running flush, where a write would wake nobody
          else
            queueMicrotask(() => {
              if (late === undefined) late = { error };
            });
        },
      ) as JSX.Element;
    });
    build.done = true;
    if (build.failure === undefined) return body;
    // what was built before the throw would go on running unseen
    dispose();
    return fallback(build.failure);
  };

  // An element, not `view` itself: read by the binding that builds the boundary,
  // a late failure would build a new boundary, which fails again, without end.
  return <div style={{ display: "contents" }}>{view()}</div>;
};
