import {
  blocks,
  editFrontMatter,
  editYaml,
  frontMatterOf,
  indexById,
  kindByKey,
  localDateTime,
  MANIFEST,
  noteAboutText,
  parseYaml,
  proseAsSummary,
  readFrontMatter,
  RECORD_PREFIXES,
  slugify,
  uniqueFileName,
  uniqueId,
  vocabulary,
  word,
  writtenField,
  type Book,
  type BookKind,
  type FileSource,
  type ModuleRecord,
} from "@writer/core";

/*
 * A novel's off-page events moved into its entries (D31, #474), once, when the writer asks. Each event's
 * file stays where it is, with its ID, so every mention still works: its title becomes the entry's name,
 * its people, places, plotlines and the scene that dramatizes it go under `fields`, and its time stays
 * as written. A note of one plain line becomes the summary. Anything longer, or with a mention, a
 * picture or formatting in it, which a summary can't hold, becomes a note that mentions the event.
 * book.yaml then declares the event type's fields, which is what says the folder holds entries.
 */

const TYPE = "event";
const FOLDER = "events";
/** An event's keys that an entry has among its fields. */
const FIELDS = ["characters", "locations", "plotlines", "scene"];

const isObject = (v: unknown): v is Record<string, unknown> => typeof v === "object" && v !== null && !Array.isArray(v);

/** Whether the book has off-page events in files of their own, not moved yet: files in their folder, which its manifest doesn't say holds entries. */
export async function inFiles(source: Pick<FileSource, "list" | "read">, kind: BookKind): Promise<boolean> {
  const files = await source.list(`${kind.folders.codex}/${FOLDER}`);
  if (!files.some((f) => !f.dir && f.name.endsWith(".md"))) return false;
  const manifest = parseYaml((await source.read(MANIFEST)) ?? "", MANIFEST).data;
  if (!isObject(manifest)) return true;
  if (isObject(manifest["entity_fields"]) && manifest["entity_fields"][TYPE] !== undefined) return false;
  const own = manifest["entity_types"];
  return !(Array.isArray(own) && own.some((t) => isObject(t) && t["folder"] === FOLDER));
}

/** The event's front matter as its entry's: every line the writer wrote kept, comments too, moved under `fields` where it goes there. */
function entryFront(front: string, record: ModuleRecord, summary: string | undefined): string {
  const eol = front.includes("\r\n") ? "\r\n" : "\n";
  const lines = front.split(/(?<=\n)/);
  const [open, close] = [lines[0]!, lines.at(-1)!];
  const parts = blocks(lines.slice(1, -1).join(""));
  const kept = (key: string) => record.fields[key] !== undefined && !(Array.isArray(record.fields[key]) && !record.fields[key].length);
  const own: string[] = [];
  const fields: string[] = [];
  for (const { key, text } of parts) {
    if (key === "title") {
      own.push(text.replace(/^title(?=\s*:)/m, "name"));
      if (summary !== undefined) own.push(editYaml("", [{ path: ["summary"], value: summary }]).replace(/\r?\n/g, eol));
    } else if (key !== undefined && FIELDS.includes(key)) {
      // An empty list says nothing, but a comment on it might.
      const said = kept(key) ? text : text.split(/(?<=\n)/).filter((l) => /^\s*#/.test(l)).join("");
      if (said) fields.push(said.replace(/^(?=.*\S)/gm, "  "));
    } else own.push(text);
  }
  const any = FIELDS.some(kept);
  return [open, ...own, any ? `fields:${eol}` : "", ...fields, close].join("");
}

/** What the entry's front matter should say, whatever its layout. */
function expected(data: Record<string, unknown>, summary: string | undefined): Record<string, unknown> {
  const { title, ...rest } = data;
  const fields = Object.fromEntries(FIELDS.flatMap((k) => (rest[k] === undefined || rest[k] === null || (Array.isArray(rest[k]) && !rest[k].length) ? [] : [[k, rest[k]]])));
  for (const k of FIELDS) delete rest[k];
  return { ...rest, name: title, ...(summary !== undefined ? { summary } : {}), ...(Object.keys(fields).length ? { fields } : {}) };
}

const sorted = (v: unknown): unknown => (Array.isArray(v) ? v.map(sorted) : isObject(v) ? Object.fromEntries(Object.keys(v).sort().map((k) => [k, sorted(v[k])])) : v);
const same = (a: unknown, b: unknown) => JSON.stringify(sorted(a)) === JSON.stringify(sorted(b));

/** An event's file as its entry's, without its note. */
export function eventAsEntry(text: string, record: ModuleRecord, summary?: string): string {
  const front = frontMatterOf(text);
  const want = expected(readFrontMatter(text) ?? {}, summary);
  const moved = entryFront(front, record, summary);
  try {
    if (same(readFrontMatter(moved), want)) return moved;
  } catch {
    // Laid out as no line of it can be moved (all in braces, say): written by its values instead.
  }
  const now = readFrontMatter(front) ?? {};
  return editFrontMatter(front, [
    ...Object.keys(now).filter((k) => !(k in want)).map((k) => ({ path: [k], remove: true as const })),
    ...Object.entries(want).filter(([k, v]) => !same(now[k], v)).map(([k, value]) => ({ path: [k], value })),
  ]);
}

/** What moving the book's off-page events into its entries writes, and the commit's message. */
export async function eventsMove(source: FileSource, book: Book, now = new Date()): Promise<{ writes: { path: string; content: string | null }[]; message: string }> {
  const type = kindByKey(book.kind.key).entityTypes.find((t) => t.key === TYPE)!;
  const notes = book.kind.folders.notes;
  const ids = new Set(indexById(book).keys());
  const names = new Set(book.notes.map((n) => n.file.slice(notes.length + 1)));
  const created = localDateTime(now);
  const writes: { path: string; content: string | null }[] = [];
  const events = book.moduleRecords.filter((r) => r.type === TYPE);
  for (const event of events) {
    const text = await source.read(event.file);
    const front = text === undefined ? "" : frontMatterOf(text);
    if (!text || !front) continue;
    const body = text.slice(front.length);
    const summary = proseAsSummary(body);
    writes.push({ path: event.file, content: eventAsEntry(text, event, summary) });
    if (summary !== undefined || !body.trim()) continue;
    const id = uniqueId(RECORD_PREFIXES.note, ids);
    ids.add(id);
    const name = uniqueFileName(slugify(event.title) || event.id.split("_")[1]!, ".md", names);
    names.add(name);
    const prose = body.replace(/^(?:[ \t]*\r?\n)+/, "").trimEnd();
    writes.push({ path: `${notes}/${name}`, content: noteAboutText({ id: event.id, name: event.title }, id, created, prose, body.includes("\r\n") ? "\r\n" : "\n") });
  }
  if (!writes.length) return { writes, message: "" };
  const manifest = (await source.read(MANIFEST)) ?? "";
  writes.push({ path: MANIFEST, content: editYaml(manifest, [{ path: ["entity_fields", TYPE], value: (type.fields ?? []).map(writtenField) }]) });
  const w = vocabulary(book.kind);
  const what = word({ label: "Off-page event", plural: "Off-page events", article: "an" }).count(events.length);
  return { writes, message: `${w.codex.Short}: ${what} moved into the ${w.entity.many}` };
}
