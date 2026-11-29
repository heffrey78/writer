import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { allRecords, loadBook, memorySource, shapeMove, validate, type Book } from "@writer/core";
import fc from "fast-check";
import { describe, expect, it } from "vitest";

/**
 * A campaign moved to sessions with scenes (D23, #216): each session a folder, its words in a first
 * scene, Prep, every ID kept and every reference to a session as a piece moved to its Prep.
 */

const BEFORE = fileURLToPath(new URL("./fixtures/campaign-before-scenes", import.meta.url));
const files = (dir: string): Record<string, string> =>
  Object.fromEntries(
    readdirSync(dir, { recursive: true, withFileTypes: true })
      .filter((e) => e.isFile())
      .map((e) => {
        const path = join(e.parentPath, e.name);
        return [path.slice(dir.length + 1), readFileSync(path, "utf8")];
      }),
  );
const after = (base: Record<string, string>, writes: { path: string; content: string | null }[]) => {
  const out = { ...base };
  for (const w of writes) if (w.content === null) delete out[w.path];
  else out[w.path] = w.content;
  return out;
};
/** Every reference in a book to a piece, as [where, what it names]. */
const pieceRefs = (book: Book): [string, string][] => [
  ...book.relationships.flatMap((r): [string, string][] => [...(r.since ? [[`${r.id} since`, r.since] as [string, string]] : []), ...(r.until ? [[`${r.id} until`, r.until] as [string, string]] : [])]),
  ...book.entities.flatMap((e) => (e.changes ?? []).map((c, i): [string, string] => [`${e.id} change ${i}`, c.since])),
  ...book.notes.flatMap((n) => [...n.scenes.map((id, i): [string, string] => [`${n.id} scene ${i}`, id]), ...n.pinned.map((id, i): [string, string] => [`${n.id} pin ${i}`, id])]),
];

