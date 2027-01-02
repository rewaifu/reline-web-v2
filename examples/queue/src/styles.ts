export const STYLES = `
.rq { display: flex; flex-direction: column; gap: var(--space-3); min-width: 0; }
.rq-actions { display: flex; flex-wrap: wrap; align-items: center; gap: var(--space-2); }
.rq-opened { display: inline-flex; align-items: center; gap: var(--space-2); min-width: 0; height: 32px; box-sizing: border-box; padding-left: var(--space-2); font-size: var(--font-size-sm); background: color-mix(in srgb, var(--color-primary) 22%, transparent); border: 1px solid var(--color-primary); border-radius: var(--radius-sm); }
.rq-opened > svg { flex: none; }
.rq-opened > span { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rq-opened .rq-close { width: 30px; height: 100%; background: none; border: 0; }
@media (pointer: coarse) { .rq-opened { height: var(--touch-min); } .rq-opened .rq-close { width: var(--touch-min); } }
.rq-list { display: flex; flex-direction: column; gap: var(--space-2); margin: 0; padding: 0; list-style: none; }
.rq-step { position: relative; display: flex; flex-wrap: wrap; align-items: center; background: var(--color-surface-strong); border: 1px solid var(--color-border); border-radius: var(--radius-md); cursor: pointer; -webkit-user-select: none; user-select: none; transition: margin var(--transition-fast), transform var(--transition-fast), opacity var(--transition-fast); }
.rq-step:hover { border-color: var(--color-primary); }
.rq-step[data-status="ok"] { border-color: color-mix(in srgb, var(--color-success) 55%, var(--color-border)); }
.rq-step[data-status="failed"] { border-color: var(--color-danger); }
.rq-step[data-status="running"] { border-color: var(--color-primary); }
.rq-step[aria-current] { border-color: var(--color-primary); background: color-mix(in srgb, var(--color-primary) 22%, var(--color-surface-strong)); }
.rq-step[data-off] > .rq-text { opacity: .55; }
.rq-step[data-dragging] { opacity: .35; transform: scale(.97); }
/* the slot the step will drop into, as between the node cards */
.rq-step[data-drop]::before { content: ""; position: absolute; left: var(--space-2); right: var(--space-2); height: 12px; box-sizing: border-box; background: color-mix(in srgb, var(--color-primary) 15%, transparent); border: 1px dashed var(--color-primary); border-radius: var(--radius-sm); }
.rq-step[data-drop="before"] { margin-top: calc(12px + var(--space-2)); }
.rq-step[data-drop="before"]::before { bottom: calc(100% + var(--space-2) + 1px); }
.rq-step[data-drop="after"] { margin-bottom: calc(12px + var(--space-2)); }
.rq-step[data-drop="after"]::before { top: calc(100% + var(--space-2) + 1px); }
.rq-grip { display: inline-flex; flex: none; align-self: stretch; align-items: center; justify-content: center; width: 36px; color: var(--color-text-muted); cursor: grab; touch-action: none; }
.rq-grip:hover { color: var(--color-text); }
.rq-grip:active { cursor: grabbing; }
@media (pointer: coarse) { .rq-grip { width: 44px; } }
.rq-text { display: flex; flex: 1; flex-wrap: wrap; align-items: center; gap: 0 var(--space-3); min-width: 0; padding: var(--space-1) var(--space-3) var(--space-1) var(--space-2); }
.rq-name { position: relative; display: flex; flex: 1 1 auto; align-items: center; min-width: 0; max-width: 100%; min-height: 32px; }
.rq-name > span { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rq-name > span[aria-hidden] { visibility: hidden; }
.rq-name > input { position: absolute; inset: 0; height: 100%; }
@media (pointer: coarse) { .rq-name { min-height: var(--touch-min); } }
.rq-meta { margin: 0; color: var(--color-text-muted); font-size: var(--font-size-sm); }
.rq-note, .rq-name input { -webkit-user-select: text; user-select: text; }
.rq-bad { color: var(--color-danger); }
/* a line of its own, so the name and the controls stay level with each other */
.rq-note { flex: 1 0 100%; box-sizing: border-box; margin: 0; padding: var(--space-1) var(--space-3); border-top: 1px solid var(--color-border); color: var(--color-danger); font-size: var(--font-size-sm); overflow-wrap: anywhere; }
.rq-err, .rq-muted, .rq-line { margin: 0; font-size: var(--font-size-sm); overflow-wrap: anywhere; }
.rq-err { color: var(--color-danger); }
.rq-muted { color: var(--color-text-muted); }
.rq-run { display: flex; flex-direction: column; gap: var(--space-2); min-width: 0; }
/* between the editor's own buttons and the state of the link */
.rq-apart { padding: var(--space-2) 0; border: solid var(--color-border); border-width: 1px 0 0 0; }
.rq-actions > button { font-size: inherit; font-weight: 600; }
.rq-run .rq-actions > button { border-color: var(--color-primary); }
.rq-code > svg { width: 16px; height: 16px; }
/* the strip at the end of a row, as the × of a preset */
.rq-side.rq-side { align-self: stretch; width: 28px; height: auto; color: var(--color-text-muted); background: none; border: 0; border-left: 1px solid var(--color-border); border-radius: 0; }
.rq-side.rq-side:hover:not(:disabled) { color: var(--color-text); border-color: var(--color-border); background: color-mix(in srgb, var(--color-primary) 18%, transparent); }
@media (pointer: coarse) { .rq-side.rq-side { width: var(--touch-min); } }
.rq-play.rq-side { width: 32px; }
.rq-play > svg { width: 14px; height: 14px; }
@media (pointer: coarse) { .rq-play.rq-side { width: var(--touch-min); } }
.rq-remove.rq-side { border-radius: 0 calc(var(--radius-md) - 1px) calc(var(--radius-md) - 1px) 0; }
.rq-step:has(> .rq-note) > .rq-remove.rq-side { border-bottom-right-radius: 0; }
.rq-remove > svg { width: 13px; height: 13px; }
.rq-preset.rq-side { width: 44px; margin-right: calc(-1 * var(--space-1)); }
.rq-preset > svg { width: 20px; height: 20px; }
.rq-toast { position: fixed; z-index: var(--z-popover); width: max-content; max-width: min(320px, calc(100vw - 2 * var(--space-2))); box-sizing: border-box; padding: var(--space-2) var(--space-3); color: var(--color-text); font-size: var(--font-size-sm); overflow-wrap: anywhere; background: var(--color-surface-raised); border: 1px solid var(--color-success); border-radius: var(--radius-sm); box-shadow: var(--shadow-popover); pointer-events: none; }
.rq-toast[data-bad] { border-color: var(--color-danger); }
.rq-toast:empty { visibility: hidden; }
`;
