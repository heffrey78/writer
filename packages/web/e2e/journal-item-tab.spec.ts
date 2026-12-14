import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { axe, expect, launch, selectionSettled, test, type App } from "./fixtures.ts";

/**
 * A person opened beside a journal's text (#356): on the Item tab like any index entry, the sidebar's
 * tabs in view under the top bar, and nothing around the text and the panel scrolled. On the owner's
 * desktop (WebKit), a long profile reached past the panel, the view became taller than the window,
 * and opening Mira scrolled the view by the tabs' height: the tabs went under the top bar, so only
 * "Person" showed, and the status bar's place showed twice.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const MIRA = "per_m1ra00";

async function open(page: Page, app: App, { phone = false } = {}) {
  await page.clock.setFixedTime(new Date("2026-10-23T09:00:00"));
  await app.restart(app.bookRepo(sample, "journal"));
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeVisible();
  // On a phone the text has no focus until a tap (#277).
  if (!phone) await selectionSettled(page);
}

/**
 * What moved of the panel's surroundings, scrolled as far as each would go: the window and every box
 * around the panel. None of them can move on a desktop; the panel scrolls in itself.
 */
function shellScrolled(page: Page) {
  return page.evaluate(() => {
    const around: Element[] = [];
    for (let el = document.getElementById("right-tabpanel")?.parentElement; el; el = el.parentElement) around.push(el);
    const shell = [document.scrollingElement!, ...around];
    for (const el of shell) el.scrollTop = 10_000;
    const moved = shell.filter((el) => el.scrollTop > 0).map((el) => `${el.tagName}.${el.className}: ${el.scrollTop}`);
    for (const el of shell) el.scrollTop = 0;
    return moved;
  });
}

test("a person opens on the Item tab with the tabs in view, from a mention's card and from In this entry, and the view doesn't move (#356)", async ({ page, app }) => {
  await open(page, app);
  await page.getByRole("tree").getByRole("treeitem", { name: /^Thursday, 1 October,/ }).click();
  const sidebar = page.getByRole("complementary", { name: "Right sidebar" });
  const tabs = sidebar.getByRole("tab");
  const itemTab = sidebar.getByRole("tab", { name: "Item", exact: true });
  const mira = sidebar.getByRole("region", { name: "Mira Hale" });
  const header = page.locator("header.ghw-bar");
  const statusBar = page.locator("[data-covers-text]");

  /** The tabs below the top bar, the item on the Item tab, one status bar at the window's foot, nothing around them scrolled. */
  const inPlace = async () => {
    await expect(itemTab).toHaveAttribute("aria-selected", "true");
    await expect(tabs).toHaveText(["Entry", "Notes", "Item"]);
    const bar = (await header.boundingBox())!;
    for (const tab of await tabs.all()) expect((await tab.boundingBox())!.y).toBeGreaterThanOrEqual(bar.y + bar.height - 1);
    await expect(statusBar).toHaveCount(1);
    const status = (await statusBar.boundingBox())!;
    expect(status.y + status.height).toBeCloseTo(page.viewportSize()!.height, 0);
    expect(await page.evaluate(() => document.scrollingElement!.scrollTop)).toBe(0);
    expect(await shellScrolled(page)).toEqual([]);
  };

  // From the mention's card.
  await page.locator(`.ghw-mention[data-mention="${MIRA}"]`).first().hover();
  const card = page.getByRole("dialog", { name: "Mira Hale" });
  await card.getByRole("button", { name: "Open item" }).click();
  await expect(mira).toBeFocused();
  await expect(mira.getByText("Person", { exact: true })).toBeVisible();
  await inPlace();
  await axe(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page);
  await page.emulateMedia({ colorScheme: "light" });

  // From In this entry, on the Entry tab.
  await sidebar.getByRole("tab", { name: "Entry", exact: true }).click();
  await sidebar.getByRole("list", { name: "In “Thursday, 1 October”" }).getByRole("button", { name: /^Tomas/ }).click();
  const tomas = sidebar.getByRole("region", { name: /^Tomas/ });
  await expect(tomas).toBeFocused();
  await inPlace();
  // Back goes to Mira, still on the Item tab.
  await tomas.getByRole("button", { name: "Previous item" }).click();
  await expect(mira).toBeVisible();
  await inPlace();
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("a person opens on the sheet's Item tab, its tabs at the sheet's top (#356)", async ({ page, app }) => {
    await open(page, app, { phone: true });
    const mention = page.locator(`.ghw-mention[data-mention="${MIRA}"]`).first();
    await mention.scrollIntoViewIfNeeded();
    await mention.tap();
    const card = page.getByRole("dialog", { name: "Mira Hale" });
    await card.getByRole("button", { name: "Open item" }).tap();
    const sheet = page.getByRole("complementary", { name: "Right sidebar" });
    await expect(sheet.getByRole("region", { name: "Mira Hale" })).toBeVisible();
    await expect(sheet.getByRole("tab", { name: "Item", exact: true })).toHaveAttribute("aria-selected", "true");
    const top = (await sheet.boundingBox())!.y;
    for (const tab of await sheet.getByRole("tab").all()) {
      const box = (await tab.boundingBox())!;
      expect(box.y).toBeGreaterThanOrEqual(top);
      expect(box.y + box.height).toBeLessThanOrEqual(top + 60);
    }
    expect(await sheet.evaluate((el) => el.scrollTop)).toBe(0);
    await axe(page);
  });
});
