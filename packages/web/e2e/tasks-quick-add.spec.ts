import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, selectionSettled, test, type App } from "./fixtures.ts";

/**
 * Quick add (#366): the To do page's add line (#367). Three to-dos in a row by keyboard without
 * leaving the page, one due tomorrow by its day word and one today by its chip, each its own file in
 * tasks/ and said in the live region; Backspace takes a chosen day off, the chip's × keeps a day word
 * in the title. Then from anywhere (#368): the palette's field over a scene, the caret back in the
 * text after; the shelf's Add (#384), to the only book or one chosen; a journal's strip. Axe in light
 * and dark.
 */

const sample = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));

/** Noon on Friday 4 December on the device's clock. */
const NOON = new Date(2026, 11, 4, 12, 0);

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The text of the task file whose name starts with `slug`, or "" while there's none. */
const taskFile = (dir: string, slug: string) => {
  const name = existsSync(join(dir, "tasks")) ? readdirSync(join(dir, "tasks")).find((f) => f.startsWith(slug)) : undefined;
  return name ? readFileSync(join(dir, "tasks", name), "utf8") : "";
};

test("the To do page's add line: three in a row by keyboard, one due tomorrow by its word and one today by its chip, the line kept", async ({ page, app }) => {
  test.setTimeout(120_000);
  const dir = app.bookRepo(sample("journal"), "journal");
  await page.clock.setFixedTime(NOON);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(new URL(`/novels/${id}/tasks`, app.url).href);
  await expect(page.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();
  const url = page.url();

  const line = page.getByRole("textbox", { name: "Add a to-do" });
  await line.focus();
  const said = (text: string) => expect(page.getByRole("status").filter({ hasText: text })).toBeAttached();

  // A day word at the end is shown as a chip before it's added, and taken out of the title.
  await page.keyboard.type("Post the letters tomorrow");
  await expect(page.getByText("Due tomorrow", { exact: true })).toBeVisible();
  await expect(line).toHaveAccessibleDescription(/^Due tomorrow/);
  await audit(page);
  await page.keyboard.press("Enter");
  await expect(line).toHaveValue("");
  await expect(line).toBeFocused();
  await said("Added “Post the letters”, due tomorrow.");

  // One without a day: Any time.
  await page.keyboard.type("Mend the nets");
  await expect(page.getByText(/^Due /)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(line).toHaveValue("");
  await said("Added “Mend the nets”.");

  // Today by its chip, then on with the keyboard. Backspace in the empty line took a chosen day off first.
  await page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Tomorrow" }).click();
  await expect(line).toBeFocused();
  await expect(page.getByText("Due tomorrow", { exact: true })).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(page.getByText(/^Due /)).toHaveCount(0);
  const todayChip = page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Today" });
  await todayChip.click();
  await expect(todayChip).toHaveAttribute("aria-pressed", "true");
  await expect(line).toBeFocused();
  await page.keyboard.type("Count the curlew");
  await page.keyboard.press("Enter");
  await said("Added “Count the curlew”, due today.");
  await expect(line).toBeFocused();
  await expect(todayChip).toHaveAttribute("aria-pressed", "false");

  // Never left the page; each is one file in tasks/, nothing worked out written but the due day.
  expect(page.url()).toBe(url);
  await expect.poll(() => taskFile(dir, "post-the-letters")).toMatch(/^---\nid: task_[0-9a-z]{6}\ntitle: Post the letters\ndue: 2026-12-05\n/);
  await expect.poll(() => taskFile(dir, "mend-the-nets")).toContain("title: Mend the nets\n");
  expect(taskFile(dir, "mend-the-nets")).not.toContain("due:");
  await expect.poll(() => taskFile(dir, "count-the-curlew")).toContain("due: 2026-12-04\n");

  // Each shows at once where it belongs.
  await expect(page.getByRole("list", { name: "Today" }).getByRole("link", { name: "Count the curlew" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Tomorrow" }).getByRole("link", { name: "Post the letters" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Any time" }).getByRole("link", { name: "Mend the nets" })).toBeVisible();

  // The chip's × keeps a day word in the title.
  await page.keyboard.type("Read Sunday");
  await page.getByRole("button", { name: "Keep “Sunday” in the title" }).click();
  await expect(page.getByText(/^Due /)).toHaveCount(0);
  await expect(line).toBeFocused();
  await page.keyboard.press("Enter");
  await said("Added “Read Sunday”.");
  await expect.poll(() => taskFile(dir, "read-sunday")).toContain("title: Read Sunday\n");
  expect(taskFile(dir, "read-sunday")).not.toContain("due:");

  // A day picked.
  await page.keyboard.type("Clean the hide");
  await page.getByRole("button", { name: "Pick a day…" }).click();
  const picker = page.getByRole("textbox", { name: "Due day" });
  await expect(picker).toBeFocused();
  await picker.fill("2026-12-20");
  await picker.press("Enter");
  await expect(line).toBeFocused();
  await expect(page.getByText(/^Due Sun,? 20 Dec$/)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => taskFile(dir, "clean-the-hide")).toContain("due: 2026-12-20\n");
  await audit(page);

  // A to-do the engine can't write comes back to the line, its day with it: no words lost.
  await page.route(/\/api\/novels\/[^/]+\/tasks$/, (route) => (route.request().method() === "POST" ? route.fulfill({ status: 500, json: { error: { code: "INTERNAL", message: "The disk is full" } } }) : route.fallback()));
  await line.focus();
  await page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Tomorrow" }).click();
  await page.keyboard.type("Lost words");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Couldn't make the to-do" })).toBeVisible();
  await expect(line).toHaveValue("Lost words");
  await expect(page.getByText("Due tomorrow", { exact: true })).toBeVisible();
  await page.unroute(/\/api\/novels\/[^/]+\/tasks$/);

  // Escape leaves the line.
  await line.focus();
  await page.keyboard.press("Escape");
  await expect(line).not.toBeFocused();
});

const STATION = "manuscript/01-return/01-arrival/01-the-station.md";

test("Quick add a task… from the palette over a scene: Enter adds and closes, and the caret is back in the text where it was", async ({ page, app }) => {
  test.setTimeout(120_000);
  const dir = app.novelRepo("varn");
  await page.clock.setFixedTime(NOON);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await expect(text).toBeFocused();
  await text.getByText(/the way you count stitches in a wound\./).click();
  await selectionSettled(page);
  await page.keyboard.press("End");
  const url = page.url();

  await palette(page, "Quick add a task");
  const dialog = page.getByRole("dialog", { name: "Quick add a task" });
  const line = dialog.getByRole("textbox", { name: "Add a task" });
  await expect(line).toBeFocused();
  await audit(page);
  await page.keyboard.type("Check the train times monday");
  await expect(dialog.getByText(/^Due Mon,? 7 Dec$/)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: /^Added “Check the train times”, due Mon,? 7 Dec\.$/ })).toBeAttached();

  // Back in the text, the caret where it was: what's typed next follows the sentence.
  await expect(text).toBeFocused();
  expect(page.url()).toBe(url);
  await page.keyboard.type(" She waited.");
  await expect.poll(() => readFileSync(join(dir, STATION), "utf8"), { timeout: 10_000 }).toContain("in a wound. She waited.");
  await expect.poll(() => taskFile(dir, "check-the-train-times")).toContain("title: Check the train times\ndue: 2026-12-07\n");

  // Escape closes it with nothing added, back in the text too.
  await palette(page, "Quick add a task");
  await expect(line).toBeFocused();
  await page.keyboard.type("Not this one");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(text).toBeFocused();
  expect(readdirSync(join(dir, "tasks"))).toHaveLength(1);
});

