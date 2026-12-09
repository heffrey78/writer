import { execFileSync } from "node:child_process";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { readTaskFooter } from "@writer/core";
import type { Page } from "@playwright/test";
import { axe, expect, palette, textOpened, test, type App, asFormat2 } from "./fixtures.ts";

/**
 * A book's GitHub issues brought in as tasks (D26, #310): offered on the Tasks page of a book in the
 * new format that's on GitHub, nothing changed until the writer chooses, then one commit with a task
 * for each open issue and each issue naming its task. A gh-writer novel keeps its Issues page.
 */

const sample = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));
const views = (page: Page) => page.getByRole("navigation", { name: "Views" });
const notice = (page: Page) => page.getByRole("status").filter({ has: page.getByRole("button", { name: "Dismiss" }) });
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8" }).trim();
const tasksIn = (dir: string) => (existsSync(join(dir, "tasks")) ? readdirSync(join(dir, "tasks")).sort() : []);

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The open book put on GitHub as ada/`name`, signed in through the device flow. */
async function onGitHub(page: Page, app: App, id: string, name: string) {
  const headers = { origin: app.url };
  expect((await page.request.post(`${app.url}/api/github/device`, { headers })).ok()).toBe(true);
  app.github.approve();
  await expect.poll(async () => ((await (await page.request.post(`${app.url}/api/github/device/poll`, { headers })).json()) as { status: string }).status).toBe("done");
  const r = await page.request.post(`${app.url}/api/novels/${id}/publish`, { data: { name }, headers });
  expect(r.ok(), await r.text()).toBe(true);
}

test("a non-fiction book's issues: offered, left alone until asked, then brought in as tasks in one commit", async ({ page, app }) => {
  test.setTimeout(120_000);
  const dir = app.bookRepo(sample("nonfiction"), "worms");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(views(page)).toBeVisible();
  const id = new URL(page.url()).pathname.split("/")[2]!;
  // The issues are there when the book goes on GitHub, as an existing book's would be.
  const anchored = app.github.addIssue("ada", "worms", {
    title: "Who disagreed?",
    body: 'Name two.\n\n<!-- gh-writer {"scene":"sec_th3w0r","quote":"Few naturalists of his day agreed"} -->',
    labels: ["kind/fact-check"],
  });
  const labelled = app.github.addIssue("ada", "worms", { title: "Darwin's letters on worms", labels: ["kind/research", "per/charles-darwin"] });
  const closed = app.github.addIssue("ada", "worms", { title: "An old question" });
  app.github.touch(closed, { state: "closed" });
  await onGitHub(page, app, id, "worms");

  await views(page).getByRole("link", { name: "Tasks", exact: true }).click();
  const offer = page.getByRole("region", { name: "Your GitHub issues" });
  await expect(offer).toContainText("This book has 2 issues open on GitHub.");
  await expect(offer.getByRole("link", { name: "See them on GitHub" })).toHaveAttribute("href", `${app.github.url}/ada/worms/issues`);
  await expect(offer.getByRole("link", { name: "1 issue closed on GitHub" })).toHaveAttribute("href", /is%3Aclosed/);
  await audit(page);
  // Nothing has changed, here or on GitHub.
  const before = git(dir, "rev-parse", "HEAD");
  expect(tasksIn(dir)).toEqual([]);
  expect(readTaskFooter(anchored.body)).toBeUndefined();

  const bring = offer.getByRole("button", { name: "Bring your GitHub issues in as tasks" });
  await bring.focus();
  await page.keyboard.press("Enter");
  await expect(notice(page)).toContainText("Brought 2 issues in as tasks.");
  await expect(offer).toHaveCount(0);
  const anyTime = page.getByRole("list", { name: "Any time" });
  for (const title of ["Who disagreed?", "Darwin's letters on worms"]) await expect(anyTime.getByRole("link", { name: title })).toBeVisible();
  await expect(page.getByRole("link", { name: "1 issue closed on GitHub" })).toBeVisible();
  await audit(page);

  // One commit: both tasks and book.yaml's mirror.
  expect(git(dir, "log", "-1", "--format=%s")).toBe("Bring the GitHub issues in as tasks");
  expect(git(dir, "rev-parse", "HEAD^")).toBe(before);
  expect(git(dir, "show", "--name-only", "--format=", "HEAD").split("\n").sort()).toEqual(["book.yaml", "tasks/darwins-letters-on-worms.md", "tasks/who-disagreed.md"]);
  expect(readFileSync(join(dir, "tasks/who-disagreed.md"), "utf8")).toMatch(/kind: fact-check\npiece: sec_th3w0r\nquote: Few naturalists of his day agreed\n[\s\S]*\nName two\.\n$/);
  expect(readFileSync(join(dir, "tasks/darwins-letters-on-worms.md"), "utf8")).toMatch(/kind: research\nentries:\n {2}- per_darw1n\n/);
  expect(readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/\ntasks:\n {2}github: true\n/);
  // Each issue names its task; the closed one is as it was.
  for (const issue of [anchored, labelled]) expect(readTaskFooter(issue.body)?.task).toMatch(/^task_/);
  expect(readTaskFooter(closed.body)).toBeUndefined();
  expect(app.github.issues("ada", "worms").issues).toHaveLength(3);

  // The task about a passage is marked in its margin.
  await page.goto(new URL(`/novels/${id}/scene/sec_th3w0r`, app.url).href);
  await expect(page.getByRole("button", { name: "Task: Who disagreed?" })).toBeVisible();
});

test("a journal brings its issues into To do from the palette", async ({ page, app }) => {
  const dir = app.bookRepo(sample("journal"), "estuary");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(views(page)).toBeVisible();
  const id = new URL(page.url()).pathname.split("/")[2]!;
  app.github.addIssue("ada", "estuary", { title: "Ask Mira about the boats", labels: ["per/mira-hale"] });
  await onGitHub(page, app, id, "estuary");
  await views(page).getByRole("link", { name: "To do", exact: true }).click();
  await expect(page.getByRole("region", { name: "Your GitHub issues" }).getByRole("button", { name: "Bring your GitHub issues into To do" })).toBeVisible();
  await palette(page, "Bring your GitHub issues into To do");
  await expect(notice(page)).toContainText("Brought 1 issue into To do.");
  await expect(page.getByRole("list", { name: "Any time" }).getByRole("link", { name: "Ask Mira about the boats" })).toBeVisible();
  expect(tasksIn(dir)).toEqual(["ask-mira-about-the-boats.md"]);
  await expect(page.getByRole("main")).not.toContainText(/\btasks?\b/i);
});

test("a gh-writer novel keeps its Issues: nothing is offered, and no tasks/ folder is written", async ({ page, app }) => {
  const dir = asFormat2(app.novelRepo("varn"));
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await textOpened(page.getByRole("textbox", { name: "Chapter text" }));
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await onGitHub(page, app, id, "varn");
  app.github.addIssue("ada", "varn", { title: "Rename the ferry" });
  await views(page).getByRole("link", { name: "Issues" }).click();
  await expect(page.getByRole("list", { name: "Issues" }).getByRole("link")).toHaveText(["Rename the ferry"]);
  await expect(views(page).getByRole("link", { name: "Tasks", exact: true })).toHaveCount(0);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("bring your github issues");
  await expect(page.getByRole("option", { name: /Bring your GitHub issues/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  expect(tasksIn(dir)).toEqual([]);
  expect(readTaskFooter(app.github.issues("ada", "varn").issues[0]!.body)).toBeUndefined();
});
