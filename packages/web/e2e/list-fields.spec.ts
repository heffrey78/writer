import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, openView, palette, test, type App, unmoved } from "./fixtures.ts";

/*
 * An entry's lists edited on its page (D28, #391): values added, taken off and moved by keyboard, by
 * their buttons and by dragging; a choice's options ticked; a member's role and since set on its row.
 * Each is checked in the entry's file, with the rest of it as it was.
 */

const sample = unmoved("sample-campaign");

const LIST_FIELDS = `entity_fields:
  faction:
    - key: members
      holds: entries
      type: npc
      reverse: Member of
      item:
        - key: role
          kind: choice
          values: [leader, member, spy]
          default: member
        - key: since
          kind: time
  npc:
    - key: aliases
      holds: text
      list: true
    - key: moods
      holds: choice
      list: true
      options: [calm, wary, angry]
`;

async function open(page: Page, app: App): Promise<string> {
  const dir = app.bookRepo(sample, "campaign");
  writeFileSync(join(dir, "book.yaml"), readFileSync(join(dir, "book.yaml"), "utf8") + LIST_FIELDS);
  app.git(dir, "commit", "-qam", "Lists on factions and NPCs");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  return dir;
}

test("a faction's members: picked, each given a role and a since on its row, moved by its buttons, Alt+Down and dragging, and read with their details (#391)", async ({ page, app }) => {
  const dir = await open(page, app);
  const file = join(dir, "codex/factions/tide-choir.md");
  const before = readFileSync(file, "utf8");
  await palette(page, "faction: the tide choir");
  const profile = page.getByRole("region", { name: "The Tide Choir" });
  // The first by Add a link…: a kind of link with none has no row (#458).
  await profile.getByRole("button", { name: "Add a link…" }).click();
  const dialog = page.getByRole("dialog", { name: "Add a link to The Tide Choir" });
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Members" });
  await dialog.getByRole("button", { name: /^With/ }).click();
  await page.getByRole("option", { name: "Voss" }).click();
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect(dialog).toBeHidden();
  await profile.getByRole("button", { name: "Edit members" }).click();
  await profile.getByRole("button", { name: /^Add to members/ }).click();
  await page.keyboard.type("Marta");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const members = profile.getByRole("list", { name: "Members" });
  await expect(members.getByRole("listitem")).toHaveCount(2);
  await expect(members.getByRole("listitem").nth(0)).toContainText("Voss");
  await expect(members.getByRole("listitem").nth(1)).toContainText("Marta Hollin");
  await expect(profile.getByRole("status").filter({ hasText: "added" })).toHaveText("Marta Hollin added.");

  await members.getByRole("combobox", { name: "Role of “Voss”" }).selectOption("leader");
  await members.getByRole("textbox", { name: "Since of “Marta Hollin”" }).fill("1490-03-12");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // By its button: Marta first, focus on the button that can still move her.
  await members.getByRole("button", { name: "Move “Marta Hollin” up" }).click();
  await expect(members.getByRole("listitem").nth(0)).toContainText("Marta Hollin");
  await expect(members.getByRole("button", { name: "Move “Marta Hollin” down" })).toBeFocused();
  await expect(profile.getByRole("status").filter({ hasText: "moved" })).toHaveText("Marta Hollin moved to 1 of 2.");
  // By Alt+Down from her row's detail: back below Voss, still focused there.
  await members.getByRole("textbox", { name: "Since of “Marta Hollin”" }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(members.getByRole("listitem").nth(1)).toContainText("Marta Hollin");
  await expect(members.getByRole("textbox", { name: "Since of “Marta Hollin”" })).toBeFocused();
  // By dragging from its grip: Marta onto Voss's row. Then back by her button.
  const grip = { sourcePosition: { x: 10, y: 14 }, targetPosition: { x: 10, y: 14 } };
  await members.getByRole("listitem").nth(1).dragTo(members.getByRole("listitem").nth(0), grip);
  await expect(members.getByRole("listitem").nth(0)).toContainText("Marta Hollin");
  await members.getByRole("button", { name: "Move “Marta Hollin” down" }).click();
  await expect(members.getByRole("listitem").nth(0)).toContainText("Voss");

  await profile.getByRole("button", { name: "Save" }).click();
  await expect(members).toHaveCount(0);
  await expect
    .poll(() => readFileSync(file, "utf8"))
    .toBe(before.replace(/\n---\n$/, "\nfields:\n  members:\n    - { id: npc_v0ss01, role: leader }\n    - { id: npc_ma7ra1, since: 1490-03-12 }\n---\n"));
  // Read with their details: Voss the leader, Marta a member (the default) since the 12th.
  await expect(profile.getByRole("region", { name: "Links" })).toContainText("Voss (leader), Marta Hollin (member) (1490-03-12)");
  await expect(profile.getByRole("region", { name: "Links" }).getByRole("definition").getByRole("link", { name: "Voss" })).toBeVisible();

  // Taken off again: her role kept nowhere, his row a plain ID once his role is cleared.
  await profile.getByRole("button", { name: "Edit members" }).click();
  await members.getByRole("button", { name: "Remove “Marta Hollin”" }).click();
  await expect(members.getByRole("button", { name: "Remove “Voss”" })).toBeFocused();
  await members.getByRole("combobox", { name: "Role of “Voss”" }).selectOption("");
  await profile.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => readFileSync(file, "utf8")).toBe(before.replace(/\n---\n$/, "\nfields:\n  members:\n    - npc_v0ss01\n---\n"));
});

