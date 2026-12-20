import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/*
 * An entry's lists edited on its page (D28, #391): values added, taken off and moved by keyboard, by
 * their buttons and by dragging; a choice's options ticked; a member's role and since set on its row.
 * Each is checked in the entry's file, with the rest of it as it was.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));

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
  await profile.getByRole("button", { name: "Add members" }).click();
  await profile.getByRole("button", { name: /^Add to members/ }).click();
  await page.keyboard.type("Voss");
  await page.keyboard.press("Enter");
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
    .toBe(before.replace(/\n---\n$/, "\nfields:\n  members:\n    - id: npc_v0ss01\n      role: leader\n    - id: npc_ma7ra1\n      since: 1490-03-12\n---\n"));
  // Read with their details: Voss the leader, Marta a member (the default) since the 12th.
  await expect(profile.locator('dl[aria-label="Fields"]')).toContainText("Voss (leader), Marta Hollin (member) (1490-03-12)");
  await expect(profile.locator('dl[aria-label="Fields"]').getByRole("link", { name: "Voss" })).toBeVisible();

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
  await expect(links.getByRole("term")).toHaveText(["Member of"]);

  // By keyboard alone.
  await links.getByRole("button", { name: "Add to “Member of”" }).press("Enter");
  await expect(links.getByRole("button", { name: /^Add a faction/ })).toBeFocused();
  await page.keyboard.press("Enter");
  await page.keyboard.type("Tide Choir");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const rows = links.getByRole("list", { name: "Member of" });
  await expect(rows.getByRole("listitem")).toHaveCount(1);
  await expect(links.getByRole("status")).toHaveText("The Tide Choir added.");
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
  const added = before.replace("# in secret\n", "# in secret\n    - id: npc_v0ss01\n      role: spy\n");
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
  await expect(links.getByRole("button", { name: "Add to “Member of”" })).toBeFocused();
  expect(readFileSync(choir, "utf8")).toBe(before);
  expect(readFileSync(voss, "utf8")).toBe(person);
});

test("a faction changed underneath while a person is added to it: refused, then shown as it is with the change on top, and saved with both kept (#392)", async ({ page, app }) => {
  const dir = await open(page, app);
  const choir = join(dir, "codex/factions/tide-choir.md");
  const before = readFileSync(choir, "utf8");
  await palette(page, "npc: voss");
  const links = fields(page, "Voss");
  await links.getByRole("button", { name: "Add to “Member of”" }).click();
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
  await expect(links.getByRole("definition")).toHaveText("The Tide Choir (leader)");
  expect(readFileSync(choir, "utf8")).toBe(before.replace(/\n---\n$/, "\nfields:\n  members:\n    - npc_ma7ra1\n    - id: npc_v0ss01\n      role: leader\n---\n"));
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
