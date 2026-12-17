import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { AxeBuilder } from "@axe-core/playwright";
import { devices, type Page } from "@playwright/test";
import { asDesktop, calls, expect, palette, test, type App } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/**
 * The picture menu (#371, #372): wherever a picture is shown, a right-click, a long press or the Menu key
 * opens the same menu, each place with the items that make sense there. Checked in the note's
 * Markdown, on the clipboard and in what's downloaded.
 */

const IDEA = "notes/what-if-ben-never-sold.md";
const BRIDGE_NOTE = "notes/the-varn-bridge.md";
const SAVED = { intervals: [250] };

const menu = (page: Page) => page.getByRole("menu");
/** The book's page at `path` ("notes"). */
const pageOf = (app: App, path: string) => {
  const book = new URL(app.launchUrl).pathname;
  return app.launchUrl.replace(book, `${book}/${path}`);
};
const items = (page: Page) => menu(page).getByRole("menuitem");

/** No axe violations in what's open (the menu or the sheet), light and dark: the page behind is hidden while it's modal. */
async function axeOn(page: Page, selector: string) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"));
    expect((await new AxeBuilder({ page }).include(selector).analyze()).violations).toEqual([]);
  }
}

/** The sample novel, a picture of Ben's plans in the note about him, its file in images/. */
async function withPicture(page: Page, app: App, { desktop = false }: { desktop?: boolean } = {}) {
  const dir = app.novelRepo("varn");
  const file = join(dir, IDEA);
  writeFileSync(file, `${readFileSync(file, "utf8").trimEnd()}\n\n![Ben's plans](/images/plans.jpg)\n\nWhere are they now?\n`);
  await app.restart(dir);
  if (desktop) await asDesktop(page);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  mkdirSync(join(dir, "images"), { recursive: true });
  writeFileSync(join(dir, "images/plans.jpg"), await makePicture(page, { width: 1200, height: 800, name: "plans.jpg" }));
  return { dir, read: (path = IDEA) => readFileSync(join(dir, path), "utf8") };
}

async function openIdea(page: Page, app?: App) {
  // On a phone, by its address; elsewhere from the palette.
  if (app) await page.goto(pageOf(app, "note/note_w1fben"));
  else await palette(page, "note: what if ben");
  const prose = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  const picture = prose.getByRole("img", { name: "Ben's plans" });
  await expect(picture).toBeVisible();
  await expect.poll(() => picture.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1200);
  return { prose, picture };
}

