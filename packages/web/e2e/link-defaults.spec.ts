import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { axe, expect, palette, test } from "./fixtures.ts";

/*
 * A new campaign's default links (D29, #440): an NPC's factions, each with a role, written in the NPC;
 * the faction's card shows its members, and the index's filter finds them by it.
 */

const template = fileURLToPath(new URL("../../../templates/campaign", import.meta.url));

test("in a new campaign, an NPC added to a faction as its leader: written in the NPC, on the faction's card, and found by a filter (#440)", async ({ page, app }) => {
  const dir = app.bookRepo(template, "salt-coast");
  for (const [folder, file, text] of [
    ["npcs", "voss.md", "---\nid: npc_v0ss01\nname: Voss\n---\n"],
    ["npcs", "marta.md", "---\nid: npc_ma7ra1\nname: Marta\n---\n"],
    ["factions", "tide-choir.md", "---\nid: fac_t1de00\nname: The Tide Choir\n---\n"],
  ] as const) {
    mkdirSync(join(dir, "codex", folder), { recursive: true });
    writeFileSync(join(dir, "codex", folder, file), text);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Voss, Marta and the Choir");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeVisible();

  await palette(page, "npc: voss");
  const links = page.getByRole("region", { name: "Voss", exact: true }).getByRole("region", { name: "Links" });
  await links.getByRole("button", { name: "Add a link…" }).click();
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Factions" });
  await dialog.getByRole("button", { name: /^With/ }).click();
  await page.keyboard.type("tide");
  await page.keyboard.press("Enter");
  await dialog.getByRole("combobox", { name: "role" }).selectOption("leader");
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => readFileSync(join(dir, "codex/npcs/voss.md"), "utf8")).toBe("---\nid: npc_v0ss01\nname: Voss\nfields:\n  factions:\n    - id: fac_t1de00\n      role: leader\n---\n");

  await palette(page, "codex");
  await page.getByRole("button", { name: "Cards" }).click();
  const choir = page.getByRole("main").getByRole("region", { name: /^Factions/ }).getByRole("listitem").getByRole("link").filter({ hasText: "The Tide Choir" });
  await expect(choir).toContainText("Members Voss");

  await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
  const filter = page.getByRole("dialog", { name: /^Filter the/ });
  await filter.getByRole("combobox", { name: "By" }).selectOption({ label: "A field's value" });
  await filter.getByRole("combobox", { name: "Field" }).selectOption({ label: "Factions" });
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "The Tide Choir" });
  await axe(page);
  await filter.getByRole("button", { name: "Add the filter" }).press("Enter");
  const npcs = page.getByRole("main").getByRole("region", { name: /^NPCs/ }).getByRole("listitem");
  await expect(npcs).toHaveCount(1);
  await expect(npcs).toContainText("Voss");
});

test("in a new campaign, a place within another: written in the inner one, read back from the outer one, and never a circle (#463)", async ({ page, app }) => {
  const dir = app.bookRepo(template, "salt-coast");
  mkdirSync(join(dir, "codex/locations"), { recursive: true });
  const SALTMERE = "---\nid: loc_tw0wn1\nname: Saltmere\n---\n";
  writeFileSync(join(dir, "codex/locations/saltmere.md"), SALTMERE);
  writeFileSync(join(dir, "codex/locations/belfry.md"), "---\nid: loc_be1fry\nname: The Belfry\n---\n");
  writeFileSync(join(dir, "codex/locations/coast.md"), "---\nid: loc_c0a5t0\nname: The Drowned Coast\n---\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Saltmere, the Belfry and the coast");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeVisible();
  const dialog = page.getByRole("dialog");
  const choose = async (kind: string) => {
    await page.getByRole("region", { name: "Links" }).getByRole("button", { name: "Add a link…" }).click();
    await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: kind });
    await dialog.getByRole("button", { name: /^With/ }).click();
  };

  // From the outer one's page, it's written in the inner one's file.
  await palette(page, "location: saltmere");
  await choose("Contains");
  await page.keyboard.type("belfry");
  await page.keyboard.press("Enter");
  await page.getByRole("button", { name: "Done" }).click();
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => readFileSync(join(dir, "codex/locations/belfry.md"), "utf8")).toBe("---\nid: loc_be1fry\nname: The Belfry\nfields:\n  within: loc_tw0wn1\n---\n");
  await expect(page.getByRole("region", { name: "Links" })).toContainText("The Belfry");

  // The other way round as well would put each in the other, so it isn't offered; the coast is.
  await choose("Within");
  await expect(page.getByRole("option", { name: /The Drowned Coast/ })).toBeVisible();
  await expect(page.getByRole("option", { name: /The Belfry/ })).toHaveCount(0);
  await axe(page);
  await page.keyboard.type("coast");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect.poll(() => readFileSync(join(dir, "codex/locations/saltmere.md"), "utf8")).toBe(SALTMERE.replace(/---\n$/, "fields:\n  within: loc_c0a5t0\n---\n"));
});
