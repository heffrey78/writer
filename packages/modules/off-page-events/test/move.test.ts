import fc from "fast-check";
import { fileURLToPath } from "node:url";
import { loadBook, memorySource, mentions, migration, shapeMove, validate, type Book, type FileSource } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { storyTimeline } from "@writer/module-story-time/core";
import { describe, expect, it } from "vitest";
import { overlaySource } from "../../../core/src/source.ts";
import { eventAsEntry, eventsOf } from "../src/core/index.ts";

/** A novel's off-page events moved into its entries (D31, #474): nothing said of one is lost, and its ID stays. */

const sample = nodeSource(fileURLToPath(new URL("../../../core/test/fixtures/format-3/sample-novel/", import.meta.url)));
const NOW = new Date("2026-12-01T09:30:00");

const BOOK = "schema_version: 4\nkind: novel\nid: nv_4k8h2c\ntitle: T # the working title\n";
const files = (events: Record<string, string>, more: Record<string, string> = {}) => ({
  "book.yaml": BOOK,
  "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
  "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa]\n",
  "manuscript/01-one/01-a.md": "---\nid: sc_aaaaaa\ntitle: A\nwhen: { at: 1471 }\n---\nAfter it all.\n",
  "bible/characters/ida.md": "---\nid: char_aaaaaa\nname: Ida\n---\n",
  "bible/locations/mill.md": "---\nid: loc_aaaaaa\nname: The mill\n---\n",
  "bible/plotlines/sale.md": "---\nid: plot_aaaaaa\nname: The sale\n---\n",
  ...Object.fromEntries(Object.entries(events).map(([name, text]) => [`bible/events/${name}.md`, text])),
  ...more,
});

async function moved(source: FileSource): Promise<{ before: Book; after: Book; text(path: string): Promise<string>; message: string; paths: string[] }> {
  const before = await loadBook(source);
  const move = await shapeMove(source, NOW);
  if (!move.moved) throw new Error("nothing to move");
  const now = overlaySource(source, move.writes);
  const { novel: after, diagnostics } = await validate(now);
  expect(diagnostics.filter((d) => d.severity === "error")).toEqual([]);
  return { before, after, text: async (p) => (await now.read(p)) ?? "", message: move.message, paths: move.writes.map((w) => w.path) };
}

const words = (text: string) => text.split(/\s+/).filter(Boolean);

