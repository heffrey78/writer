import { isDay, todayOf, type Day } from "@writer/core";
import { Hono, type Context } from "hono";
import { body, operation, type Env } from "./bible-routes.ts";
import type { Library } from "./library.ts";
import { OperationError } from "./operations.ts";
import { agenda, applyPendingTicks, knownZone, listSnoozes, shelfDue, shelfReminders, snooze, standingOf, unsnooze, type TaskFields } from "./tasks.ts";
import type { Workspaces } from "./workspace.ts";

/*
 * A book's tasks (D26, #306). In a gh-writer novel (format 1 or 2) each is 409 NEEDS_MIGRATION.
 * `today` is the device's date (YYYY-MM-DD), the engine's own when it's left out; it's never stored.
 *
 * GET   /:id/tasks?today=                → { tasks, hashes, ticks, log, agenda: { now, next, anyTime } }: each task as core reads it,
 *                                          its file's hash (a change's base), the ticks by task, the log's hash (null: none yet), and what's due
 * GET   /:id/tasks/:task?today=          → { task, hash, ticks, standing? }: standing for a repeating task (now, missed, next)
 * POST  /:id/tasks                       { title?, due?, repeat?, until?, at?, remind?, kind?, piece?, quote?, entries?, body?, id? } → 201 { id, file, hash, files }
 * PATCH /:id/tasks/:task                 { changes: { …fields, null removes one; body: the prose }, base? } → { file, hash, files }: a new title moves the file
 * POST  /:id/tasks/:task/tick            { on?, skipped? } → { file, hash, files }: on is the occurrence's day (a repeating task's, required),
 *                                          or the day a one-off was done (today by default); files is empty when it was ticked already
 * POST  /:id/tasks/:task/untick          { on? } → { file, hash, files }
 * POST  /:id/tasks/:task/delete          { base? } → { file, removed, files }: removed is the file's text, for an Undo (PUT /files with base null)
 * The prose is saved as a note's is, by PUT /:id/files/tasks/<file>. Changes are committed with the next background commit.
 * Refusals: 400 BAD_REQUEST, 404 NOT_FOUND, 409 STALE { path }, 409 NEEDS_MIGRATION.
 */
export function taskRoutes(routes: Hono<Env>): void {
  const store = (c: Context<Env>) => c.var.ws.tasks;
  routes.get("/:id/tasks", (c) =>
    operation(c, async () => {
      const today = todayIn(c.req.query("today"));
      const { tasks, hashes, ticks, log } = await store(c).list();
      return { tasks, hashes, ticks, log: log.hash, agenda: agenda({ tasks, ticks }, today) };
    }),
  );
  routes.get("/:id/tasks/:task", (c) =>
    operation(c, async () => {
      const today = todayIn(c.req.query("today"));
      const { tasks, hashes, ticks } = await store(c).list();
      const task = tasks.find((t) => t.id === c.req.param("task"));
      if (!task) throw new OperationError("NOT_FOUND", `No task “${c.req.param("task")}”.`);
      const standing = standingOf(task, ticks, today);
      return { task, hash: hashes[task.file], ticks: Object.hasOwn(ticks, task.id) ? ticks[task.id] : [], ...(standing ? { standing } : {}) };
    }),
  );
  routes.post("/:id/tasks", async (c) => {
    const { id, ...fields } = await body(c);
    return operation(c, () => store(c).create(fields as TaskFields, id === undefined ? undefined : String(id)), 201);
  });
  routes.patch("/:id/tasks/:task", async (c) => {
    const { changes, base } = await body(c);
    return operation(c, () => store(c).update(c.req.param("task"), (changes ?? {}) as TaskFields, typeof base === "string" ? base : undefined));
  });
  routes.post("/:id/tasks/:task/tick", async (c) => {
    const { on, skipped } = await body(c);
    return operation(c, () => store(c).tick(c.req.param("task"), { ...(typeof on === "string" ? { on } : {}), skipped: skipped === true }));
  });
  routes.post("/:id/tasks/:task/untick", async (c) => {
    const { on } = await body(c);
    return operation(c, () => store(c).untick(c.req.param("task"), typeof on === "string" ? { on } : {}));
  });
  routes.post("/:id/tasks/:task/delete", async (c) => {
    const { base } = await body(c);
    return operation(c, () => store(c).delete(c.req.param("task"), typeof base === "string" ? base : undefined));
  });
}

/*
 * Tasks across the shelf, and what's kept on this device only (in the config folder, never in a book):
 *
 * GET    /api/tasks/due?today=                         → { books: [{ book, title, kind, now: [{ task, title, day, overdue?, missed?, ticked?, skipped? }] }] }:
 *                                                        each book that keeps tasks and has something due now
 * GET    /api/tasks/reminders?zone=&from=&limit=       → { reminders: [{ book, task, title, occurrence, wall, instant, zone?, snoozed? }] }, soonest first:
 *                                                        reminders after `from` (ms; now by default, earlier for what passed while closed),
 *                                                        made instants in `zone` (the device's IANA zone, required), up to `limit` (20; at most 200)
 * POST   /api/tasks/pending                            → { ticked, dropped: [{ …, reason }], kept }: ticks kept on the device by a notification's Done, written into their books
 * GET    /api/tasks/snoozes                            → { snoozes: [{ book, task, on, until }] }
 * PUT    /api/tasks/snoozes                            { book, task, on, until } → { snooze }: a reminder put off till `until` (ms)
 * DELETE /api/tasks/snoozes/:book/:task/:on            → { removed }: false when there was none
 */
export function shelfTaskRoutes(library: Library, workspaces: Workspaces): Hono {
  const routes = new Hono();
  routes.get("/due", (c) => operation(c, async () => ({ books: await shelfDue(library, todayIn(c.req.query("today"))) })));
  routes.get("/reminders", (c) =>
    operation(c, async () => {
      const zone = c.req.query("zone");
      if (!knownZone(zone)) throw new OperationError("BAD_REQUEST", "Give the device's time zone (zone=Europe/Stockholm).");
      const from = number(c.req.query("from"), Date.now());
      const limit = Math.min(200, Math.max(1, Math.floor(number(c.req.query("limit"), 20))));
      return { reminders: await shelfReminders(library, { from, zone, limit }) };
    }),
  );
  routes.post("/pending", (c) => operation(c, () => applyPendingTicks(workspaces)));
  routes.get("/snoozes", (c) => operation(c, async () => ({ snoozes: await listSnoozes() })));
  routes.put("/snoozes", async (c) => {
    const { book, task, on, until } = await body(c);
    return operation(c, async () => {
      const s = { book: String(book ?? ""), task: String(task ?? ""), on: String(on ?? ""), until: Number(until) };
      await snooze(s);
      return { snooze: s };
    });
  });
  // Taken back twice (the page and the notification both), it's gone once: not an error.
  routes.delete("/snoozes/:book/:task/:on", async (c) => c.json({ removed: await unsnooze({ book: c.req.param("book"), task: c.req.param("task"), on: c.req.param("on") }) }));
  return routes;
}

/** `today` from the query, or the engine's own date. */
function todayIn(raw: string | undefined): Day {
  if (raw === undefined || raw === "") return todayOf(new Date());
  if (!isDay(raw)) throw new OperationError("BAD_REQUEST", `today is a day (YYYY-MM-DD), not “${raw}”.`);
  return raw;
}

function number(raw: string | undefined, fallback: number): number {
  if (raw === undefined || raw === "") return fallback;
  const n = Number(raw);
  if (!Number.isFinite(n)) throw new OperationError("BAD_REQUEST", `“${raw}” isn't a number.`);
  return n;
}
