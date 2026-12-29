import type { TextFile } from "@writer/client";
import type { Book } from "@writer/core";
import { splitSceneFile } from "@writer/editor";
import { api } from "../api.ts";

/*
 * Putting words into a book's file (#259, #205, #478): at the start or the end of a piece, a note or a task, the
 * rest of the file as it is, byte for byte. Written as autosave writes, only over the file as read:
 * changed meanwhile (typed into in another window), the words go into what's there now, so no word
 * of either is lost.
 */

export type Where = "start" | "end";

/** `content` (a piece's or a note's file) with `markdown` at its text's start or end: its front matter untouched. */
export function withWords(content: string, markdown: string, where: Where): string {
  const words = markdown.trim();
  if (!words) return content;
  const { frontMatter, body } = splitSceneFile(content);
  if (!body.trim()) return `${frontMatter}${frontMatter && !frontMatter.endsWith("\n") ? "\n" : ""}${words}\n`;
  if (where === "end") return `${content.trimEnd()}\n\n${words}\n`;
  // At the start: after any blank lines the front matter leaves, before the first words.
  const lead = /^\s*/.exec(body)![0];
  return `${frontMatter}${lead}${words}\n\n${body.slice(lead.length)}`;
}

/** Write `markdown` into the book's file `path`, at `where`, over the file as it is when it's written. */
export async function addToFile(bookId: string, path: string, markdown: string, where: Where): Promise<void> {
  let file: TextFile | null = await api.readFile(bookId, path);
  for (let tries = 0; file && tries < 5; tries++) {
    const written = await api.writeFile(bookId, path, withWords(file.content, markdown, where), file.hash);
    if (written.ok) return;
    file = written.current;
  }
  throw new Error(file ? "The file kept changing as the words were added to it." : "That file is gone.");
}

/** The book as the engine has it now. */
export const bookNow = async (bookId: string) => (await api.novel<Book>(bookId)).novel;

/** `markdown` at the end of the note `noteId` (#205). Its ID. */
export async function addToNote(bookId: string, noteId: string, markdown: string): Promise<string> {
  const note = (await bookNow(bookId)).notes.find((n) => n.id === noteId);
  if (!note) throw new Error("That note is gone.");
  await addToFile(bookId, note.file, markdown, "end");
  return noteId;
}

/** `markdown` at the end of the task `taskId`'s details (#478). */
export async function addToTask(bookId: string, taskId: string, markdown: string): Promise<void> {
  const task = (await bookNow(bookId)).tasks.find((t) => t.id === taskId);
  if (!task) throw new Error("It's gone from the book.");
  await addToFile(bookId, task.file, markdown, "end");
}

/** `markdown` at `where` in the piece `pieceId`. */
export async function addToPiece(bookId: string, pieceId: string, markdown: string, where: Where): Promise<void> {
  const piece = (await bookNow(bookId)).pieces.find((p) => p.id === pieceId);
  if (!piece) throw new Error("That piece is gone.");
  await addToFile(bookId, piece.file, markdown, where);
}
