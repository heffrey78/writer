import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Locator, type Page } from "@playwright/test";
import { axe, caretAtEnd, expect, palette, selectionSettled, test } from "./fixtures.ts";

/**
 * The formatting bar (#274): hidden until asked for, from the palette, the Aa beside the words, or
 * the Aa on the bar above a phone's keyboard; remembered on the device. Its buttons format the
 * selection or the caret, say what's under the caret, work from the keyboard, and change only what
 * they format in the file.
 */

const BRIDGE = "manuscript/01-return/01-arrival/02-the-bridge.md";
const IDEA = "notes/what-if-ben-never-sold.md";

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The file's text, read again until it's as expected: autosave writes it a moment later. */
const file = (dir: string, path: string) => () => readFileSync(join(dir, path), "utf8");

/** A new paragraph at the end of `text`, saying `words`. */
async function newLine(page: Page, text: Locator, words: string) {
  await caretAtEnd(page, text);
  // The editor's own selection the end too (a selection before it, Enter would replace).
  await selectionSettled(page);
  await page.keyboard.press("Enter");
  await page.keyboard.type(words);
}

test("hidden at first; the palette shows it, its buttons format the selection, and the device remembers it", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await expect(text).toBeVisible();
  const bar = page.getByRole("toolbar", { name: "Formatting" });
  await expect(bar).toHaveCount(0);

  await palette(page, "Formatting bar");
  await expect(bar).toBeVisible();
  const names = await bar.getByRole("button").evaluateAll((buttons) => buttons.map((b) => b.getAttribute("aria-label")));
  expect(names).toEqual(["Heading", "Bold", "Italic", "Bulleted list", "Numbered list", "Checklist", "Quote", "Hide the formatting bar"]);
  await expect(page.getByRole("button", { name: "Formatting bar", exact: true })).toHaveAttribute("aria-pressed", "true");

  // Bold on the selected words, by a click that leaves the caret in the text.
  const before = file(dir, BRIDGE)();
  await newLine(page, text, "Toll paid");
  await page.keyboard.press("Shift+Home");
  await bar.getByRole("button", { name: "Bold" }).click();
  await expect(text).toBeFocused();
  await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(file(dir, BRIDGE), { timeout: 10_000 }).toBe(`${before}\n**Toll paid**\n`);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/formatting-bar.png` });
  await audit(page);

  // By the keyboard alone: Shift+Tab from the text to the bar, the arrows along it, Enter.
  // A new paragraph after bold words goes on in bold, as the bar says; Bold again, and it doesn't.
  await newLine(page, text, "");
  await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "true");
  await bar.getByRole("button", { name: "Bold" }).click();
  await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "false");
  await page.keyboard.type("Flags folded");
  await expect(bar.getByRole("button", { name: "Bold" })).toHaveAttribute("aria-pressed", "false");
  await expect(async () => {
    await text.focus();
    for (let i = 0; i < 6 && !(await bar.evaluate((el) => el.contains(document.activeElement))); i++) await page.keyboard.press("Shift+Tab");
    await expect(bar.getByRole("button", { name: "Heading" })).toBeFocused();
  }).toPass({ timeout: 10_000 });
  for (let i = 0; i < 5; i++) await page.keyboard.press("ArrowRight");
  await expect(bar.getByRole("button", { name: "Checklist" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(bar.getByRole("status")).toHaveText("Checklist");
  await expect(bar.getByRole("button", { name: "Checklist" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(file(dir, BRIDGE), { timeout: 10_000 }).toBe(`${before}\n**Toll paid**\n\n- [ ] Flags folded\n`);
  await expect(text.getByRole("checkbox", { name: "Flags folded" })).not.toBeChecked();

  // Hidden by its own button, and still hidden after a reload; shown again by Aa beside the words.
  await bar.getByRole("button", { name: "Hide the formatting bar" }).click();
  await expect(bar).toHaveCount(0);
  await page.reload();
  await expect(text).toBeVisible();
  await expect(bar).toHaveCount(0);
  const toggle = page.getByRole("button", { name: "Formatting bar", exact: true });
  await expect(toggle).toHaveAttribute("aria-pressed", "false");
  await toggle.click();
  await expect(bar).toBeVisible();
  await page.reload();
  await expect(text).toBeVisible();
  await expect(bar).toBeVisible();
});

test("on a note: Heading steps through the levels, and the rest of the note is as it was", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
  const text = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await expect(text).toBeVisible();
  await page.getByRole("button", { name: "Formatting bar", exact: true }).click();
  const bar = page.getByRole("toolbar", { name: "Formatting" });
  const before = file(dir, IDEA)();
  await newLine(page, text, "Questions");
  const heading = bar.getByRole("button", { name: "Heading" });
  await heading.click();
  await heading.click();
  await expect(heading).toHaveAttribute("aria-pressed", "true");
  await expect(heading).toHaveAttribute("aria-description", "Heading 2; press for heading 3");
  await expect(bar.getByRole("status")).toHaveText("Heading 2");
  await expect.poll(file(dir, IDEA), { timeout: 10_000 }).toBe(`${before}\n## Questions\n`);
  await audit(page);
});

test.describe("on a 390 px phone", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("Aa on the bar above the keyboard shows it over that bar; it fits, its buttons are a finger's, and it formats", async ({ page, app }) => {
    const dir = app.novelRepo("varn");
    await app.restart(dir);
    await page.goto(app.launchUrl);
    const id = new URL(page.url()).pathname.split("/")[2]!;
    await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
    const text = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
    await text.tap();
    const writing = page.getByRole("toolbar", { name: "Writing" });
    await expect(writing).toBeVisible();
    const bar = page.getByRole("toolbar", { name: "Formatting" });
    await expect(bar).toHaveCount(0);
    const fits = async () => expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(390);
    // The writing bar, Aa in it, fits the phone without scrolling of its own.
    expect(await writing.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);

    await writing.getByRole("button", { name: "Formatting bar", exact: true }).tap();
    await expect(bar).toBeVisible();
    await expect(text).toBeFocused();
    // Above the writing bar, every button a finger's: 48 px high, 44 or more wide, none off the screen.
    expect((await bar.boundingBox())!.y).toBeLessThan((await writing.boundingBox())!.y);
    for (const toolbar of [bar, writing]) {
      for (const button of await toolbar.getByRole("button").all()) {
        const b = (await button.boundingBox())!;
        expect(b.height).toBeGreaterThanOrEqual(48);
        expect(b.width).toBeGreaterThanOrEqual(44);
        expect(b.x + b.width).toBeLessThanOrEqual(390);
      }
      expect(await toolbar.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    }
    await fits();
    if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/formatting-bar-phone.png` });
    await audit(page);

    const before = file(dir, IDEA)();
    await caretAtEnd(page, text);
    await page.keyboard.press("Enter");
    await page.keyboard.type("Ask Ben");
    await bar.getByRole("button", { name: "Bulleted list" }).tap();
    await expect(text).toBeFocused();
    await expect(bar.getByRole("button", { name: "Bulleted list" })).toHaveAttribute("aria-pressed", "true");
    await expect.poll(file(dir, IDEA), { timeout: 10_000 }).toBe(`${before}\n- Ask Ben\n`);

    // Remembered on the phone: there again, the next time the text's written in.
    await page.reload();
    await text.tap();
    await expect(writing).toBeVisible();
    await expect(bar).toBeVisible();
    await fits();
  });
});
