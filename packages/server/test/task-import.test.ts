import { cpSync, existsSync, readFileSync, rmSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { loadBook, readAnchor, readTaskFooter, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { runTasksImport } from "../../cli/src/tasks-command.ts";
import { createServer, GitHub, Library, memoryStore, NovelWorkspace, sessionCookie } from "../src/index.ts";
import { proseOf, taskIdFor } from "../src/task-mirror.ts";
import { fakeGitHub, type FakeGitHub } from "./fake-github.ts";
import { asFormat2, bookRepo, fakeClock, gitIn, novelRepo, scratch } from "./fixtures.ts";
import { send } from "./http.ts";

/** Bringing a book's GitHub issues in as tasks (#310), against the fake GitHub. */

const JOURNAL = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const MIRA = "per_m1ra00";
const ENTRY = "ent_30sep0";
const TOKEN = "gho_import";

let fake: FakeGitHub;
let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let name: string;
let github: GitHub;
let ws: NovelWorkspace;
const others: NovelWorkspace[] = [];
/** The next request to this method and path is refused as if GitHub were unreachable. */
let failNext: string | undefined;

beforeAll(async () => {
  ({ fresh, cleanUp } = scratch("task-import"));
  fake = await fakeGitHub();
  fake.users.set(TOKEN, { login: "ada" });
});
afterAll(async () => {
  await fake.close();
  cleanUp();
});

const onGitHub = (root: string) => {
  name = `estuary-${Math.random().toString(36).slice(2, 8)}`;
  gitIn(root, "remote", "add", "origin", `${fake.url}/ada/${name}.git`);
  fake.repos.push({ owner: "ada", name, private: true, pushedAt: fake.now() });
};

beforeEach(async () => {
  dir = bookRepo(fresh("journal"), JOURNAL);
  onGitHub(dir);
  failNext = undefined;
  const store = memoryStore();
  await store.set(TOKEN);
  const f: typeof fetch = async (input, init) => {
    if (failNext === `${init?.method ?? "GET"} ${new URL(String(input)).pathname}`) {
      failNext = undefined;
      throw new TypeError("fetch failed");
    }
    return fetch(input, init);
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
const commits = (root = dir) => gitIn(root, "log", "--format=%s").trim().split("\n");

/** An anchored, a labelled and a plain issue, open; and one closed. */
function someIssues() {
  const anchored = fake.addIssue("ada", name, {
    title: "The tide in the last paragraph",
    body: `It turns too early.\n\n<!-- gh-writer {"scene":"${ENTRY}","quote":"the tide"} -->`,
    labels: ["kind/fact"],
  });
  const labelled = fake.addIssue("ada", name, { title: "Ask Mira about the boats", body: "She knows the ferryman.", labels: ["kind/follow-up", "per/mira-hale", "someday"] });
  const plain = fake.addIssue("ada", name, { title: "Buy a new notebook" });
  const closed = fake.addIssue("ada", name, { title: "An old question", state: "closed", stateReason: "completed", closedAt: fake.now() });
  return { anchored, labelled, plain, closed };
}

describe("bringing issues in", () => {
  it("changes nothing, here or on GitHub, until the writer asks", async () => {
    const { closed } = someIssues();
    const before = JSON.stringify(issuesOf());
    const head = gitIn(dir, "rev-parse", "HEAD");
    const waiting = await ws.taskMirror!.waiting();
    expect(waiting).toMatchObject({ repo: { owner: "ada", name }, closed: 1 });
    expect(waiting.open.map((i) => i.number)).toEqual([1, 2, 3]);
    // The mirror isn't on, so a sync leaves them be.
    await ws.syncGitHub();
    expect(JSON.stringify(issuesOf())).toBe(before);
    expect(gitIn(dir, "rev-parse", "HEAD")).toBe(head);
    expect(existsSync(join(dir, "tasks"))).toBe(false);
    expect(closed.state).toBe("closed");
  });

  it("writes a task for each open issue in one commit, names each task on its issue, and turns the mirror on", async () => {
    const { anchored, labelled, plain, closed } = someIssues();
    const head = gitIn(dir, "rev-parse", "HEAD").trim();
    const result = await ws.taskMirror!.importIssues();
    expect(result).toMatchObject({ made: 3, linked: 3, failed: [], closed: 1, commit: expect.any(String) });
    // One commit: the three tasks and book.yaml.
    expect(gitIn(dir, "rev-list", `${head}..HEAD`).trim().split("\n")).toHaveLength(1);
    expect(commits()[0]).toBe("Bring the GitHub issues into To do");
    expect(gitIn(dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n").sort()).toEqual(["book.yaml", "tasks/ask-mira-about-the-boats.md", "tasks/buy-a-new-notebook.md", "tasks/the-tide-in-the-last-paragraph.md"]);
    expect(read("book.yaml")).toMatch(/\ntasks:\n {2}github: true\n$/);
    expect(gitIn(dir, "status", "--porcelain")).toBe("");

    const { tasks } = await ws.tasks.list();
    const byTitle = (t: string) => tasks.find((x) => x.title === t)!;
    expect(byTitle("The tide in the last paragraph")).toMatchObject({ id: taskIdFor({ owner: "ada", name }, anchored.number), status: "open", kind: "fact", piece: ENTRY, quote: "the tide", entries: [] });
    expect(byTitle("The tide in the last paragraph").body.trim()).toBe("It turns too early.");
    expect(byTitle("Ask Mira about the boats")).toMatchObject({ kind: "follow-up", entries: [MIRA] });
    expect(byTitle("Buy a new notebook")).toMatchObject({ entries: [], body: "" });
    expect(byTitle("Buy a new notebook").kind).toBeUndefined();
    // The file as the format writes it, dated when the issue was made (UTC, the same on every copy).
    expect(read("tasks/ask-mira-about-the-boats.md")).toBe(
      `---\nid: ${taskIdFor({ owner: "ada", name }, labelled.number)}\ntitle: Ask Mira about the boats\nkind: follow-up\nentries:\n  - ${MIRA}\ncreated: ${labelled.createdAt.slice(0, 19)}\n---\n\nShe knows the ferryman.\n`,
    );
    expect(validateBook(await loadBook(nodeSource(dir))).filter((d) => d.severity === "error")).toEqual([]);

    // Each issue names its task, keeps its anchor and its own labels; the closed one is left as it was.
    for (const issue of [anchored, labelled, plain]) expect(readTaskFooter(issue.body)?.task).toBe(taskIdFor({ owner: "ada", name }, issue.number));
    expect(readAnchor(anchored.body)).toEqual({ scene: ENTRY, quote: "the tide" });
    expect(proseOf(anchored.body)).toBe("It turns too early.");
    expect(labelled.labels).toContain("someday");
    expect(readTaskFooter(closed.body)).toBeUndefined();

    // The mirror's first sync finds every task linked: nothing is made on GitHub, nothing held.
    await ws.taskMirror!.sync();
    expect(issuesOf()).toHaveLength(4);
    expect(await ws.taskMirror!.status()).toMatchObject({ on: true, conflicts: [], notices: [] });
    // And a change on GitHub reaches the file from then on.
    fake.touch(plain, { title: "Buy two notebooks" });
    await ws.taskMirror!.sync();
    expect(read("tasks/buy-two-notebooks.md")).toMatch(/title: Buy two notebooks/);
  });

  it("brings nothing in twice", async () => {
    someIssues();
    await ws.taskMirror!.importIssues();
    const head = gitIn(dir, "rev-parse", "HEAD");
    const again = await ws.taskMirror!.importIssues();
    expect(again).toMatchObject({ made: 0, linked: 0, commit: null, closed: 1 });
    expect(gitIn(dir, "rev-parse", "HEAD")).toBe(head);
    expect((await ws.tasks.list()).tasks).toHaveLength(3);
    expect((await ws.taskMirror!.waiting()).open).toEqual([]);
  });

  it("makes the same tasks on two copies of the book, which merge without a conflict", async () => {
    const { anchored, labelled, plain } = someIssues();
    const copy = (label: string) => {
      const root = fresh(label);
      cpSync(dir, root, { recursive: true });
      rmSync(join(root, ".git", "gh-writer"), { recursive: true, force: true });
      return root;
    };
    const other = copy("other");
    const third = copy("third");
    const bodies = [anchored, labelled, plain].map((i) => i.body);
    await ws.taskMirror!.importIssues();

    // A second copy, after the footers reached GitHub: it finds every issue named and writes no task,
    // only book.yaml's mirror, as asked.
    const ws2 = await open(other);
    others.push(ws2);
    const second = await ws2.taskMirror!.importIssues();
    expect(second).toMatchObject({ made: 0, linked: 0 });
    expect(existsSync(join(other, "tasks"))).toBe(false);

    // A third, which read the issues before the footers reached GitHub: it writes the same bytes.
    [anchored, labelled, plain].forEach((issue, i) => fake.touch(issue, { body: bodies[i]! }));
    const ws3 = await open(third);
    others.push(ws3);
    expect(await ws3.taskMirror!.importIssues()).toMatchObject({ made: 3, linked: 3 });
    const { tasks } = await ws.tasks.list();
    for (const t of tasks) expect(read(t.file, third)).toBe(read(t.file));
    // So the copies' commits merge as git brings them together: no conflict, no task twice.
    for (const from of [dir, other]) gitIn(third, "pull", "-q", "--no-rebase", "--no-edit", from, "HEAD");
    expect(gitIn(third, "status", "--porcelain")).toBe("");
    expect(gitIn(third, "ls-files", "-u")).toBe("");
    expect((await ws3.tasks.list()).tasks).toHaveLength(3);
    expect(issuesOf()).toHaveLength(4);
  });

  it("links a task whose footer didn't reach GitHub at the next sync, rather than making its issue twice", async () => {
    const { plain } = someIssues();
    failNext = `PATCH /repos/ada/${name}/issues/${plain.number}`;
    const result = await ws.taskMirror!.importIssues();
    expect(result).toMatchObject({ made: 3, linked: 2, failed: [{ number: plain.number }] });
    expect(readTaskFooter(plain.body)).toBeUndefined();
    await ws.taskMirror!.sync();
    expect(issuesOf()).toHaveLength(4);
    expect(readTaskFooter(plain.body)?.task).toBe(taskIdFor({ owner: "ada", name }, plain.number));
    expect((await ws.tasks.list()).tasks).toHaveLength(3);
    await ws.taskMirror!.sync();
    expect(issuesOf()).toHaveLength(4);
    expect(await ws.taskMirror!.status()).toMatchObject({ conflicts: [], notices: [] });
  });

  it("leaves a book with no open issues as it is", async () => {
    const result = await ws.taskMirror!.importIssues();
    // Nothing to bring in, but the writer asked for the mirror: book.yaml turns it on.
    expect(result).toMatchObject({ made: 0, linked: 0, closed: 0 });
    expect(existsSync(join(dir, "tasks"))).toBe(false);
  });
});

describe("gh-writer's novels", () => {
  it("keep their Issues: nothing is brought in, no tasks/ folder is written, and the issues are as they were", async () => {
    const novel = asFormat2(novelRepo(fresh("novel")), true);
    onGitHub(novel);
    const issue = fake.addIssue("ada", name, { title: "A plot hole", body: "Why the ferry?" });
    const nws = await open(novel);
    others.push(nws);
    await expect(nws.taskMirror!.importIssues()).rejects.toMatchObject({ code: "NEEDS_MIGRATION" });
    await expect(nws.taskMirror!.waiting()).rejects.toMatchObject({ code: "NEEDS_MIGRATION" });
    await nws.syncGitHub();
    expect(existsSync(join(novel, "tasks"))).toBe(false);
    expect(issue.body).toBe("Why the ferry?");
    expect((await nws.issues!.list()).issues.map((i) => i.title)).toEqual(["A plot hole"]);
  });
});

describe("through the server and the CLI", () => {
  it("lists what's waiting and brings it in over HTTP", async () => {
    someIssues();
    const library = await Library.open({ configDir: fresh("config") });
    const book = await library.add(dir);
    const server = await createServer({ library, token: "t", github, sync: false, commit: false });
    const headers = { cookie: `${sessionCookie(server.port)}=t`, origin: server.url, "content-type": "application/json" };
    const call = async (method: string, path: string) => {
      const r = await send(server.port, `/api/novels/${book.id}/tasks${path}`, { method, headers });
      return { status: r.status, body: JSON.parse(r.body) as Record<string, unknown> };
    };
    try {
      expect((await call("GET", "/github/issues")).body).toMatchObject({ open: [{ number: 1 }, { number: 2 }, { number: 3 }], closed: 1 });
      expect(existsSync(join(dir, "tasks"))).toBe(false);
      const brought = await call("POST", "/github/import");
      expect(brought).toMatchObject({ status: 200, body: { made: 3, linked: 3, closed: 1, status: { on: true, conflicts: [] } } });
      expect((await call("GET", "/github/issues")).body).toMatchObject({ open: [], closed: 1 });
      expect((await call("GET", "")).body).toMatchObject({ tasks: expect.arrayContaining([expect.objectContaining({ title: "Buy a new notebook" })]) });
    } finally {
      await server.close();
    }
  });

  it("brings them in with `writer tasks import`", async () => {
    someIssues();
    await ws.close();
    const said: string[] = [];
    const errors: string[] = [];
    expect(await runTasksImport(dir, (s) => said.push(s), (s) => errors.push(s), github)).toBe(0);
    expect(errors).toEqual([]);
    expect(said.join("\n")).toMatch(/^Brought 3 issues into To do, in commit [0-9a-f]{7}\. Each issue names its to-do on GitHub now, and the mirror to GitHub is on\./);
    expect(said.join("\n")).toMatch(/1 issue closed on GitHub stays? there/);
    expect(commits()[0]).toBe("Bring the GitHub issues into To do");
    said.length = 0;
    expect(await runTasksImport(dir, (s) => said.push(s), (s) => errors.push(s), github)).toBe(0);
    expect(said[0]).toMatch(/No open GitHub issues to bring in/);
    ws = await open(dir);
  });

  it("refuses a gh-writer novel on the CLI, saying what to do", async () => {
    const novel = asFormat2(novelRepo(fresh("novel")), true);
    onGitHub(novel);
    const errors: string[] = [];
    expect(await runTasksImport(novel, () => {}, (s) => errors.push(s), github)).toBe(1);
    expect(errors[0]).toMatch(/new format/);
    expect(existsSync(join(novel, "tasks"))).toBe(false);
  });
});
