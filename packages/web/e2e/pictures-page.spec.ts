import { existsSync, mkdirSync, readdirSync, readFileSync, utimesSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, test, type App } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/**
 * The Pictures page (#374): every picture the book uses, newest first, named by its description;
 * filtered by where it's used and by tag, searched, all in the address; unused pictures apart; the
 * thumbnails kept in this device's cache, nothing written to the book.
 */

const IDEA = "notes/what-if-ben-never-sold.md";
const STATION = "manuscript/01-return/01-arrival/01-the-station.md";
const ADA = "bible/characters/ada.md";

/** The book's page at `path`, with `query` beside the launch's own. */
const pageOf = (app: App, path: string, query: Record<string, string> = {}) => {
  const url = new URL(app.launchUrl);
  url.pathname = `${url.pathname}/${path}`;
  for (const [k, v] of Object.entries(query)) url.searchParams.set(k, v);
  return url.toString();
};

/** The sample novel with a picture in a note, one in a scene, Ada's portrait and one nothing uses, a day apart, oldest first. */
async function withPictures(page: Page, app: App) {
  const dir = app.novelRepo("varn");
  const add = (file: string, line: string) => writeFileSync(join(dir, file), `${readFileSync(join(dir, file), "utf8").trimEnd()}\n\n${line}\n`);
  add(IDEA, "![Ben's plans](/images/plans.jpg)");
  add(STATION, "![The surveyors' flags](/images/flags.jpg)");
  writeFileSync(join(dir, ADA), readFileSync(join(dir, ADA), "utf8").replace(/^---\n/, "---\nimage: images/ada.jpg\n"));
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Pictures");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  mkdirSync(join(dir, "images"), { recursive: true });
  const files = ["ada.jpg", "flags.jpg", "plans.jpg", "stray.jpg"];
  for (const [i, name] of files.entries()) {
    writeFileSync(join(dir, "images", name), await makePicture(page, { width: 800 + i * 10, height: 600, name }));
    const at = new Date(2026, 10, 1 + i);
    utimesSync(join(dir, "images", name), at, at);
  }
  const status = () => app.git(dir, "status", "--porcelain");
  return { dir, status };
}

const grid = (page: Page, name = "Pictures") => page.getByRole("list", { name, exact: true });
const tiles = (page: Page, name?: string) => grid(page, name).getByRole("button");

test("every picture, newest first, by its description; filtered, searched and kept in the address; the unused apart; thumbnails cached, nothing written to the book", async ({ page, app }) => {
  const book = await withPictures(page, app);
  const before = book.status();
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Pictures" }).click();
  await expect(page.getByRole("heading", { level: 1, name: /^Pictures/ })).toBeVisible();
  await expect(tiles(page)).toHaveCount(3);
  await expect(tiles(page).nth(0)).toHaveAccessibleName("Ben's plans");
  await expect(tiles(page).nth(1)).toHaveAccessibleName("The surveyors' flags");
  await expect(tiles(page).nth(2)).toHaveAccessibleName("Ada Varn");
  await expect(grid(page).getByRole("listitem").nth(0)).toContainText("In What if Ben never sold the plans?");
  await expect(tiles(page, "Not used anywhere")).toHaveCount(1);
  await expect(tiles(page, "Not used anywhere").first()).toHaveAccessibleName("stray.jpg");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  // Each thumbnail made once, kept in the device's cache, the same on the next visit.
  const cache = join(app.home, "config/cache/thumbnails");
  const thumbnails = () => (existsSync(cache) ? readdirSync(cache, { recursive: true }).filter((f) => String(f).endsWith(".jpg")).length : 0);
  await expect.poll(thumbnails).toBe(4);
  await page.reload();
  await expect(tiles(page)).toHaveCount(3);
  await expect.poll(() => tiles(page).first().locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBeGreaterThan(0);
  expect(await tiles(page).first().locator("img").getAttribute("src")).toContain("/thumbnails/plans.jpg?w=");
  expect(thumbnails()).toBe(4);
  expect(book.status()).toBe(before);

  // Where they're used: the scene's and the entry's, together; in the address.
  await page.getByRole("group", { name: "Where they're used" }).getByRole("button", { name: "Scenes" }).click();
  await expect(tiles(page)).toHaveCount(1);
  await expect(tiles(page).first()).toHaveAccessibleName("The surveyors' flags");
  await expect(page.getByRole("list", { name: "Not used anywhere" })).toHaveCount(0);
  await page.getByRole("group", { name: "Where they're used" }).getByRole("button", { name: "Entries" }).click();
  await expect(tiles(page)).toHaveCount(2);
  await expect(page).toHaveURL(/[?&]in=piece%2Centry|[?&]in=piece,entry/);
  await page.reload();
  await expect(tiles(page)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "Scenes", pressed: true })).toBeVisible();

  // A tag, of the notes that show them; then words of a description.
  await page.goto(pageOf(app, "pictures", { tag: "ben" }));
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.getByLabel("Tag")).toHaveValue("ben");
  await page.goto(pageOf(app, "pictures"));
  await page.getByLabel("Search the pictures' descriptions").fill("flags");
  await expect(tiles(page)).toHaveCount(1);
  await expect(page.getByRole("status").filter({ hasText: "1 picture matches" })).toBeVisible();
  await expect(page).toHaveURL(/q=flags/);

  // By the keyboard: a tile opens large; Escape is back on it.
  await tiles(page).first().focus();
  await page.keyboard.press("Enter");
  const viewer = page.getByRole("dialog", { name: "The surveyors' flags" });
  await expect(viewer).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(tiles(page).first()).toBeFocused();
});

