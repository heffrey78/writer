import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { expect, test } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/**
 * #374: a book of 500 pictures (50 notes of 10 photos each, as a phone's collecting might make): the
 * Pictures page opens, its first thumbnails shown, in under 2 s with none made yet, and scrolling it
 * from top to bottom keeps frames under 50 ms at the 95th percentile. Runs alone, after the other tests.
 */
test("the Pictures page of a 500-picture book opens quickly and scrolls smoothly", async ({ page, app }) => {
  const dir = app.novelRepo("gallery");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const photo = await makePicture(page, { width: 1600, height: 1200, name: "photo.jpg" });
  mkdirSync(join(dir, "images"), { recursive: true });
  for (let n = 0; n < 50; n++) {
    const lines: string[] = [];
    for (let i = 0; i < 10; i++) {
      const name = `photo-${n}-${i}.jpg`;
      writeFileSync(join(dir, "images", name), photo);
      lines.push(`![Photo ${n * 10 + i} of the bridge](/images/${name})`);
    }
    writeFileSync(join(dir, `notes/photos-${n}.md`), `---\nid: note_ph${String(n).padStart(3, "0")}\ntitle: Photos ${n}\ntags: [photos]\n---\n${lines.join("\n\n")}\n`);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "500 pictures");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const link = page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Pictures" });
  await expect(link).toBeVisible();

  const start = Date.now();
  await link.click();
  const tiles = page.getByRole("list", { name: "Pictures", exact: true }).getByRole("button");
  await expect(tiles).toHaveCount(500);
  await expect.poll(() => tiles.first().locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  const opened = Date.now() - start;

  // Frame times while scrolling to the bottom, a wheel's turn at a time.
  await page.evaluate(() => {
    const w = window as unknown as { frames: number[]; recording: boolean };
    w.frames = [];
    w.recording = true;
    let last = performance.now();
    const tick = (t: number) => {
      w.frames.push(t - last);
      last = t;
      if (w.recording) requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  });
  await page.mouse.move(640, 400);
  for (let i = 0; i < 80; i++) {
    await page.mouse.wheel(0, 400);
    await page.evaluate(() => new Promise(requestAnimationFrame));
  }
  const frames = await page.evaluate(() => {
    const w = window as unknown as { frames: number[]; recording: boolean };
    w.recording = false;
    return w.frames.slice(1);
  });
  await expect(tiles.last()).toBeInViewport();
  const sorted = [...frames].sort((a, b) => a - b);
  const p95 = sorted[Math.floor(sorted.length * 0.95)]!;
  const worst = sorted[sorted.length - 1]!;

  const result = `open 500 pictures: ${opened} ms; scroll: ${frames.length} frames, p95 ${p95.toFixed(1)} ms, worst ${worst.toFixed(1)} ms`;
  console.log(result);
  test.info().annotations.push({ type: "performance", description: result });
  expect(opened).toBeLessThan(2000);
  expect(p95).toBeLessThan(50);
});
