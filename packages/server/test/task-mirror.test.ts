import { cpSync, existsSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook, readAnchor, readTaskFooter, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import fc from "fast-check";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { createServer, GitHub, Library, memoryStore, NovelWorkspace, sessionCookie } from "../src/index.ts";
import { dayWords, mergeField, mergeProse, proseOf, scheduleLine, taskIdFor } from "../src/task-mirror.ts";
import { fakeGitHub, type FakeGitHub, type FakeIssue } from "./fake-github.ts";
import { bookRepo, fakeClock, gitIn, scratch } from "./fixtures.ts";
import { send } from "./http.ts";

/** The tasks' GitHub mirror (D26, #309), against the fake GitHub. */

const JOURNAL = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const MIRA = "per_m1ra00";
const TOKEN = "gho_mirror";

let fake: FakeGitHub;
let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let name: string;
let github: GitHub;
let ws: NovelWorkspace;
const others: NovelWorkspace[] = [];
/** GitHub can't be reached. */
let offline = false;
/** The next request to this method and path reaches GitHub, but its answer is lost. */
let loseNext: string | undefined;

beforeAll(async () => {
  ({ fresh, cleanUp } = scratch("task-mirror"));
  fake = await fakeGitHub();
  fake.users.set(TOKEN, { login: "ada" });
});
afterAll(async () => {
  await fake.close();
  cleanUp();
});

beforeEach(async () => {
  dir = bookRepo(fresh("journal"), JOURNAL);
  name = `estuary-${Math.random().toString(36).slice(2, 8)}`;
  gitIn(dir, "remote", "add", "origin", `${fake.url}/ada/${name}.git`);
  fake.repos.push({ owner: "ada", name, private: true, pushedAt: fake.now() });
  offline = false;
  loseNext = undefined;
  const store = memoryStore();
  await store.set(TOKEN);
  const f: typeof fetch = async (input, init) => {
    if (offline) throw new TypeError("fetch failed");
    const res = await fetch(input, init);
    if (loseNext === `${init?.method ?? "GET"} ${new URL(String(input)).pathname}`) {
      loseNext = undefined;
      throw new TypeError("fetch failed");
    }
    return res;
  };
  github = new GitHub({ clientId: fake.clientId, webUrl: fake.url, apiUrl: fake.url, store, gh: async () => undefined, fetch: f });
  ws = await open(dir);
});
afterEach(async () => {
  await ws.close();
  for (const o of others.splice(0)) await o.close();
});

const open = (root: string) => NovelWorkspace.open(root, { commit: { schedule: fakeClock().schedule }, sync: false, github });
const read = (path: string, root = dir) => readFileSync(join(root, path), "utf8");
const issuesOf = () => fake.issues("ada", name).issues;
const issueFor = (task: string) => issuesOf().find((i) => readTaskFooter(i.body)?.task === task);
const turnOn = (root = dir) => writeFileSync(join(root, "book.yaml"), `${read("book.yaml", root)}tasks:\n  github: true\n`);
const mirror = (w = ws) => w.taskMirror!;

describe("the merge, field by field", () => {
  const value = fc.oneof(fc.constantFrom("a", "b", "c"), fc.constant(null), fc.array(fc.constantFrom("x", "y"), { maxLength: 2 }));

  it("takes a change from the side that made it, agrees on the same value, and holds different ones", () => {
    fc.assert(
      fc.property(value, value, value, (base, here, gh) => {
        const m = mergeField<unknown>(base, here, gh);
        const eq = (a: unknown, b: unknown) => JSON.stringify(a) === JSON.stringify(b);
        if (eq(here, gh)) expect(m).toEqual({ from: "both", value: here });
        else if (eq(base, here)) expect(m).toEqual({ from: "github", value: gh });
        else if (eq(base, gh)) expect(m).toEqual({ from: "here", value: here });
        else expect(m).toEqual({ from: "held" });
        // The same from either side: here and GitHub are alike to the merge.
        const flipped = mergeField<unknown>(base, gh, here);
        expect(flipped.from === "held").toBe(m.from === "held");
        if (m.from !== "held" && flipped.from !== "held") expect(flipped.value).toEqual(m.value);
        // Merged again against its result, nothing changes.
        if (m.from !== "held") expect(mergeField<unknown>(m.value, m.value, m.value)).toEqual({ from: "both", value: m.value });
      }),
    );
  });

  it("holds any difference when the base is unknown (a fresh clone)", () => {
    fc.assert(
      fc.property(value, value, (here, gh) => {
        expect(mergeField<unknown>(undefined, here, gh).from).toBe(JSON.stringify(here) === JSON.stringify(gh) ? "both" : "held");
      }),
    );
  });

  it("merges prose by paragraph, holding only a paragraph changed on both sides", () => {
    const para = fc.stringMatching(/^[A-Za-z][a-z ]{0,12}[a-z.]$/);
    fc.assert(
      fc.property(fc.array(para, { minLength: 3, maxLength: 6 }), fc.nat(), fc.nat(), para, para, (paras, i, j, mine, theirs) => {
        const a = i % paras.length;
        const b = j % paras.length;
        const base = paras.join("\n\n");
        const here = paras.map((p, k) => (k === a ? `${mine} (here)` : p)).join("\n\n");
        const gh = paras.map((p, k) => (k === b ? `${theirs} (on GitHub)` : p)).join("\n\n");
        const m = mergeProse(base, here, gh);
        // Neighbouring paragraphs are lines apart: only the same one conflicts.
        if (a === b) expect(m).toEqual({ from: "held" });
        else {
          expect(m.from).toBe("merged");
          if (m.from === "merged") expect(m.value).toBe(paras.map((p, k) => (k === a ? `${mine} (here)` : k === b ? `${theirs} (on GitHub)` : p)).join("\n\n"));
        }
      }),
    );
  });
});

describe("the issue's words", () => {
  it("shows the schedule in words and keeps it in the footer, which gh-writer's reader still reads", () => {
    expect(dayWords("2026-12-04")).toBe("Friday 4 December");
    expect(scheduleLine({ due: "2026-12-04", at: "09:00", repeat: null, until: null })).toBe("Due Friday 4 December at 09:00");
    expect(scheduleLine({ due: "2026-12-07", at: null, repeat: "on mon, thu", until: "2026-12-31" })).toBe("Repeats on Monday and Thursday, from Monday 7 December, until Thursday 31 December");
    const body = `Check it.\n\nDue Friday 4 December\n\n<!-- gh-writer {"task":"task_4k8h2c","scene":"ent_30sep0","quote":"the tide","due":"2026-12-04"} -->`;
    expect(proseOf(body)).toBe("Check it.");
    expect(readAnchor(body)).toEqual({ scene: "ent_30sep0", quote: "the tide" });
    // An issue that isn't a task's keeps a last paragraph like that.
    expect(proseOf("Due Friday, I think.")).toBe("Due Friday, I think.");
  });

  it("gives an issue made on github.com the same task ID on every clone", () => {
    expect(taskIdFor({ owner: "ada", name: "x" }, 7)).toMatch(/^task_[0-9a-hjkmnp-tv-z]{6}$/);
    expect(taskIdFor({ owner: "ada", name: "x" }, 7)).toBe(taskIdFor({ owner: "ada", name: "x" }, 7));
    expect(taskIdFor({ owner: "ada", name: "x" }, 7)).not.toBe(taskIdFor({ owner: "ada", name: "x" }, 8));
  });
});

describe("mirroring", () => {
  it("is off until book.yaml turns it on", async () => {
    await ws.tasks.create({ title: "Check the tide tables" });
    await ws.syncGitHub();
    expect(issuesOf()).toEqual([]);
    expect(await mirror().status()).toMatchObject({ on: false });
  });

  it("puts each open task on GitHub with its prose, schedule, kind and entries, and its state", async () => {
    turnOn();
    const tide = await ws.tasks.create({ title: "Check the tide tables", due: "2026-12-04", at: "09:00", kind: "fact", entries: [MIRA], body: "The almanac in the library." });
    const pages = await ws.tasks.create({ title: "Morning pages", due: "2026-12-01", repeat: "daily", remind: "at the time", at: "07:30" });
    await ws.tasks.create({ title: "Old and done", status: "done", done: "2026-11-01" });
    await mirror().sync();
    expect(issuesOf()).toHaveLength(2);
    const issue = issueFor(tide.id)!;
    expect(issue.title).toBe("Check the tide tables");
    expect(issue.body).toMatch(/^The almanac in the library\.\n\nDue Friday 4 December at 09:00\n\n<!-- gh-writer \{.*\} -->/);
    expect(readTaskFooter(issue.body)).toEqual({ task: tide.id, due: "2026-12-04", at: "09:00" });
    expect(issue.labels.sort()).toEqual(["kind/fact", "per/mira-hale"].sort());
    // Reminders aren't GitHub's: they reach the writer's devices through the book.
    expect(issueFor(pages.id)!.body).not.toMatch(/remind|at the time/);
    expect(readTaskFooter(issueFor(pages.id)!.body)).toMatchObject({ repeat: "daily", at: "07:30" });

    // A tick goes as a comment; done closes as completed, dropped as not planned, deleted too.
    await ws.tasks.tick(pages.id, { on: "2026-12-07" });
    await ws.tasks.tick(pages.id, { on: "2026-12-08", skipped: true });
    await ws.tasks.tick(tide.id, { on: "2026-12-04" });
    await mirror().sync();
    expect(issueFor(pages.id)!.comments.map((c) => c.body)).toEqual(["Done for Monday 7 December", "Skipped Tuesday 8 December"]);
    expect(issueFor(pages.id)!.state).toBe("open");
    expect(issueFor(tide.id)).toMatchObject({ state: "closed", stateReason: "completed" });
    await ws.tasks.update(pages.id, { status: "dropped" });
    await mirror().sync();
    expect(issueFor(pages.id)).toMatchObject({ state: "closed", stateReason: "not_planned" });
    await ws.tasks.update(tide.id, { status: "open" });
    await mirror().sync();
    expect(issueFor(tide.id)!.state).toBe("open");
    await ws.tasks.delete(tide.id);
    await mirror().sync();
    expect(issueFor(tide.id)).toMatchObject({ state: "closed", stateReason: "not_planned" });
    // Nothing more is said, nor made twice.
    await mirror().sync();
    expect(issuesOf()).toHaveLength(2);
    expect(issueFor(pages.id)!.comments).toHaveLength(2);
    expect(await mirror().status()).toMatchObject({ on: true, conflicts: [], notices: [] });
  });

  it("brings each field changed on GitHub into the file, keeping the rest of it as written", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Check the tide tables", due: "2026-12-04", body: "The almanac.\n\nIn the library." });
    await mirror().sync();
    const issue = issueFor(made.id)!;
    fake.touch(issue, {
      title: "Check the tides",
      body: issue.body.replace("In the library.", "In the town library.").replace('"due":"2026-12-04"', '"due":"2026-12-11"'),
      labels: ["kind/follow-up", "per/mira-hale", "bug"],
      state: "closed",
      stateReason: "not_planned",
    });
    await mirror().sync();
    const file = "tasks/check-the-tides.md";
    expect(existsSync(join(dir, made.file))).toBe(false);
    expect(read(file)).toMatch(/^---\nid: task_\w+\ntitle: Check the tides\ndue: 2026-12-11\ncreated: [\dT:-]+\nstatus: dropped\nkind: follow-up\nentries:\n  - per_m1ra00\n---\n\nThe almanac\.\n\nIn the town library\.\n$/);
    // And GitHub is left as it was: its own labels stay, and the visible schedule follows the footer.
    expect(issueFor(made.id)!.labels).toContain("bug");
    expect(issueFor(made.id)!.body).toMatch(/Due Friday 11 December/);
  });

  it("holds a field changed on both sides to different values until the writer chooses", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Tide tables", body: "One.\n\nTwo." });
    await mirror().sync();
    const issue = issueFor(made.id)!;
    fake.touch(issue, { title: "Tides on GitHub", body: issue.body.replace("Two.", "Two, on GitHub.") });
    const now = await ws.tasks.list();
    await ws.tasks.update(made.id, { title: "Tides here", body: "One, here.\n\nTwo." }, now.hashes[made.file]);
    await mirror().sync();
    const { conflicts } = await mirror().status();
    expect(conflicts).toEqual([{ task: made.id, title: "Tides here", field: "title", here: "Tides here", github: "Tides on GitHub" }]);
    // Neither side overwrote the other's title; the prose merged by paragraph.
    expect(read("tasks/tides-here.md")).toMatch(/title: Tides here\n[\s\S]*\nOne, here\.\n\nTwo, on GitHub\.\n$/);
    expect(issueFor(made.id)!.title).toBe("Tides on GitHub");
    expect(issueFor(made.id)!.body).toMatch(/^One, here\.\n\nTwo, on GitHub\./);
    // Synced again, it's still held.
    await mirror().sync();
    expect((await mirror().status()).conflicts).toHaveLength(1);

    const settled = await mirror().settle(made.id, "title", "github");
    expect(settled.conflicts).toEqual([]);
    expect(read("tasks/tides-on-github.md")).toMatch(/title: Tides on GitHub/);
    expect(issueFor(made.id)!.title).toBe("Tides on GitHub");
  });

  it("keeps this side's value when the writer chooses it", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Tide tables", due: "2026-12-04" });
    await mirror().sync();
    const issue = issueFor(made.id)!;
    fake.touch(issue, { body: issue.body.replace('"due":"2026-12-04"', '"due":"2026-12-05"') });
    await ws.tasks.update(made.id, { due: "2026-12-06" });
    await mirror().sync();
    expect((await mirror().status()).conflicts).toMatchObject([{ field: "due", here: "2026-12-06", github: "2026-12-05" }]);
    await mirror().settle(made.id, "due", "here");
    expect(readTaskFooter(issueFor(made.id)!.body)?.due).toBe("2026-12-06");
    expect(read(made.file)).toMatch(/due: 2026-12-06/);
    expect((await mirror().status()).conflicts).toEqual([]);
  });

  it("sees no conflict when another clone already brought GitHub's change in by git", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Tide tables", due: "2026-12-01", repeat: "daily" });
    await mirror().sync();
    await ws.tasks.tick(made.id, { on: "2026-12-02" });
    fake.touch(issueFor(made.id)!, { title: "Tides" });
    await mirror().sync();
    expect(read("tasks/tides.md")).toMatch(/title: Tides/);
    // A second clone: the files as git brings them, and none of this clone's record of the last sync.
    const other = fresh("other");
    cpSync(dir, other, { recursive: true });
    rmSync(join(other, ".git", "gh-writer", "tasks.json"));
    const ws2 = await open(other);
    others.push(ws2);
    await ws2.tasks.tick(made.id, { on: "2026-12-03" });
    await mirror(ws2).sync();
    expect(await mirror(ws2).status()).toMatchObject({ conflicts: [], notices: [] });
    expect(issuesOf()).toHaveLength(1);
    // A tick said already isn't said again; the new one is.
    expect(issueFor(made.id)!.comments.map((c) => c.body)).toEqual(["Done for Wednesday 2 December", "Done for Thursday 3 December"]);
  });

  it("finds a task's issue by its ID when the answer to making it was lost, rather than making it twice", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Tide tables" });
    loseNext = `POST /repos/ada/${name}/issues`;
    await expect(mirror().sync()).rejects.toMatchObject({ code: "OFFLINE" });
    expect(issuesOf()).toHaveLength(1);
    expect(await mirror().status()).toMatchObject({ error: { code: "OFFLINE" } });
    await mirror().sync();
    expect(issuesOf()).toHaveLength(1);
    expect((await mirror().status()).error).toBeUndefined();
    expect((await mirror().issueOf(made.id))?.number).toBe(1);
  });

  it("makes an issue made on github.com a task, with its ID in the footer; older issues are left alone", async () => {
    fake.addIssue("ada", name, { title: "An old issue" });
    turnOn();
    await mirror().sync();
    const issue: FakeIssue = fake.addIssue("ada", name, { title: "Ask Mira about the boats", body: "She knows the ferryman.", labels: ["kind/follow-up", "per/mira-hale"] });
    await mirror().sync();
    const { tasks } = await ws.tasks.list();
    expect(tasks.map((t) => t.title)).toEqual(["Ask Mira about the boats"]);
    const task = tasks[0]!;
    expect(task).toMatchObject({ id: taskIdFor({ owner: "ada", name }, issue.number), kind: "follow-up", entries: [MIRA], body: expect.stringContaining("She knows the ferryman.") });
    expect(readTaskFooter(issue.body)?.task).toBe(task.id);
    expect(proseOf(issue.body)).toBe("She knows the ferryman.");
    await mirror().sync();
    expect((await ws.tasks.list()).tasks).toHaveLength(1);
    expect(issuesOf()).toHaveLength(2);
  });

  it("leaves a task whose issue was deleted as it is, unlinked, and says so once", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Tide tables" });
    await mirror().sync();
    issueFor(made.id)!.deleted = true;
    await ws.tasks.update(made.id, { title: "Tides" });
    await mirror().sync();
    const status = await mirror().status();
    expect(status.notices).toEqual([{ task: made.id, title: "Tides", message: expect.stringMatching(/isn't on GitHub any more/) }]);
    expect(read("tasks/tides.md")).toMatch(/title: Tides/);
    await mirror().sync();
    expect((await mirror().status()).notices).toEqual([]);
    expect(issuesOf()).toHaveLength(1);
    expect(await mirror().issueOf(made.id)).toBeNull();
  });

  it("loses nothing offline, and queues nothing but comments", async () => {
    turnOn();
    const made = await ws.tasks.create({ title: "Tide tables" });
    await mirror().sync();
    const before = read(made.file);
    offline = true;
    await ws.tasks.update(made.id, { title: "Tides" });
    await expect(mirror().sync()).rejects.toMatchObject({ code: "OFFLINE" });
    const comment = await mirror().comment(made.id, "Asked at the library.");
    expect(comment).toMatchObject({ pending: true });
    expect(read("tasks/tides.md")).toBe(before.replace("Tide tables", "Tides"));
    const { syncedAt } = await mirror().status();
    expect(syncedAt).toEqual(expect.any(String));
    offline = false;
    await mirror().sync();
    expect(issueFor(made.id)).toMatchObject({ title: "Tides" });
    expect(issueFor(made.id)!.comments.map((c) => c.body)).toEqual(["Asked at the library."]);
    expect((await mirror().issueOf(made.id))!.comments.map((c) => c.body)).toEqual(["Asked at the library."]);
  });
});

describe("through the server", () => {
  it("turns the mirror on in book.yaml, keeping the rest byte for byte, and settles over HTTP", async () => {
    const library = await Library.open({ configDir: fresh("config") });
    const book = await library.add(dir);
    const manifest = `# The estuary journal\n${read("book.yaml")}`;
    writeFileSync(join(dir, "book.yaml"), manifest);
    gitIn(dir, "commit", "-qam", "A comment");
    await ws.tasks.create({ title: "Tide tables" });
    const server = await createServer({ library, token: "t", github, sync: false, commit: false });
    const headers = { cookie: `${sessionCookie(server.port)}=t`, origin: server.url, "content-type": "application/json" };
    const call = async (method: string, path: string, body?: unknown) => {
      const r = await send(server.port, `/api/novels/${book.id}/tasks${path}`, { method, headers, ...(body !== undefined ? { body: JSON.stringify(body) } : {}) });
      return { status: r.status, body: JSON.parse(r.body) as Record<string, unknown> };
    };
    try {
      expect((await call("GET", "/github")).body).toMatchObject({ on: false, syncedAt: null });
      const on = await call("PUT", "/github", { on: true });
      expect(on).toMatchObject({ status: 200, body: { on: true, syncedAt: expect.any(String) } });
      expect(read("book.yaml")).toBe(`${manifest}tasks:\n  github: true\n`);
      expect(gitIn(dir, "log", "-1", "--format=%s").trim()).toBe("Mirror the tasks to GitHub");
      expect(validateBook(await loadBook(nodeSource(dir))).filter((d) => d.severity === "error")).toEqual([]);
      expect(issuesOf()).toHaveLength(1);
      const id = readTaskFooter(issuesOf()[0]!.body)!.task;
      expect((await call("POST", `/${id}/github/comments`, { body: "Noted." })).status).toBe(201);
      expect((await call("GET", `/${id}/github`)).body).toMatchObject({ issue: { number: 1, comments: [{ body: "Noted." }] }, conflicts: [] });
      expect((await call("POST", `/${id}/github/settle`, { field: "title", keep: "here" })).body).toMatchObject({ code: "NOT_FOUND" });
      expect((await call("POST", `/${id}/github/settle`, { field: "colour", keep: "here" })).status).toBe(400);
      expect((await call("POST", "/github/sync")).status).toBe(200);
      expect((await call("PUT", "/github", { on: false })).body).toMatchObject({ on: false });
      expect(read("book.yaml")).toBe(manifest);
    } finally {
      await server.close();
    }
  });

  it("refuses to turn it on for a book that isn't on GitHub", async () => {
    gitIn(dir, "remote", "remove", "origin");
    const library = await Library.open({ configDir: fresh("config") });
    const book = await library.add(dir);
    const server = await createServer({ library, token: "t", github, sync: false, commit: false });
    try {
      const r = await send(server.port, `/api/novels/${book.id}/tasks/github`, { method: "PUT", headers: { cookie: `${sessionCookie(server.port)}=t`, origin: server.url, "content-type": "application/json" }, body: JSON.stringify({ on: true }) });
      expect(r.status).toBe(400);
      expect(read("book.yaml")).not.toMatch(/tasks:/);
    } finally {
      await server.close();
    }
  });
});
