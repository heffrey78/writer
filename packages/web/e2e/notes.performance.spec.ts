import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { expect, launch, palette, selectionSettled, test } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/**
 * The Notes screen of a journal with 30 notes, a third of them with a phone's photo (#362). The owner
 * found it slow to draw with fewer than 30: in WebKit, the cards' columns (useMasonry) read each card's
 * height and wrote its span in turn, laying the grid out again for each, over a second in all. Budgets:
 * the screen's cards painted, and a note opened over it, each within a second; the columns placed in
 * under 10 ms of work all told; and typing in the note leaves the cards behind it alone (no long task,
 * and no card drawn again).
 */

const sample = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));

test("a journal's Notes screen with 30 notes and 10 photos draws quickly, and typing in a note leaves it alone", async ({ page, app }) => {
  await page.setViewportSize({ width: 2000, height: 1050 });
  await page.clock.setFixedTime(new Date("2026-10-23T09:00:00"));
  const dir = app.bookRepo(sample, "journal");
  // A phone's photo, as Share to Writer keeps it: 4000 × 3000.
  await page.goto("about:blank");
  const photo = await makePicture(page, { width: 4000, height: 3000 });
  mkdirSync(join(dir, "images"), { recursive: true });
  for (let i = 1; i <= 30; i++) {
    const picture = i % 3 === 0 ? `images/photo-${i}.jpg` : undefined;
    if (picture) writeFileSync(join(dir, picture), photo);
    const words = Array.from({ length: 2 + (i % 4) }, (_, j) => `Line ${j + 1} of note ${i}: gifts, places, and what to ask about next time.`).join("\n\n");
    writeFileSync(
      join(dir, "notes", `perf-${i}.md`),
      `---\nid: note_perf${String(i).padStart(2, "0")}\ntitle: Note ${i}\n${i % 4 ? `color: ${["red", "green", "blue"][i % 3]}\n` : ""}tags: [Gifts, App ideas]\ncreated: 2026-10-${String((i % 20) + 1).padStart(2, "0")}T09:00:00\n---\n\n${picture ? `![A photo](../${picture})\n\n` : ""}${words}\n`,
    );
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Notes");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeVisible();
  await selectionSettled(page);

  // Every resize the page watches, timed: the cards' columns are placed in their callbacks.
  await page.evaluate(() => {
    const w = window as unknown as { __placing: number };
    w.__placing = 0;
    const Watcher = window.ResizeObserver;
    window.ResizeObserver = class extends Watcher {
      constructor(callback: ResizeObserverCallback) {
        super((entries, observer) => {
          const start = performance.now();
          callback(entries, observer);
          w.__placing += performance.now() - start;
        });
      }
    };
  });

  // The screen: from Go to Notes until every card's in place and the pictures on screen are drawn.
  const cards = page.getByRole("list", { name: "Notes" });
  const opening = Date.now();
  await palette(page, "notes");
  await expect(cards.getByRole("listitem")).toHaveCount(31);
  await page.evaluate(() => Promise.all([...document.querySelectorAll<HTMLImageElement>('[aria-label="Notes"] img')].filter((img) => img.getBoundingClientRect().top < innerHeight).map((img) => img.decode().catch(() => undefined))));
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const screen = Date.now() - opening;
  // The pictures loaded and every card settled.
  await page.waitForTimeout(1500);
  const placing = await page.evaluate(() => (window as unknown as { __placing: number }).__placing);

  // A note over it.
  const openingNote = Date.now();
  await cards.getByRole("link", { name: /^Note 3\b/ }).click();
  const prose = page.getByRole("textbox", { name: "Note: Note 3" });
  await expect(prose).toBeVisible();
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  const note = Date.now() - openingNote;

  // Typing: every change to the cards' list watched, and the main thread's long tasks counted.
  await prose.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.evaluate(() => {
    const w = window as unknown as { __long: number; __cardChanges: number };
    w.__long = 0;
    w.__cardChanges = 0;
    new PerformanceObserver((list) => list.getEntries().forEach((e) => (w.__long += e.duration))).observe({ type: "longtask" });
    new MutationObserver((records) => (w.__cardChanges += records.length)).observe(document.querySelector('[aria-label="Notes"]')!, { subtree: true, childList: true, characterData: true, attributes: true });
  });
  await page.keyboard.type(" and twenty more letters", { delay: 40 });
  // Through the autosave and back.
  await page.waitForTimeout(2500);
  const { long, cardChanges } = await page.evaluate(() => {
    const w = window as unknown as { __long: number; __cardChanges: number };
    return { long: w.__long, cardChanges: w.__cardChanges };
  });

  console.log(`Notes screen: ${screen} ms, its columns placed in ${Math.round(placing)} ms; a note over it: ${note} ms; typing: ${Math.round(long)} ms of long tasks, ${cardChanges} changes to the cards`);
  expect(screen).toBeLessThan(1000);
  // Read and written card by card, this took 43 ms here in Chromium and over a second in WebKit; now about none.
  expect(placing).toBeLessThan(10);
  expect(note).toBeLessThan(1000);
  expect(long).toBeLessThan(200);
  // The note's own card follows its words once saved; no other card is touched.
  expect(cardChanges).toBeLessThanOrEqual(10);
});