test("an NPC's aliases typed, taken off and moved by keyboard, and its moods ticked from their options (#391)", async ({ page, app }) => {
  const dir = await open(page, app);
  const file = join(dir, "codex/npcs/voss.md");
  const before = readFileSync(file, "utf8");
  await palette(page, "npc: voss");
  const profile = page.getByRole("region", { name: "Voss" });

  await profile.getByRole("button", { name: "Add aliases" }).click();
  const adding = profile.getByRole("textbox", { name: "Add a value" });
  await expect(adding).toBeFocused();
  await page.keyboard.type("Red Voss");
  await page.keyboard.press("Enter");
  await page.keyboard.type("the Choirmaster");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Old Voss");
  await page.keyboard.press("Enter");
  const aliases = profile.getByRole("list", { name: "Aliases" });
  await expect(aliases.getByRole("listitem")).toHaveText(["Red Voss", "the Choirmaster", "Old Voss"]);
  await expect(adding).toBeFocused();

  await aliases.getByRole("button", { name: "Remove “Red Voss”" }).click();
  await expect(aliases.getByRole("button", { name: "Remove “the Choirmaster”" })).toBeFocused();
  await expect(profile.getByRole("status").filter({ hasText: "taken off" })).toHaveText("Red Voss taken off.");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(aliases.getByRole("listitem")).toHaveText(["Old Voss", "the Choirmaster"]);
  await expect(aliases.getByRole("button", { name: "Remove “the Choirmaster”" })).toBeFocused();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  // Enter in the empty Add box saves.
  await adding.focus();
  await page.keyboard.press("Enter");
  await expect(aliases).toHaveCount(0);
  await expect.poll(() => readFileSync(file, "utf8")).toBe(before.replace(/\n---\n$/, "\nfields:\n  aliases:\n    - Old Voss\n    - the Choirmaster\n---\n"));
  await expect(profile.locator('dl[aria-label="Fields"]')).toContainText("Old Voss, the Choirmaster");

  await profile.getByRole("button", { name: "Add moods" }).click();
  const pick = profile.getByRole("group", { name: "Pick several" });
  await pick.getByRole("checkbox", { name: "wary" }).check();
  await pick.getByRole("checkbox", { name: "calm" }).check();
  await expect(profile.getByRole("list", { name: "Moods" }).getByRole("listitem")).toHaveText(["wary", "calm"]);
  await axe(page);
  await profile.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => readFileSync(file, "utf8")).toContain("  moods:\n    - wary\n    - calm\n---\n");
  await expect(profile.locator('dl[aria-label="Fields"]')).toContainText("wary, calm");
});

const fields = (page: Page, name: string) => page.getByRole("region", { name, exact: true }).getByRole("region", { name: "Links" });

