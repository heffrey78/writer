import { beforeEach, expect, it, vi } from "vitest";
import { allowTimers, handTimers, leaveTimers } from "../src/reminders/phone-timers.ts";

/** Timers handed to the Android app's alarms (#497), and what's asked of Android so they ring. */

const app = vi.hoisted(() => ({ asked: [] as string[], states: [] as string[], slow: false }));
vi.mock("../src/platform.ts", () => ({ onAndroid: true }));
vi.mock("@tauri-apps/api/core", () => ({
  invoke: async (_: string, { op, args }: { op: string; args: { ask?: boolean; book?: string } }) => {
    if (app.slow && args.book === "first") await new Promise((done) => setTimeout(done, 20));
    app.asked.push(op + (args.ask ? " ask" : "") + (args.book ? ` ${args.book}` : ""));
    return op === "notifications" ? { state: app.states.shift() } : { exact: true, notifications: true, answers: [] };
  },
}));

beforeEach(() => Object.assign(app, { asked: [], states: [], slow: false }));

it("are handed over in the order they changed, a slow one first", async () => {
  app.slow = true;
  void handTimers("first", []);
  leaveTimers("first");
  await handTimers("second", []);
  expect(app.asked).toEqual(["setTimers first", "timersLeft first", "setTimers second"]);
});

it.each<[string, { exact: boolean; notifications: boolean }, string[], string[]]>([
  ["alarms alone", { exact: false, notifications: true }, [], ["timerSettings"]],
  ["the prompt, then alarms", { exact: false, notifications: false }, ["prompt", "granted"], ["notifications", "notifications ask", "timerSettings"]],
  ["the prompt, refused, and no more", { exact: false, notifications: false }, ["prompt", "denied"], ["notifications", "notifications ask"]],
  ["the settings, refused before", { exact: true, notifications: false }, ["denied"], ["notifications", "notificationSettings"]],
  ["the settings, with the timers' channel off", { exact: true, notifications: false }, ["granted"], ["notifications", "notificationSettings"]],
])("asks for %s", async (_, allowed, states, asked) => {
  app.states = states;
  await allowTimers(allowed);
  expect(app.asked).toEqual(asked);
});
