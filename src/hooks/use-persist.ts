import { effect, onCleanup } from "reze-js";
import { storage } from "~/lib/storage";

/** An `undefined` value is not written. */
export const persist = (key: () => string, value: () => unknown): void => {
  let unsaved: { key: string; text: string | undefined } | undefined;
  let timer: number | undefined;

  const save = () => {
    // a full or blocked storage keeps the app usable: the write is lost
    if (unsaved?.text !== undefined) storage.set(unsaved.key, unsaved.text);
    unsaved = undefined;
  };

  effect(() => {
    const next = { key: key(), text: JSON.stringify(value()) };
    if (unsaved?.key !== next.key) save();
    unsaved = next;
    clearTimeout(timer);
    timer = window.setTimeout(save, 300);
  });

  window.addEventListener("pagehide", save);
  document.addEventListener("visibilitychange", save);
  onCleanup(() => {
    clearTimeout(timer);
    window.removeEventListener("pagehide", save);
    document.removeEventListener("visibilitychange", save);
  });
};
