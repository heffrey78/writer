import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, openView, palette, test, type App } from "./fixtures.ts";

/*
 * Every link shows everywhere (#403): Marta's faction, written in her file, is drawn on the graph and
 * opens her page there; the sample's member-of relationships filter the index and the map from
 * either end; and the Watch's page has one Links section with both.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));

async function open(page: Page, app: App): Promise<string> {
  const dir = app.bookRepo(sample, "campaign");
  const marta = join(dir, "codex/npcs/marta.md");
  writeFileSync(marta, readFileSync(marta, "utf8").replace(/\n---\n?$/, "\nfields:\n  faction: fac_watch0\nchanges:\n  - { field: faction, value: fac_t1de00, since: scn_tw0002 }\n---\n"));
  app.git(dir, "commit", "-qam", "Marta's faction");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  return dir;
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("a link written in a field is drawn on the graph, follows its change, is a kind to filter by, and opens the entry holding it", async ({ page, app }) => {
  await open(page, app);
  await openView(page, "Relationships");
  const edge = (name: string) => page.locator(`.react-flow__edge[aria-label="${name}"]`);
  const list = page.getByRole("region", { name: /^At “/ });
  await expect(edge("Marta Hollin, Faction, The Watch")).toHaveCount(1);
  await expect(list).toContainText("Marta Hollin: Faction The Watch, until “Prep”");
  await both(page);

  // Past her change, the Choir.
  const slider = page.getByRole("slider", { name: /^Position in the / });
  await slider.focus();
  await page.keyboard.press("End");
  await expect(edge("Marta Hollin, Faction, The Tide Choir")).toHaveCount(1);
  await expect(edge("Marta Hollin, Faction, The Watch")).toHaveCount(0);

  // A kind of link to filter by, beside the relationship types.
  await page.getByText("Filters", { exact: true }).click();
  const kinds = page.getByRole("group", { name: "Links" });
  await expect(kinds.getByRole("checkbox", { name: "NPC · Faction" })).toBeChecked();
  await kinds.getByRole("checkbox", { name: "Member of" }).uncheck();
  await expect(edge("Marta Hollin, Faction, The Tide Choir")).toHaveCount(1);
  await expect(edge("Marta Hollin, Member of, The Tide Choir")).toHaveCount(0);
  await kinds.getByRole("checkbox", { name: "NPC · Faction" }).uncheck();
  await expect(edge("Marta Hollin, Faction, The Tide Choir")).toHaveCount(0);
  await page.reload();
  await expect(edge("Marta Hollin, Faction, The Tide Choir")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();

  // It's changed where it's written: on Marta's page.
  await list.getByRole("link", { name: /^Change “Marta Hollin: Faction The Tide Choir/ }).click();
  await expect(page.getByRole("region", { name: "Marta Hollin" })).toBeVisible();
});

test("relationships filter the index and the map from either end, kept in the address", async ({ page, app }) => {
  await open(page, app);
  await palette(page, "codex");
  const list = page.getByRole("main");
  const entry = (name: string) => list.getByRole("link", { name: new RegExp(`^${name}`) });
  const filter = async (field: string, value: string) => {
    await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
    const dialog = page.getByRole("dialog", { name: /^Filter the/ });
    await dialog.getByRole("combobox", { name: "By" }).selectOption({ label: "A field's value" });
    await dialog.getByRole("combobox", { name: "Field" }).selectOption({ label: field });
    await dialog.getByRole("combobox", { name: "Value" }).selectOption({ label: value });
    await both(page);
    await dialog.getByRole("button", { name: "Add the filter" }).press("Enter");
  };
  await filter("Member of", "The Watch");
  await expect(entry("Marta Hollin")).toBeVisible();
  await expect(entry("Voss")).toHaveCount(0);
  await expect(page).toHaveURL(/[?&]rel=from/);
  await page.reload();
  await expect(entry("Voss")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove the filter: Member of: The Watch" }).click();
  await filter("Has member", "Voss");
  await expect(entry("The Tide Choir")).toBeVisible();
  await expect(entry("The Watch")).toHaveCount(0);
  await page.getByRole("button", { name: "Remove the filter: Has member: Voss" }).click();

  // The index's search finds Voss by the Choir he's a member of: not in his own file.
  await page.getByRole("searchbox").fill("member of the tide");
  await expect(entry("Voss")).toBeVisible();
  await page.getByRole("searchbox").fill("");

  // The map.
  await openView(page, "Presence");
  const people = page.getByRole("grid", { name: /^NPCs by / }).getByRole("rowheader");
  await expect(people).toHaveCount(2);
  await page.getByRole("button", { name: "Filter", exact: true }).press("Enter");
  const dialog = page.getByRole("dialog", { name: /^Filter the/ });
  await dialog.getByRole("combobox", { name: "Field" }).selectOption({ label: "Member of" });
  await dialog.getByRole("combobox", { name: "Value" }).selectOption({ label: "The Watch" });
  await dialog.getByRole("button", { name: "Show only these" }).press("Enter");
  await expect(people).toHaveText([/^Marta Hollin/]);
  await expect(page).toHaveURL(/field\.rel(:|%3A)member-of=fac_watch0/);
  await page.reload();
  await expect(people).toHaveText([/^Marta Hollin/]);
  await both(page);
});

test("an entry's page has one Links section: what names it in theirs, then its relationships over the book", async ({ page, app }) => {
  await open(page, app);
  await palette(page, "faction: the watch");
  const profile = page.getByRole("region", { name: "The Watch" });
  const links = profile.getByRole("region", { name: "Links" });
  await expect(links.getByRole("term")).toHaveText(["NPCs · Faction"]);
  await expect(links.getByRole("definition")).toContainText("Marta Hollin");
  const relationships = links.getByRole("region", { name: "Relationships" });
  await expect(relationships.getByRole("button", { name: "Add a relationship" })).toBeVisible();
  await expect(profile.getByRole("region", { name: "Relationships" })).toHaveCount(1);
  const strip = page.getByRole("navigation", { name: /^Parts of the / });
  await expect(strip.getByRole("button", { name: "Links · 2" })).toBeVisible();
  await strip.getByRole("button", { name: "Links · 2" }).click();
  await expect(strip.getByRole("button", { name: "Links · 2" })).toHaveAttribute("aria-current", "true");
  await both(page);

  // At a phone's width, the same section, its Add a relationship within reach.
  await page.setViewportSize({ width: 375, height: 812 });
  await relationships.getByRole("button", { name: "Add a relationship" }).scrollIntoViewIfNeeded();
  await relationships.getByRole("button", { name: "Add a relationship" }).press("Enter");
  await expect(page.getByRole("dialog", { name: /relationship/i })).toBeVisible();
  await axe(page);
});
