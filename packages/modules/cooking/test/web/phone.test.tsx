// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import type { Book } from "@writer/core";
import { afterEach, expect, it, vi } from "vitest";
import type { PhoneTimer, TimersHanded } from "@writer/web/reminders/phone-timers.ts";
import { answered, phoneRings, phoneTimers, usePhone, usePhoneTimers } from "../../src/web/phone.ts";
import { changeTimers, startTimer, timersOf } from "../../src/web/timers.ts";

/** A book's timers kept in step with the phone's alarms (#497). */

const app = vi.hoisted(() => ({ handed: [] as PhoneTimer[][], left: [] as unknown[], reply: { exact: true, notifications: true, answers: [] } as TimersHanded }));
vi.mock("@writer/web/platform.ts", () => ({ onAndroid: true }));
vi.mock("@writer/web/reminders/phone-timers.ts", () => ({
  handTimers: async (_: string, timers: PhoneTimer[]) => (app.handed.push(timers), app.reply),
  leaveTimers: (book: string) => void app.left.push(book),
  allowTimers: async () => {},
}));

const book = { allPieces: [{ id: "rcp_1", title: "Leek soup" }], config: { title: "Suppers" } } as unknown as Book;
const step = { recipe: "rcp_1", step: 2, text: "Simmer for 10 minutes.", seconds: 600 };
function Page() {
  usePhoneTimers("lib_1", book);
  return null;
}

afterEach(() => {
  cleanup();
  changeTimers("lib_1", () => []);
  Object.assign(app, { handed: [], left: [], reply: { exact: true, notifications: true, answers: [] } });
  usePhone.setState({ behind: false });
});

it("are said by the phone as the strip says them, with their recipe and the page a tap opens", () => {
  expect(phoneTimers("lib_1", book, [{ ...step, id: "t1", ends: 5 }])).toEqual([{ id: "t1", ends: 5, title: "Step 2: Simmer for 10 minutes.", text: "Leek soup · Suppers", path: "/novels/lib_1/cook/rcp_1" }]);
});

it("are handed over as they change, and the page's leaving said", async () => {
  const page = render(<Page />);
  await act(async () => startTimer("lib_1", step));
  expect(app.handed.map((h) => h.length)).toEqual([0, 1]);
  expect(phoneRings(usePhone.getState())).toBe(true);
  await act(async () => changeTimers("lib_1", () => []));
  expect(app.handed.at(-1)).toEqual([]);
  page.unmount();
  expect(app.left).toEqual(["lib_1"]);
});

it("take a notification's answer, and hand it back so the phone can forget it", async () => {
  startTimer("lib_1", step);
  startTimer("lib_1", { ...step, step: 3 });
  const [first, second] = timersOf("lib_1");
  app.reply = { ...app.reply, answers: [{ id: first!.id }, { id: second!.id, ends: second!.ends + 60_000 }] };
  render(<Page />);
  // The answers still come back with the second handing over: they're taken once, not without end.
  await vi.waitFor(() => expect(app.handed.length).toBeGreaterThan(1));
  await act(async () => new Promise((done) => setTimeout(done, 20)));
  expect(app.handed.length).toBe(2);
  expect(timersOf("lib_1")).toEqual([{ ...second, ends: second!.ends + 60_000 }]);
  expect(app.handed.at(-1)!.map((t) => [t.id, t.ends])).toEqual([[second!.id, second!.ends + 60_000]]);
});

it("don't lose a later end to an earlier answer", () => {
  const timer = { ...step, id: "t1", ends: 500 };
  expect(answered([timer], [{ id: "t1", ends: 400 }, { id: "gone" }])).toEqual([timer]);
});

it("know when the app is behind, and ask again what's allowed when it's back", async () => {
  render(<Page />);
  await act(async () => void window.dispatchEvent(new Event("writer-background")));
  expect(usePhone.getState().behind).toBe(true);
  app.reply = { ...app.reply, exact: false };
  const before = app.handed.length;
  await act(async () => void window.dispatchEvent(new Event("writer-foreground")));
  expect(usePhone.getState().behind).toBe(false);
  expect(app.handed.length).toBe(before + 1);
  expect(phoneRings(usePhone.getState())).toBe(false);
});
