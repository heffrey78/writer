import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { dayNumber, dayOf, DONE_HEADER, kindByKey, loadBook, readLog, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import fc from "fast-check";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import { createServer, hashText, Library, NovelWorkspace, sessionCookie } from "../src/index.ts";
import { memoryFilesPort, setPorts, type GitPort, type Host } from "../src/engine-index.ts";
import { useNodePorts } from "../src/node-ports.ts";
import { agenda, readTasks, TaskStore } from "../src/tasks.ts";
import { asFormat2, bookRepo, fakeClock, gitIn, novelRepo, scratch } from "./fixtures.ts";
import { send } from "./http.ts";

/** The engine's task store (D26, #306): tasks made, changed, ticked and unticked through the files port. */

const JOURNAL = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const ENTRY = "ent_30sep0";
const MIRA = "per_m1ra00";

let fresh: (name: string) => string;
let cleanUp: () => void;
let tmp: string;
let dir: string;
let ws: NovelWorkspace;

beforeAll(() => ({ fresh, cleanUp, tmp } = scratch("tasks")));
afterAll(() => cleanUp());

beforeEach(async () => {
  dir = bookRepo(fresh("journal"), JOURNAL);
  ws = await NovelWorkspace.open(dir, { commit: { schedule: fakeClock().schedule }, sync: false });
});
afterEach(() => ws.close());

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const write = (path: string, text: string) => {
  mkdirSync(join(dir, path, ".."), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const hash = (path: string) => hashText(readFileSync(join(dir, path)));
const status = () => gitIn(dir, "status", "--porcelain").trim();

/** A task written by hand: a comment, a quoted title with a comment after it, CRLF-free but otherwise as a person writes. */
const HAND = "tasks/tide-tables.md";
const HAND_TEXT = "---\n# Kept by hand\nid: task_h4nd00\ntitle: 'Tide tables'   # from the almanac\nstatus: open\ndue: 2026-12-05\n---\nThe flood needs a real spring tide.\n";
const DAILY = "tasks/morning-pages.md";
const DAILY_TEXT = "---\nid: task_m0rn1n\ntitle: Morning pages\ndue: 2026-12-01\nrepeat: daily\n---\nThree pages, longhand.\n";

describe("making and changing tasks", () => {
  it("makes a task from its title, in the format's words, left for the committer's next commit", async () => {
    const made = await ws.tasks.create({ title: "Check the tide tables", due: "2026-12-05", at: "09:00", remind: ["30 minutes before", "The day before at 6:00"], piece: ENTRY, body: "The almanac in the library." });
    expect(made.id).toMatch(/^task_[0-9a-hjkmnp-tv-z]{6}$/);
    expect(made.file).toBe("tasks/check-the-tide-tables.md");
    const text = read(made.file);
    expect(text).toMatch(
      new RegExp(
        `^---\\nid: ${made.id}\\ntitle: Check the tide tables\\ndue: 2026-12-05\\nat: "09:00"\\nremind:\\n  - 30 min before\\n  - the day before at 06:00\\npiece: ${ENTRY}\\ncreated: \\d{4}-\\d\\d-\\d\\dT\\d\\d:\\d\\d:\\d\\d\\n---\\n\\nThe almanac in the library\\.\\n$`,
      ),
    );
    expect(made.hash).toBe(hash(made.file));
    // Not committed on its own: the background committer's next commit carries it.
    expect(status()).toBe("?? tasks/");
    expect(await ws.committer!.commit()).toMatchObject({ committed: expect.anything() });
    expect(status()).toBe("");
    const book = await loadBook(nodeSource(dir));
    expect(validateBook(book).filter((d) => d.severity === "error")).toEqual([]);
    expect(book.tasks.find((t) => t.id === made.id)).toMatchObject({ due: "2026-12-05", at: 540, piece: ENTRY });
  });

  it("names an untitled task by its ID, and a retry with the same ID gives it back", async () => {
    const made = await ws.tasks.create({ body: "Something to do." }, "task_p1ck00");
    expect(made.file).toBe("tasks/task_p1ck00.md");
    expect(read(made.file)).toMatch(/^---\nid: task_p1ck00\ncreated: [\dT:-]+\n---\n\nSomething to do\.\n$/);
    expect(await ws.tasks.create({ body: "Something to do." }, "task_p1ck00")).toMatchObject({ files: [], file: made.file, id: "task_p1ck00" });
    await expect(ws.tasks.create({}, "char_000000")).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("writes a time fixed to another place quoted, with its zone as written", async () => {
    const made = await ws.tasks.create({ title: "Session", due: "2026-12-06", at: "15:00 America/New_York", remind: "2 hours before" });
    expect(read(made.file)).toContain('at: "15:00 America/New_York"\nremind: 2 hours before\n');
  });

  it("changes only the fields it's given, every other byte of a hand-written file kept", async () => {
    write(HAND, HAND_TEXT);
    const { file, hash: after } = await ws.tasks.update("task_h4nd00", { due: "2026-12-07", repeat: "Every week on Thu,Mon" }, hash(HAND));
    expect(file).toBe(HAND);
    expect(read(HAND)).toBe(HAND_TEXT.replace("due: 2026-12-05", "due: 2026-12-07\nrepeat: on mon, thu"));
    expect(after).toBe(hash(HAND));
    // The prose, as PATCH gives it (the page's autosave writes it through files, as a note's).
    await ws.tasks.update("task_h4nd00", { body: "Spring tide, 1909." });
    expect(read(HAND)).toMatch(/---\n\nSpring tide, 1909\.\n$/);
    await ws.tasks.update("task_h4nd00", { repeat: null });
    expect(read(HAND)).not.toContain("repeat");
  });

  it("moves the file when the title changes, as a note's", async () => {
    write(HAND, HAND_TEXT);
    const { file, files } = await ws.tasks.update("task_h4nd00", { title: "Spring tides" });
    expect(file).toBe("tasks/spring-tides.md");
    expect(files.sort()).toEqual(["tasks/spring-tides.md", HAND]);
    expect(existsSync(join(dir, HAND))).toBe(false);
    expect(read(file)).toBe(HAND_TEXT.replace("'Tide tables'", "'Spring tides'"));
  });

  it("refuses a change over a file changed underneath, and one that makes the task wrong", async () => {
    write(HAND, HAND_TEXT);
    await expect(ws.tasks.update("task_h4nd00", { title: "x" }, "0".repeat(64))).rejects.toMatchObject({ code: "STALE", details: { path: HAND } });
    await expect(ws.tasks.update("task_h4nd00", { repeat: "every blue moon" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.tasks.update("task_h4nd00", { due: "2026-02-30" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.tasks.update("task_h4nd00", { at: "25:00" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.tasks.update("task_h4nd00", { piece: "ent_zzzzzz" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    // A repeat without its due day is what the validator calls wrong: refused, as readTask reports it.
    await expect(ws.tasks.update("task_h4nd00", { due: null, repeat: "daily" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.tasks.update("task_zzzzzz", { title: "x" })).rejects.toMatchObject({ code: "NOT_FOUND" });
    expect(read(HAND)).toBe(HAND_TEXT);
    await ws.tasks.update("task_h4nd00", { entries: [MIRA] });
    expect(read(HAND)).toContain(`entries:\n  - ${MIRA}\n`);
  });

  it("saves the prose as a note's: written over the hash it was read with, refused over a change", async () => {
    write(HAND, HAND_TEXT);
    const typed = HAND_TEXT.replace("a real spring tide.", "a real spring tide, in 1909.");
    expect(await ws.write(HAND, typed, hash(HAND))).toEqual({ ok: true, hash: hashText(typed) });
    expect(await ws.write(HAND, HAND_TEXT, hashText(HAND_TEXT))).toMatchObject({ ok: false, current: { content: typed } });
    expect((await ws.tasks.list()).tasks.find((t) => t.id === "task_h4nd00")?.body).toContain("in 1909.");
    // A field changed meanwhile: the page's next save, over what it read before, is refused.
    await ws.tasks.update("task_h4nd00", { due: "2026-12-06" });
    expect(await ws.write(HAND, typed.replace("1909", "1910"), hashText(typed))).toMatchObject({ ok: false });
  });

  it("deletes a task, giving back its text for an Undo", async () => {
    write(HAND, HAND_TEXT);
    await expect(ws.tasks.delete("task_h4nd00", "0".repeat(64))).rejects.toMatchObject({ code: "STALE" });
    expect(await ws.tasks.delete("task_h4nd00", hash(HAND))).toEqual({ files: [HAND], file: HAND, removed: HAND_TEXT });
    expect(existsSync(join(dir, HAND))).toBe(false);
  });
});

describe("ticking", () => {
  it("ticks a one-off task with its status and done lines only, and unticks it to the same bytes", async () => {
    write(HAND, HAND_TEXT);
    const ticked = await ws.tasks.tick("task_h4nd00", { on: "2026-12-04" });
    expect(ticked.files).toEqual([HAND]);
    expect(read(HAND)).toBe(HAND_TEXT.replace("status: open\ndue: 2026-12-05\n", "status: done\ndue: 2026-12-05\ndone: 2026-12-04\n"));
    // Ticked again: nothing.
    expect((await ws.tasks.tick("task_h4nd00")).files).toEqual([]);
    expect((await ws.tasks.untick("task_h4nd00")).files).toEqual([HAND]);
    expect(read(HAND)).toBe(HAND_TEXT);
    await expect(ws.tasks.tick("task_h4nd00", { skipped: true })).rejects.toMatchObject({ code: "BAD_REQUEST" });
  });

  it("ticks an occurrence with one line of the log, made with its header, and .gitattributes merging it by union", async () => {
    write(DAILY, DAILY_TEXT);
    const first = await ws.tasks.tick("task_m0rn1n", { on: "2026-12-02" });
    expect(first.files.sort()).toEqual([".gitattributes", "tasks/_done.yaml"]);
    expect(read("tasks/_done.yaml")).toBe(`${DONE_HEADER}- { task: task_m0rn1n, on: 2026-12-02 }\n`);
    expect(read(".gitattributes")).toBe("tasks/_done.yaml merge=union\n");
    expect(read(DAILY)).toBe(DAILY_TEXT);

    const before = read("tasks/_done.yaml");
    expect((await ws.tasks.tick("task_m0rn1n", { on: "2026-12-03", skipped: true })).files).toEqual(["tasks/_done.yaml"]);
    expect(read("tasks/_done.yaml")).toBe(`${before}- { task: task_m0rn1n, on: 2026-12-03, skipped: true }\n`);
    // The same occurrence again counts once; done where it was skipped replaces its line.
    expect((await ws.tasks.tick("task_m0rn1n", { on: "2026-12-02" })).files).toEqual([]);
    await ws.tasks.tick("task_m0rn1n", { on: "2026-12-03" });
    expect(read("tasks/_done.yaml")).toBe(`${before}- { task: task_m0rn1n, on: 2026-12-03 }\n`);

    expect((await ws.tasks.untick("task_m0rn1n", { on: "2026-12-02" })).files).toEqual(["tasks/_done.yaml"]);
    expect(read("tasks/_done.yaml")).toBe(`${DONE_HEADER}- { task: task_m0rn1n, on: 2026-12-03 }\n`);
    expect((await ws.tasks.untick("task_m0rn1n", { on: "2026-12-02" })).files).toEqual([]);

    // A day that isn't one of the task's, or none: refused.
    await expect(ws.tasks.tick("task_m0rn1n", { on: "2026-11-30" })).rejects.toMatchObject({ code: "BAD_REQUEST" });
    await expect(ws.tasks.tick("task_m0rn1n")).rejects.toMatchObject({ code: "BAD_REQUEST" });
    expect(read(".gitattributes")).toBe("tasks/_done.yaml merge=union\n");
  });

  it("appends to a log and a .gitattributes edited by hand", async () => {
    write(DAILY, DAILY_TEXT);
    write(".gitattributes", "*.md text");
    write("tasks/_done.yaml", "# my ticks\n- { task: task_m0rn1n, on: 2026-12-01 }");
    await ws.tasks.tick("task_m0rn1n", { on: "2026-12-02" });
    expect(read(".gitattributes")).toBe("*.md text\ntasks/_done.yaml merge=union\n");
    expect(read("tasks/_done.yaml")).toBe("# my ticks\n- { task: task_m0rn1n, on: 2026-12-01 }\n- { task: task_m0rn1n, on: 2026-12-02 }\n");
  });

  it("keeps the log as a model of ticks says, through any ticks and unticks (property)", async () => {
    // On the memory port: the store reaches the disk only through it.
    const root = "/book";
    const files = memoryFilesPort({ [`${root}/book.yaml`]: "schema_version: 3\nkind: journal\nid: jn_000001\ntitle: T\n", [`${root}/${DAILY}`]: DAILY_TEXT });
    setPorts({ git: {} as GitPort, files, host: { configDir: () => "/config" } as Host });
    try {
      await fc.assert(
        fc.asyncProperty(fc.array(fc.record({ tick: fc.boolean(), day: fc.integer({ min: 0, max: 6 }), skipped: fc.boolean() }), { maxLength: 25 }), async (ops) => {
          files.files.delete(`${root}/tasks/_done.yaml`);
          const store = new TaskStore(root, { exclusive: (fn) => fn(), saved: () => {}, kind: () => kindByKey("journal") });
          const model = new Map<string, boolean>();
          for (const op of ops) {
            const on = dayOf(dayNumber("2026-12-01") + op.day);
            const before = new TextDecoder().decode(files.files.get(`${root}/tasks/_done.yaml`) ?? new Uint8Array());
            const had = model.get(on);
            if (op.tick) {
              await store.tick("task_m0rn1n", { on, skipped: op.skipped });
              model.set(on, op.skipped);
            } else {
              await store.untick("task_m0rn1n", { on });
              model.delete(on);
            }
            const now = new TextDecoder().decode(files.files.get(`${root}/tasks/_done.yaml`) ?? new Uint8Array());
            const lines = (text: string) => text.split(/(?<=\n)/).filter(Boolean);
            const others = (text: string) => lines(text).filter((l) => !l.includes(`on: ${on}`));
            // A new tick is one line appended; any other change takes out or replaces that day's line alone.
            if (op.tick && had === undefined) expect(now).toBe(before ? `${before}${lines(now).at(-1)}` : now);
            else expect(others(now)).toEqual(others(before));
            expect(now === "" || now.startsWith(DONE_HEADER)).toBe(true);
            const ticks = readLog(now).ticks["task_m0rn1n"] ?? [];
            expect(new Map(ticks.map((t) => [t.on, t.skipped === true]))).toEqual(model);
          }
        }),
        { numRuns: 40 },
      );
    } finally {
      useNodePorts();
    }
  });
});

describe("what's due", () => {
  it("lists now, next and any time on the device's date, worked out and never stored", async () => {
    write(HAND, HAND_TEXT);
    write(DAILY, DAILY_TEXT);
    write("tasks/someday.md", "---\nid: task_s0meda\ntitle: Someday\n---\n");
    write("tasks/dropped.md", "---\nid: task_dr0p00\nstatus: dropped\ndue: 2026-12-01\n---\n");
    await ws.tasks.tick("task_m0rn1n", { on: "2026-12-04" });
    const book = (await readTasks(dir))!;
    expect(agenda(book, "2026-12-03")).toEqual({
      now: [{ task: "task_m0rn1n", day: "2026-12-03", missed: 2 }],
      next: [
        { task: "task_m0rn1n", day: "2026-12-04", ticked: true },
        { task: "task_h4nd00", day: "2026-12-05" },
        { task: "task_m0rn1n", day: "2026-12-05" },
        ...["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10"].map((day) => ({ task: "task_m0rn1n", day })),
      ],
      anyTime: ["task_s0meda"],
    });
    expect(agenda(book, "2026-12-04").now).toEqual([{ task: "task_m0rn1n", day: "2026-12-04", ticked: true }]);
    expect(agenda(book, "2026-12-06").now).toEqual([
      { task: "task_h4nd00", day: "2026-12-05", overdue: true },
      { task: "task_m0rn1n", day: "2026-12-06", missed: 1 },
    ]);
  });
});

describe("a gh-writer novel", () => {
  it("is refused: its tasks/ isn't read, and nothing is written there", async () => {
    const novel = await NovelWorkspace.open(asFormat2(novelRepo(fresh("novel")), true), { commit: false, sync: false });
    try {
      await expect(novel.tasks.list()).rejects.toMatchObject({ code: "NEEDS_MIGRATION" });
      await expect(novel.tasks.create({ title: "x" })).rejects.toMatchObject({ code: "NEEDS_MIGRATION" });
      expect(existsSync(join(novel.root, "tasks"))).toBe(false);
    } finally {
      await novel.close();
    }
  });
});

describe("two devices", () => {
  it("tick different days between syncs and merge without a conflict, every tick kept", async () => {
    const remote = fresh("remote.git");
    gitIn(tmp, "clone", "-q", "--bare", dir, remote);
    // The task is made on one device and synced, as a writer would.
    write(DAILY, DAILY_TEXT);
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-qm", "Morning pages");
    gitIn(dir, "push", "-q", remote, "HEAD:main");
    const devices = [fresh("laptop"), fresh("phone")];
    const open = [] as NovelWorkspace[];
    try {
      for (const d of devices) {
        gitIn(tmp, "clone", "-q", remote, d);
        open.push(await NovelWorkspace.open(d, { commit: { schedule: fakeClock().schedule }, sync: { schedule: fakeClock().schedule } }));
        // Its first sync, started as it opens, let finish: one still under way would commit the ticks
        // below and push them alongside the other device's push, and one of the two is refused.
        await open.at(-1)!.syncer!.sync();
      }
      const [laptop, phone] = open as [NovelWorkspace, NovelWorkspace];
      // Each device's first tick: both make the log and the .gitattributes line.
      await laptop.tasks.tick("task_m0rn1n", { on: "2026-12-02" });
      await phone.tasks.tick("task_m0rn1n", { on: "2026-12-03" });
      await phone.tasks.tick("task_m0rn1n", { on: "2026-12-02" });
      expect(await laptop.syncer!.sync()).toMatchObject({ state: "synced" });
      expect(await phone.syncer!.sync()).toMatchObject({ state: "synced" });
      expect(await laptop.syncer!.sync()).toMatchObject({ state: "synced" });
      for (const device of open) {
        const { ticks } = await device.tasks.list();
        expect(ticks["task_m0rn1n"]?.map((t) => t.on).sort()).toEqual(["2026-12-02", "2026-12-03"]);
        expect(readFileSync(join(device.root, ".gitattributes"), "utf8")).toBe("tasks/_done.yaml merge=union\n");
      }
      expect(readFileSync(join(laptop.root, "tasks/_done.yaml"), "utf8")).toBe(readFileSync(join(phone.root, "tasks/_done.yaml"), "utf8"));
      // Both devices made the log, and both ticked 2 December: union keeps every line (git may fold the
      // ones they share), and each is still a tick or the header.
      const log = readFileSync(join(laptop.root, "tasks/_done.yaml"), "utf8");
      expect(log.startsWith(DONE_HEADER)).toBe(true);
      expect(readLog(log).diagnostics).toEqual([]);
    } finally {
      await Promise.all(open.map((w) => w.close()));
    }
  });
});

describe("through the server", () => {
  let config: string;
  beforeEach(() => {
    config = fresh("config");
    process.env.WRITER_CONFIG_DIR = config;
  });
  afterEach(() => void delete process.env.WRITER_CONFIG_DIR);

  async function serve(book = dir) {
    const library = await Library.open({ configDir: config });
    const entry = await library.add(book);
    const server = await createServer({ library, token: "t", sync: false, commit: false });
    const headers = { cookie: `${sessionCookie(server.port)}=t`, origin: server.url, "content-type": "application/json" };
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await send(server.port, path, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, body: r.body ? (JSON.parse(r.body) as Record<string, unknown>) : {} };
    };
    return { entry, server, call, book: (path: string) => `/api/novels/${entry.id}/tasks${path}` };
  }

  it("answers each task route, and their refusals with their codes", async () => {
    write(DAILY, DAILY_TEXT);
    const { server, call, book } = await serve();
    try {
      const made = await call("POST", book(""), { title: "Tide tables", due: "2026-12-03", body: "1909." });
      expect(made.status).toBe(201);
      const { id, file, hash: h } = made.body as { id: string; file: string; hash: string };
      const listed = await call("GET", book("?today=2026-12-03"));
      expect(listed.body).toMatchObject({ hashes: { [file]: h, [DAILY]: hash(DAILY) }, log: null, agenda: { now: expect.arrayContaining([{ task: "task_m0rn1n", day: "2026-12-03", missed: 2 }, { task: id, day: "2026-12-03" }]) } });
      expect((await call("GET", book(`/task_m0rn1n?today=2026-12-03`))).body).toMatchObject({ task: { id: "task_m0rn1n" }, ticks: [], standing: { now: "2026-12-03", missed: 2, next: "2026-12-04" } });
      expect((await call("PATCH", book(`/${id}`), { changes: { at: "09:00" }, base: h })).status).toBe(200);
      expect((await call("PATCH", book(`/${id}`), { changes: { at: "10:00" }, base: h })).body).toMatchObject({ code: "STALE", path: file });
      expect((await call("POST", book("/task_m0rn1n/tick"), { on: "2026-12-03" })).body).toMatchObject({ file: "tasks/_done.yaml", files: ["tasks/_done.yaml", ".gitattributes"] });
      expect((await call("POST", book("/task_m0rn1n/tick"), { on: "2026-11-01" })).status).toBe(400);
      expect((await call("POST", book("/task_m0rn1n/untick"), { on: "2026-12-03" })).status).toBe(200);
      expect((await call("GET", book("?today=2026-02-30"))).status).toBe(400);
      expect((await call("GET", book("/task_zzzzzz"))).status).toBe(404);
      const deleted = await call("POST", book(`/${id}/delete`), {});
      expect(deleted.body).toMatchObject({ file, removed: expect.stringContaining("1909.") });
    } finally {
      await server.close();
    }
  });

  it("refuses a task in a gh-writer novel", async () => {
    const { server, call, book } = await serve(asFormat2(novelRepo(fresh("novel")), true));
    try {
      expect(await call("GET", book(""))).toMatchObject({ status: 409, body: { code: "NEEDS_MIGRATION" } });
      expect(await call("POST", book(""), { title: "x" })).toMatchObject({ status: 409, body: { code: "NEEDS_MIGRATION" } });
    } finally {
      await server.close();
    }
  });

  it("lists what's due across the shelf, and the reminders in the device's zone with its snoozes", async () => {
    write(DAILY, DAILY_TEXT.replace("repeat: daily\n", 'repeat: daily\nat: "07:30"\nremind: [at the time, 30 min before]\n'));
    write("tasks/call.md", '---\nid: task_ca11ny\ntitle: Call the printer\ndue: 2026-12-03\nat: "15:00 America/New_York"\nremind: at the time\n---\n');
    // The snoozes are a few minutes ahead of the clock, as they would be: listed snoozes a day past now are let go.
    vi.useFakeTimers({ toFake: ["Date"], now: Date.UTC(2026, 11, 3, 6, 0) });
    const { entry, server, call } = await serve();
    try {
      expect((await call("GET", "/api/tasks/due?today=2026-12-03")).body).toEqual({
        books: [
          {
            book: entry.id,
            title: entry.title,
            kind: "journal",
            words: { task: { label: "To-do", plural: "To do" }, now: "Today" },
            // With what the shelf shows of each: its time (in its own zone, if it names one), and whether it repeats.
            now: [
              { task: "task_ca11ny", day: "2026-12-03", title: "Call the printer", at: 900, zone: "America/New_York" },
              { task: "task_m0rn1n", day: "2026-12-03", missed: 2, title: "Morning pages", repeats: true, at: 450 },
            ],
          },
        ],
      });
      const from = Date.UTC(2026, 11, 3, 6, 0); // 07:00 in Stockholm
      const reminders = (await call("GET", `/api/tasks/reminders?zone=Europe/Stockholm&from=${from}&limit=4`)).body.reminders as { task: string; wall: string; instant: number; zone?: string; due?: number; repeats?: true }[];
      expect(reminders.map((r) => [r.task, r.wall, new Date(r.instant).toISOString()])).toEqual([
        // 07:00's "30 min before" is now, not after it.
        ["task_m0rn1n", "2026-12-03T07:30", "2026-12-03T06:30:00.000Z"],
        ["task_ca11ny", "2026-12-03T15:00", "2026-12-03T20:00:00.000Z"],
        ["task_m0rn1n", "2026-12-04T07:00", "2026-12-04T06:00:00.000Z"],
        ["task_m0rn1n", "2026-12-04T07:30", "2026-12-04T06:30:00.000Z"],
      ]);
      expect(reminders[1]!.zone).toBe("America/New_York");
      // What a notification shows: the occurrence's own time (the zoned task's at its zone's instant), and whether Done ticks an occurrence.
      expect(reminders.map((r) => [r.due && new Date(r.due).toISOString(), r.repeats])).toEqual([
        ["2026-12-03T06:30:00.000Z", true],
        ["2026-12-03T20:00:00.000Z", undefined],
        ["2026-12-04T06:30:00.000Z", true],
        ["2026-12-04T06:30:00.000Z", true],
      ]);
      expect((await call("GET", "/api/tasks/reminders?zone=Nowhere/Atlantis")).status).toBe(400);

      // Snoozed on this device: kept in the config folder, never in the book.
      const until = from + 10 * 60_000;
      expect((await call("PUT", "/api/tasks/snoozes", { book: entry.id, task: "task_m0rn1n", on: "2026-12-03", until })).status).toBe(200);
      expect(existsSync(join(config, "snoozes", `${entry.id}.task_m0rn1n.2026-12-03.json`))).toBe(true);
      expect(status()).toBe("?? tasks/");
      const snoozed = (await call("GET", `/api/tasks/reminders?zone=Europe/Stockholm&from=${from}&limit=1`)).body.reminders;
      expect(snoozed).toEqual([{ book: entry.id, task: "task_m0rn1n", title: "Morning pages", occurrence: "2026-12-03", wall: "2026-12-03T07:10", instant: until, snoozed: true, due: Date.UTC(2026, 11, 3, 6, 30), repeats: true }]);
      // Listed while it holds: the list leaves out snoozes that have run out, by the clock, which is set to `from`.
      vi.useFakeTimers({ toFake: ["Date"], now: from });
      try {
        expect((await call("GET", "/api/tasks/snoozes")).body.snoozes).toEqual([{ book: entry.id, task: "task_m0rn1n", on: "2026-12-03", until }]);
      } finally {
        vi.useRealTimers();
      }
      expect((await call("PUT", "/api/tasks/snoozes", { book: "../x", task: "t", on: "2026-12-03", until })).status).toBe(400);
      expect((await call("DELETE", `/api/tasks/snoozes/${entry.id}/task_m0rn1n/2026-12-03`)).body).toEqual({ removed: true });
      expect((await call("DELETE", `/api/tasks/snoozes/${entry.id}/task_m0rn1n/2026-12-03`)).body).toEqual({ removed: false });
    } finally {
      vi.useRealTimers();
      await server.close();
    }
  });

  it("writes the ticks a notification's Done kept on the device into their books, each once", async () => {
    write(DAILY, DAILY_TEXT);
    const { entry, server, call } = await serve();
    const pending = join(config, "pending-ticks");
    mkdirSync(pending, { recursive: true });
    const keep = (name: string, tick: object) => writeFileSync(join(pending, `${name}.json`), JSON.stringify(tick));
    keep("1", { book: entry.id, task: "task_m0rn1n", on: "2026-12-02" });
    keep("2", { book: entry.id, task: "task_m0rn1n", on: "2026-12-02" });
    keep("3", { book: entry.id, task: "task_m0rn1n", on: "2026-11-01" });
    keep("4", { book: "lib_gone00", task: "task_m0rn1n", on: "2026-12-02" });
    try {
      const applied = (await call("POST", "/api/tasks/pending")).body;
      expect(applied).toMatchObject({ ticked: [{ on: "2026-12-02" }, { on: "2026-12-02" }], dropped: [{ on: "2026-11-01" }, { book: "lib_gone00" }], kept: [] });
      expect(read("tasks/_done.yaml")).toBe(`${DONE_HEADER}- { task: task_m0rn1n, on: 2026-12-02 }\n`);
      expect(readdirSync(pending)).toEqual([]);
    } finally {
      await server.close();
    }
  });
});
