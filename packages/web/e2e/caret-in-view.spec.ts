import { devices, type Locator, type Page } from "@playwright/test";
import { caretAtEnd, expect, launch, test } from "./fixtures.ts";

/** How far the caret's foot is below the top of `bar`: above it, negative. */
async function caretUnder(page: Page, bar: Locator): Promise<number> {
  const top = (await bar.boundingBox())!.y;
  const foot = await page.evaluate(() => {
    const r = getSelection()!.getRangeAt(0).getBoundingClientRect();
    return r.bottom;
  });
  return foot - top;
}

/** New lines typed until the text runs well past the screen, then words on the last. */
async function typeDown(page: Page) {
  for (let i = 0; i < 40; i++) await page.keyboard.press("Enter");
  await page.keyboard.type("The last line, still in sight.");
}

test("typing on past the screen's foot, not in typewriter mode: the caret stays above the bar under the text", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await expect(text).toBeFocused();
  await caretAtEnd(page, text);
  await typeDown(page);
  const status = page.getByRole("group", { name: "This session" }).locator("..");
  await expect(status).toBeVisible();
  await expect.poll(() => caretUnder(page, status)).toBeLessThan(0);
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("typing on past the screen's foot: the caret stays above the writing bar", async ({ page, app }) => {
    await app.restart(app.novelRepo("varn"));
    await launch(page, app);
    const text = page.getByRole("textbox", { name: "Chapter text" });
    await expect(text).toContainText(/\w/);
    await text.tap();
    await caretAtEnd(page, text);
    await typeDown(page);
    const bar = page.getByRole("toolbar", { name: "Writing" }).locator("..");
    await expect(bar).toBeVisible();
    await expect.poll(() => caretUnder(page, bar)).toBeLessThan(0);
  });
});