/** A book put on the shelf, beside the one the server was started on. */
async function shelve(page: Page, app: App, dir: string) {
  const r = await page.request.post(`${app.url}/api/library`, { data: { path: dir }, headers: { origin: app.url } });
  expect(r.ok()).toBe(true);
}

test("the shelf's Add adds a to-do to the only book, then a task to one chosen from the list, in its popover, and gives the focus back to Add (#384)", async ({ page, app }) => {
  test.setTimeout(120_000);
  const journal = app.bookRepo(sample("journal"), "journal");
  const nonfiction = app.bookRepo(sample("nonfiction"), "nonfiction");
  await page.clock.setFixedTime(NOON);
  await app.restart(journal);
  await page.goto(app.launchUrl);
  await expect(page).not.toHaveURL(/token=/);
  await page.goto(`${app.url}/`);
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  const today = page.getByRole("region", { name: "Today", exact: true });
  const add = page.getByRole("button", { name: "Add", exact: true });
  // Nothing due, and no add line on the page.
  await expect(today).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);

  // One book: Add, To-do, the line in a popover over Add, with no list to choose from.
  await add.focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "To-do" })).toBeFocused();
  await audit(page);
  await page.keyboard.press("Enter");
  // Named in the words of the book the line starts with, the one opened last.
  const popover = page.getByRole("dialog", { name: /^Add a (to-do|task)$/ });
  await expect(popover).toHaveAccessibleName("Add a to-do");
  const toJournal = popover.getByRole("textbox", { name: "Add a to-do to A Year at the Estuary" });
  await expect(toJournal).toBeFocused();
  await expect(popover.getByRole("combobox")).toHaveCount(0);
  await audit(page);
  await page.keyboard.type("Fill the feeders today");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Added “Fill the feeders” to A Year at the Estuary, due today." })).toBeAttached();
  await expect(toJournal).toBeFocused();
  await expect(today.getByRole("list", { name: "A Year at the Estuary: to do" }).getByRole("link", { name: "Fill the feeders" })).toBeVisible();
  await expect.poll(() => taskFile(journal, "fill-the-feeders")).toContain("due: 2026-12-04\n");
  await page.keyboard.press("Escape");
  await expect(popover).toHaveCount(0);
  await expect(add).toBeFocused();

  // Two: from the palette this time; the book is chosen, and the line is in its words.
  await shelve(page, app, nonfiction);
  await page.reload();
  await palette(page, "add a to-do");
  await expect(popover).toBeVisible();
  const book = popover.getByRole("combobox", { name: "To" });
  await book.selectOption({ label: "Small Ploughs" });
  const toBook = popover.getByRole("textbox", { name: "Add a task to Small Ploughs" });
  await toBook.focus();
  await page.keyboard.type("Check the plough's date");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: "Added “Check the plough's date” to Small Ploughs." })).toBeAttached();
  await expect(toBook).toBeFocused();
  await expect.poll(() => taskFile(nonfiction, "check-the-ploughs-date")).toContain("title: Check the plough's date\n");
  expect(taskFile(journal, "check-the-ploughs-date")).toBe("");
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(add).toBeFocused();
});

test("a journal's strip over today's entry has the add line: added there, shown in it at once", async ({ page, app }) => {
  const dir = app.bookRepo(sample("journal"), "journal");
  await page.clock.setFixedTime(NOON);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const write = page.getByRole("textbox", { name: "Write today's entry" });
  // The page has put its focus in today's entry, before it's moved.
  await expect(write).toBeFocused();
  await selectionSettled(page);
  // Shown with nothing due yet, for the line.
  const strip = page.getByRole("main").getByRole("region", { name: "Today", exact: true });
  await expect(strip.getByRole("listitem")).toHaveCount(0);
  const line = strip.getByRole("textbox", { name: "Add a to-do" });
  await line.click();
  await expect(line).toBeFocused();
  await page.keyboard.type("Ring the warden today");
  await page.keyboard.press("Enter");
  await expect(strip.getByRole("link", { name: "Ring the warden" })).toBeVisible();
  await expect(line).toBeFocused();
  await expect.poll(() => taskFile(dir, "ring-the-warden")).toContain("due: 2026-12-04\n");
  await audit(page);
});
