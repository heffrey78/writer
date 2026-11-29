import { kindOf } from "@writer/core";
import { Hono, type Context } from "hono";
import { streamSSE } from "hono/streaming";
import { FileError, imageVersion, servableImage } from "./files.ts";
import { GitFailure, gitFailure } from "./git-port/port.ts";
import type { GitHub } from "./github.ts";
import { LibraryError, type Library } from "./library.ts";
import type { Workspaces } from "./workspace.ts";
import { bookSource, filesPort, host } from "./ports.ts";

/**
 * GET    /api/library        { novels, notices, folder, ghWriter, kinds, strays }: folder is where new novels and clones go, ~ for home;
 *                             kinds are the kinds of book New can start ({ key, label }, the Novel first);
 *                             each novel with its cover's version, when it has one, and its kind and the kind's
 *                             modules (kind, modules) where it's of one this Writer ships; ghWriter, the books in
 *                             gh-writer's library that aren't here, to offer to bring in; strays, the books in the books
 *                             folder that aren't on the shelf ({ path, title }), to add back or delete (#98)
 * GET    /api/library/:id/cover  the novel's cover image, for the shelf (without opening the novel)
 * POST   /api/library        { path } → 201 { novel }
 * POST   /api/library/new    { kind?, title, author?, path?, identity?: { name, email } } → 201 { novel }: a book of the kind (a novel by default), from its template
 * DELETE /api/library/:id    forget a novel (its folder stays) → 204
 * GET    /api/library/unsynced?path=  what deleting the book would lose → { onGitHub, changes, versions }
 * POST   /api/library/delete { path } delete a book on the shelf, or a stray: its folder and its place on the shelf → 204
 * POST   /api/library/gh-writer  add the books in gh-writer's library that aren't here (#2) → { added, failed }
 * POST   /api/library/clone  { repo, path? } → an event stream: "progress"…, then "done" { novel } or "error"
 */
