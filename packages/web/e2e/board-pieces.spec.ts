import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/**
 * A piece of the book on a board (#524, D35): a recipe put on one from its details, the palette and the
 * board, shown as it is now, opened and cooked from its card; a scene in a campaign, in its own words.
 */

const example = (name: string) => fileURLToPath(new URL(`../../../examples/${name}`, import.meta.url));
const STEW = "recipes/01-weeknights/01-lemon-chickpea-stew.md";
const LUNCH = "boards/new-years-lunch.yaml";
const SAVED = { intervals: [100, 250] };

/** The sample recipe book without its own board, as one from before boards, or with one of the cards given. */
async function recipes(page: Page, app: App, cards?: string[]) {
  const dir = app.bookRepo(example("sample-recipes"), "recipes");
  rmSync(join(dir, "boards"), { recursive: true });
  if (cards) {
    mkdirSync(join(dir, "boards"));
    writeFileSync(join(dir, LUNCH), `id: board_1unch0\ntitle: New Year's lunch\ncards:${cards.length ? `\n${cards.map((c) => `  - ${c}\n`).join("")}` : " []\n"}`);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Its boards");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  const book = page.url().replace(/\/chapter\/.*/, "");
  return { dir, book, read: () => readFileSync(join(dir, LUNCH), "utf8") };
}

const card = (page: Page, label: string) => page.locator(`.react-flow__node[aria-label="${label}"]`);

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

async function choose(page: Page, dialog: ReturnType<Page["getByRole"]>, label: string, name: string) {
  await dialog.getByRole("button", { name: new RegExp(`^${label}`) }).click();
  await page.getByRole("dialog", { name: label }).getByRole("combobox").fill(name);
  await page.getByRole("option", { name }).click();
}

test("a recipe goes on a new board from its details, and another from the board; its card follows the recipe, opens it and cooks it", async ({ page, app }) => {
  const { dir, book, read } = await recipes(page, app);
  await page.goto(`${book}/scene/rcp_st3w01`);
  await page.getByRole("button", { name: "Put on a board…" }).click();
  const putting = page.getByRole("dialog", { name: "Put “Lemon chickpea stew” on a board" });
  await putting.getByLabel("The new board's title").fill("New Year's lunch");
  await audit(page);
  await putting.getByRole("button", { name: "Put 1 card on the board" }).click();
  const notice = page.getByRole("status").filter({ hasText: "1 card put on “New Year's lunch”." });
  await expect.poll(() => existsSync(join(dir, LUNCH)) && read(), SAVED).toMatch(/\ncards:\n {2}- \{ piece: rcp_st3w01, at: \[ 0, 0 \], size: \[ 252, 150 \] \}\n$/);
  await notice.getByRole("button", { name: "Open the board" }).click();
  const stew = card(page, "Recipe: Lemon chickpea stew");
  await expect(stew).toContainText("Makes 4 servings");
  await expect(stew).toContainText("Takes 40 minutes");
  await expect(stew).toContainText("Keeper");

  await page.getByRole("button", { name: "Add a recipe" }).click();
  const adding = page.getByRole("dialog", { name: "Add a recipe" });
  await choose(page, adding, "Recipe", "Oat soda bread");
  await adding.getByRole("button", { name: "Put 1 card on the board" }).click();
  // Beside the first, not on it, and both in view.
  await expect(card(page, "Recipe: Oat soda bread")).toBeInViewport({ ratio: 0.99 });
  await expect(stew).toBeInViewport({ ratio: 0.99 });
  const [one, two] = [(await stew.boundingBox())!, (await card(page, "Recipe: Oat soda bread").boundingBox())!];
  expect(two.x).toBeGreaterThanOrEqual(one.x + one.width);
  await expect.poll(read, SAVED).toMatch(/\n {2}- \{ piece: rcp_\w{6}, at: \[ -?\d+, -?\d+ \], size: \[ 252, 150 \] \}\n$/);
  await audit(page);

  // Changed on disk, as a sync would: the card says so, and the board's file is as it was.
  const before = read();
  const file = join(dir, STEW);
  writeFileSync(file, readFileSync(file, "utf8").replace("title: Lemon chickpea stew", "title: Lemony chickpeas").replace("makes: 4 servings", "makes: 6 servings"));
  const renamed = card(page, "Recipe: Lemony chickpeas");
  await expect(renamed).toContainText("Makes 6 servings");
  expect(read()).toBe(before);

  await renamed.click();
  const tools = page.getByRole("toolbar", { name: "Card" });
  await expect(tools.getByRole("button", { name: "Open Lemony chickpeas" })).toBeVisible();
  await audit(page);
  await tools.getByRole("button", { name: "Cook this" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Lemony chickpeas" })).toBeFocused();
  await page.getByRole("button", { name: "Done: next step" }).click();
  await page.goBack();
  await renamed.click();
  await expect(tools.getByRole("button", { name: "Resume cooking" })).toBeVisible();
  await tools.getByRole("button", { name: "Open Lemony chickpeas" }).click();
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
});

test("the palette puts a recipe on a board already there; one that's gone from the book says so, and is taken off", async ({ page, app }) => {
  const { book, read } = await recipes(page, app, ["{ piece: rcp_zzzzzz, at: [ 0, 0 ], size: [ 252, 300 ] }"]);
  await page.goto(`${book}/scene/rcp_sa1ad0`);
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  await palette(page, "put “Warm barley salad” on a board");
  const putting = page.getByRole("dialog", { name: "Put “Warm barley salad” on a board" });
  await expect(putting.getByRole("combobox", { name: "Board" })).toHaveValue("board_1unch0");
  await page.keyboard.press("Escape");
  await expect(putting).toHaveCount(0);
  await palette(page, "put “Warm barley salad” on a board");
  await putting.getByRole("button", { name: "Put 1 card on the board" }).click();
  await expect.poll(read, SAVED).toContain("  - { piece: rcp_sa1ad0, at: [ 292, 0 ], size: [ 252, 150 ] }\n");
  await page.getByRole("button", { name: "Open the board" }).click();
  const gone = card(page, "Missing: rcp_zzzzzz");
  await expect(gone).toContainText("This recipe isn't in the book any more.");
  await gone.click();
  const tools = page.getByRole("toolbar", { name: "Card" });
  await expect(tools.getByRole("button", { name: "Cook this" })).toHaveCount(0);
  await tools.getByRole("button", { name: "Take off the board" }).click();
  await expect(gone).toHaveCount(0);
  await expect.poll(read, SAVED).not.toContain("rcp_zzzzzz");
});

test("a recipe book from before boards has the page under Kitchen, in a cook's words, with nothing to convert (#525)", async ({ page, app }) => {
  const { dir } = await recipes(page, app);
  await page.getByRole("navigation", { name: "Views" }).getByRole("group", { name: "Kitchen" }).getByRole("link", { name: "Boards", exact: true }).click();
  await expect(page.getByText("No boards yet. A board holds recipes, notes, pictures and entries, placed where you want them: one for a dinner, a party or a week of meals.")).toBeVisible();
  await audit(page);
  expect(app.git(dir, "status", "--porcelain").trim()).toBe("");
  await palette(page, "new board");
  await expect(page.getByRole("dialog", { name: "New board" })).toBeVisible();
});

test("the sample recipe book's supper is on a board, every card found (#525)", async ({ page, app }) => {
  await app.restart(app.bookRepo(example("sample-recipes"), "recipes"));
  await page.goto(app.launchUrl);
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Supper for six" }).click();
  await expect(page.getByRole("region", { name: "Board: Supper for six, 6 cards" })).toBeVisible();
  for (const label of ["Recipe: Warm barley salad", "Recipe: Lemon chickpea stew", "Recipe: Oat soda bread", "Recipe: Pear and ginger traybake", "Note: Less honey in the dressing", "Ingredient: Pears"]) await expect(card(page, label)).toBeInViewport({ ratio: 0.99 });
  await audit(page);
});

test("a campaign's scenes go on its boards in its own words, with nothing of cooking", async ({ page, app }) => {
  const dir = app.bookRepo(example("sample-campaign"), "campaign");
  mkdirSync(join(dir, "boards"), { recursive: true });
  writeFileSync(join(dir, "boards/arc.yaml"), "id: board_arc001\ntitle: The arc\ncards: []\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "A board");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "The arc" }).click();
  await expect(page.getByText(/^Nothing on this board yet. Add a scene, a note, a picture or something from the codex/)).toBeVisible();
  await palette(page, "add a scene to the board");
  const adding = page.getByRole("dialog", { name: "Add a scene" });
  await adding.getByRole("button", { name: /^Scene/ }).click();
  await page.getByRole("option").first().click();
  await adding.getByRole("button", { name: "Put 1 card on the board" }).click();
  const scene = page.locator('.react-flow__node[aria-label^="Scene: "]');
  await scene.click();
  const tools = page.getByRole("toolbar", { name: "Card" });
  await expect(tools.getByRole("button", { name: /^Open / })).toBeVisible();
  await expect(tools.getByRole("button", { name: /ook/ })).toHaveCount(0);
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("a recipe is put on a board and cooked from its card's sheet, by touch", async ({ page, app }) => {
    const { book, read } = await recipes(page, app, []);
    await page.goto(`${book}/boards/board_1unch0`);
    await page.getByRole("button", { name: "Add to the board" }).tap();
    await page.getByRole("menuitem", { name: "Add a recipe" }).tap();
    const adding = page.getByRole("dialog", { name: "Add a recipe" });
    await choose(page, adding, "Recipe", "Lemon chickpea stew");
    await adding.getByRole("button", { name: "Put 1 card on the board" }).tap();
    await expect.poll(read, SAVED).toContain("piece: rcp_st3w01");
    await card(page, "Recipe: Lemon chickpea stew").tap();
    const sheet = page.getByRole("dialog", { name: "Recipe: Lemon chickpea stew" });
    const small = await sheet.evaluate((s) => [...s.querySelectorAll<HTMLElement>("[role=toolbar] button")].filter((b) => b.offsetHeight < 44 || b.offsetWidth < 44).map((b) => b.title));
    expect(small).toEqual([]);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await audit(page);
    await sheet.getByRole("button", { name: "Cook this" }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Lemon chickpea stew" })).toBeVisible();

    // From the recipe's details, too.
    await page.goto(`${book}/scene/rcp_sa1ad0`);
    await page.getByRole("navigation", { name: "Book" }).getByRole("button", { name: "More" }).tap();
    await page.getByRole("button", { name: "Details", exact: true }).tap();
    const put = page.getByRole("button", { name: "Put on a board…" });
    expect((await put.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await put.tap();
    const putting = page.getByRole("dialog", { name: "Put “Warm barley salad” on a board" });
    await audit(page);
    await putting.getByRole("button", { name: "Put 1 card on the board" }).tap();
    await expect.poll(read, SAVED).toContain("piece: rcp_sa1ad0");
  });
});
