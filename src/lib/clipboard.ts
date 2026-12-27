/** The command that predates `navigator.clipboard`: it copies what is selected,
 * so the text goes through a field nobody sees. */
const copySelected = (text: string): boolean => {
  const focused = document.activeElement;
  const field = document.createElement("textarea");
  field.value = text;
  field.readOnly = true;
  // in the viewport, or focusing it would scroll the page away
  field.style.cssText = "position:fixed;top:0;left:0;opacity:0";
  document.body.append(field);
  try {
    // the command copies the selection of the focused field; selecting alone
    // does not move the focus
    field.focus({ preventScroll: true });
    field.select();
    return document.execCommand("copy");
  } catch {
    return false;
  } finally {
    field.remove();
    if (focused instanceof HTMLElement) focused.focus({ preventScroll: true });
  }
};

/** Puts text on the clipboard. `false` when the browser refused: the caller has
 * to say so and leave the text where it can be selected by hand.
 *
 * `navigator.clipboard` exists on secure pages only, and an editor opened over
 * plain http from the runner's machine is not one — hence the second way. */
export const copyText = async (text: string): Promise<boolean> => {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return copySelected(text);
  }
};
