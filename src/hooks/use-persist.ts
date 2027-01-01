import { effect, onCleanup } from "reze-js";
import { storage } from "~/lib/storage";

export const persist = (key: string, value: () => unknown): void => {
  let unsaved: string | undefined;
  let timer: number | undefined;

  const save = () => {
    if (unsaved === undefined) return;
    // a full or blocked storage keeps the app usable: the write is lost
    storage.set(key, unsaved);
    unsaved = undefined;
  };

  effect(() => {
    unsaved = JSON.stringify(value());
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
