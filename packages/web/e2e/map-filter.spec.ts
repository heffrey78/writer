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

  // A chip goes by Backspace; then both are back, and the address forgets it. (The menu closing gives
  // Export its focus back: wait for that, or it takes it from the chip.)
  await expect(page.getByRole("button", { name: "Export" })).toBeFocused();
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

const campaign = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));

test("a campaign's Timeline, its lanes the places, filtered by the faction holding them", async ({ page, app }) => {
  const dir = app.bookRepo(campaign, "campaign");
  // The book gives its locations a faction of their own (a campaign's locations have no fields of the kind's).
  writeFileSync(join(dir, "book.yaml"), `${readFileSync(join(dir, "book.yaml"), "utf8")}entity_fields:\n  location:\n    - key: faction\n      holds: entry\n      type: faction\n`);
  giveFields(dir, "codex/locations/saltmere.md", { faction: "fac_watch0" });
  giveFields(dir, "codex/locations/belfry.md", { faction: "fac_t1de00" });
  app.git(dir, "commit", "-qam", "Who holds where");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await openView(page, "Timeline");
  const panel = page.getByRole("tabpanel", { name: "Timeline" });
  await expect(panel).toContainText("Saltmere");
  await expect(panel).toContainText("The Belfry");

  await palette(page, "Campaign map: filter by faction");
  const filter = page.getByRole("dialog", { name: "Filter the locations" });
  await expect(filter.getByRole("combobox", { name: "Field" })).toHaveValue("faction");
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "The Tide Choir" });
  await filter.getByRole("button", { name: "Show only these" }).press("Enter");
  await expect(panel).not.toContainText("Saltmere");
  await expect(panel).toContainText("The Belfry");
  await expect(page).toHaveURL(/[?&]field\.faction=fac_t1de00/);
  await expect(page.getByRole("status").filter({ hasText: "of 2 locations" })).toHaveText("1 of 2 locations");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  await page.getByRole("button", { name: "Export" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download SVG" }).click()]);
  expect(file.suggestedFilename()).toBe("timeline-the-tide-choir.svg");
  expect(readFileSync((await file.path())!, "utf8")).toContain("(Faction: The Tide Choir)");

  await page.reload();
  await expect(panel).not.toContainText("Saltmere");
  await page.getByRole("button", { name: "Remove the filter: Faction: The Tide Choir" }).click();
  await expect(panel).toContainText("Saltmere");
  await expect(page).not.toHaveURL(/field\./);
});

test("a novel's Plotlines filtered by a plotline's field, and its Timeline's point-of-view lanes by a character's", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  writeFileSync(join(dir, "book.yaml"), `${readFileSync(join(dir, "book.yaml"), "utf8")}entity_fields:\n  plotline:\n    - key: arc\n      holds: choice\n      options: [main, sub]\n`);
  giveFields(dir, "bible/plotlines/the-sale.md", { arc: "main" });
  giveFields(dir, "bible/plotlines/bens-debt.md", { arc: "sub" });
  app.git(dir, "commit", "-qam", "Arcs");
  const snapshot = readFileSync(join(dir, "diagrams/plotlines.svg"), "utf8");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  await openView(page, "Plotlines");
  const lanes = page.getByRole("grid", { name: "Plotlines by scene" }).getByRole("rowheader");
  await expect(lanes).toHaveText(["Ben's Debt", "The Sale"]);

  // By keyboard: the Filter opens from its button, its field first.
  await page.getByRole("button", { name: "Filter", exact: true }).focus();
  await page.keyboard.press("Enter");
  const filter = page.getByRole("dialog", { name: "Filter the plotlines" });
  await expect(filter.getByRole("combobox", { name: "Field" })).toBeFocused();
  await expect(filter.getByRole("combobox", { name: "Field" })).toHaveValue("arc");
  await filter.getByRole("combobox", { name: "Value" }).selectOption("main");
  await filter.getByRole("button", { name: "Show only these" }).press("Enter");
  await expect(lanes).toHaveText(["The Sale"]);
  await expect(page).toHaveURL(/[?&]field\.arc=main/);
  await expect(page.getByRole("status").filter({ hasText: "of 2 plotlines" })).toHaveText("1 of 2 plotlines");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.getByRole("button", { name: "Export" }).click();
  const [file] = await Promise.all([page.waitForEvent("download"), page.getByRole("menuitem", { name: "Download SVG" }).click()]);
  expect(file.suggestedFilename()).toBe("plotlines-main.svg");
  expect(readFileSync((await file.path())!, "utf8")).toContain("Plotlines by scene (Arc: main)");
  expect(readFileSync(join(dir, "diagrams/plotlines.svg"), "utf8")).toBe(snapshot);
  await page.getByRole("button", { name: "Clear" }).click();
  await expect(lanes).toHaveText(["Ben's Debt", "The Sale"]);

  // The Timeline by point of view: its lanes are characters.
  await page.getByRole("tab", { name: "Timeline" }).click();
  const timeline = page.getByRole("tabpanel", { name: "Timeline" });
  await expect(timeline).toContainText("Ada Varn");
  await palette(page, "Story map: filter by occupation");
  const characters = page.getByRole("dialog", { name: "Filter the characters" });
  await characters.getByRole("combobox", { name: "Value" }).selectOption("Toll keeper");
  await characters.getByRole("button", { name: "Show only these" }).press("Enter");
  await expect(timeline).toContainText("Ben Varn");
  await expect(timeline).not.toContainText("Ada Varn");
  await expect(timeline).not.toContainText("Off page");

  // Lanes by plotline: a field of the plotlines', not the characters', is asked for.
  await page.getByRole("combobox", { name: "Lanes" }).selectOption({ label: "Plotline" });
  await expect(page.getByRole("button", { name: /^Remove the filter/ })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Filter", exact: true })).toBeVisible();
});