test("from a person's page: added to a faction with a role, the role changed, and taken off, each written in the faction's file alone (#392)", async ({ page, app }) => {
  const dir = await open(page, app);
  const choir = join(dir, "codex/factions/tide-choir.md"), voss = join(dir, "codex/npcs/voss.md");
  writeFileSync(choir, readFileSync(choir, "utf8").replace(/\n---\n$/, "\nfields:\n  members:\n    # sings at low tide\n    - npc_ma7ra1 # in secret\n---\n"));
  app.git(dir, "commit", "-qam", "Marta sings");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  const before = readFileSync(choir, "utf8"), person = readFileSync(voss, "utf8");
  await palette(page, "npc: voss");
  const links = fields(page, "Voss");
  // In no faction, he has no row for one (#458): added by keyboard alone, by Add a link….
  await expect(links.getByRole("term")).toHaveCount(0);
  await links.getByRole("button", { name: "Add a link…" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Add a link to Voss" });
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Member of (Faction · Members)" });
  await dialog.getByRole("button", { name: /^With/ }).press("Enter");
  await page.keyboard.type("Tide Choir");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Add link" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(links.getByRole("term")).toHaveText(["Member of"]);
  await links.getByRole("button", { name: "Edit “Member of”" }).press("Enter");
  const rows = links.getByRole("list", { name: "Member of" });
  await expect(rows.getByRole("listitem")).toHaveCount(1);
  // Its place in the faction's list is the faction's to say.
  await expect(rows.getByRole("button")).toHaveCount(1);
  await rows.getByRole("combobox", { name: "Role of “The Tide Choir”" }).selectOption("spy");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await links.getByRole("button", { name: "Save" }).click();
  await expect(links.getByRole("definition")).toHaveText("The Tide Choir (spy)");
  // Written like the items before it, on one line (#437).
  const added = before.replace("# in secret\n", "# in secret\n    - { id: npc_v0ss01, role: spy }\n");
  expect(readFileSync(choir, "utf8")).toBe(added);
  expect(readFileSync(voss, "utf8")).toBe(person);

  await links.getByRole("button", { name: "Edit “Member of”" }).click();
  await rows.getByRole("combobox", { name: "Role of “The Tide Choir”" }).selectOption("leader");
  await links.getByRole("button", { name: "Save" }).click();
  await expect(links.getByRole("definition")).toHaveText("The Tide Choir (leader)");
  expect(readFileSync(choir, "utf8")).toBe(added.replace("spy", "leader"));

  await links.getByRole("button", { name: "Edit “Member of”" }).click();
  await rows.getByRole("button", { name: "Remove “The Tide Choir”" }).click();
  await links.getByRole("button", { name: "Save" }).click();
  await expect(links.getByRole("term")).toHaveCount(0);
  await expect(links.getByRole("button", { name: "Add a link…" })).toBeFocused();
  expect(readFileSync(choir, "utf8")).toBe(before);
  expect(readFileSync(voss, "utf8")).toBe(person);
});

test("a faction changed underneath while a person is added to it: refused, then shown as it is with the change on top, and saved with both kept (#392)", async ({ page, app }) => {
  const dir = await open(page, app);
  const choir = join(dir, "codex/factions/tide-choir.md"), watch = join(dir, "codex/factions/watch.md");
  writeFileSync(watch, readFileSync(watch, "utf8").replace(/\n---\n$/, "\nfields:\n  members:\n    - npc_v0ss01\n---\n"));
  app.git(dir, "commit", "-qam", "Voss is in the Watch");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  const before = readFileSync(choir, "utf8");
  await palette(page, "npc: voss");
  const links = fields(page, "Voss");
  await links.getByRole("button", { name: "Edit “Member of”" }).click();
  // The faction's file is read as it's picked: wait for that, so the change comes after it.
  const read = page.waitForResponse((r) => decodeURIComponent(r.url()).includes("tide-choir.md") && r.ok());
  await links.getByRole("button", { name: /^Add a faction/ }).click();
  await page.keyboard.type("Tide Choir");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await read;
  const rows = links.getByRole("list", { name: "Member of" });
  await rows.getByRole("combobox", { name: "Role of “The Tide Choir”" }).selectOption("leader");
  writeFileSync(choir, before.replace(/\n---\n$/, "\nfields:\n  members:\n    - npc_ma7ra1\n---\n"));

  await links.getByRole("button", { name: "Save" }).click();
  await expect(links.getByRole("alert")).toContainText("“The Tide Choir” changed since it was read.");
  expect(readFileSync(choir, "utf8")).not.toContain("npc_v0ss01");
  await expect(rows.getByRole("combobox", { name: "Role of “The Tide Choir”" })).toHaveValue("leader");
  await axe(page);
  await links.getByRole("button", { name: "Save" }).click();
  await expect(links.getByRole("definition")).toHaveText("The Tide Choir (leader), The Watch (member)");
  expect(readFileSync(choir, "utf8")).toBe(before.replace(/\n---\n$/, "\nfields:\n  members:\n    - npc_ma7ra1\n    - { id: npc_v0ss01, role: leader }\n---\n"));
});

/** The campaign with Voss leading the Tide Choir and Marta in it too, and lists on both of them. */
async function openLinked(page: Page, app: App): Promise<string> {
  const dir = await open(page, app);
  const give = (file: string, fields: string) => writeFileSync(join(dir, file), readFileSync(join(dir, file), "utf8").replace(/\n---\n$/, `\nfields:\n${fields}---\n`));
  give("codex/factions/tide-choir.md", "  members:\n    # since the flood\n    - id: npc_v0ss01\n      role: leader\n    - npc_ma7ra1\n");
  give("codex/npcs/voss.md", "  aliases: [The Reed, Low Singer]\n  moods: [wary, calm]\n");
  give("codex/npcs/marta.md", "  moods: [angry]\n");
  app.git(dir, "commit", "-qam", "Who sings");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  return dir;
}

test("the index filtered by a list's item, by a link's detail, and by a link from its other end, and searched by an alias (#393)", async ({ page, app }) => {
  await openLinked(page, app);
  await palette(page, "codex");
  const list = page.getByRole("main");
  const entry = (name: string) => list.getByRole("link", { name: new RegExp(`^${name}`) });
  const filter = async (field: string, value: string) => {
    await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
    const dialog = page.getByRole("dialog", { name: /^Filter the/ });
    await dialog.getByRole("combobox", { name: "By" }).selectOption({ label: "A field's value" });
    await dialog.getByRole("combobox", { name: "Field" }).selectOption({ label: field });
    await dialog.getByRole("combobox", { name: "Value" }).selectOption({ label: value });
    await axe(page);
    await dialog.getByRole("button", { name: "Add the filter" }).press("Enter");
  };
  await filter("Moods", "calm");
  await expect(entry("Voss")).toBeVisible();
  await expect(entry("Marta Hollin")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove the filter: Moods: calm" }).click();

  await filter("Members · Role", "leader");
  await expect(entry("The Tide Choir")).toBeVisible();
  await expect(entry("The Watch")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove the filter: Members · Role: leader" }).click();

  await filter("Member of · Role", "member");
  await expect(entry("Marta Hollin")).toBeVisible();
  await expect(entry("Voss")).toHaveCount(0);
  await page.reload();
  await expect(entry("Marta Hollin")).toBeVisible();
  await expect(entry("Voss")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove the filter: Member of · Role: member" }).click();
  await expect(page).not.toHaveURL(/detail=|from=|field=/);

  await page.getByRole("searchbox").first().fill("low singer");
  await expect(entry("Voss")).toBeVisible();
  await expect(entry("Marta Hollin")).toHaveCount(0);
});

test("the campaign map's NPCs filtered by a mood among several, and by who leads a faction, kept in the address (#393)", async ({ page, app }) => {
  await openLinked(page, app);
  await openView(page, "Presence");
  const people = page.getByRole("grid", { name: /^NPCs by / }).getByRole("rowheader");
  await expect(people).toHaveCount(2);
  const filter = async (field: string, value: string) => {
    await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
    const dialog = page.getByRole("dialog", { name: /^Filter the/ });
    await dialog.getByRole("combobox", { name: "Field" }).selectOption({ label: field });
    await dialog.getByRole("combobox", { name: "Value" }).selectOption({ label: value });
    await dialog.getByRole("button", { name: "Show only these" }).press("Enter");
  };
  await filter("Moods", "angry");
  await expect(people).toHaveText([/^Marta Hollin/]);
  await page.getByRole("button", { name: "Clear" }).click();
  await filter("Member of · Role", "leader");
  await expect(people).toHaveText([/^Voss/]);
  await page.reload();
  await expect(people).toHaveText([/^Voss/]);
  await axe(page);
  await page.getByRole("button", { name: "Remove the filter: Member of · Role: leader" }).click();
  await expect(people).toHaveCount(2);
});

test("lists in the table: items with their details, a cell opened and left as it was, and one edited, the rest of the file kept (#393)", async ({ page, app }) => {
  const dir = await openLinked(page, app);
  const choir = join(dir, "codex/factions/tide-choir.md"), voss = join(dir, "codex/npcs/voss.md");
  const before = readFileSync(choir, "utf8"), person = readFileSync(voss, "utf8");
  await palette(page, "codex");
  await page.getByRole("button", { name: "Table" }).click();
  await page.getByRole("button", { name: /^Factions/ }).click();
  const grid = page.getByRole("grid");
  const row = (name: string) => grid.getByRole("row").filter({ has: page.getByRole("link", { name }) });
  const cell = row("The Tide Choir").getByRole("gridcell").filter({ hasText: "leader" });
  await expect(cell).toHaveText("Voss (leader), Marta Hollin (member)");

  // Opened and saved with nothing changed: nothing is written, and no role is lost.
  await cell.click();
  await page.keyboard.press("Enter");
  const members = grid.getByRole("list", { name: "Members of The Tide Choir" });
  await expect(members.getByRole("listitem")).toHaveCount(2);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await grid.getByRole("button", { name: "Save" }).click();
  await expect(members).toHaveCount(0);
  await expect(cell).toHaveText("Voss (leader), Marta Hollin (member)");
  expect(readFileSync(choir, "utf8")).toBe(before);

  await cell.click();
  await page.keyboard.press("Enter");
  await members.getByRole("combobox", { name: "Role of “Marta Hollin”" }).selectOption("spy");
  await grid.getByRole("button", { name: "Save" }).click();
  await expect(cell).toHaveText("Voss (leader), Marta Hollin (spy)");
  expect(readFileSync(choir, "utf8")).toBe(before.replace("    - npc_ma7ra1\n", "    - id: npc_ma7ra1\n      role: spy\n"));

  // A list of text, from the keyboard; Escape leaves it be.
  await page.getByRole("button", { name: "Remove the filter: Factions" }).click();
  await page.getByRole("button", { name: /^NPCs/ }).click();
  const aliases = row("Voss").getByRole("gridcell").filter({ hasText: "The Reed" });
  await expect(aliases).toHaveText("The Reed, Low Singer");
  await aliases.click();
  await page.keyboard.press("Enter");
  const box = grid.getByRole("textbox", { name: "Add a value" });
  await expect(box).toBeFocused();
  await box.fill("Nobody");
  await page.keyboard.press("Escape");
  await expect(box).toHaveCount(0);
  expect(readFileSync(voss, "utf8")).toBe(person);
  await page.keyboard.press("Enter");
  await box.fill("Old Salt");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Enter");
  await expect(aliases).toHaveText("The Reed, Low Singer, Old Salt");
  expect(readFileSync(voss, "utf8")).toBe(person.replace("[The Reed, Low Singer]", "[The Reed, Low Singer, Old Salt]"));
});

test("a list set on several rows at once keeps the role of who was in it already (#393)", async ({ page, app }) => {
  const dir = await openLinked(page, app);
  await palette(page, "codex");
  await page.getByRole("button", { name: "Table" }).click();
  await page.getByRole("button", { name: /^Factions/ }).click();
  await page.getByRole("checkbox", { name: "Select The Tide Choir" }).check();
  await page.getByRole("checkbox", { name: "Select The Watch" }).check();
  await page.getByRole("toolbar", { name: "The selected rows" }).getByRole("button", { name: /field/i }).click();
  const dialog = page.getByRole("dialog", { name: /^Set a field/ });
  await dialog.getByRole("combobox", { name: "Field" }).selectOption({ label: "Members" });
  await dialog.getByRole("listbox", { name: "Members" }).selectOption([{ label: "Voss" }]);
  await dialog.getByRole("button", { name: /^(Set|Save)/ }).click();
  await expect(dialog).toHaveCount(0);
  expect(readFileSync(join(dir, "codex/factions/tide-choir.md"), "utf8")).toContain("  members:\n    # since the flood\n    - id: npc_v0ss01\n      role: leader\n---");
  expect(readFileSync(join(dir, "codex/factions/watch.md"), "utf8")).toContain("npc_v0ss01");
});

test("Save pressed once saves once, and a field opened again while its last save is still going stays open when that save finishes (#392)", async ({ page, app }) => {
  await openLinked(page, app);
  await palette(page, "npc: voss");
  const profile = page.getByRole("region", { name: "Voss", exact: true });
  const box = profile.getByRole("textbox", { name: "Add a value" });
  const edit = profile.getByRole("button", { name: "Edit aliases" });
  let saves = 0;
  // The next save held on its way, as on a slow disk.
  let held: Promise<void> | undefined;
  await page.route(/npc_v0ss01/, async (route) => {
    if (route.request().method() !== "GET") {
      saves++;
      await held;
    }
    await route.continue();
  });
  await edit.click();
  await box.fill("Old Salt");
  await box.press("Enter");
  await profile.getByRole("button", { name: "Save" }).click();
  await expect(box).toHaveCount(0);
  await expect(edit).toBeFocused();
  // Long enough for a second save, if leaving the button made one.
  await page.waitForTimeout(500);
  expect(saves).toBe(1);

  let release = () => {};
  held = new Promise<void>((r) => (release = r));
  await edit.click();
  await box.fill("Brine");
  await box.press("Enter");
  await profile.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => saves).toBe(2);
  await profile.getByRole("button", { name: "Cancel" }).click();
  await expect(box).toHaveCount(0);
  await edit.click();
  await box.fill("Half a na");
  const saved = page.waitForResponse((r) => r.request().method() !== "GET" && r.url().includes("npc_v0ss01"));
  release();
  await saved;
  await page.waitForTimeout(500);
  await expect(box).toHaveValue("Half a na");
});
