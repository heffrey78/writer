import type { Entity, EntryFieldDef } from "@writer/core";
import { describe, expect, it } from "vitest";
import { declared, detailRow, detailsProblem, narrowed, row } from "../src/bible/field-rows.ts";

/** The Fields dialog's rows (#390): what it sends to be saved for D28's lists, details and reverse, and whom taking a list back to one value affects. */

const entry = (id: string, name: string, fields: Entity["fields"], changes?: Entity["changes"]): Entity => ({ id, name, type: "npc", fields, ...(changes ? { changes } : {}) }) as Entity;

describe("the Fields dialog's declarations (D28)", () => {
  it("sends a field's list, reverse and details only where what it holds allows them", () => {
    expect(declared({ ...row({ key: "aliases", holds: "text" }), list: true })).toEqual({ key: "aliases", holds: "text", list: true });
    // A long text, an entry or entries never holds a list of its own.
    expect(declared({ ...row({ key: "story", holds: "long-text" }), list: true })).toEqual({ key: "story", holds: "long-text" });
    expect(declared({ ...row({ key: "home", holds: "entry" }), list: true, reverse: "  Home of " })).toEqual({ key: "home", holds: "entry", reverse: "Home of" });
    // Details only on entries; a reverse on text says nothing.
    const details = [{ ...detailRow(), key: "role", label: "Role", valuesText: "leader, spy,, leader", default: "spy" }];
    expect(declared({ ...row({ key: "boss", holds: "entry" }), details })).toEqual({ key: "boss", holds: "entry" });
    expect(declared({ ...row({ key: "motto", holds: "text" }), reverse: "Said by" })).toEqual({ key: "motto", holds: "text" });
    expect(declared({ ...row({ key: "members", holds: "entries", type: "npc" }), reverse: "Member of", details })).toEqual({
      key: "members",
      holds: "entries",
      type: "npc",
      reverse: "Member of",
      item: [{ key: "role", label: "Role", kind: "choice", values: ["leader", "spy"], default: "spy" }],
    });
  });

  it("sends each kind of detail as the server reads it, off the card where it's unticked, and keeps a scale's labels", () => {
    const at = (d: Partial<ReturnType<typeof detailRow>>) => declared({ ...row({ key: "members", holds: "entries" }), details: [{ ...detailRow(), key: "x", label: "X", ...d }] }).item![0];
    expect(at({ kind: "text", onCard: false })).toEqual({ key: "x", label: "X", kind: "text", onCard: false });
    expect(at({ kind: "time" })).toEqual({ key: "x", label: "X", kind: "time" });
    expect(at({ kind: "choice", valuesText: "a, b", default: "c" })).toEqual({ key: "x", label: "X", kind: "choice", values: ["a", "b"] });
    expect(at({ kind: "scale", min: 1, max: 3, labels: { "1": "faint" } })).toMatchObject({ kind: "scale", min: 1, max: 3, labels: { "1": "faint" } });
  });

  it("reads a declaration's details back into rows unchanged", () => {
    const f: EntryFieldDef = {
      key: "members",
      holds: "entries",
      reverse: "Member of",
      item: [
        { key: "role", label: "Role", kind: "choice", values: ["leader", "member"], default: "member" },
        { key: "rank", label: "Rank", kind: "scale", min: 1, max: 3, labels: { "3": "high" }, options: {}, onCard: false },
        { key: "joined", label: "Joined", kind: "time" },
      ],
    };
    expect(declared(row(f, f.key))).toMatchObject({ ...f, item: [f.item![0], { key: "rank", min: 1, max: 3, labels: { "3": "high" }, onCard: false }, f.item![2]] });
  });

  it("says what's wrong with a detail", () => {
    const with_ = (d: Partial<ReturnType<typeof detailRow>>[]) => detailsProblem({ ...row({ key: "members", label: "Members", holds: "entries" }), details: d.map((x) => ({ ...detailRow(), ...x })) });
    expect(with_([{ key: "role", label: "Role", valuesText: "a" }])).toBeUndefined();
    expect(with_([{ key: "", label: "" }])).toBe("A detail of Members needs a name.");
    expect(with_([{ key: "id", label: "ID", valuesText: "a" }])).toMatch(/isn't “id”/);
    expect(with_([{ key: "role", label: "Role", valuesText: "a" }, { key: "role", label: "Role", valuesText: "b" }])).toBe("Members has two details called Role.");
    expect(with_([{ key: "role", label: "Role" }])).toMatch(/give them, separated by commas/);
    expect(with_([{ key: "rank", label: "Rank", kind: "scale", min: 5, max: 1 }])).toMatch(/the lowest first/);
  });
});

describe("a list taken back to one value (D28, point 8)", () => {
  const before: EntryFieldDef[] = [
    { key: "aliases", holds: "text", list: true },
    { key: "allies", holds: "entries" },
    { key: "voice", holds: "text" },
  ];
  const entries = [
    entry("npc_1", "Voss", { aliases: ["Red", "the Bell"], allies: ["npc_2"] }),
    entry("npc_2", "Marta", { aliases: "Hollin" }, [{ field: "allies", since: "scn_1", value: ["npc_1", "npc_3"] }]),
    entry("npc_3", "Ilse", { aliases: ["Ilse"], voice: "low" }),
  ];
  const rows = before.map((f) => row(f, f.key));

  it("names the entries that hold several, at the start or from a piece on", () => {
    const off = rows.map((r) => (r.key === "aliases" ? { ...r, list: false } : r.key === "allies" ? { ...r, holds: "entry" as const } : r));
    expect(narrowed(before, off, entries).map((n) => [n.row.key, n.entries.map((e) => e.name)])).toEqual([
      ["aliases", ["Voss"]],
      ["allies", ["Marta"]],
    ]);
  });

  it("asks nothing where the field stays a list, becomes one, is new, or no entry holds more than one", () => {
    expect(narrowed(before, rows, entries)).toEqual([]);
    expect(narrowed(before, rows.map((r) => (r.key === "voice" ? { ...r, list: true } : r)), entries)).toEqual([]);
    expect(narrowed(before, [...rows, row({ key: "titles", holds: "text" })], entries)).toEqual([]);
    expect(narrowed(before, rows.map((r) => (r.key === "aliases" ? { ...r, list: false } : r)), entries.slice(1))).toEqual([]);
    // Renamed and narrowed: still read under the key it had.
    expect(narrowed(before, rows.map((r) => (r.key === "aliases" ? { ...r, key: "names", list: false } : r)), entries).map((n) => n.entries.map((e) => e.name))).toEqual([["Voss"]]);
  });
});
