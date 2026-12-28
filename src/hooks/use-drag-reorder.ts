import { signal } from "reze-js";
import { settleRowAnimations } from "~/hooks/use-flip-reorder";

export interface DragHandlers {
  onPointerDown: (e: PointerEvent) => void;
  onPointerMove: (e: PointerEvent) => void;
  onPointerUp: (e: PointerEvent) => void;
  onPointerCancel: (e: PointerEvent) => void;
  onKeyDown: (e: KeyboardEvent) => void;
}

export interface DragReorder {
  dragIndex: () => number | null;
  /** insertion position (0..n) — placeholder is rendered before item at this index */
  dropIndex: () => number | null;
  handlers: (index: number) => DragHandlers;
}

/**
 * Movement a press may travel before it becomes a drag. Without it every tap
 * on a row would start a reorder and the row would never select.
 */
const DRAG_THRESHOLD_PX = 6;

/** Held this close to an edge of the view, a drag scrolls it. */
const EDGE_PX = 48;
const EDGE_PX_PER_MS = 0.5;

/**
 * Pointer-driven reorder. HTML5 drag-and-drop never fires on touch screens, so
 * the gesture is built from pointer events with capture on the drag source: it
 * owns the whole gesture and works for mouse, finger and pen alike.
 *
 * A source may be a whole row, and a row contains controls. Capturing a press
 * that started on a control would swallow the click it was about to deliver —
 * a switch that never flips, a delete button that never deletes — so a press
 * inside one is left alone (see `ownsPress`). A source that covers its whole
 * row leaves `touch-action` alone: a finger scrolls the list, a mouse drags.
 *
 * `onMove` receives (from, to) where `to` is the final index after removal —
 * matches MOVE reducer splice semantics. Arrow keys on a focused handle move
 * the row too, so reordering does not require a pointing device at all.
 */
/** A control's own press: it, or an ancestor of it inside the drag source, is a
 * control or wraps one.
 *
 * Matching the target alone is not enough — the visible parts of a switch are
 * plain nodes (the input that carries `role="switch"` is the hidden one), so a
 * press lands on a `div` whose *sibling* is the control. Walking up to the drag
 * source and asking each step what it contains is what catches that shape. */
const ownsPress = (target: EventTarget | null, root: Element): boolean => {
  if (!(target instanceof Element)) return false;
  for (
    let el: Element | null = target;
    el !== null && el !== root;
    el = el.parentElement
  ) {
    if (
      el.matches(
        "input, button, a, select, textarea, label, [role='switch'], [role='button']",
      )
    )
      return true;
    if (
      el.querySelector(
        "input, button, a, select, textarea, [role='switch']",
      ) !== null
    )
      return true;
  }
  return false;
};

