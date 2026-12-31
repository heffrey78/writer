import { describedByUse, type PictureUse } from "@writer/core";
import { fileName, type PictureRef } from "./actions.ts";

/* What the Pictures page (#374) shows of a picture, and how its choices narrow them: apart from the page, as plain functions. */

/** A picture on the page: its file, what it's called, and where it's used. */
export interface GalleryPicture extends PictureRef {
  /** Its version (size and time), for its URLs. */
  version: string;
  modified: number;
  uses: PictureUse[];
  /** The tags of the notes that show it. */
  tags: string[];
}

/** Where a picture can be used, as the page's filters name them: a module's files by their type (board), or nowhere. */
export type Where = "note" | "piece" | "entry" | "unused" | `file:${string}`;

/** Whether its description is its own (D36), to change on the page: one a text or a board describes is described there. */
export const describedHere = (uses: readonly PictureUse[] | undefined): boolean => !uses?.some(describedByUse);
const whereOf = (u: PictureUse): Where | undefined => (u.kind === "note" || u.kind === "piece" || u.kind === "entry" ? u.kind : u.kind === "file" && u.type ? `file:${u.type}` : undefined);

/** The pictures that match the page's choices, in the order given. */
export function filterGallery(pictures: GalleryPicture[], { where, tag, q }: { where: readonly string[]; tag: string; q: string }): GalleryPicture[] {
  const words = q.trim().toLowerCase().split(/\s+/).filter(Boolean);
  return pictures.filter((p) => {
    if (where.length && !(p.uses.length ? p.uses.some((u) => where.includes(whereOf(u) ?? "")) : where.includes("unused"))) return false;
    if (tag && !p.tags.includes(tag)) return false;
    const text = [p.alt, p.caption ?? "", ...p.uses.map((u) => u.alt ?? ""), fileName(p.path)].join(" ").toLowerCase();
    return words.every((w) => text.includes(w));
  });
}

