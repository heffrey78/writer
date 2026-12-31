import type { Context, Hono } from "hono";
import { bodyLimit } from "hono/body-limit";
import { vocabulary } from "@writer/core";
import { body, operation, type Env } from "./bible-routes.ts";
import { FileError, IMAGES_DIR, MAX_IMAGE_BYTES, servableImage } from "./files.ts";
import type { Library } from "./library.ts";
import { PictureOperations, type PictureTarget } from "./picture-operations.ts";
import { filesPort } from "./ports.ts";
import { keepThumbnail, MAX_THUMBNAIL_BYTES, pictureFiles, readThumbnail, ThumbnailError, thumbnailWidth } from "./thumbnails.ts";

/*
 * Pictures (heffrey78/gh-writer#168, heffrey78/gh-writer#203): the bible's portraits, the book's cover and the prose's pictures, in images/.
 *
 * GET  /:id/images/<path>                         the image at images/<path>, with its media type; ETag, revalidated each time
 * PUT  /:id/bible/entities/:entity/picture?base=&focus=x,y&recrop=1   the image's bytes (JPEG or PNG) → { file, image, commit }
 * POST /:id/bible/entities/:entity/picture/delete  { base } → { file, commit }
 * PUT  /:id/cover                                 the image's bytes → { cover, commit }
 * POST /:id/cover/delete                          → { commit }
 * PUT  /:id/images?name=                          a picture for the prose (heffrey78/gh-writer#203): the bytes → { path }, images/<name>.jpg or .png
 * POST /:id/pictures/copy     { path, alt, to: { kind, id }, width?, height? } → { file, commit, files }: Copy to… (#372)
 * POST /:id/pictures/delete   { path } → { uses, commit, files }: Delete from the book, every use and the file
 * PUT  /:id/pictures?description=&name=   a picture nothing shows yet (#530): the bytes → { path, commit, files }
 * POST /:id/pictures/describe { path, description } → { commit, files }: what a picture nothing describes shows (D36)
 * POST /:id/pictures/replace  { from, to } → { commit, files }: Replace…, everywhere it's used, with a picture just added
 * GET  /:id/pictures                       → { pictures: [{ path, size, modified }] }: every picture file in images/, newest first (#374)
 * GET  /:id/thumbnails/<path>?w=192|384    its thumbnail from this device's cache, or 404 NOT_MADE: the page makes it
 * PUT  /:id/thumbnails/<path>?w=192|384    a JPEG the page made, kept in the cache (never in the book) → 204
 *
 * Uploads are refused over GitHub's 100 MB limit before they're read (413 TOO_LARGE), and anything but
 * JPEG or PNG bytes is 400 BAD_REQUEST. The app resizes pictures before sending them.
 */
