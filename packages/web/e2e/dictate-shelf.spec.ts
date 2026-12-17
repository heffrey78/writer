import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { asDesktop, axe, expect, hear, launch, shelfAdd, test, type App } from "./fixtures.ts";

/**
 * Dictate from the shelf, then choose where it goes (#254, #258): listening at once with no book
 * chosen, each settled phrase kept on this device (D25), paused and gone on with, and waiting on the
 * shelf until it's placed or discarded; killed mid-dictation, nothing settled is lost.
 */

const folder = (app: App) => join(app.home, "config", "dictations");
const kept = (app: App) => (existsSync(folder(app)) ? readdirSync(folder(app)).filter((f) => f.endsWith(".md")) : []);
const keptText = (app: App) => kept(app).map((f) => readFileSync(join(folder(app), f), "utf8")).join("\n");
const said = (page: Page, text: string) => expect(page.getByRole("status").filter({ hasText: new RegExp(`^${text}$`) })).toHaveCount(1);

async function shelf(page: Page, app: App) {
  await launch(page, app, "/");
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
}

test("Dictate from the shelf's Add listens at once into a page of its own, keeps each phrase on this computer, pauses, and waits on the shelf until it's discarded", async ({ page, app }) => {
  await asDesktop(page, { dictation: true });
  await shelf(page, app);
  // Add, by keyboard: Dictate is its first choice.
  await page.getByRole("button", { name: "Add", exact: true }).focus();
  await page.keyboard.press("Enter");
  const dictate = page.getByRole("menuitem", { name: "Dictate" });
  await expect(dictate).toBeFocused();
  await expect(dictate).toHaveAttribute("aria-keyshortcuts", /^(Control|Meta)\+Shift\+D$/);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/dictate\/d[0-9a-z]+$/);
  const words = page.getByRole("textbox", { name: "Dictation" });
  await expect(words).toBeFocused();
  await said(page, "Listening");
  await expect(page.getByRole("region", { name: "Dictation" })).toContainText("Listening…");
  // Nothing's kept until there's something to keep.
  expect(kept(app)).toEqual([]);

  await hear(page, { kind: "heard", text: "the bridge at dawn" });
  await expect(words.locator(".ghw-heard")).toHaveText(/the bridge at dawn$/i);
  await hear(page, { kind: "settled", text: "The bridge at dawn looked smaller than Ada remembered." });
  await expect(words).toContainText("The bridge at dawn looked smaller than Ada remembered.");
  await expect.poll(() => keptText(app), { timeout: 5_000 }).toContain("The bridge at dawn looked smaller than Ada remembered.");
  expect(keptText(app)).toMatch(/^---\ncreated: .+\nwords: 9\n---\n/);
  await expect(page.getByText("Kept on this computer")).toBeVisible();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  // Escape pauses, from the words; Go on listens again; typing is kept too.
  await page.keyboard.press("Escape");
  await said(page, "Paused");
  await expect(page.getByRole("button", { name: "Go on" })).toBeVisible();
  await expect(words).toBeFocused();
  await page.keyboard.type(" Varn sent no one.");
  await expect.poll(() => keptText(app)).toContain("remembered. Varn sent no one.");
  await page.getByRole("button", { name: "Go on" }).click();
  await said(page, "Listening");
  await hear(page, { kind: "settled", text: "new paragraph" });
  await hear(page, { kind: "settled", text: "She told herself that was a kindness." });
  await expect.poll(() => keptText(app)).toContain("Varn sent no one.\n\nShe told herself that was a kindness.");

  // Leaving it: waiting on the shelf, with its first words, the newest first.
  await shelf(page, app);
  const waiting = page.getByRole("region", { name: "Waiting to be placed · 1" });
  await expect(waiting).toContainText("“The bridge at dawn looked smaller than Ada remembered. Varn sent no one. She told herself that was a kindness.”");
  await expect(waiting).toContainText(/Today, .+ · 20 words/);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  // Opened again from the shelf: its words, and not listening.
  await waiting.getByRole("link", { name: /^Open the dictation/ }).click();
  await expect(words).toContainText("She told herself that was a kindness.");
  await expect(page.getByRole("region", { name: "Dictation" })).toContainText("Paused");

  // Discard asks first, and deletes it from the device.
  await page.getByRole("button", { name: "Discard…" }).click();
  const ask = page.getByRole("alertdialog");
  await expect(ask).toContainText("can't be undone");
  await ask.getByRole("button", { name: "Discard" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await said(page, "The dictation is discarded.");
  await expect(page.getByRole("region", { name: /^Waiting to be placed/ })).toHaveCount(0);
  expect(kept(app)).toEqual([]);
});

test("Dictate from the shelf's key and the palette; a dictation left without a word isn't kept", async ({ page, app }) => {
  await asDesktop(page, { dictation: true });
  await shelf(page, app);
  await page.keyboard.press("ControlOrMeta+Shift+D");
  await expect(page).toHaveURL(/\/dictate\/d[0-9a-z]+$/);
  await said(page, "Listening");
  await page.getByRole("button", { name: "Done: choose where it goes" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  expect(kept(app)).toEqual([]);
  await expect(page.getByRole("region", { name: /^Waiting to be placed/ })).toHaveCount(0);

  // A shelf whose computer can't hear offers none.
  const other = await page.context().newPage();
  await launch(other, app, "/");
  await expect(other.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await other.getByRole("button", { name: "Add", exact: true }).click();
  await expect(other.getByRole("menu", { name: "Add" }).getByRole("menuitem")).toHaveText(["New book", "Open a folder", "Clone from GitHub"]);
});

test("killed while dictating, Writer starts again with every settled phrase waiting on the shelf", async ({ page, app }) => {
  await asDesktop(page, { dictation: true });
  await shelf(page, app);
  await shelfAdd(page, "Dictate");
  await said(page, "Listening");
  await hear(page, { kind: "settled", text: "The ford floods in spring." });
  await hear(page, { kind: "settled", text: "Nobody crosses before May." });
  await expect.poll(() => keptText(app)).toContain("The ford floods in spring. Nobody crosses before May.");
  // Still being heard: this may be lost, and nothing else.
  await hear(page, { kind: "heard", text: "except the" });
  await app.kill();
  await app.restart();
  await asDesktop(page, { dictation: true });
  await shelf(page, app);
  await expect(page.getByRole("region", { name: "Waiting to be placed · 1" })).toContainText("“The ford floods in spring. Nobody crosses before May.”");
});
