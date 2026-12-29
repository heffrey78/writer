import { editFrontMatter, editYaml, uniqueId } from "./edit.ts";
import { kindByKey, levelFields, type BookKind } from "./kinds.ts";
import { loadBook } from "./load.ts";
import { indexById, type Book } from "./model.ts";
import { modulesOf, recordTypesOf } from "./modules.ts";
import type { FileSource } from "./source.ts";
import { vocabulary } from "./vocabulary.ts";

/*
 * Moving a book to its kind's newest shape (D23): a campaign whose sessions were its pieces becomes
 * one whose sessions hold scenes. Each piece becomes a section of the new innermost level, a folder
 * named as its file was: its ID, title, synopsis, status and the level's fields go to the section's
 * _<level>.yaml, and its words and its other fields to a first piece (Prep), with an ID of its own.
 * Every reference to the piece as a piece (a relationship's since or until, an entry's change, a note's
 * pieces and pins and what it became, a module record's link, a diagram's position) moves to that
 * first piece. Every ID is kept. A pure function of the book's files: the caller commits the writes.
 */

/** What the move writes, or that there's nothing to move. */
export type ShapeMove = { moved: false } | { moved: true; writes: { path: string; content: string | null }[]; message: string; /** Each piece's first piece in its new section, by the piece's ID. */ firsts: Map<string, string> };

const FRONT = /^(﻿?---[ \t]*\r?\n)([\s\S]*?)(^---[ \t]*(?:\r?\n|$))/m;

