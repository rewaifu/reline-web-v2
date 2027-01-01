import { cleanup, fire, mount, settle } from "@rezejs/testing-library";
import { signal } from "reze-js";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { copyText } from "~/lib/clipboard";
import { setLocale } from "~/lib/i18n";
import { CopyReport } from "./copy-report";

vi.mock("~/lib/clipboard", () => ({ copyText: vi.fn() }));

const button = (el: HTMLElement) => el.querySelector("button") as HTMLElement;
const details = (el: HTMLElement) =>
  el.querySelector("details") as HTMLDetailsElement;
const note = (el: HTMLElement) =>
  el.querySelector('[role="status"]')?.textContent;

beforeEach(() => setLocale("en"));
afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe("CopyReport", () => {
  it("copies the report as it is at that moment and says so for a while", async () => {
    vi.useFakeTimers();
    vi.mocked(copyText).mockResolvedValue(true);
    let version = 0;
    const view = mount(() => (
      <CopyReport report={() => `report ${(version += 1)}`} />
    ));
    // nothing is built until somebody wants it
    expect(version).toBe(0);
    fire(button(view.el), "click");
    await vi.advanceTimersByTimeAsync(0);
    expect(copyText).toHaveBeenLastCalledWith("report 1");
    expect(button(view.el).textContent).toBe("Report copied");
    expect(details(view.el).open).toBe(false);

    await vi.advanceTimersByTimeAsync(2000);
    expect(button(view.el).textContent).toBe("Copy the report");
  });

  it("lays the report open and selected when the browser refuses", async () => {
    vi.mocked(copyText).mockResolvedValue(false);
    const view = mount(() => <CopyReport report={() => "line 1\nline 2"} />);
    document.body.append(view.el);
    fire(button(view.el), "click");
    await settle();
    expect(button(view.el).textContent).toBe("Copy the report");
    expect(note(view.el)).toContain("The browser refused to copy");
    expect(details(view.el).open).toBe(true);
    expect(String(getSelection())).toBe("line 1\nline 2");
  });

  it("shows what is in it before it is sent", async () => {
    const view = mount(() => <CopyReport report={() => "the report"} />);
    expect(view.el.querySelector("pre")?.textContent).toBe("");
    details(view.el).open = true;
    details(view.el).dispatchEvent(new Event("toggle"));
    await settle();
    expect(view.el.querySelector("pre")?.textContent).toBe("the report");
  });

  it("keeps up with a run that goes on while it is read", async () => {
    let report = signal("one warning");
    const view = mount(() => <CopyReport report={() => report} />);
    details(view.el).open = true;
    details(view.el).dispatchEvent(new Event("toggle"));
    await settle();
    report = "one warning, one failure";
    await settle();
    expect(view.el.querySelector("pre")?.textContent).toBe(report);
  });
});
