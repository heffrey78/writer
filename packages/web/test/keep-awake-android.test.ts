// @vitest-environment jsdom
import { expect, it, vi } from "vitest";
import { keepAwake } from "../src/keep-awake.ts";

/** On Android the shell has one hold for the page (#496): it's let go with the last of the page's own. */

const asked = vi.hoisted(() => [] as boolean[]);
vi.mock("../src/platform.ts", () => ({ onAndroid: true }));
vi.mock("@tauri-apps/api/core", () => ({ invoke: async (_: string, { on }: { on: boolean }) => void asked.push(on) }));

it("asks the shell once for two holds, and lets go after both", async () => {
  const [recipe, timer] = [keepAwake(), keepAwake()];
  recipe();
  recipe();
  await vi.waitFor(() => expect(asked).toEqual([true]));
  timer();
  await vi.waitFor(() => expect(asked).toEqual([true, false]));
});