/** The top-level keys of a YAML mapping's text, each with its lines: comments and blank lines above a key go with it. */
export function blocks(yaml: string): { key: string | undefined; text: string }[] {
  const out: { key: string | undefined; text: string }[] = [];
  let above = "";
  for (const line of yaml.split(/(?<=\n)/)) {
    const key = /^([A-Za-z_][\w-]*)\s*:/.exec(line)?.[1];
    if (key) {
      out.push({ key, text: above + line });
      above = "";
    } else if (/^\s*(#.*)?\r?\n?$/.test(line) || !out.length) above += line;
    else {
      out[out.length - 1]!.text += above + line;
      above = "";
    }
  }
  if (above) out.push({ key: undefined, text: above });
  return out;
}

/** What moving the book in `source` (in its kind's `before` shape) would write. Nothing for a book already in its kind's shape. */
export async function shapeMove(source: FileSource, now = new Date()): Promise<ShapeMove> {
  const book = await loadBook(source);
  const kind = kindByKey(book.kind.key);
  if (!kind.before || book.kind.shape !== kind.before.shape) return { moved: false };
  const move = modulesOf(book.kind).find((m) => m.moveOn)?.moveOn;
  if (move) {
    const { writes, message } = await move.run(source, book, now);
    return writes.length ? { moved: true, writes, message, firsts: new Map() } : { moved: false };
  }
  return moveTo(book, kind, source);
}

async function moveTo(book: Book, kind: BookKind, source: FileSource): Promise<ShapeMove> {
  const level = kind.levels.at(-1)!;
  const first = level.firstPiece?.title ?? kind.piece.label;
  const sessionKeys = new Set(["id", "title", "synopsis", "status", ...levelFields(kind).flatMap(({ level: l, field }) => (l.key !== level.key ? [] : field.type.kind === "story-time" ? [field.key, field.type.durationKey] : [field.key]))]);
  const taken = new Set(indexById(book).keys());
  const writes = new Map<string, string | null>();
  const firsts = new Map<string, string>();

  for (const piece of book.allPieces) {
    const text = await source.read(piece.file);
    const m = text === undefined ? null : FRONT.exec(text);
    if (!text || !m || m.index !== 0) continue;
    const [whole, open, yaml, close] = m as unknown as [string, string, string, string];
    const body = text.slice(whole.length);
    const id = uniqueId(kind.piece.prefix, taken);
    taken.add(id);
    firsts.set(piece.id, id);
    const dir = piece.file.replace(/\.md$/, "");

    // The section: its own keys as the piece's file wrote them, then its pieces in order.
    const parts = blocks(yaml);
    const own = parts.filter((p) => p.key !== undefined && sessionKeys.has(p.key));
    const rest = parts.filter((p) => !(p.key !== undefined && sessionKeys.has(p.key)));
    let section = own.map((p) => p.text).join("");
    if (section && !section.endsWith("\n")) section += "\n";
    if (level.titled && !own.some((p) => p.key === "title")) section = editYaml(section, [{ path: ["title"], value: piece.title || level.label }]);
    if (level.statuses?.length && !level.statuses.some((s) => s.key === piece.status)) section = editYaml(section, [{ path: ["status"], value: level.statuses[0]!.key }]);
    writes.set(`${dir}/_${level.key}.yaml`, `${section}${kind.piece.list}: [${id}]\n`);

    // Its first piece: a new ID, the first piece's title, its status, and the rest of what it had.
    const status = kind.statuses.some((s) => s.key === piece.status) ? piece.status : kind.statuses[0]!.key;
    const front = `id: ${id}\ntitle: ${first}\nstatus: ${status}\n${rest.map((p) => p.text).join("")}`;
    writes.set(`${dir}/01-${first.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "") || "first"}.md`, `${open}${front.endsWith("\n") ? front : `${front}\n`}${close}${body}`);
    writes.set(piece.file, null);
  }
  if (!firsts.size) return { moved: false };
  const to = (id: string | undefined) => (id === undefined ? undefined : firsts.get(id));

  // Relationships that start or end at a piece.
  const relFile = `${book.kind.folders.codex}/relationships.yaml`;
  const rels = book.relationships.flatMap((r) => (["since", "until"] as const).flatMap((k) => (to(r[k]) ? [{ path: ["relationships", r.index, k], value: to(r[k])! }] : [])));
  if (rels.length) writes.set(relFile, editYaml((await source.read(relFile))!, rels));

  // Entries' changes at a piece (D18).
  for (const e of book.entities) {
    const edits = (e.changes ?? []).flatMap((c, i) => (to(c.since) ? [{ path: ["changes", i, "since"], value: to(c.since)! }] : []));
    if (edits.length) writes.set(e.file, editFrontMatter((await source.read(e.file))!, edits));
  }

  // Notes: the pieces they're on, pinned in, and what they became.
  for (const n of book.notes) {
    const edits = [
      ...n.scenes.flatMap((id, i) => (to(id) ? [{ path: ["scenes", i], value: to(id)! }] : [])),
      ...n.pinned.flatMap((id, i) => (to(id) ? [{ path: ["pinned", i], value: to(id)! }] : [])),
      ...(to(n.became) ? [{ path: ["became"], value: to(n.became)! }] : []),
    ];
    if (edits.length) writes.set(n.file, editFrontMatter((await source.read(n.file))!, edits));
  }

  // The modules' records that name a piece (an off-page event's scene).
  for (const r of book.moduleRecords) {
    const links = recordTypesOf(book.kind).find((t) => t.key === r.type)?.pieceLinks ?? [];
    const edits = links.flatMap((k) => (typeof r.fields[k] === "string" && to(r.fields[k] as string) ? [{ path: [k], value: to(r.fields[k] as string)! }] : []));
    if (edits.length) writes.set(r.file, editFrontMatter((await source.read(r.file))!, edits));
  }

  // Diagrams' positions, kept by record ID: a piece's now its first piece's.
  const layouts = "diagrams/layouts.yaml";
  const moved = Object.entries(book.layouts).flatMap(([diagram, { nodes }]) => Object.keys(nodes ?? {}).flatMap((id) => (to(id) ? [{ diagram, id }] : [])));
  if (moved.length) {
    let text = (await source.read(layouts))!;
    for (const { diagram, id } of moved) {
      const at = book.layouts[diagram]!.nodes[id]!;
      text = editYaml(text, [{ path: [diagram, "nodes", id], remove: true }, { path: [diagram, "nodes", to(id)!], value: at }]);
    }
    writes.set(layouts, text);
  }

  const w = vocabulary(kind);
  const message = `${w.content.One}: ${w.level(level.key).many} with ${w.piece.many}, each ${w.level(level.key).one}'s words in its first ${w.piece.one}, ${first}`;
  return { moved: true, writes: [...writes].map(([path, content]) => ({ path, content })), message, firsts };
}
