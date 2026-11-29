import { countWords } from "@writer/core";
import { Hono } from "hono";
import { hashText } from "./files.ts";
import { filesPort, host } from "./ports.ts";

/**
 * Dictations not yet placed (D25, #254): words dictated from the shelf before the writer has chosen
 * where they go. Each is a Markdown file of its own, `dictations/<id>.md` in the config folder, on
 * this device only: in no book, never synced. Written atomically at each settled phrase, as autosave
 * writes a scene, and refused over a change (Android's app writes the same file while the page is
 * asleep). Placing one deletes it, after the book's file has its words.
 *
 * GET    /api/dictations        { dictations: [{ id, created, words, first, hash }] }, newest first
 * GET    /api/dictations/:id    { id, created, text, hash }
 * PUT    /api/dictations/:id    { text, base } → { hash }: base is the hash read (null: a new one);
 *                               409 { current } where the file isn't as read, current null if it's gone
 * DELETE /api/dictations/:id    → 204
 */

export interface Dictation {
  id: string;
  /** When it was begun, ISO 8601. */
  created: string;
  text: string;
  hash: string;
}

/** An ID the page makes: letters, digits, - and _, so it's a file name and nothing more. */
const ID = /^[A-Za-z0-9_-]{1,64}$/;
/** How much of its start the shelf shows. */
const FIRST = 120;

const folder = () => filesPort().join(host().configDir(), "dictations");
const fileOf = (id: string) => filesPort().join(folder(), `${id}.md`);

/** The file as written: its front matter, then the text as the writer has it. */
export function dictationFile(created: string, text: string): string {
  return `---\ncreated: ${created}\nwords: ${countWords(text)}\n---\n${text}`;
}

/** A dictation's file read back; one written by hand without front matter is all text. */
export function readDictationFile(content: string): { created?: string; text: string } {
  const m = /^---\n([\s\S]*?)\n---\n?/.exec(content);
  if (!m) return { text: content };
  const created = /^created:\s*(.+)$/m.exec(m[1]!)?.[1]?.trim();
  return { ...(created ? { created } : {}), text: content.slice(m[0].length) };
}

/** The start of the text, on one line, for a list. */
export function opening(text: string): string {
  const line = text.replace(/\s+/g, " ").trim();
  return line.length <= FIRST ? line : `${line.slice(0, FIRST).replace(/\s+\S*$/, "")}…`;
}

async function read(id: string): Promise<Dictation | undefined> {
  const bytes = await filesPort().read(fileOf(id));
  if (!bytes) return undefined;
  const content = new TextDecoder().decode(bytes);
  const { created, text } = readDictationFile(content);
  // Without a date of its own, the file's: a dictation is never left out for want of one.
  const when = created ?? new Date((await filesPort().stat(fileOf(id)))?.mtimeMs ?? 0).toISOString();
  return { id, created: when, text, hash: hashText(content) };
}

export function dictationRoutes(): Hono {
  const routes = new Hono();

  routes.get("/", async (c) => {
    const names = (await filesPort().list(folder()).catch(() => [])).filter((e) => e.kind === "file" && /^[^/]+\.md$/.test(e.path)).map((e) => e.path.slice(0, -3));
    const all = (await Promise.all(names.filter((n) => ID.test(n)).map(read))).filter((d) => d !== undefined);
    all.sort((a, b) => b.created.localeCompare(a.created) || a.id.localeCompare(b.id));
    return c.json({ dictations: all.map(({ id, created, text, hash }) => ({ id, created, words: countWords(text), first: opening(text), hash })) });
  });

  routes.get("/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID.test(id)) return c.json({ code: "BAD_ID", error: "That isn't a dictation." }, 400);
    const d = await read(id);
    return d ? c.json(d) : c.json({ code: "NOT_FOUND", error: "That dictation is gone." }, 404);
  });

  routes.put("/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID.test(id)) return c.json({ code: "BAD_ID", error: "That isn't a dictation." }, 400);
    const body = (await c.req.json().catch(() => ({}))) as { text?: unknown; base?: unknown };
    if (typeof body.text !== "string" || (body.base !== null && typeof body.base !== "string")) return c.json({ code: "BAD_REQUEST", error: "Give the dictation's text and the hash it was read with." }, 400);
    const now = await read(id);
    if ((now?.hash ?? null) !== body.base) return c.json({ code: "CONFLICT", error: "The dictation changed since it was read.", current: now ?? null }, 409);
    const content = dictationFile(now?.created ?? new Date().toISOString(), body.text);
    await filesPort().makeDir(folder());
    await filesPort().write(fileOf(id), content);
    return c.json({ hash: hashText(content) });
  });

  routes.delete("/:id", async (c) => {
    const id = c.req.param("id");
    if (!ID.test(id)) return c.json({ code: "BAD_ID", error: "That isn't a dictation." }, 400);
    if (!(await filesPort().stat(fileOf(id)))) return c.json({ code: "NOT_FOUND", error: "That dictation is gone." }, 404);
    await filesPort().remove(fileOf(id));
    return c.body(null, 204);
  });

  return routes;
}
