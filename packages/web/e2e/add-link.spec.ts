import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, type App, unmoved } from "./fixtures.ts";

/*
 * Add a link… (D29, #438): a link added by its kind and who it's with, from either end, and written in
 * the file its kind of link lives in; a two-way link added twice said to be there already; and a link
 * in the Links section ended at a scene, edited and removed where it's written.
 */

const sample = unmoved("sample-campaign");

const LINK_FIELDS = `entity_fields:
  faction:
    - key: singers
      label: Singers
      holds: entries
      type: npc
      reverse: Sings in
      item:
        - key: role
          kind: choice
          values: [leader, member, spy]
    - key: sworn
      label: Sworn to
      holds: entries
      type: [npc, faction]
      symmetric: true
  npc:
    - key: sworn
      label: Sworn to
      holds: entries
      type: [npc, faction]
      symmetric: true
`;

async function open(page: Page, app: App): Promise<string> {
  const dir = app.bookRepo(sample, "campaign");
  writeFileSync(join(dir, "book.yaml"), readFileSync(join(dir, "book.yaml"), "utf8") + LINK_FIELDS);
  app.git(dir, "commit", "-qam", "Singers and oaths");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  return dir;
}

const links = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).getByRole("region", { name: "Links" });
/** What a row of the Links section says: the links of one kind. */
const row = (page: Page, name: string, kind: string) => links(page, name).locator("dl > div").filter({ has: page.getByRole("term").getByText(kind, { exact: true }) }).getByRole("definition");
const dialog = (page: Page) => page.getByRole("dialog");

async function pick(page: Page, label: string, query: string) {
  await dialog(page).getByRole("button", { name: new RegExp(`^${label}`) }).click();
  await page.keyboard.type(query);
  await page.keyboard.press("Enter");
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("a link added from either end by its kind, written in the faction's file alone; a two-way one added twice is there already (#438)", async ({ page, app }) => {
  const dir = await open(page, app);
  const choir = join(dir, "codex/factions/tide-choir.md"), voss = join(dir, "codex/npcs/voss.md"), marta = join(dir, "codex/npcs/marta.md");
  const [choirWas, vossWas] = [readFileSync(choir, "utf8"), readFileSync(voss, "utf8")];

  // From Voss's page, by keyboard: Sings in the Tide Choir, as its spy, from Session 2.
  await palette(page, "npc: voss");
  const add = links(page, "Voss").getByRole("button", { name: "Add a link…" });
  await add.press("Enter");
  await expect(dialog(page)).toHaveAccessibleName("Add a link to Voss");
  await dialog(page).getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Sings in" });
  await pick(page, "With", "tide");
  await dialog(page).getByRole("combobox", { name: "role" }).selectOption("spy");
  await pick(page, "From", "session 2");
  await both(page);
  await dialog(page).getByRole("button", { name: "Add link" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Added:" })).toHaveText(/Added: Voss Sings in The Tide Choir\./);
  await expect(add).toBeFocused();
  await expect.poll(() => readFileSync(choir, "utf8")).toBe(choirWas.replace(/\n---\n$/, "\nfields:\n  singers:\n    - id: npc_v0ss01\n      role: spy\n      since: scn_tw0002\n---\n"));
  expect(readFileSync(voss, "utf8")).toBe(vossWas);
  await expect(row(page, "Voss", "Sings in")).toHaveText("The Tide Choir (spy) · from Prep, in Session 2");

  // From the Choir's page, the other way: Singers, Marta, in the same file and its style.
  await palette(page, "faction: the tide choir");
  await links(page, "The Tide Choir").getByRole("button", { name: "Add a link…" }).click();
  await dialog(page).getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Singers" });
  await pick(page, "With", "marta");
  await dialog(page).getByRole("button", { name: "Add link" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => readFileSync(choir, "utf8")).toContain("      since: scn_tw0002\n    - npc_ma7ra1\n---\n");

  // A two-way link, from Voss to Marta: written in Voss's file. From Marta's end, it's there already.
  const martaWas = readFileSync(marta, "utf8");
  await palette(page, "npc: voss");
  await links(page, "Voss").getByRole("button", { name: "Add a link…" }).click();
  await dialog(page).getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Sworn to" });
  await pick(page, "With", "marta");
  await dialog(page).getByRole("button", { name: "Add link" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => readFileSync(voss, "utf8")).toBe(vossWas.replace(/\n---\n$/, "\nfields:\n  sworn:\n    - npc_ma7ra1\n---\n"));
  await palette(page, "npc: marta");
  await links(page, "Marta Hollin").getByRole("button", { name: "Add a link…" }).click();
  await dialog(page).getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Sworn to" });
  await pick(page, "With", "voss");
  await expect(dialog(page).getByRole("status")).toHaveText("That's there already: Marta Hollin: Sworn to Voss.");
  await expect(dialog(page).getByRole("button", { name: "Add link" })).toBeDisabled();
  await page.keyboard.press("Escape");
  await expect(dialog(page)).toHaveCount(0);
  expect(readFileSync(marta, "utf8")).toBe(martaWas);
  // Written in his file alone, it reads from hers too.
  await expect(row(page, "Marta Hollin", "Sworn to")).toHaveText("Voss");
});

test("a link in the Links section ended at a scene, edited and removed, each in the file it's written in (#438)", async ({ page, app }) => {
  const dir = await open(page, app);
  const choir = join(dir, "codex/factions/tide-choir.md");
  writeFileSync(choir, readFileSync(choir, "utf8").replace(/\n---\n$/, "\nfields:\n  singers:\n    - { id: npc_v0ss01, role: leader } # the first voice\n---\n"));
  app.git(dir, "commit", "-qam", "Voss leads the singing");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  const before = readFileSync(choir, "utf8");

  await palette(page, "npc: voss");
  const each = row(page, "Voss", "Sings in");
  const menu = each.getByRole("button", { name: "Change “Sings in The Tide Choir (leader)”" });
  await menu.click();
  await page.getByRole("menuitem", { name: /^End it at a scene/ }).click();
  await pick(page, "It no longer holds from", "session 2");
  await both(page);
  await dialog(page).getByRole("button", { name: "End it" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => readFileSync(choir, "utf8")).toBe(before.replace("{ id: npc_v0ss01, role: leader }", "{ id: npc_v0ss01, role: leader, until: scn_tw0002 }"));
  await expect(each).toContainText("The Tide Choir (leader) · until Prep, in Session 2");

  await each.getByRole("button", { name: /^Change “Sings in The Tide Choir/ }).click();
  await page.getByRole("menuitem", { name: "Edit…" }).click();
  await dialog(page).getByRole("combobox", { name: "role" }).selectOption("spy");
  await dialog(page).getByRole("textbox", { name: "Note" }).fill("Turned by the bell.");
  await dialog(page).getByRole("button", { name: "Save" }).click();
  await expect(dialog(page)).toHaveCount(0);
  await expect.poll(() => readFileSync(choir, "utf8")).toBe(before.replace("{ id: npc_v0ss01, role: leader }", "{ id: npc_v0ss01, role: spy, until: scn_tw0002, note: Turned by the bell. }"));
  await expect(each).toContainText("· Turned by the bell.");

  await each.getByRole("button", { name: /^Change “Sings in The Tide Choir/ }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => readFileSync(choir, "utf8")).toBe(before.replace("    - { id: npc_v0ss01, role: leader } # the first voice\n", "").replace("  singers:\n", "  singers: []\n"));
  await expect(each).toHaveCount(0);
});
