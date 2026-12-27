import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { axe, expect, openView, palette, test, unmoved, type App } from "./fixtures.ts";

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

async function open(page: Page, app: App, more: Record<string, string> = {}): Promise<void> {
  const dir = app.bookRepo(template, "salt-coast");
  for (const [path, text] of Object.entries({ ...FILES, ...more })) {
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

/** The sample campaign, from before places could be within each other, with the Belfry named in Prep. */
async function older(page: Page, app: App) {
  const dir = app.bookRepo(unmoved("sample-campaign"), "older");
  const prep = join(dir, "sessions/01-the-drowned-bell/01-session-1/01-prep.md");
  writeFileSync(prep, `${readFileSync(prep, "utf8").trimEnd()}\n\nThe bell rings in [the Belfry](#loc_be1fry).\n`);
  writeFileSync(join(dir, "codex/locations/room.md"), "---\nid: loc_r00m00\nname: The Bell Room\n---\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "The bell rings");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeVisible();
  const read = (file: string) => readFileSync(join(dir, file), "utf8");
  return { dir, read, commits: () => Number(app.git(dir, "rev-list", "--count", "HEAD").trim()) };
}

/** Puts the entry that's open within another, from its path, by keyboard. */
async function putWithin(page: Page, name: string) {
  await page.getByRole("button", { name: /^Within/ }).press("Enter");
  await page.keyboard.type(name);
  await page.keyboard.press("Enter");
}

test("a place put within another in a book from before: its path, what's named within, never a circle, and taken out again (#465)", async ({ page, app }) => {
  const { dir, read, commits } = await older(page, app);
  const before = commits();
  await palette(page, "location: the belfry");
  const add = page.getByRole("button", { name: "Put it within another location" });
  await expect(add).toBeVisible();
  // Offered, and nothing written for it.
  expect(app.git(dir, "status", "--porcelain")).toBe("");
  expect(read("book.yaml")).not.toContain("nests");
  await add.press("Enter");
  await putWithin(page, "saltmere");
  await both(page);
  await page.getByRole("button", { name: "Save" }).press("Enter");
  const path = page.getByRole("navigation", { name: "What The Belfry is within" });
  await expect(path.getByRole("listitem")).toHaveText(["Saltmere›"]);
  await expect(page.getByRole("button", { name: "Edit what it's within" })).toBeFocused();
  expect(commits()).toBe(before + 1);
  expect(read("codex/locations/belfry.md")).toContain("fields:\n  within: loc_tw0wn1\n");
  expect(read("book.yaml")).toContain("nests: true");
  // Said once: the path over its name, and no row of its own.
  await expect(page.getByRole("main").getByText("Within", { exact: true })).toHaveCount(0);
  await both(page);

  // Up the path: Saltmere contains it, and what names it is a group after Saltmere's own.
  await path.getByRole("link", { name: "Saltmere" }).press("Enter");
  await expect(page.getByRole("region", { name: "Links" })).toContainText("ContainsThe Belfry");
  const own = page.getByRole("list", { name: "Passages naming Saltmere" });
  const within = page.getByRole("region", { name: "Within Saltmere · 2" });
  await expect(own).toContainText("reach Saltmere at dusk");
  await expect(own).not.toContainText("The bell rings in");
  await expect(within).toContainText("The bell rings in the Belfry");
  await both(page);

  // Within the Belfry would be a circle: it says why, and what to change; nothing is saved.
  await palette(page, "change what saltmere is within");
  await putWithin(page, "belfry");
  await expect(page.getByRole("alert")).toHaveText(/Saltmere can't be within The Belfry: The Belfry is within Saltmere .* Change The Belfry's “Within” first\./);
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect(page.getByRole("alert")).toBeVisible();
  await both(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("button", { name: "Put it within another location" })).toBeFocused();
  expect(commits()).toBe(before + 1);

  // Changed, then taken out.
  await palette(page, "location: the belfry");
  await page.getByRole("button", { name: "Edit what it's within" }).press("Enter");
  await putWithin(page, "bell room");
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect(path.getByRole("listitem")).toHaveText(["The Bell Room›"]);
  await page.getByRole("button", { name: "Edit what it's within" }).press("Enter");
  await putWithin(page, "nothing");
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect(add).toBeVisible();
  await expect.poll(() => read("codex/locations/belfry.md")).not.toContain("within");
});

test("from the outer one's end, the first Contains in a book from before is declared with its link (#465)", async ({ page, app }) => {
  const { read, commits } = await older(page, app);
  const before = commits();
  await palette(page, "location: saltmere");
  await page.getByRole("region", { name: "Links" }).getByRole("button", { name: "Add a link…" }).press("Enter");
  const dialog = page.getByRole("dialog");
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Contains" });
  await dialog.getByRole("button", { name: /^With/ }).press("Enter");
  await page.keyboard.type("belfry");
  await page.keyboard.press("Enter");
  await dialog.getByRole("button", { name: "Add link" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Links" })).toContainText("ContainsThe Belfry");
  expect(commits()).toBe(before + 1);
  expect(read("book.yaml")).toContain("nests: true");

  // Edited from this end: the Belfry out, the Bell Room in.
  const row = page.getByRole("region", { name: "Links" });
  await row.getByRole("button", { name: "Edit “Contains”" }).press("Enter");
  await page.getByRole("button", { name: "Remove “The Belfry”" }).press("Enter");
  await page.getByRole("button", { name: "Save" }).press("Enter");
  await expect.poll(() => read("codex/locations/belfry.md")).not.toContain("within");
});

test("the Fields dialog lets any type's entries be within each other, by one field (#465)", async ({ page, app }) => {
  const { read } = await older(page, app);
  await palette(page, "codex");
  await page.getByRole("button", { name: "Fields of items" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Fields of items" });
  await dialog.getByRole("button", { name: "Add a field" }).press("Enter");
  await page.keyboard.type("Kept in");
  const field = dialog.getByRole("listitem", { name: "Kept in" });
  const nests = field.getByRole("checkbox", { name: "Says what each item is within" });
  await field.getByRole("combobox", { name: "Holds" }).selectOption({ label: "An entry" });
  await expect(nests).toHaveCount(0);
  await field.getByRole("combobox", { name: "Of the type" }).selectOption({ label: "Item" });
  await field.getByRole("checkbox", { name: /Can change/ }).check();
  await nests.press("Space");
  await expect(nests).toBeChecked();
  await expect(field.getByRole("checkbox", { name: /Can change/ })).not.toBeChecked();
  await expect(dialog.getByRole("status")).toHaveText(/^Kept in says what each item is within: it can't change/);
  await both(page);
  await dialog.getByRole("button", { name: "Save the fields" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(read("book.yaml")).toMatch(/kept_in[\s\S]*nests: true/);
});

/** The coast, Saltmere on it, and in Saltmere the Belfry, with its bell room, and the pier. */
async function world(page: Page, app: App) {
  await open(page, app, {
    "codex/locations/saltmere.md": "---\nid: loc_tw0wn1\nname: Saltmere\nfields:\n  within: loc_c0a5t0\n---\n",
    "codex/locations/room.md": "---\nid: loc_r00m00\nname: The Bell Room\nsummary: Where the ropes hang.\nfields:\n  within: loc_be1fry\n---\n",
    "codex/locations/pier.md": "---\nid: loc_p1er00\nname: The Pier\nfields:\n  within: loc_tw0wn1\n---\n",
  });
  await palette(page, "codex");
  // The index there: before that, the palette hasn't its commands.
  await expect(page.getByRole("button", { name: "Show locations as a tree" })).toBeVisible();
}

const tree = (page: Page) => page.getByRole("tree", { name: /^Locations/ });
/** The tree's rows as they're announced: each one's level and name. */
const rowsOf = (page: Page) => tree(page).getByRole("treeitem").evaluateAll((rows) => rows.map((r) => `${r.getAttribute("aria-level")} ${r.querySelector(".truncate")!.textContent}`));
const WORLD = ["1 The Far Coast", "2 Saltmere", "3 The Belfry", "4 The Bell Room", "3 The Pier"];

test("the index's places as a tree: by keyboard, remembered, and a match keeps what it's within (#466)", async ({ page, app }) => {
  await world(page, app);
  await palette(page, "show locations as a tree");
  await expect.poll(() => rowsOf(page)).toEqual(WORLD);
  await both(page);

  // Down, then in and out: Left closes, then goes to what it's within; Right opens, then goes in.
  const row = (name: string) => tree(page).getByRole("treeitem", { name: new RegExp(`^(\\w{1,2} ?)?${name}`) });
  await row("Saltmere").click();
  await expect(row("Saltmere")).toHaveAttribute("aria-selected", "true");
  await expect(row("Saltmere")).toHaveAttribute("aria-expanded", "true");
  await row("Saltmere").focus();
  await page.keyboard.press("ArrowRight");
  await expect(row("The Belfry")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row("The Belfry")).toHaveAttribute("aria-expanded", "false");
  await expect.poll(() => rowsOf(page)).toEqual(WORLD.filter((r) => !r.includes("Room")));
  await page.keyboard.press("ArrowDown");
  await expect(row("The Pier")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(row("Saltmere")).toBeFocused();
  await both(page);

  // Kept over a reload, what was closed too; and an entry come to another way is never closed away.
  await page.reload();
  await expect.poll(() => rowsOf(page)).toEqual(WORLD.filter((r) => !r.includes("Room")));
  await palette(page, "location: the bell room");
  await expect.poll(() => rowsOf(page)).toEqual(WORLD);

  // Searched: the match, and what it's within, which says it doesn't match.
  await page.getByRole("searchbox").fill("ropes");
  await expect.poll(() => rowsOf(page)).toEqual(WORLD.filter((r) => !r.includes("Pier")));
  await expect(tree(page).getByText("Doesn't match")).toHaveCount(3);
  await expect(page.getByRole("status").filter({ hasText: "match" })).toHaveText(/^1 entry matches/);
  await both(page);
  await page.getByRole("searchbox").fill("");

  // A plain list again, by its button.
  await page.getByRole("button", { name: "Show locations as a tree" }).press("Enter");
  await expect(tree(page)).toHaveCount(0);
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, userAgent, hasTouch: true });

  test("a place is put within another by touch, and its path fits (#465)", async ({ page, app }) => {
    await older(page, app);
    await page.goto(page.url().replace(/\/novels\/([^/]+).*$/, "/novels/$1/bible/loc_be1fry"));
    await page.getByRole("button", { name: "Put it within another location" }).tap();
    await page.getByRole("button", { name: /^Within/ }).tap();
    await page.getByRole("option", { name: "Saltmere" }).tap();
    await page.getByRole("button", { name: "Save" }).tap();
    const up = page.getByRole("navigation", { name: "What The Belfry is within" }).getByRole("link", { name: "Saltmere" });
    await expect(up).toBeVisible();
    expect((await up.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await both(page);
    await up.tap();
    await expect(page.getByRole("heading", { name: "Saltmere", exact: true })).toBeVisible();
  });

  test("the tree's branches close and open by touch, and it fits (#466)", async ({ page, app }) => {
    await world(page, app);
    await page.getByRole("button", { name: "Show locations as a tree" }).tap();
    await expect.poll(() => rowsOf(page)).toEqual(WORLD);
    const branch = tree(page).locator('[data-entry="loc_tw0wn1"] [data-branch]');
    const box = (await branch.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(44);
    await branch.tap();
    await expect.poll(() => rowsOf(page)).toEqual(WORLD.slice(0, 2));
    await branch.tap();
    await expect.poll(() => rowsOf(page)).toEqual(WORLD);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
    await both(page);
  });
});