export const createDragReorder = (
  container: () => HTMLElement | undefined,
  onMove: (from: number, to: number) => void,
): DragReorder => {
  let dragIndex = signal<number | null>(null);
  let dropIndex = signal<number | null>(null);
  let pressed: {
    index: number;
    el: HTMLElement;
    id: number;
    x: number;
    y: number;
  } | null = null;
  let pointerY = 0;
  let frame = 0;

  const rows = (): HTMLElement[] => {
    const root = container();
    return root === undefined
      ? []
      : Array.from(root.querySelectorAll<HTMLElement>("[data-flip-key]"));
  };

  /** insertion index from a Y coordinate over the rows of the container */
  const insertionIndex = (clientY: number): number => {
    const items = rows();
    const { top, bottom } = container()!.getBoundingClientRect();
    const y = Math.min(bottom, Math.max(top, clientY));
    for (let i = 0; i < items.length; i++) {
      const rect = items[i]!.getBoundingClientRect();
      if (y < rect.top + rect.height / 2) return i;
    }
    return items.length;
  };

  const reset = () => {
    cancelAnimationFrame(frame);
    pressed = null;
    dragIndex = null;
    dropIndex = null;
  };

  // The dragged row's live position, not the render-time index: a gesture
  // whose pointerup never arrived (missed event under fast dragging) leaves
  // a stale dragIndex behind, and the next gesture must not inherit it.
  const currentFrom = (): number | null => {
    if (pressed === null) return null;
    const at = rows().indexOf(pressed.el);
    return at === -1 ? pressed.index : at;
  };

  // Dropping right before or right after the dragged row keeps the order, so
  // no placeholder is shown there — the gap must not promise a no-op move.
  const track = (clientY: number) => {
    pointerY = clientY;
    const from = currentFrom();
    if (from === null) return;
    const next = insertionIndex(clientY);
    dropIndex = next === from || next === from + 1 ? null : next;
  };

  const scrollAtEdge = (now: number, before = now) => {
    const view = container();
    if (view === undefined || !pressed?.el.hasPointerCapture(pressed.id)) {
      reset();
      return;
    }
    const { top, bottom } = view.getBoundingClientRect();
    const by = Math.min(now - before, 50) * EDGE_PX_PER_MS;
    // a row taken at the very edge scrolls only once it moves on towards it
    if (pointerY < Math.min(top + EDGE_PX, pressed.y)) view.scrollTop -= by;
    if (pointerY > Math.max(bottom - EDGE_PX, pressed.y)) view.scrollTop += by;
    track(pointerY);
    frame = requestAnimationFrame((next) => scrollAtEdge(next, now));
  };

  const commit = (clientY: number) => {
    const from = currentFrom();
    const drop = from === null ? null : insertionIndex(clientY);
    reset();
    if (from === null || drop === null) return;
    const to = drop > from ? drop - 1 : drop;
    if (to === from) return;
    onMove(from, to);
    queueMicrotask(() => rows()[to]?.scrollIntoView?.({ block: "nearest" }));
  };

  const step = (from: number, to: number) => {
    if (to < 0 || to >= rows().length) return;
    onMove(from, to);
  };

  const handlers = (index: number): DragHandlers => ({
    onPointerDown: (e) => {
      // primary button only: right/middle click stays native
      if (e.pointerType === "mouse" && e.button !== 0) return;
      // a new press owns the gesture: a previous one whose pointerup never
      // arrived (lost event under fast dragging) must not leak its dragIndex
      // into this one — otherwise the next drop moves the wrong row while
      // the old one keeps the dragging style
      reset();
      // a press on the switch or the delete button belongs to that control
      if (ownsPress(e.target, e.currentTarget as Element)) return;
      pressed = {
        index,
        el: e.currentTarget as HTMLElement,
        id: e.pointerId,
        x: e.clientX,
        y: e.clientY,
      };
      (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    },
    onPointerMove: (e) => {
      if (pressed === null || pressed.id !== e.pointerId) return;
      if (dragIndex === null) {
        const travelled = Math.hypot(
          e.clientX - pressed.x,
          e.clientY - pressed.y,
        );
        if (travelled < DRAG_THRESHOLD_PX) return;
        // a previous drop's FLIP may still be displacing rows: settle first,
        // or the insertion slot measured below lands a slot off
        settleRowAnimations(container());
        dragIndex = currentFrom() ?? pressed.index;
        frame = requestAnimationFrame(scrollAtEdge);
      }
      track(e.clientY);
    },
    onPointerUp: (e) => {
      if (pressed === null || pressed.id !== e.pointerId) return;
      // a press that never travelled is a tap: release without reordering so
      // the click below it still selects the row
      if (dragIndex === null) reset();
      else commit(e.clientY);
    },
    onPointerCancel: (e) => {
      if (pressed === null || pressed.id !== e.pointerId) return;
      reset();
    },
    onKeyDown: (e) => {
      if (dragIndex !== null || e.target !== e.currentTarget) return;
      if (e.key !== "ArrowUp" && e.key !== "ArrowDown") return;
      e.preventDefault();
      const source = e.currentTarget as HTMLElement;
      const at = rows().indexOf(source);
      const from = at === -1 ? index : at;
      step(from, e.key === "ArrowUp" ? from - 1 : from + 1);
      // an element moved in the document loses its focus
      queueMicrotask(() => source?.focus());
    },
  });

  return {
    dragIndex: () => dragIndex,
    dropIndex: () => dropIndex,
    handlers,
  };
};