export function imageRoutes(routes: Hono<Env>, library: Library): void {
  routes.get("/:id/images/*", async (c) => {
    const raw = new URL(c.req.url).pathname;
    let path: string;
    try {
      path = `${IMAGES_DIR}/${decodeURIComponent(raw.slice(raw.indexOf("/images/") + "/images/".length))}`;
    } catch {
      return c.json({ code: "BAD_PATH", error: "The path isn't valid percent-encoding." }, 400);
    }
    try {
      const image = await servableImage(c.var.ws.root, path);
      if (!image) return c.json({ code: "NOT_FOUND", error: `No image "${path}".` }, 404);
      const etag = `"${image.size.toString(36)}-${Math.round(image.mtimeMs).toString(36)}"`;
      const headers = { etag, "cache-control": "no-cache", "x-content-type-options": "nosniff" };
      if (c.req.header("if-none-match") === etag) return new Response(null, { status: 304, headers });
      // Gone since it was found: as if it had never been.
      const bytes = await filesPort().read(image.full);
      if (!bytes) return c.json({ code: "NOT_FOUND", error: `No image "${path}".` }, 404);
      return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { ...headers, "content-type": image.type, "content-length": String(image.size) } });
    } catch (e) {
      if (!(e instanceof FileError)) throw e;
      return c.json({ code: e.code, error: e.message }, e.code === "TOO_LARGE" ? 413 : 400);
    }
  });

  const upload = bodyLimit({
    maxSize: MAX_IMAGE_BYTES,
    onError: (c) => c.json({ code: "TOO_LARGE", error: `The image is larger than GitHub's 100 MB limit, so it can't be kept in the ${vocabulary(c.var.ws.kind).book.one}.` }, 413),
  });

  routes.put("/:id/bible/entities/:entity/picture", upload, async (c) => {
    const focus = parseFocus(c.req.query("focus"));
    if (focus === null) return c.json({ code: "BAD_REQUEST", error: "focus is x,y: two fractions from 0 to 1." }, 400);
    const bytes = await bytesOf(c);
    return operation(c, () => c.var.ws.bible.setPicture(c.req.param("entity"), c.req.query("base") ?? "", bytes, focus, { recrop: c.req.query("recrop") === "1" }));
  });
  routes.post("/:id/bible/entities/:entity/picture/delete", async (c) => {
    const { base } = await body(c);
    return operation(c, () => c.var.ws.bible.removePicture(c.req.param("entity"), String(base ?? "")));
  });

  // Not committed on its own: the scene naming it is saved next, and the two are committed together.
  routes.put("/:id/images", upload, async (c) => {
    const bytes = await bytesOf(c);
    try {
      return c.json(await c.var.ws.addPicture(c.req.query("name") ?? "", bytes));
    } catch (e) {
      if (!(e instanceof FileError)) throw e;
      return c.json({ code: e.code === "TOO_LARGE" ? e.code : "BAD_REQUEST", error: e.message }, e.code === "TOO_LARGE" ? 413 : 400);
    }
  });

  // The picture menu (#372): each one commit, undone as one (POST /:id/bible/undo).
  routes.get("/:id/pictures", async (c) => c.json({ pictures: await pictureFiles(c.var.ws.root) }));

  // The picture's path after /thumbnails/, and the width asked for: a 400 answered for either that isn't one.
  const thumbnail = (c: Context<Env>): { path: string; width: number } | Response => {
    const raw = new URL(c.req.url).pathname;
    const width = thumbnailWidth(c.req.query("w"));
    if (!width) return c.json({ code: "BAD_REQUEST", error: "w is 192 or 384." }, 400);
    try {
      return { path: `${IMAGES_DIR}/${decodeURIComponent(raw.slice(raw.indexOf("/thumbnails/") + "/thumbnails/".length))}`, width };
    } catch {
      return c.json({ code: "BAD_PATH", error: "The path isn't valid percent-encoding." }, 400);
    }
  };
  const failed = (c: Context<Env>, e: unknown) => {
    if (e instanceof FileError) return c.json({ code: e.code, error: e.message }, e.code === "TOO_LARGE" ? 413 : 400);
    if (e instanceof ThumbnailError) return c.json({ code: "BAD_REQUEST", error: e.message }, 400);
    throw e;
  };
  routes.get("/:id/thumbnails/*", async (c) => {
    const at = thumbnail(c);
    if (at instanceof Response) return at;
    try {
      const bytes = await readThumbnail(c.var.ws.root, at.path, at.width);
      if (!bytes) return c.json({ code: "NOT_MADE", error: "No thumbnail of it yet." }, 404);
      return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": "image/jpeg", "cache-control": "no-cache", "x-content-type-options": "nosniff" } });
    } catch (e) {
      return failed(c, e);
    }
  });
  routes.put(
    "/:id/thumbnails/*",
    bodyLimit({ maxSize: MAX_THUMBNAIL_BYTES, onError: (c) => c.json({ code: "TOO_LARGE", error: "That's too big for a thumbnail." }, 413) }),
    async (c) => {
      const at = thumbnail(c);
      if (at instanceof Response) return at;
      try {
        if (!(await keepThumbnail(c.var.ws.root, at.path, at.width, await bytesOf(c)))) return c.json({ code: "NOT_FOUND", error: `No image "${at.path}".` }, 404);
        return c.body(null, 204);
      } catch (e) {
        return failed(c, e);
      }
    },
  );

  const pictures = (c: { var: Env["Variables"] }) => new PictureOperations(c.var.ws.bible);
  const size = (v: unknown) => (typeof v === "number" && Number.isFinite(v) && v > 0 ? v : undefined);
  routes.post("/:id/pictures/copy", async (c) => {
    const { path, alt, to, width, height } = await body(c);
    const w = size(width), h = size(height);
    return operation(c, () => pictures(c).copy(path, alt, to as PictureTarget, { ...(w ? { width: w } : {}), ...(h ? { height: h } : {}) }));
  });
  routes.post("/:id/pictures/delete", async (c) => {
    const { path } = await body(c);
    return operation(c, () => pictures(c).delete(path));
  });
  routes.put("/:id/pictures", upload, async (c) => {
    const bytes = await bytesOf(c);
    return operation(c, () => pictures(c).add(bytes, { description: c.req.query("description") ?? "", name: c.req.query("name") ?? "" }), 201);
  });
  routes.post("/:id/pictures/describe", async (c) => {
    const { path, description } = await body(c);
    return operation(c, () => pictures(c).describe(path, description));
  });
  routes.post("/:id/pictures/replace", async (c) => {
    const { from, to } = await body(c);
    return operation(c, () => pictures(c).replace(from, to));
  });

  // The library shelf shows the cover: its entry is read again after each change.
  routes.put("/:id/cover", upload, async (c) => {
    const bytes = await bytesOf(c);
    return operation(c, async () => {
      const result = await c.var.ws.bible.setCover(bytes);
      await library.refresh(c.req.param("id"));
      return result;
    });
  });
  routes.post("/:id/cover/delete", async (c) =>
    operation(c, async () => {
      const result = await c.var.ws.bible.removeCover();
      await library.refresh(c.req.param("id"));
      return result;
    }),
  );
}

async function bytesOf(c: Context): Promise<Uint8Array> {
  return new Uint8Array(await c.req.arrayBuffer());
}

/** "0.5,0.3" → [0.5, 0.3]; none → undefined; anything else → null. */
function parseFocus(text: string | undefined): [number, number] | undefined | null {
  if (text === undefined || text === "") return undefined;
  const parts = text.split(",").map((p) => (p.trim() === "" ? NaN : Number(p)));
  return parts.length === 2 && parts.every((n) => Number.isFinite(n) && n >= 0 && n <= 1) ? [parts[0]!, parts[1]!] : null;
}
