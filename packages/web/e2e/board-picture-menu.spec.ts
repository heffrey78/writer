import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { devices, type Page } from "@playwright/test";
import { expect, test, type App } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/**
 * A mood board's picture cards have the picture menu (#373), as everywhere a picture is shown: a
 * right-click, a long press, or the Menu key on the card. Remove takes the card off the board; a
 * picture copied from it pastes into a note.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
const NOTE = "notes/at-the-table.md";
const BOARD = "boards/moods.yaml";
const SAVED = { intervals: [100, 250] };

const pageOf = (app: App, path: string) => {
  const book = new URL(app.launchUrl).pathname;
  return app.launchUrl.replace(book, `${book}/${path}`);
};
const menu = (page: Page) => page.getByRole("menu");
const items = (page: Page) => menu(page).getByRole("menuitem");
const card = (page: Page, label: string) => page.locator(`.react-flow__node[aria-label="${label}"]`);

const PICTURE = `  - { picture: images/the-bell.jpg, description: "A great green bell", at: [ 40, 40 ], size: [ 300, 200 ] }\n`;
const NOTE_PICTURE = `  - { note: note_tab1e0, picture: images/the-bell.jpg, at: [ 400, 40 ], size: [ 300, 200 ] }\n`;

/** The sample campaign with a board of the bell, alone and as the note's picture. */
async function openBoard(page: Page, app: App) {
  const dir = app.bookRepo(sample, "campaign");
  mkdirSync(join(dir, "boards"));
  writeFileSync(join(dir, BOARD), `# A mood board. Kept by Writer.\nid: board_m00ds0\ntitle: Moods\ncards:\n${PICTURE}${NOTE_PICTURE}`);
  const note = join(dir, NOTE);
  writeFileSync(note, `${readFileSync(note, "utf8").trimEnd()}\n\n![A great green bell](/images/the-bell.jpg)\n`);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  mkdirSync(join(dir, "images"), { recursive: true });
  writeFileSync(join(dir, "images/the-bell.jpg"), await makePicture(page, { width: 600, height: 400, name: "the-bell.jpg" }));
  await page.goto(pageOf(app, "boards/board_m00ds0"));
  await expect(page.getByRole("heading", { level: 1, name: "Moods" })).toBeVisible();
  const bell = card(page, "Picture: A great green bell");
  await expect.poll(() => bell.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(600);
  return { dir, read: (path = BOARD) => readFileSync(join(dir, path), "utf8"), bell };
}

async function axeOn(page: Page, selector: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"));
    expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  }
}

test("a board's picture card: a right-click opens the menu; Copy picture pastes into a note; the Menu key on the card, then Remove, takes it off the board", async ({ page, app, browserName }) => {
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  // WebKit reads the clipboard only on the writer's own paste: what's written is kept for the test.
  else
    await page.addInitScript(() => {
      const write = navigator.clipboard.write.bind(navigator.clipboard);
      navigator.clipboard.write = async (written) => {
        (window as unknown as { __written: ClipboardItems }).__written = written;
        return write(written);
      };
    });
  const board = await openBoard(page, app);

  await board.bell.click({ button: "right" });
  await expect(menu(page)).toHaveAccessibleName("Picture: A great green bell");
  await expect(items(page)).toHaveText(["Open", "Copy picture", "Copy to…", "Save a copy…", "Remove", "Delete from the book…"]);
  await axeOn(page, '[role="menu"]');
  await items(page).filter({ hasText: "Copy picture" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Picture copied." })).toBeVisible();
  await page.evaluate(async () => {
    const [item] = (window as unknown as { __written?: ClipboardItems }).__written ?? (await navigator.clipboard.read());
    (window as unknown as { __picture: File }).__picture = new File([await item!.getType("image/png")], "pasted.png", { type: "image/png" });
  });

  // The note's picture card: Go to where it's used is its note.
  await card(page, "Picture from the note Jo wants Aya's debt to come back: A great green bell").click({ button: "right" });
  await expect(items(page)).toHaveText(["Open", "Go to where it's used", "Copy picture", "Copy to…", "Save a copy…", "Remove", "Delete from the book…"]);
  await items(page).filter({ hasText: "Go to where it's used" }).click();
  const prose = page.getByRole("textbox", { name: "Note: Jo wants Aya's debt to come back" });
  await expect(prose).toBeVisible();

  // Pasted into the note, it's added as Add a picture adds one.
  await prose.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add((window as unknown as { __picture: File }).__picture);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const insert = page.getByRole("dialog", { name: "Insert a picture" });
  await insert.getByLabel("Description").fill("The bell from the board");
  await insert.getByRole("button", { name: "Insert" }).click();
  await expect(prose.getByRole("img", { name: "The bell from the board" })).toBeVisible();
  await expect.poll(() => board.read(NOTE), SAVED).toContain("![The bell from the board](/images/the-bell-from-the-board.jpg)");

  // Back on the board: the card by the keyboard, and Remove.
  await page.goBack();
  await expect(board.bell).toBeVisible();
  await board.bell.focus();
  await page.keyboard.press("Shift+F10");
  await expect(items(page).first()).toBeFocused();
  await items(page).filter({ hasText: "Remove" }).click();
  await expect(board.bell).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "Picture: A great green bell is off the board." })).toBeVisible();
  await expect.poll(() => board.read(), SAVED).not.toContain(PICTURE);
  expect(board.read()).toContain(NOTE_PICTURE);
});

test.describe("on a phone, 412 × 915", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("a long press on a board's picture card opens the menu as a sheet; Remove takes it off", async ({ page, app }) => {
    const board = await openBoard(page, app);
    const box = (await board.bell.boundingBox())!;
    const cdp = await page.context().newCDPSession(page);
    const at = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await page.waitForTimeout(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
    const sheet = page.getByRole("dialog", { name: "A great green bell" });
    await expect(sheet.getByRole("listitem")).toHaveText(["Open", "Copy picture", "Copy to…", "Save a copy…", "Remove", "Delete from the book…"]);
    await axeOn(page, '[role="dialog"]');
    await sheet.getByRole("button", { name: "Remove" }).click();
    await expect(board.bell).toHaveCount(0);
    await expect.poll(() => board.read(), SAVED).not.toContain(PICTURE);
  });
});
