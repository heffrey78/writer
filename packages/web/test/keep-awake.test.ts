// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { keepAwake } from "../src/keep-awake.ts";

/** The screen kept on with the browser's wake lock (#494), and nothing broken where there's none. */

let held = 0;
const settled = () => new Promise((done) => setTimeout(done));
const browser = (request: (() => Promise<unknown>) | undefined) => Object.defineProperty(navigator, "wakeLock", { configurable: true, value: request && { request } });
const lock = () => {
  held++;
  const l = { released: false, release: async () => void (l.released || (held--, (l.released = true))) };
  return l;
};
const visible = (state: string) => {
  Object.defineProperty(document, "visibilityState", { configurable: true, value: state });
  document.dispatchEvent(new Event("visibilitychange"));
};

afterEach(() => {
  held = 0;
  visible("visible");
});

describe("keeping the screen on", () => {
  it("holds it until it's let go, and again when the window is back", async () => {
    let last = lock();
    held = 0;
    browser(async () => (last = lock()));
    const release = keepAwake();
    await settled();
    expect(held).toBe(1);
    // Hidden, the browser lets it go itself.
    visible("hidden");
    await last.release();
    expect(held).toBe(0);
    visible("visible");
    await settled();
    expect(held).toBe(1);
    release();
    await settled();
    expect(held).toBe(0);
    visible("visible");
    await settled();
    expect(held).toBe(0);
  });

  it("lets go of a hold that came after it was left", async () => {
    browser(async () => lock());
    keepAwake()();
    await settled();
    expect(held).toBe(0);
  });

  it("does nothing where there's no wake lock, or it's refused", async () => {
    browser(undefined);
    keepAwake()();
    const refused = vi.fn(async () => Promise.reject(new Error("Low battery")));
    browser(refused);
    keepAwake()();
    await settled();
    expect(refused).toHaveBeenCalled();
  });
});
