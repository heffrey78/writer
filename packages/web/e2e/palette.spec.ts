import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, test, type App } from "./fixtures.ts";

const palette = (page: Page) => page.getByRole("dialog", { name: "Command palette" });
const search = (page: Page) => palette(page).getByRole("combobox");

async function open(page: Page, app: App) {
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
}

async function run(page: Page, query: string) {
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search(page)).toBeFocused();
  await page.keyboard.type(query);
  await page.keyboard.press("Enter");
  await expect(palette(page)).toHaveCount(0);
}

test("runs a writing command from the palette and returns to the text", async ({ page, app }) => {
  await open(page, app);
  await run(page, "focus mode");
  await expect(page.getByRole("tree", { name: "Manuscript" })).toBeHidden();
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("focus mode");
  await expect(palette(page).getByRole("option", { name: /Focus mode/ })).toContainText("On");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("tree", { name: "Manuscript" })).toBeVisible();
});

test("leaves focus mode behind on a page that isn't for writing, and picks it up again in a scene", async ({ page, app }) => {
  await open(page, app);
  await run(page, "focus mode");
  await expect(page.getByRole("banner")).toBeHidden();
  // Only the editor turns focus mode off, so the Outline keeps its chrome.
  await run(page, "outline");
  await expect(page.getByRole("heading", { level: 1, name: "Outline" })).toBeVisible();
  await expect(page.getByRole("banner")).toBeVisible();
  await expect(page.getByRole("tree", { name: "Manuscript" })).toBeVisible();
  await run(page, "ledger");
  await expect(page.getByRole("textbox", { name: "Scene text" })).toBeFocused();
  await expect(page.getByRole("tree", { name: "Manuscript" })).toBeHidden();
});

// Whatever other groups are listed sooner: "new scene" once had "New note on this scene" first (#502).
for (const [kind, sample, commands] of [
  ["a novel", "novel", ["New scene", "New chapter", "New part"]],
  ["a campaign", "campaign", ["New scene", "New session", "New arc"]],
  ["a non-fiction book", "nonfiction", ["New section", "New chapter"]],
] as const)
  test(`runs the command its words name, in ${kind}'s own: ${commands.join(", ")}`, async ({ page, app }) => {
    await app.restart(app.bookRepo(fileURLToPath(new URL(`../../../examples/sample-${sample}`, import.meta.url)), sample));
    await page.goto(app.launchUrl);
    await expect(page.locator(".ghw-prose").first()).toBeFocused();
    for (const name of commands) {
      await run(page, name.toLowerCase());
      const dialog = page.getByRole("dialog", { name, exact: true });
      await expect(dialog).toBeVisible();
      await page.keyboard.press("Escape");
      await expect(dialog).toHaveCount(0);
    }
    // And the note's command is still first for its own name.
    await run(page, "new note");
    await expect(page.getByRole("dialog", { name: "New note", exact: true })).toBeVisible();
  });

test("finds a journal's entry for today by \"new entry\", and an adding command by \"add\"", async ({ page, app }) => {
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await page.goto(app.launchUrl);
  await expect(page.locator(".ghw-prose").first()).toBeVisible();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(search(page)).toBeFocused();
  const first = palette(page).getByRole("option").first();
  for (const [words, title] of [["new entry", "Today's entry"], ["add", /^Add /]] as const) {
    await search(page).fill(words);
    await expect(first).toHaveText(title);
    await expect(first).toHaveAttribute("aria-selected", "true");
  }
});

test("opens a scene by its title, and lists recent commands first", async ({ page, app }) => {
  await open(page, app);
  await run(page, "ledger");
  await expect(page.getByRole("heading", { level: 1, name: "Ben's Ledger" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Scene text" })).toBeFocused();
  await page.keyboard.press("ControlOrMeta+k");
  await expect(palette(page).getByRole("group", { name: "Recent" }).getByRole("option")).toHaveText(["Scene: Ben's Ledger"]);
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Scene text" })).toBeFocused();
});

test("reaches sync, checkpoints, the library and the theme", async ({ page, app }) => {
  await open(page, app);
  await run(page, "checkpoints");
  await expect(page.getByRole("dialog", { name: "Drafts" })).toBeVisible();
  await page.keyboard.press("Escape");
  await run(page, "theme dark");
  await expect.poll(() => page.evaluate(() => document.documentElement.dataset.theme)).toBe("dark");
  await run(page, "your books");
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  // From the library, a novel opens by name.
  await run(page, "bridge at varn");
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
});

test("Drafts opened from the palette closes back to the text, with the caret where it was", async ({ page, app }) => {
  await open(page, app);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Before.");
  await run(page, "checkpoints");
  await expect(page.getByRole("dialog", { name: "Drafts" })).toBeVisible();
  await page.keyboard.press("Escape");
  // Not the header's Drafts button, as Radix would have it.
  await expect(text).toBeFocused();
  await page.keyboard.type(" After.");
  await expect(text).toContainText("Before. After.");
});

test("says when nothing matches", async ({ page, app }) => {
  await open(page, app);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("zzzzqqq");
  await expect(palette(page)).toContainText("No matching commands");
});

test("lists every shortcut, from the editor and the app", async ({ page, app }) => {
  await open(page, app);
  await page.keyboard.press("ControlOrMeta+/");
  const reference = page.getByRole("dialog", { name: "Keyboard shortcuts" });
  for (const title of ["Command palette", "Italic", "Focus mode", "Find in scene", "Spelling suggestions"]) await expect(reference.getByText(title, { exact: true })).toBeVisible();
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
});
