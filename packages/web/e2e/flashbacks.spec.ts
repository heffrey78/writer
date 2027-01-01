import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, openView, palette, sample, test, type App } from "./fixtures.ts";

/*
 * Flashbacks (D32, #475): an undated scene right after one is asked about on its card and on the
 * timeline, and each answer kept; a start or an end is chosen among events as well as scenes; and
 * where a flashback makes a gap in what holds, it's said.
 */

const OFFER = "manuscript/02-the-sale/02-varn-holds/01-mirelas-offer.md";
const FLOOD = "sc_f100d0";
const TYPES = `  - key: keeper
    prefix: kee
    folder: keepers
    label: Keeper
    fields:
      - { key: rank, label: Rank, holds: text, changes: true }
      - { key: knows, label: Knows, holds: entries, type: character }
`;

/** The sample novel with the scene after its flashback, Mirela's Offer, undated; and an entry whose rank changes. */
async function open(page: Page, app: App): Promise<{ dir: string; offer: () => string }> {
  const dir = app.bookRepo(sample, "varn");
  const write = (path: string, text: string) => {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  };
  const offer = () => readFileSync(join(dir, OFFER), "utf8");
  write(OFFER, offer().replace(/when:\n {2}day: 4\n {2}time: "11:00"\n/, ""));
  write("book.yaml", readFileSync(join(dir, "book.yaml"), "utf8").replace("entity_types:\n", `entity_types:\n${TYPES}`));
  write("bible/keepers/keeper.md", "---\nid: kee_aaaaaa\nname: Old Marsh\nfields:\n  rank: Keeper\nchanges:\n  - { field: rank, value: Retired, since: sc_0d9wm4 }\n---\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "An undated scene");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  return { dir, offer };
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};
const question = (page: Page) => page.getByRole("group", { name: "Is “Mirela's Offer” part of the flashback?" });

test("an undated scene after a flashback asks on its card whether it's part of it: yes dates it, and can be undone (#475)", async ({ page, app }) => {
  const { offer } = await open(page, app);
  const was = offer();
  await page.getByRole("tree", { name: "Manuscript" }).getByRole("treeitem", { name: /^Mirela's Offer,/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Mirela's Offer" })).toBeVisible();
  await palette(page, "show the scene's details");
  const card = page.getByRole("region", { name: "Details of “Mirela's Offer”" });
  await expect(question(page)).toContainText("This scene has no time, and comes right after a flashback, “The Flood” (2 Nov 2009, 23:00). Is it part of it?");
  await both(page);

  await question(page).getByRole("button", { name: /^Yes, it's 3 Nov 2009/ }).press("Enter");
  await expect(question(page)).toHaveCount(0);
  await expect(card.locator("dt", { hasText: /^When$/ })).toBeVisible();
  await expect(card).toBeFocused();
  await expect.poll(offer).toMatch(/when:\n {2}at: "?2009-11-03T\d\d:\d\d"?\n/);
  await page.getByRole("button", { name: "Undo", exact: true }).click();
  await expect(question(page)).toBeVisible();
  await expect.poll(offer).toBe(was);
});

test("on the timeline, no is kept with the scene and not asked again; a command answers too (#475)", async ({ page, app }) => {
  const { dir, offer } = await open(page, app);
  await openView(page, "Timeline");
  const asked = page.getByRole("region", { name: "Part of a flashback?" });
  await expect(asked.getByRole("link", { name: "Mirela's Offer" })).toBeVisible();
  await both(page);
  await asked.getByRole("button", { name: /^No,/ }).press("Enter");
  await expect(asked).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "isn't part of the flashback" })).toBeVisible();
  await expect(page.getByRole("main")).toBeFocused();
  await expect.poll(offer).toContain(`not_in_flashback: ${FLOOD}\n`);

  await page.reload();
  await expect(page.getByRole("region", { name: "Not on the timeline" })).toContainText("Mirela's Offer");
  await expect(asked).toHaveCount(0);

  // The scene as it was, asked about again, and answered from the palette.
  writeFileSync(join(dir, OFFER), offer().replace(/not_in_flashback: .*\n/, ""));
  await expect(asked).toBeVisible();
  await palette(page, "“Mirela's Offer” is part of the flashback");
  await expect(asked).toHaveCount(0);
  await expect.poll(offer).toContain("2009-11-03T");
});

test("a link and a field's change start at an event chosen among the scenes, and a flashback's gap in them is said (#475)", async ({ page, app }) => {
  const { dir } = await open(page, app);
  const file = () => readFileSync(join(dir, "bible/keepers/keeper.md"), "utf8");
  await palette(page, "keeper: old marsh");
  const profile = page.getByRole("region", { name: "Old Marsh", exact: true });
  const links = profile.getByRole("region", { name: "Links" });
  await expect(profile.getByText("From “The Betrayal”, but not in “The Flood”: Retired")).toBeVisible();

  const dialog = page.getByRole("dialog");
  const pick = async (label: string, query: string) => {
    await dialog.getByRole("button", { name: new RegExp(`^${label}`) }).click();
    await page.keyboard.type(query);
    await page.keyboard.press("Enter");
    if (label === "With") await page.getByRole("button", { name: "Done" }).click();
  };
  await links.getByRole("button", { name: "Add a link…" }).click();
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Knows" });
  await pick("With", "ada varn");
  await pick("From", "ada leaves for");
  await both(page);
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(links.getByRole("definition")).toHaveText(["Ada Varn · from Ada leaves for the polytechnic, but not in The Flood"]);
  await expect.poll(file).toMatch(/since: evt_/);

  // The field as of an event: what's written then holds from it.
  await profile.getByRole("combobox", { name: "As of" }).selectOption({ label: "The plans are stolen" });
  await profile.getByRole("button", { name: "Edit rank" }).click();
  await profile.getByRole("textbox", { name: "Rank" }).fill("Watchman");
  await page.keyboard.press("Enter");
  await expect(profile.locator('dl[aria-label="Fields"] > div').filter({ hasText: "Rank" })).toContainText("Watchman · from “The plans are stolen”");
  await both(page);
  expect(file()).toMatch(/value: Watchman/);
});

test.describe("on a phone", () => {
  test.skip(({ browserName }) => browserName !== "chromium", "Android's webview is Chromium");
  const { defaultBrowserType: _, ...phone } = devices["Pixel 7"];
  test.use(phone);

  test("the timeline's question is answered by touch (#475)", async ({ page, app }) => {
    const { offer } = await open(page, app);
    await palette(page, "timeline");
    await expect(question(page)).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth)).toBeLessThanOrEqual(0);
    await axe(page);
    const no = question(page).getByRole("button", { name: /^No,/ });
    expect((await no.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await no.tap();
    await expect(question(page)).toHaveCount(0);
    await expect.poll(offer).toContain("not_in_flashback");
  });
});
