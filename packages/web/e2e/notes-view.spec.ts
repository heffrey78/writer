import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, launch, palette, selectionSettled, test, type App } from "./fixtures.ts";

/**
 * The Notes screen and a note over it keep the window whole (#361). In the owner's journal on the
 * desktop app, typing near the foot of a note, or scrolling the Notes screen to its foot, moved the
 * whole view up: the top bar went, and an empty band showed under the sidebar and the cards.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));

/** The sample journal with 30 more notes, enough to be taller than the window, most with a color (a card reads its color's name). */
async function open(page: Page, app: App) {
  await page.clock.setFixedTime(new Date("2026-10-23T09:00:00"));
  const dir = app.bookRepo(sample, "journal");
  for (let i = 1; i <= 30; i++) {
    const id = `note_v1ew${String(i).padStart(2, "0")}`;
    const words = Array.from({ length: 3 + (i % 5) }, (_, j) => `Line ${j + 1} of note ${i}, long enough to wrap on a card in its column.`).join("\n\n");
    writeFileSync(join(dir, "notes", `view-${i}.md`), `---\nid: ${id}\ntitle: Note ${i}\n${i % 4 ? `color: ${["red", "green", "blue"][i % 3]}\n` : ""}tags: [Gifts]\ncreated: 2026-10-${String((i % 20) + 1).padStart(2, "0")}T09:00:00\n---\n\n${words}\n`);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "More notes");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeVisible();
  await selectionSettled(page);
}

/** Every box that holds the page, the window included, that has been scrolled: none may be. */
function frameScrolled(page: Page) {
  return page.evaluate(() => {
    const around: Element[] = [document.scrollingElement!];
    for (let el = document.getElementById("main"); el; el = el.parentElement) around.push(el);
    return around.filter((el) => el.scrollTop > 0).map((el) => `${el.tagName}.${el.className}: ${el.scrollTop}`);
  });
}

/** The top bar at the window's top, and the left sidebar reaching the window's foot; the window has nothing to scroll. */
async function whole(page: Page) {
  expect(await frameScrolled(page)).toEqual([]);
  expect(await page.evaluate(() => document.scrollingElement!.scrollHeight - document.scrollingElement!.clientHeight)).toBeLessThanOrEqual(0);
  expect((await page.locator("header.ghw-bar").boundingBox())!.y).toBe(0);
  const viewport = page.viewportSize()!;
  // Found by its element: under an open note, the page behind is hidden from the accessibility tree.
  const nav = (await page.locator("#main aside").first().boundingBox())!;
  expect(nav.y + nav.height).toBeGreaterThanOrEqual(viewport.height - 2);
}

for (const size of [
  { width: 1280, height: 720 },
  { width: 1000, height: 1100 },
]) {
  test(`scrolling the Notes screen to its foot and typing to a note's foot keep the window whole, at ${size.width} × ${size.height} (#361)`, async ({ page, app }) => {
    await page.setViewportSize(size);
    await open(page, app);
    await palette(page, "notes");
    const cards = page.getByRole("list", { name: "Notes" });
    await expect(cards.getByRole("listitem")).toHaveCount(31);

    // To the foot, by the wheel and by End.
    await cards.hover();
    for (let i = 0; i < 20; i++) await page.mouse.wheel(0, 800);
    await whole(page);
    await page.keyboard.press("End");
    await whole(page);
    // The last card can be reached.
    await cards.getByRole("listitem").last().scrollIntoViewIfNeeded();
    await whole(page);

    // A note over it, typed to past its foot.
    await cards.getByRole("link", { name: /^Note 1\b/ }).click();
    const prose = page.getByRole("textbox", { name: "Note: Note 1" });
    await expect(prose).toBeVisible();
    await prose.click();
    await page.keyboard.press("ControlOrMeta+End");
    for (let i = 0; i < 40; i++) {
      await page.keyboard.type(`Typed line ${i}`);
      await page.keyboard.press("Enter");
    }
    await whole(page);
    // The caret in sight.
    const caret = await page.evaluate(() => window.getSelection()!.getRangeAt(0).getBoundingClientRect().bottom);
    expect(caret).toBeLessThanOrEqual(page.viewportSize()!.height);
    await page.keyboard.press("Escape");
    await whole(page);
  });
}
