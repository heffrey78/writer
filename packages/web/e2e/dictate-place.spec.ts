import { appendFileSync, existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { asDesktop, axe, calls, expect, hear, launch, shelfAdd, test, type App } from "./fixtures.ts";

/**
 * Where a dictation goes (#254, #259): every book on the shelf, then a place in its kind's own words;
 * placed, the book's file has the words and the device lets the dictation go (D25).
 */

const journal = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const novelWords = /\b(scenes?|chapters?|manuscript|story bible|novel)\b/i;
const dictations = (app: App) => join(app.home, "config", "dictations");
const kept = (app: App) => (existsSync(dictations(app)) ? readdirSync(dictations(app)).filter((f) => f.endsWith(".md")) : []);
const said = (page: Page, text: string) => expect(page.getByRole("status").filter({ hasText: new RegExp(`^${text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`) })).toHaveCount(1);

/** A shelf with the sample novel and the sample journal on it, the journal used last. */
async function twoBooks(page: Page, app: App): Promise<{ novel: string; journal: string }> {
  await asDesktop(page, { dictation: true });
  await launch(page, app, "/");
  const add = async (path: string) => {
    const r = await page.request.post(`${app.url}/api/library`, { data: { path }, headers: { origin: app.url } });
    expect(r.ok()).toBe(true);
    return path;
  };
  const novel = await add(app.novelRepo("varn"));
  const diary = await add(app.bookRepo(journal, "estuary"));
  return { novel, journal: diary };
}

async function dictate(page: Page, app: App, words: string) {
  await launch(page, app, "/");
  await shelfAdd(page, "Dictate");
  await expect(page.getByRole("region", { name: "Dictation" })).toContainText("Listening…");
  await hear(page, { kind: "settled", text: words });
  await expect(page.getByRole("textbox", { name: "Dictation" })).toContainText(words);
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Where do these words go?" })).toBeVisible();
}

/**
 * Every alert the page shows from now on, however briefly: placing once flashed "Couldn't open the
 * dictation" between the words going in and the shelf (#287).
 */
async function alertsFrom(page: Page): Promise<() => Promise<string[]>> {
  await page.evaluate(() => {
    const seen: string[] = ((window as unknown as { alertsSeen: string[] }).alertsSeen = []);
    const look = () => document.querySelectorAll('[role="alert"]').forEach((a) => a.textContent?.trim() && !seen.includes(a.textContent.trim()) && seen.push(a.textContent.trim()));
    new MutationObserver(look).observe(document.body, { subtree: true, childList: true, characterData: true });
  });
  return () => page.evaluate(() => (window as unknown as { alertsSeen: string[] }).alertsSeen);
}

/** Every file under `dir` (not .git) that has `text`. */
function filesWith(dir: string, text: string): string[] {
  return readdirSync(dir, { recursive: true, withFileTypes: true })
    .filter((e) => e.isFile() && !e.parentPath.includes(".git") && e.name.endsWith(".md"))
    .map((e) => join(e.parentPath, e.name))
    .filter((f) => readFileSync(f, "utf8").includes(text));
}

test("placed in today's journal entry from the shelf: the entry made with the words, the dictation let go, a journal's words throughout", async ({ page, app }) => {
  const books = await twoBooks(page, app);
  await dictate(page, app, "The herons came back to the mudflats this morning.");

  const bookChoice = page.getByRole("group", { name: "Book" });
  await expect(bookChoice.getByRole("radio")).toHaveCount(2);
  await bookChoice.getByRole("radio", { name: /A Year at the Estuary/ }).check();
  const where = page.getByRole("group", { name: "Where in A Year at the Estuary" });
  // Today's entry first, from the daily module; then the journal's own words.
  await expect(where.getByRole("radio").first()).toHaveAccessibleName("Today's entry");
  await expect(where.getByRole("radio").first()).toBeChecked();
  await expect(where).toContainText("In an entry");
  await expect(page.getByRole("main")).not.toContainText(novelWords);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  const alerts = await alertsFrom(page);
  await page.getByRole("button", { name: "Add to today's entry" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await said(page, "Added to today's entry in A Year at the Estuary.");
  expect(await alerts()).toEqual([]);
  await expect(page.getByRole("button", { name: "Open where the words went" })).toBeVisible();
  await expect.poll(() => filesWith(books.journal, "The herons came back to the mudflats this morning.").length).toBe(1);
  expect(kept(app)).toEqual([]);
  await expect(page.getByRole("region", { name: /^Waiting to be placed/ })).toHaveCount(0);
});

test("placed at the end of a scene changed on disk meanwhile: both kept; left for later, it waits", async ({ page, app }) => {
  const books = await twoBooks(page, app);
  await dictate(page, app, "Ben did not wave back.");

  // Left for later: still waiting.
  await page.getByRole("button", { name: "Leave it for later" }).click();
  await said(page, "The dictation is waiting to be placed.");
  const waiting = page.getByRole("region", { name: "Waiting to be placed · 1" });
  await waiting.getByRole("button", { name: /^Place the dictation/ }).click();

  await page.getByRole("group", { name: "Book" }).getByRole("radio", { name: /The Bridge at Varn/ }).check();
  const where = page.getByRole("group", { name: "Where in The Bridge at Varn" });
  await where.getByRole("radio", { name: "In a scene" }).check();
  await page.getByRole("searchbox", { name: "Search the scenes" }).fill("span");
  await page.getByRole("radio", { name: /Walking the Span/ }).check();
  await expect(page.getByRole("group", { name: "Where in the scene" }).getByRole("radio", { name: "At the end" })).toBeChecked();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  // Typed into elsewhere while the picker's open.
  const scene = join(books.novel, "manuscript/01-return/01-arrival/02-the-bridge.md");
  const before = readFileSync(scene, "utf8");
  appendFileSync(scene, "\nWritten in another window.\n");

  const alerts = await alertsFrom(page);
  await page.getByRole("button", { name: "Add to the end of ‘Walking the Span’" }).click();
  await said(page, "Added to the end of ‘Walking the Span’ in The Bridge at Varn.");
  expect(await alerts()).toEqual([]);
  const after = readFileSync(scene, "utf8");
  expect(after.startsWith(before)).toBe(true);
  expect(after.endsWith("\nWritten in another window.\n\nBen did not wave back.\n")).toBe(true);
  expect(kept(app)).toEqual([]);
});

test("with the keyboard alone: a new note made of a dictation", async ({ page, app }) => {
  const books = await twoBooks(page, app);
  await dictate(page, app, "Ask the ferryman about the toll.");
  // The book chosen with arrows, the place with arrows, then the button.
  await page.getByRole("group", { name: "Book" }).getByRole("radio").first().focus();
  await page.keyboard.press("ArrowDown");
  await expect(page.getByRole("group", { name: "Book" }).getByRole("radio", { name: /The Bridge at Varn/ })).toBeChecked();
  const where = page.getByRole("group", { name: "Where in The Bridge at Varn" });
  await expect(where.getByRole("radio", { name: "In a scene" })).toBeChecked();
  await page.keyboard.press("Tab");
  await expect(where.getByRole("radio", { name: "In a scene" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(where.getByRole("radio", { name: "A new note" })).toBeChecked();
  await page.keyboard.press("Enter");
  await said(page, "Made a new note in The Bridge at Varn.");
  await expect.poll(() => filesWith(join(books.novel, "notes"), "Ask the ferryman about the toll.").length).toBe(1);
  expect(kept(app)).toEqual([]);
});

test("made a new to-do, its title the words; a longer one added to the end of an open one (#478)", async ({ page, app }) => {
  const books = await twoBooks(page, app);
  const bookChoice = page.getByRole("group", { name: "Book" });
  const where = page.getByRole("group", { name: "Where in A Year at the Estuary" });
  await dictate(page, app, "Fill the feeders.");
  await bookChoice.getByRole("radio", { name: /A Year at the Estuary/ }).check();
  await where.getByRole("radio", { name: "A new to-do" }).check();
  await expect(page.getByRole("textbox", { name: "The new to-do's title" })).toHaveValue("Fill the feeders");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.getByRole("button", { name: "Make a new to-do" }).click();
  await said(page, "Made a new to-do in A Year at the Estuary.");
  const file = join(books.journal, "tasks/fill-the-feeders.md");
  const made = readFileSync(file, "utf8");
  expect(made).toMatch(/^---\nid: task_\w{6}\ntitle: Fill the feeders\ncreated: [\dT:-]+\n---\n$/);
  expect(kept(app)).toEqual([]);

  await dictate(page, app, "The niger seed is in the shed.");
  await bookChoice.getByRole("radio", { name: /A Year at the Estuary/ }).check();
  await where.getByRole("radio", { name: "Add to a to-do" }).check();
  await page.getByRole("button", { name: "Choose the to-do" }).click();
  await expect(page.getByRole("alert")).toHaveText("Choose the to-do the words go in.");
  await page.getByRole("searchbox", { name: "Search To do" }).fill("feed");
  await page.getByRole("radio", { name: "Fill the feeders" }).check();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.getByRole("button", { name: "Add to the end of ‘Fill the feeders’" }).click();
  await said(page, "Added to the end of ‘Fill the feeders’ in A Year at the Estuary.");
  expect(readFileSync(file, "utf8")).toBe(`${made}The niger seed is in the shed.\n`);
  expect(kept(app)).toEqual([]);
  await page.getByRole("button", { name: "Open where the words went" }).click();
  // In the desktop app the book has a window of its own, opened on the to-do.
  await expect.poll(() => calls(page, "open_novel")).toEqual([{ id: expect.stringMatching(/^lib_/), path: `tasks/${/task_\w{6}/.exec(made)![0]}` }]);
});

test("a dictation that isn't on the device: the page says it couldn't open it", async ({ page, app }) => {
  await twoBooks(page, app);
  await launch(page, app, "/dictate/dnothere/place");
  await expect(page.getByRole("alert")).toContainText("Couldn't open the dictation");
});
