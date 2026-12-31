import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, type App, unmoved } from "./fixtures.ts";
import { openRelationships, picture } from "./graph-picture.ts";

/*
 * Moving a book's relationships into its entries (D29, #443): offered once, on a book that has them;
 * the dialog says what moves where and what the writer must choose, warns that earlier copies of
 * Writer won't open the book after, and moves it in one commit that Undo takes back, format 3 and all.
 */

const sample = unmoved("sample-campaign");

async function open(page: Page, app: App, change?: (dir: string) => void): Promise<string> {
  const dir = app.bookRepo(sample, "campaign");
  if (change) {
    change(dir);
    app.git(dir, "commit", "-qam", "Before the move");
  }
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  return dir;
}

const dialog = (page: Page) => page.getByRole("dialog");
const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("the sample campaign's relationships moved into its NPCs and player characters from the codex, read there, on the graph and by a filter, then undone (#443)", async ({ page, app }) => {
  const dir = await open(page, app);
  const yaml = () => readFileSync(join(dir, "book.yaml"), "utf8");
  const before = { book: yaml(), marta: readFileSync(join(dir, "codex/npcs/marta.md"), "utf8"), store: readFileSync(join(dir, "codex/relationships.yaml"), "utf8") };

  await palette(page, "codex");
  const section = page.getByRole("region", { name: /^Kinds of relationship/ });
  await section.getByRole("button", { name: /^Move them into their/ }).click();
  await expect(dialog(page)).toHaveAccessibleName(/^Move the relationships into their /);
  await expect(dialog(page)).toHaveAccessibleDescription(/Earlier copies of Writer won't open the campaign once it's moved/);
  await expect(dialog(page).getByRole("status")).toHaveText(/^4 relationships move into 3 /);
  await expect(dialog(page).getByRole("region", { name: "What moves" }).getByRole("listitem")).toHaveText(["Marta Hollin", "Voss", "Kith"]);
  await both(page);
  await dialog(page).getByRole("button", { name: "Move them" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Moved: the relationships are links" })).toBeVisible();
  await expect.poll(yaml).toMatch(/^schema_version: 4$/m);
  expect(existsSync(join(dir, "codex/relationships.yaml"))).toBe(false);
  await expect(section).toHaveCount(0);

  // Marta's links, in her own file: the Watch until Session 2, the Tide Choir from it.
  await palette(page, "npc: marta");
  const links = page.getByRole("region", { name: "Marta Hollin", exact: true }).getByRole("region", { name: "Links" });
  await expect(links).toContainText("The Watch");
  await expect(links).toContainText("The Tide Choir");

  // The codex filter finds the Tide Choir's members by their Factions.
  await palette(page, "codex");
  await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
  const filter = page.getByRole("dialog", { name: /^Filter the/ });
  await filter.getByRole("combobox", { name: "By" }).selectOption({ label: "A field's value" });
  await filter.getByRole("combobox", { name: "Field" }).selectOption({ label: "Factions" });
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "The Tide Choir" });
  await filter.getByRole("button", { name: "Add the filter" }).press("Enter");
  await expect(page.getByRole("main").getByRole("region", { name: /^NPCs/ }).getByRole("listitem")).toContainText(["Voss"]);

  // The graph draws Kith and Aya as allies, as before.
  await openRelationships(page, "All");
  await expect(picture(page).locator('[data-link*="Allied with"]')).not.toHaveCount(0);

  // Undo: the book as it was, format 3, byte for byte.
  await page.getByRole("status").filter({ hasText: "Moved: the relationships are links" }).getByRole("button", { name: "Undo" }).click();
  await expect.poll(yaml).toBe(before.book);
  expect(readFileSync(join(dir, "codex/npcs/marta.md"), "utf8")).toBe(before.marta);
  expect(readFileSync(join(dir, "codex/relationships.yaml"), "utf8")).toBe(before.store);
});

test("where Marta's faction and her Member of disagree, the move waits for the writer's choice, from the palette, by keyboard (#443)", async ({ page, app }) => {
  const dir = await open(page, app, (d) => {
    const marta = join(d, "codex/npcs/marta.md");
    writeFileSync(marta, readFileSync(marta, "utf8").replace("name: Marta Hollin\n", "name: Marta Hollin\nfields:\n  faction: fac_t1de00\n"));
  });
  await palette(page, "move the relationships");
  const place = dialog(page).getByRole("group", { name: "Marta Hollin · factions, from the start until Prep, in Session 2" });
  await expect(place.getByRole("radio", { name: "Its field: The Tide Choir" })).toBeVisible();
  await expect(place.getByRole("radio", { name: "Its relationships: The Watch" })).toBeVisible();
  await expect(dialog(page).getByRole("button", { name: "Choose one place first" })).toBeDisabled();
  await both(page);
  await place.getByRole("radio", { name: "Its field: The Tide Choir" }).press("Space");
  const move = dialog(page).getByRole("button", { name: "Move them" });
  await expect(move).toBeEnabled();
  await move.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => readFileSync(join(dir, "codex/npcs/marta.md"), "utf8")).toContain("fields:\n  factions:\n    - fac_t1de00\n");
});

test("the novel's own Allied with is offered as one with the novel's, under its own key unless the writer picks the other, by keyboard (#442)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-novel"), "allied");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  // The book read: before that, the palette hasn't the command.
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await palette(page, "move the relationships");
  const same = dialog(page).getByRole("group", { name: "“Allied with” is one of this kind's own links too. Make them one?" });
  await expect(same.getByRole("radio", { name: "One link, written as your “allies”" })).toBeChecked();
  await expect(same.getByRole("radio", { name: "Keep them apart: two links called “Allied with”" })).not.toBeChecked();
  await both(page);
  await same.getByRole("radio", { name: "One link, written as the kind's “ally”" }).press("Space");
  await expect(same.getByRole("radio", { name: "One link, written as the kind's “ally”" })).toBeChecked();
  const move = dialog(page).getByRole("button", { name: "Move them" });
  await expect(move).toBeEnabled();
  await move.press("Enter");
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => existsSync(join(dir, "bible/relationships.yaml"))).toBe(false);
  const manifest = readFileSync(join(dir, "book.yaml"), "utf8");
  expect(manifest).toContain("    - key: ally\n      label: Allied with\n");
  expect(manifest).not.toContain("key: allies\n");
});

test("the sample novel as shipped is moved: its links read in Ada Varn's page, and the move isn't offered (#444)", async ({ page, app }) => {
  const dir = app.novelRepo("moved");
  expect(readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/^schema_version: 4$/m);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  // The book read: before that, the palette has no entry to go to.
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await palette(page, "character: ada");
  const links = page.getByRole("region", { name: "Ada Varn", exact: true }).getByRole("region", { name: "Links" });
  await expect(links).toContainText("Sibling of");
  await expect(links).toContainText("Allied with");
  await expect(links).toContainText("Ben Varn");
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("move the relationships");
  await expect(page.getByRole("dialog", { name: "Command palette" }).getByRole("option", { name: /Move the relationships/ })).toHaveCount(0);
  await page.keyboard.press("Escape");
  await both(page);
});
