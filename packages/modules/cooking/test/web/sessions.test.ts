// @vitest-environment jsdom
import { afterEach, describe, expect, it, vi } from "vitest";
import { newSession, tick } from "../../src/core/index.ts";

/** A session kept in the page's storage (#494), and found there by a page opened afresh. */

const load = async () => {
  vi.resetModules();
  return import("../../src/web/sessions.ts");
};
const cooked = tick(newSession(new Date("2026-12-30T18:00:00Z")), "steps", "0:Chop.", true);

afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe("a recipe's card on a board (#524)", () => {
  it("leads to cooking it, or to going on with it", async () => {
    const { cookingWeb } = await import("../../src/web/index.tsx");
    const { keepSession } = await import("../../src/web/sessions.ts");
    const view = { novelId: "lib_1", novel: {}, piece: { id: "rcp_1" } } as unknown as Parameters<NonNullable<NonNullable<typeof cookingWeb.pieceActions>[number]["onCard"]>>[0];
    const leads = () => cookingWeb.pieceActions!.flatMap((a) => (a.onCard ? [a.onCard(view)] : [])).map((l) => [l.label, l.path]);
    expect(leads()).toEqual([["Cook this", "cook/rcp_1"]]);
    keepSession("lib_1", "rcp_1", cooked);
    expect(leads()).toEqual([["Resume cooking", "cook/rcp_1"]]);
  });
});

describe("a session's keeping", () => {
  it("outlives the page, a recipe and a book apart", async () => {
    (await load()).keepSession("lib_1", "rcp_1", cooked);
    const afresh = await load();
    expect(afresh.sessionOf("lib_1", "rcp_1")).toEqual(cooked);
    expect([afresh.sessionOf("lib_1", "rcp_2"), afresh.sessionOf("lib_2", "rcp_1")]).toEqual([undefined, undefined]);
  });

  it("has the words of how it went until they're saved, with nothing ticked too (#495)", async () => {
    const written = { ...newSession(new Date("2026-12-30T18:00:00Z")), words: "Needed more lemon.\n", status: "adjusting" };
    (await load()).keepSession("lib_1", "rcp_1", written);
    expect((await load()).sessionOf("lib_1", "rcp_1")).toEqual(written);
  });

  it("is gone once it's finished, and nothing is kept of one with nothing done", async () => {
    const { keepSession, sessionOf } = await load();
    keepSession("lib_1", "rcp_1", cooked);
    keepSession("lib_1", "rcp_1", undefined);
    keepSession("lib_1", "rcp_2", newSession(new Date()));
    expect(sessionOf("lib_1", "rcp_1")).toBeUndefined();
    expect(localStorage.length).toBe(0);
  });

  it("lasts as long as the page where storage is off", async () => {
    const { keepSession, sessionOf } = await load();
    vi.spyOn(Storage.prototype, "setItem").mockImplementation(() => {
      throw new Error("off");
    });
    keepSession("lib_1", "rcp_1", cooked);
    expect(sessionOf("lib_1", "rcp_1")).toEqual(cooked);
  });
});
