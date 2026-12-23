import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/*
 * New kind of link… (D29, #439): a kind made by naming it, its ends and its reverse, written as one
 * field on the type that holds it, and used at once from Add a link…; a kind in use refused removal,
 * saying how many; the book's relationship types listed beside, as not yet moved.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));

async function open(page: Page, app: App): Promise<string> {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "codex");
  await expect(page.getByRole("heading", { level: 1, name: "Codex" })).toBeVisible();
  return dir;
}

const kinds = (page: Page) => page.getByRole("region", { name: "Kinds of link" });
const dialog = (page: Page) => page.getByRole("dialog");
const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("a kind with a reverse and a two-way kind made from the palette, each one field where it's held, and each added from Add a link… (#439)", async ({ page, app }) => {
  const dir = await open(page, app);
  const yaml = () => readFileSync(join(dir, "book.yaml"), "utf8");
  await expect(page.getByRole("region", { name: /^Kinds of relationship/ })).toContainText("not yet moved");

  // Sings in: from NPCs to factions, written in each faction, with roles.
  await palette(page, "new kind of link");
  await expect(dialog(page)).toHaveAccessibleName("New kind of link");
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("Sings in");
  await dialog(page).getByRole("combobox", { name: "From" }).selectOption({ label: "NPCs" });
  await dialog(page).getByRole("group", { name: "To" }).getByRole("checkbox", { name: "Factions" }).check();
  await dialog(page).getByRole("textbox", { name: "From the other end" }).fill("Singers");
  await dialog(page).getByRole("textbox", { name: "Roles" }).fill("leader, spy");
  await dialog(page).getByRole("group", { name: "Written in" }).getByRole("radio", { name: "Each of the factions" }).check();
  await both(page);
  await dialog(page).getByRole("button", { name: "Add kind of link" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(kinds(page)).toContainText("Singers / Sings in · on Factions, 0 links");
  await expect.poll(yaml).toContain("entity_fields:\n  faction:\n");
  // Its label is its key's, so it isn't written; the faction's own fields are kept before it.
  expect(yaml()).toMatch(/ {2}faction:\n {4}- key: leader\n[\s\S]*\n {4}- key: singers\n {6}holds: entries\n {6}type: npc\n {6}reverse: Sings in\n/);

  // Allied: two-way, across NPCs and factions, declared on each.
  await kinds(page).getByRole("button", { name: "New kind of link…" }).click();
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("Sworn to");
  await dialog(page).getByRole("combobox", { name: "From" }).selectOption({ label: "NPCs" });
  await dialog(page).getByRole("group", { name: "To" }).getByRole("checkbox", { name: "NPCs" }).check();
  await dialog(page).getByRole("group", { name: "To" }).getByRole("checkbox", { name: "Factions" }).check();
  await dialog(page).getByRole("checkbox", { name: /^The same both ways/ }).check();
  await dialog(page).getByRole("button", { name: "Add kind of link" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(kinds(page)).toContainText("Sworn to (both ways) · 0 links");
  await expect(kinds(page).getByRole("button", { name: "New kind of link…" })).toBeFocused();

  // Each from Add a link…, on Voss.
  await palette(page, "npc: voss");
  const links = page.getByRole("region", { name: "Voss", exact: true }).getByRole("region", { name: "Links" });
  for (const [kind, other] of [["Sings in", "tide"], ["Sworn to", "watch"]] as const) {
    await links.getByRole("button", { name: "Add a link…" }).click();
    await dialog(page).getByRole("combobox", { name: "Kind of link" }).selectOption({ label: kind });
    await dialog(page).getByRole("button", { name: /^With/ }).click();
    await page.keyboard.type(other);
    await page.keyboard.press("Enter");
    await dialog(page).getByRole("button", { name: "Add link" }).click();
    await expect(dialog(page)).toHaveCount(0);
  }
  const each = links.getByRole("list", { name: "Each link" });
  await expect(each).toContainText("Sings in The Tide Choir");
  await expect(each).toContainText("Sworn to The Watch");
  expect(readFileSync(join(dir, "codex/npcs/voss.md"), "utf8")).toContain("  sworn_to:\n    - fac_watch0\n");
});

test("a kind of link in use isn't removed, saying how many; edited, it's renamed where it's declared; unused, it's removed (#439)", async ({ page, app }) => {
  const dir = await open(page, app);
  const yaml = () => readFileSync(join(dir, "book.yaml"), "utf8");
  await kinds(page).getByRole("button", { name: "New kind of link…" }).click();
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("Sworn to");
  await dialog(page).getByRole("group", { name: "To" }).getByRole("checkbox", { name: "NPCs" }).check();
  await dialog(page).getByRole("checkbox", { name: /^The same both ways/ }).check();
  await dialog(page).getByRole("combobox", { name: "From" }).selectOption({ label: "NPCs" });
  await dialog(page).getByRole("button", { name: "Add kind of link" }).click();
  await expect(kinds(page)).toContainText("Sworn to (both ways)");

  await palette(page, "npc: voss");
  const links = page.getByRole("region", { name: "Voss", exact: true }).getByRole("region", { name: "Links" });
  await links.getByRole("button", { name: "Add a link…" }).click();
  await dialog(page).getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Sworn to" });
  await dialog(page).getByRole("button", { name: /^With/ }).click();
  await page.keyboard.type("marta");
  await page.keyboard.press("Enter");
  await dialog(page).getByRole("button", { name: "Add link" }).click();
  await expect(dialog(page)).toHaveCount(0);

  await palette(page, "codex");
  await kinds(page).getByRole("button", { name: "Remove “Sworn to”" }).click();
  await expect(page.getByRole("status").filter({ hasText: "written" })).toHaveText(/One link of “Sworn to” is written: remove it first\./);
  await expect(page.getByRole("alertdialog")).toHaveCount(0);
  await expect(kinds(page).getByRole("button", { name: "Remove “Sworn to”" })).toBeFocused();
  await axe(page);

  await kinds(page).getByRole("button", { name: "Edit “Sworn to”" }).click();
  await dialog(page).getByRole("textbox", { name: "Name" }).fill("Oath-bound to");
  await dialog(page).getByRole("checkbox", { name: "Draw it on the graph" }).uncheck();
  await both(page);
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(kinds(page)).toContainText("Oath-bound to (both ways) · 1 link, not on the graph");
  expect(yaml()).toMatch(/label: Oath-bound to\n(\s+\S.*\n)*?\s+graph: false\n/);

  await palette(page, "npc: voss");
  await links.getByRole("list", { name: "Each link" }).getByRole("button", { name: /^Change “Oath-bound to Marta Hollin/ }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(links.getByRole("list", { name: "Each link" })).toHaveCount(0);
  await palette(page, "codex");
  await kinds(page).getByRole("button", { name: "Remove “Oath-bound to”" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(kinds(page).getByRole("button", { name: "Remove “Oath-bound to”" })).toHaveCount(0);
  expect(yaml()).not.toContain("sworn_to");
});
