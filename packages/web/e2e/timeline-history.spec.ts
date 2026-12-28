import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, sample, test, type App } from "./fixtures.ts";

/*
 * A world's history on the timeline (#472): entries that are events stand among the scenes, a long
 * stretch of them in one column until it's opened, by click, touch, key and command.
 */

const TYPE = "  - key: event\n    prefix: hap\n    folder: happenings\n    label: Event\n    is: happening\n    fields:\n      - { key: place, label: Place, holds: entry, type: location }\n";
const YEARS: [string, string, string?][] = [
  ["1204", "The ford is found", "loc_aaaaaa"],
  ["1231", "The first toll"],
  ["1260", "The long winter"],
  ["1288", "The road is cut"],
  ["1312", "The bell is cast"],
  ["1349", "The harbour empties"],
  ["1377", "The toll war"],
  ["1403", "The charter is signed"],
  ["1420", "The bell cracks"],
  ["1466", "The old bridge falls"],
  ["1491", "The harbour reopens"],
  ["1502", "The keepers disband"],
  ["1547", "The great fire"],
  ["1588", "The last keeper dies"],
];

async function open(page: Page, app: App, lanes = "") {
  const dir = app.bookRepo(sample, "varn");
  const book = join(dir, "book.yaml");
  writeFileSync(book, readFileSync(book, "utf8").replace("entity_types:\n", `entity_types:\n${TYPE}`));
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  YEARS.forEach(([at, name, place], k) => write(`bible/happenings/e${k}.md`, `---\nid: hap_aaaaa${"abcdefghjkmnpq"[k]}\nname: ${name}\nwhen: { at: "${at}" }\n${place ? `fields:\n  place: ${place}\n` : ""}---\n`));
  write("bible/locations/ford.md", "---\nid: loc_aaaaaa\nname: The ford\n---\n");
  write("bible/happenings/undated.md", "---\nid: hap_bbbbbb\nname: The oath\n---\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "As it was");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await palette(page, "timeline");
  await expect(page.getByRole("tab", { name: "Timeline", selected: true })).toBeVisible();
  if (lanes) await page.getByRole("combobox", { name: "Lanes" }).selectOption({ label: lanes });
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

// The sample's own off-page flood of 2009 comes straight after them, before its first scene.
const ALL = "1204 to 2009, 15 events";

test("a long history is one column, opened into its centuries and their events, and folded again, by keyboard (#472)", async ({ page, app }) => {
  await open(page, app, "Location");
  const main = page.getByRole("main");
  const all = main.getByRole("button", { name: ALL });
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await expect(main.getByRole("link", { name: "The ford is found", exact: true })).toHaveCount(0);
  await expect(main.getByRole("link", { name: "The Flood", exact: true })).toBeVisible();
  const lane = main.locator("div.sticky").filter({ hasText: /^The ford$/ });
  await expect(lane).toHaveCount(0);
  await both(page);

  await all.press("Enter");
  await expect(all).toHaveAttribute("aria-expanded", "true");
  await expect(all).toBeFocused();
  const century = main.getByRole("button", { name: "1200s, 4 events" });
  await century.press("Enter");
  await expect(century).toBeFocused();
  await expect(main.getByRole("link", { name: "The ford is found", exact: true })).toBeVisible();
  await expect(main.getByText("Opened 1200s, 4 events.")).toBeAttached();
  // Its place's lane is there with it.
  await expect(lane).toBeVisible();
  await both(page);

  // Open as it was, back from an event's own page.
  await main.getByRole("link", { name: "The ford is found", exact: true }).click();
  await expect(page.getByRole("heading", { name: "The ford is found" })).toBeVisible();
  await page.goBack();
  await expect(century).toHaveAttribute("aria-expanded", "true");

  await century.press("Enter");
  await expect(century).toHaveAttribute("aria-expanded", "false");
  await expect(century).toBeFocused();
  await main.getByRole("button", { name: "Fold all" }).press("Enter");
  await expect(all).toHaveAttribute("aria-expanded", "false");
  await expect(century).toHaveCount(0);
  await expect(main.getByRole("button", { name: "Fold all" })).toBeFocused();
});

test("folds are opened and closed by command, and every event is in the table and the picture (#472)", async ({ page, app }) => {
  await open(page, app);
  const main = page.getByRole("main");
  await palette(page, "timeline: open 1204");
  await expect(main.getByRole("button", { name: ALL })).toHaveAttribute("aria-expanded", "true");
  await palette(page, "timeline: fold all");
  await expect(main.getByRole("button", { name: ALL })).toHaveAttribute("aria-expanded", "false");

  await page.getByText("As a table").click();
  const table = page.getByRole("table", { name: "Every scene and event in story-time order" });
  await expect(table.getByRole("row")).toHaveCount(1 + 8 + 3 + YEARS.length);
  await expect(table.getByRole("row").nth(1)).toContainText("the event “The ford is found”");
  await expect(page.getByRole("region", { name: "Not on the timeline" })).toContainText("The oath (event)");

  // The picture is as it's shown.
  const download = page.waitForEvent("download");
  await page.getByRole("button", { name: "Export" }).click();
  await page.getByRole("menuitem", { name: "Download SVG" }).click();
  const svg = readFileSync((await (await download).path())!, "utf8");
  expect(svg).toContain("1204 to 2009");
  expect(svg).not.toContain("The ford is found");
});

test("an event is added from the timeline, and opens on its own page to be given its time (#472)", async ({ page, app }) => {
  await open(page, app);
  await page.getByRole("button", { name: "New event" }).click();
  const dialog = page.getByRole("dialog", { name: "New event" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("The eclipse");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { name: "The eclipse" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add when it happened" })).toBeVisible();
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, userAgent, hasTouch: true });

  test("a fold opens and closes by touch, and the page fits (#472)", async ({ page, app }) => {
    await open(page, app);
    const all = page.getByRole("main").getByRole("button", { name: ALL });
    expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await all.tap();
    await expect(all).toHaveAttribute("aria-expanded", "true");
    expect((await all.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await both(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await all.tap();
    await expect(all).toHaveAttribute("aria-expanded", "false");
  });
});
