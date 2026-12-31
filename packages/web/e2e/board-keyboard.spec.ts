import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/**
 * A board by keyboard and screen reader (#209): Tab from card to card in reading order, moved, sized,
 * opened, ordered and taken off by keys, each said in a live region; and the board as a list.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-recipes", import.meta.url));
const FILE = "boards/lunch.yaml";
const SAVED = { intervals: [100, 250] };
const CARDS = [
  "  - { piece: rcp_st3w01, at: [ 0, 0 ], size: [ 252, 150 ] }",
  "  - { note: note_h0ney0, at: [ 300, 0 ], size: [ 252, 180 ] }",
  "  - { entry: ing_pears0, at: [ 600, 0 ], size: [ 252, 180 ] }",
  "  - { piece: rcp_bread0, at: [ 900, 0 ], size: [ 252, 150 ] }",
];
const [STEW, HONEY, PEARS, BREAD] = ["Recipe: Lemon chickpea stew", "Note: Less honey in the dressing", "Ingredient: Pears", "Recipe: Oat soda bread"] as const;

async function open(page: Page, app: App, cards = CARDS) {
  const dir = app.bookRepo(sample, "recipes");
  mkdirSync(join(dir, "boards"), { recursive: true });
  writeFileSync(join(dir, FILE), `# Kept\nid: board_1unch0\ntitle: Lunch\ncards:\n${cards.map((c) => `${c}\n`).join("")}`);
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "A board");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await page.goto(`${page.url().replace(/\/chapter\/.*/, "")}/boards/board_1unch0`);
  await expect(card(page, STEW)).toBeVisible();
  const read = () => readFileSync(join(dir, FILE), "utf8");
  return { read, lines: () => read().trimEnd().split("\n").slice(4) };
}

const card = (page: Page, label: string) => page.locator(`.react-flow__node[aria-label="${label}"]`);
const said = (page: Page) => page.locator("[data-board-said]");

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

test("by keyboard alone: from card to card in order, moved, sized, put in front and taken off, each said and saved to its own line", async ({ page, app }) => {
  const { lines } = await open(page, app);
  await page.getByRole("button", { name: "Zoom in" }).focus();
  await page.keyboard.press("Tab");
  await expect(card(page, STEW)).toBeFocused();
  await expect(card(page, STEW)).toHaveAccessibleDescription(/Arrow keys move the card/);
  for (const label of [HONEY, PEARS, BREAD]) {
    await page.keyboard.press("Tab");
    await expect(card(page, label)).toBeFocused();
  }
  for (const label of [PEARS, HONEY]) {
    await page.keyboard.press("Shift+Tab");
    await expect(card(page, label)).toBeFocused();
  }

  for (const key of ["ArrowRight", "ArrowRight", "ArrowDown"]) await page.keyboard.press(key);
  await expect(said(page)).toHaveText(`${HONEY} moved to 320 across and 10 down.`);
  await expect.poll(lines, SAVED).toEqual([CARDS[0], CARDS[1]!.replace("300, 0", "320, 10"), CARDS[2], CARDS[3]]);
  await page.keyboard.press("Shift+ArrowRight");
  await page.keyboard.press("Shift+ArrowUp");
  // Saved at once when the focus leaves it.
  await page.keyboard.press("Tab");
  await expect(card(page, PEARS)).toBeFocused();
  await expect(said(page)).toHaveText(`${HONEY} is now 262 wide and 170 high.`);
  await expect.poll(() => lines()[1], SAVED).toBe("  - { note: note_h0ney0, at: [ 320, 10 ], size: [ 262, 170 ] }");
  await audit(page);

  // Its actions: Space to them, arrows along them, Escape back.
  await page.keyboard.press("Space");
  const tools = page.getByRole("toolbar", { name: "Card" });
  await expect(tools.getByRole("button", { name: "Open Pears" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(tools.getByRole("button", { name: "Lock in place" })).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card(page, PEARS)).toBeFocused();
  await page.keyboard.press("Space");
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  const locked = card(page, `${PEARS}, locked`);
  await expect(locked).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(said(page)).toHaveText(`${PEARS} is locked in place. Unlock it to move or size it.`);
  await expect.poll(() => lines()[2], SAVED).toBe("  - { entry: ing_pears0, at: [ 600, 0 ], size: [ 252, 180 ], locked: true }");

  await palette(page, "to the front");
  await expect(locked).toBeFocused();
  await expect.poll(() => lines().at(-1), SAVED).toContain("ing_pears0");

  // Taken off: said, the focus on a card left, and Undo brings it back.
  await page.keyboard.press("Delete");
  await expect(locked).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: `${PEARS} is off the board.` })).toBeVisible();
  await expect(card(page, BREAD)).toBeFocused();
  await expect.poll(lines, SAVED).toHaveLength(3);
  await page.getByRole("button", { name: "Undo" }).press("Enter");
  await expect(locked).toBeVisible();

  await card(page, STEW).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
});

test("a move under way is saved when the page is left, and a card out of view is reached by Tab and brought into view", async ({ page, app }) => {
  const { lines } = await open(page, app, [CARDS[0]!, CARDS[3]!.replace("900, 0", "9000, 4000")]);
  for (let i = 0; i < 6; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await palette(page, "Fit all");
  for (let i = 0; i < 10; i++) await page.getByRole("button", { name: "Zoom in" }).click();
  await expect(page.locator(".react-flow__node")).not.toHaveCount(2);
  if (!(await card(page, STEW).count())) await page.reload();
  await card(page, STEW).focus();
  await page.keyboard.press("Tab");
  await expect(card(page, BREAD)).toBeFocused();
  await expect(card(page, BREAD)).toBeInViewport();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  await expect.poll(() => lines()[1], SAVED).toContain("at: [ 9010, 4000 ]");
});

test("as a list: in reading order, moved by Alt+arrows and buttons with the focus kept, opened and taken off; kept for the next board", async ({ page, app }) => {
  const { lines, read } = await open(page, app);
  await palette(page, "board as a list");
  const list = page.getByRole("list", { name: "Cards" });
  const names = () => list.locator("[data-row] > span").allTextContents();
  await expect.poll(names).toEqual([STEW, HONEY, PEARS, BREAD]);
  await expect(page.getByRole("button", { name: "Fit all" })).toHaveCount(0);
  await audit(page);

  const stew = list.getByRole("link", { name: STEW, exact: true });
  await stew.focus();
  // Pressed quickly, each acts on the last one's result.
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(names).toEqual([HONEY, PEARS, STEW, BREAD]);
  await expect(stew).toBeFocused();
  await expect(said(page)).toHaveText(`${STEW} moved to 3 of 4.`);
  await expect.poll(lines, SAVED).toEqual([CARDS[1], CARDS[2], CARDS[0], CARDS[3]]);
  await list.getByRole("button", { name: `Move “${STEW}” down` }).press("Enter");
  await expect.poll(names).toEqual([HONEY, PEARS, BREAD, STEW]);
  // Down is off at the end: the focus stays on its row.
  await expect(stew).toBeFocused();

  await list.getByRole("button", { name: `Take “${PEARS}” off the board` }).press("Enter");
  await expect(list.getByRole("link", { name: BREAD, exact: true })).toBeFocused();
  await expect.poll(read, SAVED).not.toContain("ing_pears0");

  // Added from the list: beside the rest.
  await page.getByRole("button", { name: "Add a recipe" }).click();
  const adding = page.getByRole("dialog", { name: "Add a recipe" });
  await adding.getByRole("button", { name: /^Recipe/ }).click();
  await page.getByRole("option", { name: "Warm barley salad" }).click();
  await adding.getByRole("button", { name: "Put 1 card on the board" }).click();
  await expect(list.getByRole("link", { name: "Recipe: Warm barley salad", exact: true })).toBeVisible();
  expect(lines().at(-1)).toMatch(/piece: rcp_sa1ad0, at: \[ 1192, 0 \]/);

  await page.reload();
  await expect(list).toBeVisible();
  await page.getByRole("button", { name: "As a list" }).click();
  await expect(card(page, STEW)).toBeInViewport({ ratio: 0.99 });
  await expect(card(page, "Recipe: Warm barley salad")).toBeInViewport({ ratio: 0.99 });
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("the list is a button in the board's bar, its rows' buttons a finger's size", async ({ page, app }) => {
    const { lines } = await open(page, app);
    const button = page.getByRole("button", { name: "As a list" });
    const box = (await button.boundingBox())!;
    expect(Math.min(box.width, box.height)).toBeGreaterThanOrEqual(48);
    await button.tap();
    const list = page.getByRole("list", { name: "Cards" });
    await expect(list).toBeVisible();
    expect(await list.evaluate((l) => [...l.querySelectorAll<HTMLElement>("button")].filter((b) => b.offsetHeight < 48 || b.offsetWidth < 48).length)).toBe(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
    await audit(page);
    await list.getByRole("button", { name: `Move “${STEW}” down` }).tap();
    await expect.poll(lines, SAVED).toEqual([CARDS[1], CARDS[0], CARDS[2], CARDS[3]]);
  });
});
