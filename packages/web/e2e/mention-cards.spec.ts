import { devices, type Page } from "@playwright/test";
import { axe, expect, launch, selectionSettled, test, type App } from "./fixtures.ts";

async function open(page: Page, app: App) {
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
}

const ada = (page: Page) => page.locator('.ghw-mention[data-mention="char_7f3k2q"]').first();
const card = (page: Page) => page.getByRole("dialog", { name: "Ada Varn" });

/** The caret right after Ada's first mention in the text. */
async function caretAfterAda(page: Page) {
  const box = (await ada(page).boundingBox())!;
  await page.mouse.click(box.x + box.width - 1, box.y + box.height / 2);
  await selectionSettled(page);
}

test("hovering a mention shows its entry, with relationships as they stand at that scene", async ({ page, app }) => {
  await open(page, app);
  await ada(page).hover();
  await expect(card(page)).toBeVisible();
  await expect(card(page)).toContainText("Bridge engineer who comes home");
  await expect(card(page)).toContainText("age31");
  const at = card(page).getByRole("region", { name: "Relationships at “The Station”" });
  await expect(at).toContainText("Allied with Ben Varn");
  await expect(at).not.toContainText("Rivals");
  await axe(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page);
  // It stays while pointed at, and goes when the pointer leaves it.
  await card(page).hover();
  await page.waitForTimeout(400);
  await expect(card(page)).toBeVisible();
  await page.mouse.move(5, 5);
  await expect(card(page)).toHaveCount(0);

  // After the betrayal, they're rivals.
  await page.getByRole("tree", { name: "Manuscript" }).getByRole("treeitem", { name: /^The Betrayal,/ }).click();
  await ada(page).hover();
  const later = card(page).getByRole("region", { name: "Relationships at “The Betrayal”" });
  await expect(later).toContainText("Rivals with Ben Varn");
  await expect(later).not.toContainText("Allied");
});

test("Alt+Enter beside a mention opens its card; Escape and the entry panel return to the text", async ({ page, app }) => {
  await open(page, app);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await caretAfterAda(page);
  await page.keyboard.press("Alt+Enter");
  await expect(card(page)).toBeFocused();
  await page.keyboard.press("Escape");
  await expect(card(page)).toHaveCount(0);
  await expect(text).toBeFocused();
  // The caret is where it was: beside the mention.
  await page.keyboard.press("Alt+Enter");
  await expect(card(page)).toBeFocused();

  await card(page).getByRole("button", { name: "Open entry" }).click();
  // On the right sidebar's Entry tab; Escape goes back to the text and leaves it there.
  const panel = page.getByRole("region", { name: "Ada Varn" });
  await expect(panel).toBeFocused();
  await expect(page.getByRole("tab", { name: "Entry", exact: true })).toHaveAttribute("aria-selected", "true");
  await expect(panel.getByRole("heading", { level: 2, name: "Ada Varn" })).toBeVisible();
  await expect(panel.getByRole("button", { name: "Edit summary" })).toBeVisible();
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(text).toBeFocused();
  await expect(panel).toBeVisible();
  await page.keyboard.press("Alt+Enter");
  await expect(card(page)).toBeVisible();
});

test.describe("on a phone, 390 × 844", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("on a phone, a mention's card opened near the foot of the screen is wholly on it, and scrolls when it's taller than the room (#279)", async ({ page, app }) => {
    await app.restart(app.novelRepo("varn"));
    await launch(page, app);
    const text = page.getByRole("textbox", { name: "Chapter text" });
    await expect(text).toContainText(/\w/);
    const ada = page.locator('.ghw-mention[data-mention="char_7f3k2q"]').first();
    const card = page.getByRole("dialog", { name: "Ada Varn" });
    /** The mention scrolled to `y` from the top of the screen, then tapped. */
    const tapAdaAt = async (y: number) => {
      await ada.evaluate((el, y) => scrollBy(0, el.getBoundingClientRect().top - y), y);
      await ada.tap();
      await expect(card).toBeVisible();
      await expect(card).toContainText("Bridge engineer who comes home");
    };
    const within = async () => {
      const box = (await card.boundingBox())!;
      const { width, height } = page.viewportSize()!;
      expect(box.y).toBeGreaterThanOrEqual(0);
      expect(box.y + box.height).toBeLessThanOrEqual(height);
      expect(box.x).toBeGreaterThanOrEqual(0);
      expect(box.x + box.width).toBeLessThanOrEqual(width);
    };

    // Just above the book's bar: wholly on the screen, beside the mention, not over it.
    await tapAdaAt(844 - 76 - 40);
    await within();
    const [c, a] = [(await card.boundingBox())!, (await ada.boundingBox())!];
    expect(c.y + c.height <= a.y + 1 || c.y >= a.y + a.height - 1).toBe(true);
    for (const colorScheme of ["light", "dark"] as const) {
      await page.emulateMedia({ colorScheme });
      await axe(page);
    }
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);

    // The keyboard up, the screen short: no room for all of it either way, so it scrolls.
    await page.setViewportSize({ width: 390, height: 340 });
    await tapAdaAt(150);
    await within();
    expect(await card.evaluate((el) => el.scrollHeight > el.clientHeight && getComputedStyle(el).overflowY === "auto")).toBe(true);
    await card.evaluate((el) => (el.scrollTop = el.scrollHeight));
    await expect(card.getByRole("button", { name: "Open entry" })).toBeInViewport();
    await page.keyboard.press("Escape");
    await expect(card).toHaveCount(0);
  });
});
