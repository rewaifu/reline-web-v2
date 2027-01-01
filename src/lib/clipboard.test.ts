import { afterEach, describe, expect, it, vi } from "vitest";
import { copyText } from "~/lib/clipboard";

/** What the fallback had selected when the browser was told to copy. */
const useCommand = (answer: boolean | Error) => {
  const copied: string[] = [];
  Object.defineProperty(document, "execCommand", {
    configurable: true,
    value: () => {
      if (answer instanceof Error) throw answer;
      const field = document.activeElement;
      if (field instanceof HTMLTextAreaElement) copied.push(field.value);
      return answer;
    },
  });
  return copied;
};

const useClipboard = (
  writeText: ((text: string) => Promise<void>) | undefined,
) =>
  vi.stubGlobal("navigator", {
    clipboard: writeText === undefined ? undefined : { writeText },
  });

afterEach(() => {
  vi.unstubAllGlobals();
  Reflect.deleteProperty(document, "execCommand");
  document.body.replaceChildren();
});

describe("copyText", () => {
  it("uses the clipboard the page has", async () => {
    const writeText = vi.fn(async () => {});
    useClipboard(writeText);
    const copied = useCommand(true);
    expect(await copyText("report")).toBe(true);
    expect(writeText).toHaveBeenCalledWith("report");
    expect(copied).toEqual([]);
  });

  it("copies through a selection when the page is not secure or is refused", async () => {
    for (const writeText of [
      undefined,
      () => Promise.reject(new DOMException("no", "NotAllowedError")),
    ]) {
      useClipboard(writeText);
      const copied = useCommand(true);
      expect(await copyText("line 1\nline 2")).toBe(true);
      expect(copied).toEqual(["line 1\nline 2"]);
    }
  });

  it("gives the focus back and leaves nothing behind", async () => {
    useClipboard(undefined);
    useCommand(true);
    const button = document.createElement("button");
    document.body.append(button);
    button.focus();
    await copyText("report");
    expect(document.activeElement).toBe(button);
    expect(document.querySelector("textarea")).toBeNull();
  });

  it("says so when neither way works", async () => {
    useClipboard(undefined);
    useCommand(false);
    expect(await copyText("report")).toBe(false);
    useCommand(new Error("not supported"));
    expect(await copyText("report")).toBe(false);
    expect(document.querySelector("textarea")).toBeNull();
  });
});
