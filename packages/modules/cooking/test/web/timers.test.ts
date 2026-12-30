// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";

/** A book's timers in the page's storage (#496): found by a page opened afresh, and shared by two windows. */

const load = async () => {
  vi.resetModules();
  return import("../../src/web/timers.ts");
};
const leeks = { recipe: "rcp_1", step: 1, text: "Cook the leeks for 10 minutes.", seconds: 600 };

afterEach(() => {
  vi.useRealTimers();
  localStorage.clear();
});

describe("timers kept", () => {
  it("outlast the page as the instant they end, a book's apart from another's", async () => {
    vi.useFakeTimers({ now: 1_000_000 });
    (await load()).startTimer("lib_1", leeks);
    const afresh = await load();
    expect(afresh.timersOf("lib_1")).toEqual([{ ...leeks, id: expect.any(String), ends: 1_600_000 }]);
    expect(afresh.timersOf("lib_2")).toEqual([]);
    afresh.changeTimers("lib_1", () => []);
    expect(localStorage.length).toBe(0);
  });

  it("stopped in one window, stop in another", async () => {
    const { startTimer, timersOf } = await load();
    startTimer("lib_1", leeks);
    window.dispatchEvent(new StorageEvent("storage", { key: "writer:cooking-timers:lib_1", newValue: null }));
    expect(timersOf("lib_1")).toEqual([]);
  });
});
