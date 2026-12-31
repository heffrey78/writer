import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devices } from "@playwright/test";
import { expect, test } from "./fixtures.ts";
import { audit, fits, openToDos } from "./to-dos.ts";

/** A journal's calendar with its to-dos (#479): each on its day, ticked there by keyboard and by touch. Axe in light and dark. */

test("the calendar has each to-do on its day: ticked there by keyboard, and a full day listed under it", async ({ page, app }) => {
  const { dir, read } = await openToDos(page, app, "calendar");
  const table = page.getByRole("table");
  const cell = (day: number) => table.getByRole("cell", { name: new RegExp(`^${day}\\b`) });
  await expect(cell(5).getByRole("checkbox", { name: "Morning pages" })).toBeChecked();
  // The 7th was missed: not listed. The 12th too; today's is to do.
  await expect(cell(7).getByRole("checkbox")).toHaveCount(0);
  const today = cell(14).getByRole("checkbox", { name: "Morning pages" });
  await expect(today).not.toBeChecked();
  await audit(page);
  await today.focus();
  await page.keyboard.press("Space");
  await expect.poll(() => read("_done.yaml")).toContain("- { task: task_m0rn1n, on: 2026-10-14 }\n");
  await expect(today).toBeChecked();

  // Four on the 16th: two by name, the one with a time first, and the rest in the day's list.
  await expect(cell(16).getByRole("link")).toHaveText(["Pack for the count", "Fill the feeders"]);
  const more = page.getByRole("button", { name: "2 more to-dos on Friday 16 October" });
  await more.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("region", { name: "Friday 16 October" });
  await expect(list.getByRole("heading", { level: 2 })).toBeFocused();
  await expect(list.getByRole("link")).toHaveText(["Pack for the count", "Fill the feeders", "Paint the hide", "Post the letters"]);
  await expect(page).toHaveURL(/day=2026-10-16/);
  await audit(page);
  await list.getByRole("checkbox", { name: "Post the letters" }).focus();
  await page.keyboard.press("Space");
  await expect.poll(() => read("post-the-letters.md")).toContain("status: done\n");
  expect(readFileSync(join(dir, "tasks/paint-the-hide.md"), "utf8")).not.toContain("status");
  await page.keyboard.press("Escape");
  await expect(list).toHaveCount(0);
  await expect(more).toBeFocused();
});

test.describe("on a phone", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("the calendar counts a day's to-dos, and a tap lists them to tick", async ({ page, app }) => {
    const { read } = await openToDos(page, app, "calendar");
    await expect(page.getByRole("button", { name: "1 ticked on Monday 5 October" })).toBeVisible();
    const day = page.getByRole("button", { name: "4 to do on Friday 16 October" });
    expect((await day.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fits(page);
    await audit(page);
    await day.tap();
    const list = page.getByRole("region", { name: "Friday 16 October" });
    await list.getByRole("checkbox", { name: "Fill the feeders" }).tap();
    await expect.poll(() => read("fill-the-feeders.md")).toContain("status: done\n");
    await expect(page.getByRole("button", { name: "3 to do on Friday 16 October" })).toBeVisible();
    await fits(page);
    await audit(page);
  });
});