describe("a novel's off-page events moved into its entries", () => {
  it("keeps the sample's IDs, names, times, people, places and plotlines, and a one-line note as the summary; every mention still names it", async () => {
    const { before, after, message, paths } = await moved(sample);
    expect(before.kind.shape).toBe("event-files");
    expect(after.kind.shape).toBeUndefined();
    expect(after.moduleRecords).toEqual([]);
    expect(message).toBe("Bible: 3 off-page events moved into the entries");
    expect(paths.sort()).toEqual([...eventsOf(before).map((e) => e.file), "book.yaml"].sort());
    for (const was of eventsOf(before)) {
      const is = after.entities.find((e) => e.id === was.id)!;
      expect(is).toMatchObject({ type: "event", name: was.title, file: was.file, ...(was.when ? { when: was.when } : {}), ...(was.duration ? { duration: was.duration } : {}) });
      expect(is.summary ?? "").toBe(was.body.trim());
      expect([is.fields["characters"] ?? [], is.fields["locations"] ?? [], is.fields["plotlines"] ?? []]).toEqual([was.characters, was.locations, was.plotlines]);
    }
    // The same order in story time, and the note that mentions the flood names it still.
    const order = (b: Book) => storyTimeline(b).items.map((i) => (i.kind === "scene" ? i.scene.id : i.kind === "entry" ? i.entry.id : i.record.id));
    expect(order(after)).toEqual(order(before));
    expect(after.notes.map((n) => n.body)).toEqual(before.notes.map((n) => n.body));
  });

  it("is offered only where there are such files, and is done once", async () => {
    const book = files({ flood: "---\nid: evt_aaaaaa\ntitle: The flood\n---\n" });
    const source = memorySource(book);
    // Not asked for, it's never done: only the rest of the move is.
    expect((await migration(source, {})).status).toBe("current");
    const move = await shapeMove(source, NOW);
    expect(move.moved).toBe(true);
    if (!move.moved) return;
    expect(await shapeMove(overlaySource(source, move.writes), NOW)).toMatchObject({ moved: false });
    // None, and there's nothing to move: the book is as a new one.
    expect((await loadBook(memorySource(files({})))).kind.shape).toBeUndefined();
  });

  it("makes a note longer than a line, or with a mention, a picture or formatting in it, a note that mentions the event", async () => {
    const event = (id: string, title: string, body: string) => `---\nid: evt_${id}\ntitle: ${title}\n---\n${body}`;
    const { after, text } = await moved(
      memorySource(
        files(
          {
            long: event("aaaaaa", "The long night", "\nThe river rose.\n\nNobody slept.\n"),
            named: event("bbbbbb", "The sale", "[Ida](#char_aaaaaa) signed.\n"),
            plain: event("cccccc", "The thaw", "\nThe ice went out.\n"),
            bare: event("dddddd", "Nothing said", ""),
          },
          { "notes/the-long-night.md": "---\nid: note_aaaaaa\ntitle: Mine\n---\nTaken.\n" },
        ),
      ),
    );
    expect(after.entities.filter((e) => e.type === "event").map((e) => [e.name, e.summary])).toEqual(expect.arrayContaining([["The long night", undefined], ["The sale", undefined], ["The thaw", "The ice went out."], ["Nothing said", undefined]]));
    expect(after.notes).toHaveLength(3);
    // A name another note has is left to it.
    expect(await text("notes/the-long-night-2.md")).toMatch(/\[The long night\]\(#evt_aaaaaa\)[\s\S]*The river rose\.\n\nNobody slept\.\n$/);
    expect(await text("notes/the-sale.md")).toMatch(/\[The sale\]\(#evt_bbbbbb\)[\s\S]*\[Ida\]\(#char_aaaaaa\) signed\.\n$/);
  });

  it("keeps the author's comments, layout and line endings, in the event and in book.yaml", async () => {
    const event = [
      "---",
      "id: evt_aaaaaa",
      "title: The flood   # her name for it",
      "# as the parish book has it",
      "when: { at: 1390-11 }",
      "characters:",
      "  # the only witness",
      "  - char_aaaaaa",
      "locations: [loc_aaaaaa]",
      "plotlines: []",
      "scene: sc_aaaaaa # told late",
      "---",
      "",
    ];
    for (const eol of ["\n", "\r\n"]) {
      const { after, text } = await moved(memorySource(files({ flood: event.join(eol) })));
      expect(await text("bible/events/flood.md")).toBe(
        ["---", "id: evt_aaaaaa", "name: The flood   # her name for it", "# as the parish book has it", "when: { at: 1390-11 }", "fields:", "  characters:", "    # the only witness", "    - char_aaaaaa", "  locations: [loc_aaaaaa]", "  scene: sc_aaaaaa # told late", "---", ""].join(eol),
      );
      expect((await text("book.yaml")).startsWith(BOOK)).toBe(true);
      expect(after.entities.find((e) => e.id === "evt_aaaaaa")!.fields).toMatchObject({ characters: ["char_aaaaaa"], scene: "sc_aaaaaa" });
    }
  });

  it("writes one laid out in braces by its values", async () => {
    const text = "---\n{ id: evt_aaaaaa, title: The flood, characters: [char_aaaaaa] }\n---\n";
    const [record] = (await loadBook(memorySource(files({ flood: text })))).moduleRecords;
    const { after } = await moved(memorySource(files({ flood: text })));
    expect(after.entities.find((e) => e.id === "evt_aaaaaa")).toMatchObject({ name: "The flood", fields: { characters: ["char_aaaaaa"] } });
    expect(eventAsEntry(text, record!)).not.toContain("title");
  });

  it("loses no word, mention, time or list of any event (property)", async () => {
    const word = fc.constantFrom("river", "rose", "[Ida](#char_aaaaaa)", "*never*", "again.", "— and", "é", "[the mill](#loc_aaaaaa)", "x:y", "#4", "\"so\"");
    const body = fc.array(fc.array(word, { minLength: 1, maxLength: 8 }).map((w) => w.join(" ")), { maxLength: 4 }).map((p) => p.join("\n\n"));
    const event = fc.record({
      title: fc.constantFrom("The flood", "Flood: the first", "'09", "\"Quoted\"", "- dash", "# hash", "1390", "The flood"),
      when: fc.constantFrom(undefined, { at: "1390" }, { at: "1390-11" }, { at: "1390-11-02" }, { day: -5 }),
      people: fc.boolean(),
      place: fc.boolean(),
      plot: fc.boolean(),
      scene: fc.boolean(),
      body,
      crlf: fc.boolean(),
    });
    await fc.assert(
      fc.asyncProperty(fc.array(event, { minLength: 1, maxLength: 5 }), async (events) => {
        const id = (k: number) => `evt_aaaaa${"abcde"[k]}`;
        const source = memorySource(
          files(
            Object.fromEntries(
              events.map((e, k) => {
                const front = [`id: ${id(k)}`, `title: ${JSON.stringify(e.title)}`, e.when ? `when: ${JSON.stringify(e.when)}` : "", e.people ? "characters:\n- char_aaaaaa" : "", e.place ? "locations: [loc_aaaaaa]" : "", e.plot ? "plotlines:\n  - plot_aaaaaa" : "", e.scene ? "scene: sc_aaaaaa" : ""].filter(Boolean);
                const text = `---\n${front.join("\n")}\n---\n\n${e.body}\n`;
                return [`e${k}`, e.crlf ? text.replace(/\n/g, "\r\n") : text];
              }),
            ),
          ),
        );
        const { before, after } = await moved(source);
        events.forEach((e, k) => {
          const is = after.entities.find((x) => x.id === id(k))!;
          expect(is.name).toBe(e.title);
          expect(is.when).toEqual(before.moduleRecords.find((r) => r.id === id(k))!.fields["when"]);
          expect(is.fields).toEqual({ ...(e.people ? { characters: ["char_aaaaaa"] } : {}), ...(e.place ? { locations: ["loc_aaaaaa"] } : {}), ...(e.plot ? { plotlines: ["plot_aaaaaa"] } : {}), ...(e.scene ? { scene: "sc_aaaaaa" } : {}) });
          const about = after.notes.filter((n) => mentions(n.body)[0]?.id === id(k));
          expect(about.length).toBeLessThanOrEqual(1);
          const said = is.summary ?? about[0]?.body ?? "";
          expect(words(said).slice(-words(e.body).length || Infinity)).toEqual(words(e.body));
        });
      }),
      { numRuns: 150 },
    );
  });
});
