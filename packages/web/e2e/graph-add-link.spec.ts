import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, sample, test, type App } from "./fixtures.ts";
import { choose, drawLine, line, links, openRelationships, step } from "./graph-picture.ts";

/*
 * Adding from the Relationships page in a book whose links are its entries' fields (format 4, D29), as
 * every new book's are: the kinds of link that fit, from the entry in the middle or for the two a line joins.
 */

const examples = join(sample, "..");

async function open(page: Page, app: App, view: "One at a time" | "All", name = "sample-novel"): Promise<(path: string) => string> {
  const dir = app.bookRepo(join(examples, name), name);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await openRelationships(page, view);
  return (path) => readFileSync(join(dir, path), "utf8");
}

const kinds = (page: Page) => page.getByRole("dialog").getByRole("combobox", { name: "Kind of link" });

test("a link added to the character in the middle, by keyboard, from the scene the page is at", async ({ page, app }) => {
  const read = await open(page, app, "One at a time");
  await step(page, 4);
  await choose(page, "Tomas Hale");
  const add = page.getByRole("button", { name: "Add a link…" });
  await add.press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add a link to Tomas Hale" });
  await expect(kinds(page).getByRole("option")).toContainText(["Allied with", "Mentor of", "Mentee of", "Sibling of", "Rivals with", "Owes", "Is owed by"]);
  await kinds(page).selectOption({ label: "Rivals with" });
  await dialog.getByRole("button", { name: /^With/ }).press("Enter");
  await page.keyboard.type("mirela");
  await page.keyboard.press("Enter");
  await expect(dialog.getByRole("button", { name: /^From/ })).toHaveAccessibleName("From The Betrayal");
  await axe(page);
  await dialog.getByRole("button", { name: "Add link" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(add).toBeFocused();
  await expect(links(page, "Rivals with").getByRole("link")).toHaveText(["Mirela Kost"]);
  expect(read("bible/characters/tomas-hale.md")).toContain("  rivals:\n    - id: char_m1re1a\n      since: sc_0d9wm4\n");
});

test("a line drawn between two entries offers only the kinds of link that fit them both", async ({ page, app }) => {
  await open(page, app, "All", "sample-campaign");
  // Voss, an NPC, to the Tide Choir, a faction: not what he holds or where he is.
  await drawLine(page, "Voss", "The Tide Choir");
  const dialog = page.getByRole("dialog", { name: "Add a link to Voss" });
  await expect(dialog.getByRole("button", { name: /^With/ })).toHaveAccessibleName("With The Tide Choir");
  await expect(kinds(page).getByRole("option")).toHaveText(["Factions", "Allied with"]);
  await kinds(page).selectOption({ label: "Allied with" });
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(line(page, "Voss, Allied with, The Tide Choir")).toHaveCount(1);
});

test("a line between two entries no kind of link fits says so", async ({ page, app }) => {
  await open(page, app, "All", "sample-nonfiction");
  await drawLine(page, "Castings", "Gilbert White");
  await expect(page.getByRole("dialog")).toContainText(/No kind of link fits .+ and .+ yet/);
  await expect(page.getByRole("dialog").getByRole("button", { name: "Close" })).toBeVisible();
});

test("a field that never changes over the book isn't asked when it begins or for a note it can't keep, and takes the link", async ({ page, app }) => {
  const read = await open(page, app, "All", "sample-campaign");
  const slider = page.getByRole("slider");
  await slider.focus();
  await page.keyboard.press("End");
  // One faction to another: allied from here on, or a part of it, which has no beginning.
  await drawLine(page, "The Tide Choir", "The Watch");
  const from = page.getByRole("dialog").getByRole("button", { name: /^From/ });
  await kinds(page).selectOption({ label: "Allied with" });
  await expect(from).not.toHaveAccessibleName("From The beginning");
  await kinds(page).selectOption({ label: "Part of" });
  await expect(from).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Note" })).toHaveCount(0);
  await page.getByRole("dialog").getByRole("button", { name: "Add link" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(line(page, "The Tide Choir, Part of, The Watch")).toHaveCount(1);
  expect(read("codex/factions/tide-choir.md")).toMatch(/\n {2}part_of: fac_\w{6}\n/);
});