test("in text: right-click, Shift+F10, the Menu key and More… open the menu; Open, Describe…, Replace… and Remove, the line alone changed", async ({ page, app }) => {
  const book = await withPicture(page, app);
  const before = book.read();
  const { prose, picture } = await openIdea(page);

  // A right-click: the picture selected, the menu at the click, in its groups.
  await picture.click({ button: "right" });
  await expect(menu(page)).toHaveAccessibleName("Picture: Ben's plans");
  await expect(items(page)).toHaveText(["Open", "Copy picture", "Copy to…", "Save a copy…", "Describe…", "Replace…", "Remove", "Delete from the book…"]);
  await expect(menu(page).getByRole("separator")).toHaveCount(3);
  await axeOn(page, '[role="menu"]');

  // Open: the picture large, named by its description; Escape back to the text, the picture still selected.
  await items(page).filter({ hasText: "Open" }).click();
  const viewer = page.getByRole("dialog", { name: "Ben's plans" });
  await expect(viewer.getByRole("img", { name: "Ben's plans" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(viewer).toBeHidden();
  await expect(prose).toBeFocused();
  await expect(prose.locator(".ghw-picture.ProseMirror-selectednode")).toHaveCount(1);

  // Shift+F10 and the Menu key on the selected picture, Escape closing it with the focus kept.
  for (const key of ["Shift+F10", "ContextMenu"]) {
    await page.keyboard.press(key);
    await expect(items(page).first()).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(menu(page)).toHaveCount(0);
    await expect(prose).toBeFocused();
  }

  // More… on its toolbar; Describe… by the keyboard.
  await page.getByRole("toolbar", { name: "Picture" }).getByRole("button", { name: "More…" }).click();
  for (const label of ["Open", "Copy picture", "Copy to…", "Save a copy…", "Describe…"]) {
    await page.keyboard.press("ArrowDown");
    await expect(items(page).filter({ hasText: label })).toBeFocused();
  }
  await page.keyboard.press("Enter");
  const change = page.getByRole("dialog", { name: "Change the picture" });
  await expect(change.getByLabel("Description")).toBeFocused();
  await change.getByLabel("Description").fill("Ben's plans of the bridge");
  await change.getByRole("button", { name: "Save" }).click();
  await expect.poll(() => book.read(), SAVED).toBe(before.replace("![Ben's plans]", "![Ben's plans of the bridge]"));

  // Replace…: another picture chosen in its place.
  await prose.getByRole("img", { name: "Ben's plans of the bridge" }).click({ button: "right" });
  await items(page).filter({ hasText: "Replace…" }).click();
  await expect(change.getByRole("button", { name: "Choose another…" })).toBeFocused();
  await page.keyboard.press("Escape");

  // Remove: its line alone goes, the rest byte for byte.
  await prose.getByRole("img", { name: "Ben's plans of the bridge" }).click({ button: "right" });
  await items(page).filter({ hasText: "Remove" }).click();
  await expect(prose.getByRole("img")).toHaveCount(0);
  await expect(prose).toBeFocused();
  await expect.poll(() => book.read(), SAVED).toBe(before.replace("![Ben's plans](/images/plans.jpg)\n\n", ""));
});

test("Copy picture puts it on the clipboard as an image, which pastes into another note; Save a copy… downloads it", async ({ page, app, browserName }) => {
  if (browserName === "chromium") await page.context().grantPermissions(["clipboard-read", "clipboard-write"]);
  // WebKit lets a page write the clipboard on a click, but read it only on the writer's own paste: what's
  // written is kept as it's written, for the test to read.
  else
    await page.addInitScript(() => {
      const write = navigator.clipboard.write.bind(navigator.clipboard);
      navigator.clipboard.write = async (items) => {
        (window as unknown as { __written: ClipboardItems }).__written = items;
        return write(items);
      };
    });
  const book = await withPicture(page, app);
  const { picture } = await openIdea(page);

  await picture.click({ button: "right" });
  await items(page).filter({ hasText: "Copy picture" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Picture copied." })).toBeVisible();
  const copied = await page.evaluate(async () => {
    const [item] = (window as unknown as { __written?: ClipboardItems }).__written ?? (await navigator.clipboard.read());
    const blob = await item!.getType("image/png");
    const bitmap = await createImageBitmap(blob);
    (window as unknown as { __picture: File }).__picture = new File([blob], "pasted.png", { type: "image/png" });
    return { types: item!.types, width: bitmap.width, height: bitmap.height };
  });
  expect(copied).toEqual({ types: ["image/png"], width: 1200, height: 800 });

  // Pasted into another note, it's added as Add a picture adds one.
  await page.keyboard.press("Escape");
  await palette(page, "note: the varn bridge");
  const other = page.getByRole("textbox", { name: "Note: The Varn Bridge" });
  await expect(other).toBeVisible();
  await other.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.evaluate(() => {
    const data = new DataTransfer();
    data.items.add((window as unknown as { __picture: File }).__picture);
    document.activeElement!.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  });
  const insert = page.getByRole("dialog", { name: "Insert a picture" });
  await insert.getByLabel("Description").fill("Ben's plans, again");
  await insert.getByRole("button", { name: "Insert" }).click();
  await expect(other.getByRole("img", { name: "Ben's plans, again" })).toBeVisible();
  await expect.poll(() => book.read(BRIDGE_NOTE), SAVED).toContain("![Ben's plans, again](/images/bens-plans-again.jpg)");

  // Save a copy…: in a browser, a download of the picture's file.
  await other.getByRole("img", { name: "Ben's plans, again" }).click({ button: "right" });
  const download = page.waitForEvent("download");
  await items(page).filter({ hasText: "Save a copy…" }).click();
  expect((await download).suggestedFilename()).toBe("bens-plans-again.jpg");
});

test("a note's card has the menu for its first picture: a right-click on it or the Menu key on the card; Go to where it's used opens the note", async ({ page, app }) => {
  await withPicture(page, app);
  await page.goto(pageOf(app, "notes"));
  const card = page.getByRole("list", { name: "Notes" }).getByRole("listitem").filter({ hasText: "What if Ben never sold the plans?" });
  await expect.poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1200);

  await card.locator("img").click({ button: "right" });
  await expect(menu(page)).toHaveAccessibleName("Picture: Ben's plans");
  await expect(items(page)).toHaveText(["Open", "Go to where it's used", "Copy picture", "Copy to…", "Save a copy…", "Delete from the book…"]);
  await axeOn(page, '[role="menu"]');
  await page.keyboard.press("Escape");
  await expect(menu(page)).toHaveCount(0);

  // From the keyboard, on the card.
  await card.getByRole("link").focus();
  await page.keyboard.press("ContextMenu");
  await expect(items(page).first()).toBeFocused();
  await items(page).filter({ hasText: "Go to where it's used" }).click();
  await expect(page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" })).toBeVisible();

  // A card with no picture has none.
  await page.keyboard.press("Escape");
  const words = page.getByRole("list", { name: "Notes" }).getByRole("listitem").filter({ hasText: "Tomas Hale" });
  await words.getByRole("link").focus();
  await page.keyboard.press("Shift+F10");
  await expect(menu(page)).toHaveCount(0);
});

test("in the desktop app, a right-click on a picture adds its items to the app's own menu; Copy picture goes to the shell as a PNG", async ({ page, app }) => {
  await withPicture(page, app, { desktop: true });
  const { picture } = await openIdea(page);
  await picture.click({ button: "right" });
  await expect(items(page)).toHaveText(["Open", "Copy picture", "Copy to…", "Save a copy…", "Describe…", "Replace…", "Remove", "Delete from the book…", /^Cut/, /^Copy/, /^Paste/, /^Select all/, /^Back/, /^Forward/]);
  await items(page).filter({ hasText: "Copy picture" }).click();
  await expect(menu(page)).toHaveCount(0);
  await expect.poll(async () => (await calls(page, "clipboard_picture")).length).toBe(1);
  const [copied] = (await calls(page, "clipboard_picture")) as { png: string }[];
  expect(Buffer.from(copied!.png, "base64").subarray(1, 4).toString()).toBe("PNG");

  await picture.click({ button: "right" });
  await items(page).filter({ hasText: "Save a copy…" }).click();
  await expect.poll(async () => ((await calls(page, "save_picture")) as { name: string }[]).map((c) => c.name)).toEqual(["plans.jpg"]);
});

test.describe("on a phone, 412 × 915", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  /** A finger held on `target` for most of a second. */
  async function longPress(page: Page, target: { x: number; y: number; width: number; height: number }) {
    const cdp = await page.context().newCDPSession(page);
    const at = { x: target.x + target.width / 2, y: target.y + target.height / 2 };
    await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [at] });
    await page.waitForTimeout(700);
    await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  }

  test("a long press on a picture in a note opens the menu as a sheet; on a note's card too", async ({ page, app }) => {
    await withPicture(page, app);
    const { prose, picture } = await openIdea(page, app);
    await picture.scrollIntoViewIfNeeded();
    await longPress(page, (await picture.boundingBox())!);
    const sheet = page.getByRole("dialog", { name: "Ben's plans" });
    await expect(sheet.getByRole("listitem")).toHaveText(["Open", "Copy picture", "Copy to…", "Save a copy…", "Describe…", "Replace…", "Remove", "Delete from the book…"]);
    await axeOn(page, '[role="dialog"]');
    await sheet.getByRole("button", { name: "Describe…" }).click();
    await expect(sheet).toBeHidden();
    const change = page.getByRole("dialog", { name: "Change the picture" });
    await expect(change.getByLabel("Description")).toHaveValue("Ben's plans");
    // Its own Cancel: an Escape before the focus is in it would close the note.
    await change.getByRole("button", { name: "Cancel" }).click();
    await expect(prose.getByRole("img", { name: "Ben's plans" })).toBeVisible();

    await page.goto(pageOf(app, "notes"));
    const card = page.getByRole("list", { name: "Notes" }).getByRole("listitem").filter({ hasText: "What if Ben never sold the plans?" });
    await expect.poll(() => card.locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(1200);
    // Where it settles: the grid moves as the other cards' pictures come in, and a press elsewhere opens another note.
    await card.scrollIntoViewIfNeeded();
    let box = await card.locator("img").boundingBox();
    await expect
      .poll(async () => {
        const was = box;
        box = await card.locator("img").boundingBox();
        return JSON.stringify(box) === JSON.stringify(was);
      })
      .toBe(true);
    await longPress(page, box!);
    await expect(sheet.getByRole("listitem")).toHaveText(["Open", "Go to where it's used", "Copy picture", "Copy to…", "Save a copy…", "Delete from the book…"]);
    // The press didn't also open the note.
    await expect(page).toHaveURL(/\/notes$/);
    await sheet.getByRole("button", { name: "Close" }).click();
    await expect(sheet).toBeHidden();
  });
});
