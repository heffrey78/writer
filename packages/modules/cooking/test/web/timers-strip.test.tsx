// @vitest-environment jsdom
import { act, cleanup, render, screen } from "@testing-library/react";
import type { BookView } from "@writer/web/modules.tsx";
import { MemoryRouter } from "react-router";
import { afterEach, expect, it, vi } from "vitest";
import { usePhone } from "../../src/web/phone.ts";
import { changeTimers } from "../../src/web/timers.ts";
import { TimersStrip } from "../../src/web/timers-strip.tsx";

/** Who rings a timer, the page or the phone, and what keeps the screen on (#497). */

const heard = vi.hoisted(() => ({ ringing: 0, awake: false }));
vi.mock("../../src/web/ring.ts", () => ({ ring: () => (heard.ringing++, () => void heard.ringing--) }));
vi.mock("@writer/web/keep-awake.ts", () => ({ useKeepAwake: (on = true) => void (heard.awake = on) }));

const view = { novelId: "lib_1", novel: { allPieces: [{ id: "rcp_1", title: "Leek soup" }], config: {} } } as unknown as BookView;
const show = () => {
  changeTimers("lib_1", () => [{ id: "t1", recipe: "rcp_1", step: 2, text: "Simmer.", seconds: 60, ends: Date.now() - 1000 }]);
  render(<TimersStrip {...view} />, { wrapper: MemoryRouter });
};

afterEach(() => {
  cleanup();
  usePhone.setState({ allows: undefined, behind: false });
});

it("rings from the page, with the screen kept on, where the phone can't", () => {
  usePhone.setState({ allows: { exact: false, notifications: true }, behind: true });
  show();
  expect(heard).toEqual({ ringing: 1, awake: true });
});

it("is the phone's to ring with Writer behind, and the page's again in front", () => {
  usePhone.setState({ allows: { exact: true, notifications: true }, behind: true });
  show();
  expect(screen.getByRole("alert").textContent).toMatch(/^Time’s up/);
  expect(heard).toEqual({ ringing: 0, awake: false });
  act(() => usePhone.setState({ behind: false }));
  expect(heard.ringing).toBe(1);
});