test("a tile has the picture menu; Go to where it's used opens the note", async ({ page, app }) => {
  await withPictures(page, app);
  await page.goto(pageOf(app, "pictures"));
  await tiles(page).first().click({ button: "right" });
  const items = page.getByRole("menu").getByRole("menuitem");
  await expect(items).toHaveText(["Open", "Go to where it's used", "Copy picture", "Copy to…", "Save a copy…", "Delete from the book…"]);
  await items.filter({ hasText: "Go to where it's used" }).click();
  await expect(page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" })).toBeVisible();
});

test("a picture opened large steps through the gallery as filtered, by arrows and buttons; its menu; Go to where it's used opens the scene at the picture (#375)", async ({ page, app }) => {
  await withPictures(page, app);
  await page.goto(pageOf(app, "pictures"));
  await tiles(page).first().click();
  const viewer = page.getByRole("dialog", { name: "Ben's plans" });
  await expect(viewer.getByRole("img", { name: "Ben's plans" })).toBeVisible();
  await expect(viewer.getByText("1 of 3")).toBeVisible();
  await expect(viewer.getByRole("button", { name: "Previous picture" })).toBeDisabled();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.press("ArrowRight");
  const flags = page.getByRole("dialog", { name: "The surveyors' flags" });
  await expect(flags.getByText("2 of 3")).toBeVisible();
  await flags.getByRole("button", { name: "Next picture" }).click();
  const ada = page.getByRole("dialog", { name: "Ada Varn" });
  await expect(ada.getByRole("button", { name: "Next picture" })).toBeDisabled();
  await page.keyboard.press("ArrowLeft");
  await expect(flags).toBeVisible();

  // Its menu: what the viewer can do with it.
  await flags.getByRole("button", { name: "More…" }).click();
  const items = page.getByRole("menu").getByRole("menuitem");
  await expect(items).toHaveText(["Go to where it's used", "Copy picture", "Copy to…", "Save a copy…", "Delete from the book…"]);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("menu")).toHaveCount(0);
  await expect(flags).toBeVisible();

  // Go to where it's used: the scene, the picture selected in its text.
  await flags.getByRole("button", { name: "Go to where it's used" }).click();
  await expect(flags).toBeHidden();
  const text = page.getByRole("textbox", { name: /text$/ });
  await expect(text.locator(".ghw-picture.ProseMirror-selectednode img")).toHaveAttribute("alt", "The surveyors' flags");
  await expect(text.locator(".ghw-picture.ProseMirror-selectednode")).toBeInViewport();

  // Filtered to the scenes' and the notes', it steps through those two only.
  await page.goto(pageOf(app, "pictures", { in: "note,piece" }));
  await tiles(page).nth(1).click();
  await expect(page.getByRole("dialog", { name: "The surveyors' flags" }).getByText("2 of 2")).toBeVisible();
});

test.describe("on a phone, 412 × 915", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("Pictures is in More; the grid fits the phone, its filters a finger's size", async ({ page, app }) => {
    await withPictures(page, app);
    await page.locator("button[aria-haspopup=dialog]", { hasText: "More" }).click();
    await page.getByRole("dialog").getByRole("link", { name: "Pictures" }).click();
    await expect(page.getByRole("heading", { level: 1, name: /^Pictures/ })).toBeVisible();
    await expect(tiles(page)).toHaveCount(3);
    const box = (await tiles(page).first().boundingBox())!;
    expect(box.width).toBeGreaterThanOrEqual(100);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
    expect((await page.getByRole("button", { name: "Notes", exact: true }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await axe(page);
  });

  test("a picture opened from the grid is swiped through, left for the next, right for the one before", async ({ page, app }) => {
    await withPictures(page, app);
    await page.goto(pageOf(app, "pictures"));
    await tiles(page).first().click();
    const cdp = await page.context().newCDPSession(page);
    const swipe = async (from: number, to: number) => {
      const y = 450;
      await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: from, y }] });
      for (let i = 1; i <= 6; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: from + ((to - from) * i) / 6, y }] });
      await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    };
    await expect(page.getByRole("dialog", { name: "Ben's plans" })).toBeVisible();
    await swipe(330, 90);
    await expect(page.getByRole("dialog", { name: "The surveyors' flags" }).getByText("2 of 3")).toBeVisible();
    await swipe(90, 330);
    await expect(page.getByRole("dialog", { name: "Ben's plans" }).getByText("1 of 3")).toBeVisible();
    await axe(page);
    await page.getByRole("button", { name: "Close" }).click();
    await expect(tiles(page).first()).toBeVisible();
  });
});
