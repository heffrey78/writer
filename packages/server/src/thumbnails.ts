import { IMAGES_DIR, imageType, isVisible, servableImage, sniffImage } from "./files.ts";
import { filesPort, host } from "./ports.ts";

/*
 * The Pictures page's files and thumbnails (#374). The page lists every picture file in images/ with
 * when it last changed, newest first; what uses each one it finds in the model. A thumbnail is made
 * once, by the page (a canvas, the same in a browser and Android's webview), and kept in this device's
 * cache folder (Host.cacheDir), never in the book: keyed by the book, the picture's path, its size and
 * time, and the width, so a changed picture gets a new one.
 */

/** A picture file in images/: its path in the book, its size in bytes, and when it last changed. */
export interface PictureFile {
  path: string;
  size: number;
  modified: number;
}

/** Every picture file in images/ (JPEG, PNG, GIF, WebP…), hidden files left out, newest first. */
export async function pictureFiles(root: string): Promise<PictureFile[]> {
  const files = filesPort();
  const out: PictureFile[] = [];
  for (const entry of await files.list(files.join(root, IMAGES_DIR), { recursive: true })) {
    const path = `${IMAGES_DIR}/${entry.path}`;
    if (entry.kind !== "file" || !isVisible(path) || !imageType(path)) continue;
    const info = await files.stat(files.join(root, IMAGES_DIR, ...entry.path.split("/")));
    if (info?.kind === "file") out.push({ path, size: info.size, modified: Math.round(info.mtimeMs) });
  }
  return out.sort((a, b) => b.modified - a.modified || a.path.localeCompare(b.path));
}

/** The widths a thumbnail is made at: the grid's, and its double for a sharp screen. */
export const THUMBNAIL_WIDTHS = [192, 384] as const;
/** A thumbnail is small: anything bigger isn't one. */
export const MAX_THUMBNAIL_BYTES = 512 * 1024;

const hex = (bytes: ArrayBuffer) => [...new Uint8Array(bytes)].map((b) => b.toString(16).padStart(2, "0")).join("");

/** Where the thumbnail of the picture at `path`, as it is now, is kept; undefined if it isn't a picture there. */
async function thumbnailFile(root: string, path: string, width: number): Promise<string | undefined> {
  const image = await servableImage(root, path);
  if (!image) return undefined;
  const key = `${root}\n${path}\n${image.size}\n${Math.round(image.mtimeMs)}\n${width}`;
  const digest = hex(await crypto.subtle.digest("SHA-256", new TextEncoder().encode(key)));
  return filesPort().join(host().cacheDir(), "thumbnails", digest.slice(0, 2), `${digest}.jpg`);
}

/** The thumbnail kept for the picture at `path`, if it's been made; undefined if not (or the picture's gone). */
export async function readThumbnail(root: string, path: string, width: number): Promise<Uint8Array | undefined> {
  const file = await thumbnailFile(root, path, width);
  return file ? filesPort().read(file) : undefined;
}

/** Keep `bytes` (a JPEG the page made) as the thumbnail of the picture at `path`. False if the picture's gone. */
export async function keepThumbnail(root: string, path: string, width: number, bytes: Uint8Array): Promise<boolean> {
  if (sniffImage(bytes)?.ext !== ".jpg") throw new ThumbnailError("A thumbnail is a JPEG.");
  if (bytes.length > MAX_THUMBNAIL_BYTES) throw new ThumbnailError("That's too big for a thumbnail.");
  const file = await thumbnailFile(root, path, width);
  if (!file) return false;
  await filesPort().write(file, bytes);
  return true;
}

export class ThumbnailError extends Error {}

/** The width asked for, as one of THUMBNAIL_WIDTHS; undefined for any other. */
export const thumbnailWidth = (raw: string | undefined): number | undefined => THUMBNAIL_WIDTHS.find((w) => String(w) === raw);
