import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { axe, expect, launch, selectionSettled, test } from "./fixtures.ts";

/**
 * A dictation placed where the writer chooses (#254, #260): the scene opens with the words held in
 * a bar; the caret put mid-paragraph and Place here splits it there, the words between its halves,
 * the rest of the file byte for byte; one undo takes them out, and the dictation is let go only once
 * the file has them.
 */

/** The caret just after `text` in `box`, as a click would put it. */
async function caretAfter(page: Page, box: Locator, text: string) {
  await box.evaluate((el, t) => {
    const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const at = n.textContent!.indexOf(t);
      if (at < 0) continue;
      const range = document.createRange();
      range.setStart(n, at + t.length);
      range.collapse(true);
      (el as HTMLElement).focus();
      const sel = getSelection()!;
      sel.removeAllRanges();
      sel.addRange(range);
      return;
    }
    throw new Error(`No "${t}" in the text`);
  }, text);
  await selectionSettled(page);
}

test("placed mid-paragraph at the caret: the paragraph split there, the words between, the rest as it was; one undo takes them out", async ({ page, app }) => {
  await launch(page, app, "/");
  const dir = app.novelRepo("varn");
  expect((await page.request.post(`${app.url}/api/library`, { data: { path: dir }, headers: { origin: app.url } })).ok()).toBe(true);
  // A dictation of two paragraphs, waiting on this device.
  const folder = join(app.home, "config", "dictations");
  mkdirSync(folder, { recursive: true });
  const words = "The wind had changed.\n\nBen pretended not to notice.";
  writeFileSync(join(folder, "d1.md"), `---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 9\n---\n${words}`);
  const scene = join(dir, "manuscript/01-return/01-arrival/02-the-bridge.md");
  const before = readFileSync(scene, "utf8");

  await launch(page, app, "/dictate/d1/place");
  await page.getByRole("group", { name: "Where in The Bridge at Varn" }).getByRole("radio", { name: "In a scene" }).check();
  await page.getByRole("radio", { name: /Walking the Span/ }).check();
  await page.getByRole("radio", { name: "At a place I choose…" }).check();
  await page.getByRole("button", { name: "Open ‘Walking the Span’ to choose the place" }).click();

  const bar = page.getByRole("region", { name: "Placing the dictation" });
  await expect(bar).toContainText("Put the caret where the 9 dictated words go");
  const text = page.getByRole("textbox", { name: "Scene text" });
  await expect(text.locator(".ghw-place-marker")).toHaveText("The words go here");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  await caretAfter(page, text, "flat against the rail. ");
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(page.getByText("Placed in ‘Walking the Span’. The dictation is let go.")).toBeVisible();
  await expect(bar).toHaveCount(0);
  await expect(text.locator(".ghw-place-marker")).toHaveCount(0);
  const placed = before.replace("flat against the rail. The iron", "flat against the rail.\n\nThe wind had changed.\n\nBen pretended not to notice.\n\nThe iron");
  expect(placed).not.toBe(before);
  expect(readFileSync(scene, "utf8")).toBe(placed);
  expect(existsSync(join(folder, "d1.md"))).toBe(false);

  // One undo, from the text: out again, and saved so.
  await text.focus();
  await page.keyboard.press("ControlOrMeta+z");
  await expect(text).not.toContainText("The wind had changed.");
  await expect.poll(() => readFileSync(scene, "utf8"), { timeout: 10_000 }).toBe(before);
});

test("the notice's Undo takes the words out and keeps the dictation again; leaving before Place here leaves it waiting", async ({ page, app }) => {
  await launch(page, app, "/");
  const dir = app.novelRepo("varn");
  const { novel } = (await (await page.request.post(`${app.url}/api/library`, { data: { path: dir }, headers: { origin: app.url } })).json()) as { novel: { id: string } };
  const folder = join(app.home, "config", "dictations");
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, "d2.md"), "---\ncreated: 2026-11-29T07:42:00.000Z\nwords: 3\n---\nGulls wheeled overhead.");

  // Left without placing: still waiting.
  await page.goto(`${app.url}/novels/${novel.id}/scene/sc_br1dg3?placing=d2`);
  await expect(page.getByRole("region", { name: "Placing the dictation" })).toBeVisible();
  await launch(page, app, "/");
  await expect(page.getByRole("region", { name: "Waiting to be placed · 1" })).toContainText("Gulls wheeled overhead.");

  await page.goto(`${app.url}/novels/${novel.id}/scene/sc_br1dg3?placing=d2`);
  const text = page.getByRole("textbox", { name: "Scene text" });
  await caretAfter(page, text, "a size too large for him.");
  await page.getByRole("region", { name: "Placing the dictation" }).getByRole("button", { name: "Place here" }).click();
  await expect(text).toContainText("Gulls wheeled overhead.");
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(text).not.toContainText("Gulls wheeled overhead.");
  await expect.poll(() => existsSync(join(folder, "d2.md"))).toBe(true);
  expect(readFileSync(join(folder, "d2.md"), "utf8")).toContain("Gulls wheeled overhead.");
});