export function libraryRoutes(library: Library, github?: GitHub, workspaces?: Workspaces): Hono {
  const routes = new Hono();

  // Each cover with its version, so the shelf shows a replaced one anew.
  routes.get("/", async (c) => {
    const novels = await Promise.all(
      (await library.list()).map(async (n) => {
        const coverVersion = await imageVersion(n.path, n.cover);
        // Its kind's modules, for what they offer on its tile (Today's entry): read from its manifest.
        const kind = await kindOf(bookSource(n.path)).catch(() => undefined);
        return { ...n, ...(coverVersion ? { coverVersion } : {}), ...(kind ? { kind: kind.key, modules: [...(kind.modules ?? [])] } : {}) };
      }),
    );
    return c.json({ novels, notices: library.notices, folder: host().shown(library.cloneDir), ghWriter: await library.ghWriterBooks(), kinds: await library.kinds(), strays: await library.strays() });
  });

  // Read straight from the folder: opening the novel for this would start syncing every book on the shelf.
  routes.get("/:id/cover", async (c) => {
    const entry = library.get(c.req.param("id"));
    if (!entry?.cover) return c.json({ code: "NOT_FOUND", error: "That book has no cover." }, 404);
    try {
      const image = await servableImage(entry.path, entry.cover);
      if (!image) return c.json({ code: "NOT_FOUND", error: `No image "${entry.cover}".` }, 404);
      const bytes = await filesPort().read(image.full);
      if (!bytes) return c.json({ code: "NOT_FOUND", error: `No image "${entry.cover}".` }, 404);
      return new Response(bytes as Uint8Array<ArrayBuffer>, { headers: { "content-type": image.type, "cache-control": "no-cache", "x-content-type-options": "nosniff" } });
    } catch (e) {
      if (!(e instanceof FileError)) throw e;
      return c.json({ code: e.code, error: e.message }, 400);
    }
  });

  routes.post("/new", async (c) => {
    const body = await jsonBody(c);
    const identity = body?.identity as { name?: unknown; email?: unknown } | undefined;
    const text = (v: unknown) => v === undefined || typeof v === "string";
    if (
      typeof body?.title !== "string" ||
      !body.title.trim() ||
      !text(body.author) ||
      !text(body.path) ||
      !text(body.kind) ||
      (identity !== undefined && (typeof identity?.name !== "string" || !identity.name.trim() || typeof identity.email !== "string" || !identity.email.trim()))
    ) {
      return c.json({ code: "BAD_REQUEST", error: "Send { kind?, set?, title, author?, path?, identity?: { name, email } }." }, 400);
    }
    const author = (body.author as string | undefined)?.trim();
    const path = (body.path as string | undefined)?.trim();
    try {
      const novel = await library.create({
        ...(typeof body.kind === "string" ? { kind: body.kind } : {}),
        ...(typeof body.set === "string" && body.set ? { set: body.set } : {}),
        title: body.title.trim(),
        ...(author ? { author } : {}),
        ...(path ? { into: path } : {}),
        ...(identity ? { identity: { name: (identity.name as string).trim(), email: (identity.email as string).trim() } } : {}),
      });
      return c.json({ novel }, 201);
    } catch (e) {
      return failure(c, e);
    }
  });

  routes.post("/", async (c) => {
    const body = await jsonBody(c);
    if (typeof body?.path !== "string" || !body.path) return c.json({ code: "BAD_REQUEST", error: "Send { path }: the book's folder." }, 400);
    try {
      return c.json({ novel: await library.add(body.path) }, 201);
    } catch (e) {
      return failure(c, e);
    }
  });

  routes.delete("/:id", async (c) => (await library.remove(c.req.param("id")) ? c.body(null, 204) : c.json({ code: "UNKNOWN_NOVEL", error: "No such book." }, 404)));

  routes.get("/unsynced", async (c) => {
    const path = c.req.query("path");
    if (!path) return c.json({ code: "BAD_REQUEST", error: "Send ?path: the book's folder." }, 400);
    try {
      return c.json(await library.unsynced(path));
    } catch (e) {
      return failure(c, e);
    }
  });

  routes.post("/delete", async (c) => {
    const body = await jsonBody(c);
    if (typeof body?.path !== "string" || !body.path) return c.json({ code: "BAD_REQUEST", error: "Send { path }: the book's folder." }, 400);
    try {
      // Closed first: its watcher, sync and committer would work on a folder that's going.
      const entry = (await library.list()).find((n) => n.path === body.path);
      if (entry) await workspaces?.closeBook(entry.id);
      await library.deleteBook(body.path);
      return c.body(null, 204);
    } catch (e) {
      return failure(c, e);
    }
  });

  routes.post("/gh-writer", async (c) => c.json(await library.importGhWriter()));

  routes.post("/clone", async (c) => {
    const body = await jsonBody(c);
    if (typeof body?.repo !== "string" || !body.repo || (body.path !== undefined && typeof body.path !== "string")) {
      return c.json({ code: "BAD_REQUEST", error: "Send { repo, path? }: owner/name or a URL, and optionally the folder to clone into." }, 400);
    }
    const { repo, path } = body as { repo: string; path?: string };
    return streamSSE(c, async (stream) => {
      const abort = new AbortController();
      stream.onAbort(() => abort.abort());
      let last = "";
      try {
        const novel = await library.clone(repo, {
          ...(path ? { into: path } : {}),
          ...(github ? { auth: (url: string) => github.gitAuth(url) } : {}),
          signal: abort.signal,
          onProgress: ({ stage, progress, processed, total }) => {
            // git repeats lines while it works: send only what changed.
            const key = `${stage}:${progress}`;
            if (key === last) return;
            last = key;
            void stream.writeSSE({ event: "progress", data: JSON.stringify({ stage, progress, processed, total }) });
          },
        });
        await stream.writeSSE({ event: "done", data: JSON.stringify({ novel }) });
      } catch (e) {
        const { code, error, detail } = describe(e);
        await stream.writeSSE({ event: "error", data: JSON.stringify({ code, error, ...(detail ? { detail } : {}) }) });
      }
    });
  });

  return routes;
}

async function jsonBody(c: Context): Promise<Record<string, unknown> | undefined> {
  const body: unknown = await c.req.json().catch(() => undefined);
  return typeof body === "object" && body !== null ? (body as Record<string, unknown>) : undefined;
}

function describe(e: unknown): { code: string; error: string; detail?: string } {
  if (e instanceof LibraryError) return { code: e.code, error: e.message };
  const failure = e instanceof GitFailure ? e : gitFailure("GIT", e instanceof Error ? e.message : String(e));
  return { code: failure.code, error: failure.message, ...(failure.detail ? { detail: failure.detail } : {}) };
}

function failure(c: Context, e: unknown): Response {
  if (!(e instanceof LibraryError) && !(e instanceof GitFailure)) throw e;
  return c.json(describe(e), e instanceof LibraryError && e.code === "UNKNOWN_NOVEL" ? 404 : 400);
}

