import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, openView, palette, selectionSettled, test, type App } from "./fixtures.ts";

/**
 * The map's Filter (#363): its rows cut to the entries whose fields hold a chosen value, kept in the
 * address, shown as chips with Clear and a count, and in the palette.
 */

const journal = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const novelWords = /\b(scenes?|chapters?|characters?|story map|novel)\b/i;

/** Gives an entry's file fields, under its front matter's `fields:`. */
function giveFields(dir: string, file: string, fields: Record<string, string>) {
  const path = join(dir, file);
  const text = readFileSync(path, "utf8");
  const lines = Object.entries(fields).map(([k, v]) => `  ${k}: ${v}\n`).join("");
  writeFileSync(path, text.replace(/\n---\n/, `\nfields:\n${lines}---\n`));
}

async function openJournal(page: Page, app: App) {
  const dir = app.bookRepo(journal, "journal");
  giveFields(dir, "index/people/mira.md", { home: "pl_5p1t00" });
  giveFields(dir, "index/people/tomas.md", { home: "pl_51v1ce" });
  app.git(dir, "commit", "-qam", "Where they live");
  await page.clock.setFixedTime(new Date("2026-10-23T09:00:00"));
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeFocused();
  await selectionSettled(page);
  return dir;
}

const people = (page: Page) => page.getByRole("grid", { name: /^People by / }).getByRole("rowheader");

test("a journal's Presence filtered to the people of one home: by keyboard, kept in the address, exported with its name, and cleared", async ({ page, app }) => {
  const dir = await openJournal(page, app);
  const snapshot = readFileSync(join(dir, "diagrams/presence-people.svg"), "utf8");
  await openView(page, "Presence");
  await expect(people(page)).toHaveText([/^Mira Hale/, /^Tomas Vey/]);

  // From the palette, in the journal's words: the Filter opens on the field.
  await palette(page, "Journal map: filter by home");
  const filter = page.getByRole("dialog", { name: "Filter the people" });
  await expect(filter).toBeVisible();
  await expect(filter.getByRole("combobox", { name: "Field" })).toHaveValue("home");
  await expect(filter.getByRole("combobox", { name: "Value" }).getByRole("option")).toHaveText(["The North Spit", "The Old Sluice"]);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await filter.getByRole("combobox", { name: "Value" }).focus();
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "The North Spit" });
  await page.keyboard.press("Tab");
  await expect(filter.getByRole("button", { name: "Show only these" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(filter).toHaveCount(0);

  await expect(people(page)).toHaveText([/^Mira Hale/]);
  await expect(page).toHaveURL(/[?&]field\.home=pl_5p1t00/);
  await expect(page.getByRole("status").filter({ hasText: "of 2 people" })).toHaveText("1 of 2 people");
  const chip = page.getByRole("button", { name: "Remove the filter: Home: The North Spit" });
  await expect(chip).toBeVisible();
  await expect(page.locator("main")).not.toContainText(novelWords);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  // A reload keeps it.
  await page.reload();
  await expect(people(page)).toHaveText([/^Mira Hale/]);
  await expect(chip).toBeVisible();

  // The export is what's shown, its filter named; the book's own diagram stays whole.
  await page.getByRole("button", { name: "Export" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download SVG" }).click()]);
  expect(file.suggestedFilename()).toBe("presence-people-the-north-spit.svg");
  const svg = readFileSync((await file.path())!, "utf8");
  expect(svg).toContain("People by entry (Home: The North Spit)");
  expect(svg).toContain("Mira Hale");
  expect(svg).not.toContain("Tomas Vey");
  expect(readFileSync(join(dir, "diagrams/presence-people.svg"), "utf8")).toBe(snapshot);

  // A chip goes by Backspace; then both are back, and the address forgets it.
  await chip.focus();
  await page.keyboard.press("Backspace");
  await expect(people(page)).toHaveText([/^Mira Hale/, /^Tomas Vey/]);
  await expect(page).not.toHaveURL(/field\./);
  await expect(page.getByRole("button", { name: "Clear" })).toHaveCount(0);

  // Two at once, then Clear: another type's field in the address is ignored, not an empty map.
  await page.goto(`${page.url().split("?")[0]}?field.home=pl_51v1ce&field.region=North`);
  await expect(people(page)).toHaveText([/^Tomas Vey/]);
  await expect(page.getByRole("button", { name: /^Remove the filter/ })).toHaveCount(1);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(people(page)).toHaveText([/^Mira Hale/, /^Tomas Vey/]);
  await expect(page).not.toHaveURL(/field\.home/);
});