describe("moving a campaign to sessions with scenes", () => {
  it("moves the sample as it was: sessions as folders, Prep with their words, every reference to Prep", async () => {
    const base = files(BEFORE);
    const move = await shapeMove(memorySource(base));
    if (!move.moved) throw new Error("not moved");
    expect(move.message).toBe("Campaign: sessions with scenes, each session's words in its first scene, Prep");
    const moved = after(base, move.writes);
    expect(Object.keys(moved).filter((f) => f.startsWith("sessions/")).sort()).toEqual([
      "sessions/01-the-drowned-bell/01-session-1/01-prep.md",
      "sessions/01-the-drowned-bell/01-session-1/_session.yaml",
      "sessions/01-the-drowned-bell/02-session-2/01-prep.md",
      "sessions/01-the-drowned-bell/02-session-2/_session.yaml",
      "sessions/01-the-drowned-bell/_arc.yaml",
      "sessions/_order.yaml",
    ]);
    const prep = move.firsts.get("ses_0ne001")!;
    // The session's own lines as the file wrote them; its words byte for byte in Prep.
    expect(moved["sessions/01-the-drowned-bell/01-session-1/_session.yaml"]).toBe(
      `id: ses_0ne001\ntitle: Session 1\nsynopsis: The party reaches Saltmere and hears the bell.\nstatus: played\nwhen:\n  day: 1\nparty: [pc_k1th00, pc_aya000]\nscenes: [${prep}]\n`,
    );
    const was = base["sessions/01-the-drowned-bell/01-session-1.md"]!;
    expect(moved["sessions/01-the-drowned-bell/01-session-1/01-prep.md"]).toBe(`---\nid: ${prep}\ntitle: Prep\nstatus: played\nnpcs: [npc_ma7ra1]\nlocations: [loc_tw0wn1]\nquests: [qst_be11s0]\n---\n${was.slice(was.indexOf("\n---\n") + 5)}`);
    expect(base["sessions/01-the-drowned-bell/_arc.yaml"]).toBe(moved["sessions/01-the-drowned-bell/_arc.yaml"]);
    expect((await validate(memorySource(moved))).diagnostics).toEqual([]);
    // Nothing to move a second time.
    expect((await shapeMove(memorySource(moved))).moved).toBe(false);
  });

  it("keeps every ID and moves every reference to a session to its first scene, over any campaign", async () => {
    const base = files(BEFORE);
    const SESSIONS = ["ses_0ne001", "ses_tw0002"];
    const ref = fc.constantFrom(...SESSIONS);
    await fc.assert(
      fc.asyncProperty(
        fc.record({
          extra: fc.integer({ min: 0, max: 3 }),
          since: fc.option(ref, { nil: undefined }),
          until: fc.option(ref, { nil: undefined }),
          change: fc.option(ref, { nil: undefined }),
          pinned: fc.boolean(),
          noteOn: fc.subarray(SESSIONS, { minLength: 1 }),
        }),
        async ({ extra, since, until, change, pinned, noteOn }) => {
          const book = { ...base };
          // More sessions in the arc, some with fields and comments.
          const arc = "sessions/01-the-drowned-bell/_arc.yaml";
          const ids = [...SESSIONS];
          for (let i = 0; i < extra; i++) {
            const id = `ses_xtra0${i}`;
            ids.push(id);
            book[`sessions/01-the-drowned-bell/0${3 + i}-more-${i}.md`] = `---\nid: ${id}\ntitle: More ${i}\n# who came\nparty: [pc_aya000]\nstatus: planned\nnpcs: [npc_v0ss01]\ntags: [extra]\n---\nWords ${i}.\n`;
          }
          book[arc] = base[arc]!.replace("sessions: [ses_0ne001, ses_tw0002]", `sessions: [${ids.join(", ")}]`);
          const rel = "codex/relationships.yaml";
          book[rel] = `${base[rel]}  - {id: rel_xtra01, from: npc_v0ss01, to: npc_ma7ra1, type: rival${since ? `, since: ${since}` : ""}${until && (!since || SESSIONS.indexOf(until) > SESSIONS.indexOf(since)) ? `, until: ${until}` : ""}}\n`;
          if (change) {
            book["book.yaml"] = `${base["book.yaml"]}entity_fields:\n  npc:\n    - key: mood\n      holds: text\n      changes: true\n`;
            const voss = "codex/npcs/voss.md";
            book[voss] = base[voss]!.replace("summary: Choirmaster of the Tide Choir.\n", `summary: Choirmaster of the Tide Choir.\nchanges:\n  - field: mood\n    value: grim\n    since: ${change}\n`);
          }
          book["notes/more.md"] = `---\nid: note_xtra01\ntitle: More\nscenes: [${noteOn.join(", ")}]\n${pinned ? `pinned: [${noteOn[0]}]\n` : ""}---\nA note.\n`;

          const before = await loadBook(memorySource(book));
          const move = await shapeMove(memorySource(book));
          if (!move.moved) throw new Error("not moved");
          const moved = await loadBook(memorySource(after(book, move.writes)));
          // Every ID kept; each session now a section, with a new first scene.
          const idsOf = (b: Book) => new Set(allRecords(b).map((r) => r.id));
          const kept = idsOf(moved);
          for (const id of idsOf(before)) expect(kept.has(id), id).toBe(true);
          expect(moved.sections.filter((s) => s.level === "session").map((s) => s.id)).toEqual(ids);
          for (const id of ids) expect(moved.allSections.find((s) => s.id === id)!.childIds).toEqual([move.firsts.get(id)]);
          // Every reference to a session as a piece names its first scene now, and nothing else moved.
          const was = new Map(pieceRefs(before));
          for (const [where, now] of pieceRefs(moved)) expect(now, where).toBe(move.firsts.get(was.get(where)!) ?? was.get(where));
          expect(pieceRefs(moved).length).toBe(was.size);
          // Words and fields where they belong: the party the session's, who's in it the scene's.
          for (const p of before.pieces) {
            const scene = moved.pieces.find((x) => x.id === move.firsts.get(p.id))!;
            expect(scene.body).toBe(p.body);
            const { party, when, ...rest } = p.fields;
            expect(scene.fields).toEqual(rest);
            expect(moved.allSections.find((s) => s.id === p.id)!.fields).toEqual({ ...(party ? { party } : {}), ...(when ? { when } : {}) });
          }
          expect((await validate(memorySource(after(book, move.writes)))).diagnostics.filter((d) => d.severity === "error")).toEqual([]);
        },
      ),
      { numRuns: 25 },
    );
  });
});
