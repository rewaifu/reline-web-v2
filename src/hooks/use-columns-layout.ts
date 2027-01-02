import { signal } from "reze-js";
import { persist } from "~/hooks/use-persist";
import { storage } from "~/lib/storage";
import {
  LAYOUT_STORAGE_KEY,
  MIN_MIDDLE_WIDTH,
  MIN_RIGHT_WIDTH,
  MIN_SIDE_WIDTH,
  SPLITTER_WIDTH,
} from "~/constants";

export type ColumnKey = "left" | "middle" | "right";
/** Side columns have a fixed width; the middle one takes the remaining space. */
export type ResizableSide = "left" | "right";

export interface LayoutState {
  left: number;
  right: number;
  hidden: Record<ColumnKey, boolean>;
}

const DEFAULT_LAYOUT: LayoutState = {
  left: 260,
  right: 380,
  // the outline of the stack is a second view of it: closed until asked for,
  // the stack itself carries every control a large config needs
  hidden: { left: true, middle: false, right: false },
};

export const COLUMN_KEYS: readonly ColumnKey[] = [
  "left",
  "middle",
  "right",
] as const;

const MAX_SIDE_WIDTH = 720;
const KEY_STEP = 24;

const clamp = (value: number, min: number, max: number) =>
  Math.min(Math.max(value, min), max);

const readNumber = (value: unknown, fallback: number, min: number) =>
  typeof value === "number" && Number.isFinite(value)
    ? clamp(Math.round(value), min, MAX_SIDE_WIDTH)
    : fallback;

const loadLayout = (): LayoutState => {
  const stored = storage.getJson(LAYOUT_STORAGE_KEY);
  if (typeof stored === "object" && stored !== null) {
    const parsed = stored as Partial<LayoutState> & {
      hidden?: Partial<Record<ColumnKey, boolean>>;
    };
    // the stack is never hidden: it is where the toolbar and every control live
    const hidden = {
      ...DEFAULT_LAYOUT.hidden,
      ...parsed.hidden,
      middle: false,
    };
    return {
      left: readNumber(parsed.left, DEFAULT_LAYOUT.left, MIN_SIDE_WIDTH),
      right: readNumber(parsed.right, DEFAULT_LAYOUT.right, MIN_RIGHT_WIDTH),
      hidden,
    };
  }
  // corrupted or missing storage falls through to defaults
  return { ...DEFAULT_LAYOUT, hidden: { ...DEFAULT_LAYOUT.hidden } };
};

interface ActiveResize {
  side: ResizableSide;
  rect: DOMRect;
  max: number;
  layout: LayoutState;
}

/**
 * Widths + visibility of the three workspace columns.
 *
 * Widths are kept in a plain signal (not a store) because every change
 * replaces the whole object; persistence rides on the same value.
 * Resizing uses pointer capture so the gesture survives fast drags and
 * leaves the pointer over iframes/other nodes.
 */
export const createColumnsLayout = () => {
  let layout = signal<LayoutState>(loadLayout());
  let resizing = signal(false);

  // Layout changes stream in per pointermove frame during a column drag —
  // a synchronous localStorage write per frame would stutter the gesture.
  persist(
    () => LAYOUT_STORAGE_KEY,
    () => layout,
  );

  let active: ActiveResize | null = null;

  const minWidthOf = (side: ResizableSide) =>
    side === "right" ? MIN_RIGHT_WIDTH : MIN_SIDE_WIDTH;

  const setWidth = (side: ResizableSide, width: number) => {
    const next = clamp(Math.round(width), minWidthOf(side), MAX_SIDE_WIDTH);
    layout =
      side === "left" ? { ...layout, left: next } : { ...layout, right: next };
  };

  /** Show or hide a side panel. The stack stays: it holds the toolbar that
   * brings the others back. */
  const toggleHidden = (key: ResizableSide) => {
    layout = {
      ...layout,
      hidden: { ...layout.hidden, [key]: !layout.hidden[key] },
    };
  };

  const startResize = (side: ResizableSide, event: PointerEvent) => {
    const handle = event.currentTarget;
    if (!(handle instanceof HTMLElement)) return;
    const row = handle.parentElement;
    if (!row) return;

    const rect = row.getBoundingClientRect();
    // a small window shows the panels narrower than they are stored
    const shown = (column: Element | null) =>
      Math.round(column?.getBoundingClientRect().width ?? 0);
    // one-time snapshot: the drag bounds are computed once, on grab
    const staticLayout = {
      ...layout,
      left: shown(row.firstElementChild) || layout.left,
      right: shown(row.lastElementChild) || layout.right,
    };
    const visibleCount = COLUMN_KEYS.filter(
      (column) => !staticLayout.hidden[column],
    ).length;
    const otherWidth =
      side === "left"
        ? staticLayout.hidden.right
          ? 0
          : staticLayout.right
        : staticLayout.hidden.left
          ? 0
          : staticLayout.left;
    const reserved =
      otherWidth +
      (staticLayout.hidden.middle ? 0 : MIN_MIDDLE_WIDTH) +
      Math.max(visibleCount - 1, 0) * SPLITTER_WIDTH;

    active = {
      side,
      rect,
      max: Math.max(minWidthOf(side), rect.width - reserved),
      layout: staticLayout,
    };
    resizing = true;
    handle.setPointerCapture(event.pointerId);
  };

  const moveResize = (event: PointerEvent) => {
    if (!active) return;
    const { side, rect, max } = active;
    layout = active.layout;
    const raw =
      side === "left" ? event.clientX - rect.left : rect.right - event.clientX;
    setWidth(side, Math.min(raw, max));
  };

  const endResize = () => {
    if (!active) return;
    active = null;
    resizing = false;
  };

  const nudge = (side: ResizableSide, direction: -1 | 1) =>
    setWidth(
      side,
      layout[side] + (side === "left" ? direction : -direction) * KEY_STEP,
    );

  const resetWidth = (side: ResizableSide) =>
    setWidth(side, DEFAULT_LAYOUT[side]);

  const visibleColumns = () => COLUMN_KEYS.filter((key) => !layout.hidden[key]);

  return {
    layout: () => layout,
    resizing: () => resizing,
    visibleColumns,
    toggleHidden,
    startResize,
    moveResize,
    endResize,
    nudge,
    resetWidth,
  };
};
