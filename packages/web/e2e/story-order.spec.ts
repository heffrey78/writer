import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, openView, palette, sample, test, type App } from "./fixtures.ts";

/*
 * Facts in the story's order (D32, #473): at a flashback an entry reads as it was then, whatever the
 * book has said before it; and a link or a field may start at an event, which is named where it's said.
 */

const TYPES = `  - { key: occasion, prefix: hap, folder: occasions, label: Occasion, is: happening }
  - key: keeper
    prefix: kee
    folder: keepers
    label: Keeper
    fields:
      - { key: rank, label: Rank, holds: text, changes: true }
      - { key: knows, label: Knows, holds: entries, type: character }
`;

async function open(page: Page, app: App): Promise<string> {
  const dir = app.bookRepo(sample, "varn");
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  write("book.yaml", readFileSync(join(dir, "book.yaml"), "utf8").replace("entity_types:\n", `entity_types:\n${TYPES}`));
  write("bible/occasions/leaves.md", '---\nid: hap_1eave0\nname: The keeper retires\nwhen: { at: "2012" }\n---\n');
  write("bible/keepers/keeper.md", "---\nid: kee_aaaaaa\nname: Old Marsh\nfields:\n  rank: Keeper\n  knows:\n    - { id: char_7f3k2q, since: hap_1eave0 }\nchanges:\n  - { field: rank, value: Retired, since: hap_1eave0 }\n---\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "As it was");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  return dir;
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("at the flashback, Ada and Ben are still allied; in the scenes either side of it, rivals (#473)", async ({ page, app }) => {
  await open(page, app);
  await openView(page, "Relationships");
  const slider = page.getByRole("slider", { name: /Position in the/ });
  const between = page.getByRole("listitem").filter({ hasText: "Ada Varn" }).filter({ hasText: "Ben Varn" });
  await slider.focus();
  await slider.press("Home");
  for (let i = 0; i < 4; i++) await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", /The Betrayal/);
  await expect(between.filter({ hasText: /Rival/ })).toHaveCount(1);
  await slider.press("ArrowRight");
  await expect(slider).toHaveAttribute("aria-valuetext", /The Flood/);
  await expect(between.filter({ hasText: /Rival/ })).toHaveCount(0);
  await expect(between.filter({ hasText: /All/ })).toHaveCount(1);
  await slider.press("ArrowRight");
  await expect(between.filter({ hasText: /Rival/ })).toHaveCount(1);
});

test("a field and a link that start at an event say so by its name, hold from it, and keep it when edited (#473)", async ({ page, app }) => {
  const dir = await open(page, app);
  await palette(page, "keeper: old marsh");
  const profile = page.getByRole("region", { name: "Old Marsh", exact: true });
  const links = profile.getByRole("region", { name: "Links" });
  await expect(links.getByRole("definition")).toHaveText(["Ada Varn · from The keeper retires, but not in The Flood"]);
  await expect(profile.getByText("From “The keeper retires”, but not in “The Flood”: Retired")).toBeVisible();
  await both(page);

  const asOf = profile.getByRole("combobox", { name: "As of" });
  await asOf.selectOption({ label: "The Flood" });
  const rank = profile.locator('dl[aria-label="Fields"] > div').filter({ hasText: "Rank" });
  await expect(rank).toContainText("Keeper");
  await expect(rank).toContainText("Differs here. Latest: Retired");
  await expect(profile.getByText("Knows", { exact: true })).toHaveCount(0);
  await asOf.selectOption({ label: "The Station" });
  await expect(rank).toContainText("Retired · from “The keeper retires”");

  await links.getByRole("button", { name: /Ada Varn/ }).click();
  await page.getByRole("menuitem", { name: /Edit/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit this link" });
  await expect(dialog.getByRole("button", { name: /^From/ })).toContainText("The keeper retires");
  await dialog.getByRole("textbox", { name: "Note" }).fill("Taught her to row.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(links.getByRole("definition")).toHaveText(["Ada Varn · from The keeper retires, but not in The Flood · Taught her to row."]);
  expect(readFileSync(join(dir, "bible/keepers/keeper.md"), "utf8")).toContain("since: hap_1eave0");
});

test("a link's note is edited though the event it starts at has lost its time, and its start stays written (#473)", async ({ page, app }) => {
  const dir = await open(page, app);
  const event = join(dir, "bible/occasions/leaves.md");
  writeFileSync(event, readFileSync(event, "utf8").replace(/when: .*\n/, ""));
  app.git(dir, "commit", "-qam", "When, forgotten");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await palette(page, "keeper: old marsh");
  const links = page.getByRole("region", { name: "Old Marsh", exact: true }).getByRole("region", { name: "Links" });
  await links.getByRole("button", { name: /Ada Varn/ }).click();
  await page.getByRole("menuitem", { name: /Edit/ }).click();
  const dialog = page.getByRole("dialog", { name: "Edit this link" });
  await dialog.getByRole("textbox", { name: "Note" }).fill("Taught her to row.");
  await dialog.getByRole("button", { name: "Save" }).click();
  await expect(links.getByRole("definition")).toHaveText(["Ada Varn · Taught her to row."]);
  expect(readFileSync(join(dir, "bible/keepers/keeper.md"), "utf8")).toMatch(/since: hap_1eave0[\s\S]*Taught her to row/);
});

test.describe("on a phone", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Android's webview is Chromium");
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  test.use(phone);

  test("an entry read at the flashback is as it was then (#473)", async ({ page, app }) => {
    await open(page, app);
    await palette(page, "keeper: old marsh");
    const profile = page.getByRole("region", { name: "Old Marsh", exact: true });
    await profile.getByRole("combobox", { name: "As of" }).selectOption({ label: "The Flood" });
    await expect(profile.getByText("Differs here.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await axe(page);
  });
});
