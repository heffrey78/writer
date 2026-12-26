import { mkdirSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, openView, palette, test, type App } from "./fixtures.ts";

/*
 * What's within a place counts as in it (D30, #464): a new campaign's NPC in the Belfry is found by
 * filtering on Saltmere, in the index and on the map, and the filter says that's what it does.
 */

const template = fileURLToPath(new URL("../../../templates/campaign", import.meta.url));

const FILES: Record<string, string> = {
  "codex/locations/saltmere.md": "---\nid: loc_tw0wn1\nname: Saltmere\n---\n",
  "codex/locations/belfry.md": "---\nid: loc_be1fry\nname: The Belfry\nfields:\n  within: loc_tw0wn1\n---\n",
  "codex/locations/coast.md": "---\nid: loc_c0a5t0\nname: The Far Coast\n---\n",
  "codex/npcs/ringer.md": "---\nid: npc_a1nger\nname: Old Ringer\nfields:\n  location: loc_be1fry\n---\n",
  "codex/npcs/pilot.md": "---\nid: npc_p1l0t0\nname: The Pilot\nfields:\n  location: loc_c0a5t0\n---\n",
};

async function open(page: Page, app: App): Promise<void> {
  const dir = app.bookRepo(template, "salt-coast");
  for (const [path, text] of Object.entries(FILES)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Who's where");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeVisible();
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("the index filtered on a town finds who's in its belfry, though nobody is said to be in the town itself (#464)", async ({ page, app }) => {
  await open(page, app);
  await palette(page, "codex");
  await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
  const filter = page.getByRole("dialog", { name: /^Filter the/ });
  await filter.getByRole("combobox", { name: "By" }).selectOption({ label: "A field's value" });
  await filter.getByRole("combobox", { name: "Field" }).selectOption({ label: "Location" });
  await expect(filter.getByRole("combobox", { name: "Value" }).getByRole("option")).toHaveText(["Saltmere and within", "The Belfry", "The Far Coast"]);
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "Saltmere and within" });
  await both(page);
  await filter.getByRole("button", { name: "Add the filter" }).press("Enter");
  await expect(page.getByRole("button", { name: "Remove the filter: Location: Saltmere and within" })).toBeVisible();
  const npcs = page.getByRole("main").getByRole("region", { name: /^NPCs/ }).getByRole("listitem");
  await expect(npcs).toHaveCount(1);
  await expect(npcs).toContainText("Old Ringer");
});

test("the map filtered on a town shows who's in its belfry (#464)", async ({ page, app }) => {
  await open(page, app);
  await openView(page, "Presence");
  const people = page.getByRole("grid", { name: /^NPCs by / }).getByRole("rowheader");
  await expect(people).toHaveCount(2);
  await palette(page, "map: filter by location");
  const filter = page.getByRole("dialog", { name: "Filter the NPCs" });
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "Saltmere and within" });
  await filter.getByRole("button", { name: "Show only these" }).press("Enter");
  await expect(people).toHaveText([/^Old Ringer/]);
  await expect(page.getByRole("button", { name: "Remove the filter: Location: Saltmere and within" })).toBeVisible();
  await both(page);
});
