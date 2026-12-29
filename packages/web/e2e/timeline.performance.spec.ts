import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { ID_ALPHABET } from "@writer/core";
import { writeBigNovel } from "./big-novel.ts";
import { expect, test } from "./fixtures.ts";

/**
 * The timeline of a book with a long history (#472): 240 dated scenes and 500 events, 300 of them before
 * the book and the rest among its scenes. It opens in under a second, folded, and a fold opens in under
 * 200 ms. Runs alone, after the other tests.
 */

const EVENTS = 500;
const BEFORE = 300;
const PLACES = ["loc_w0rk5p", "loc_br1dg3", "loc_h0me5t", "loc_5tat10"];
const DAY = 86_400_000;

const date = (ms: number) => new Date(ms).toISOString().slice(0, 10);
const START = Date.UTC(1900, 0, 1);

test("the timeline opens in under a second with 240 scenes and 500 events", async ({ page, app }) => {
  const dir = join(app.home, "novels", "history");
  const { scenes } = writeBigNovel(dir, { total: 60_000, parts: 3, chapters: 20, scenes: 4 });
  expect(scenes).toBe(240);
  // A scene a week, each with someone somewhere.
  let k = 0;
  for (const file of readdirSync(join(dir, "manuscript"), { recursive: true, encoding: "utf8" }).filter((f) => /scene-\d+\.md$/.test(f)).sort()) {
    const path = join(dir, "manuscript", file);
    writeFileSync(path, readFileSync(path, "utf8").replace("status: drafted\n", `status: drafted\nwhen: { at: ${date(START + k * 7 * DAY)} }\npov: char_7f3k2q\nlocations: [${PLACES[k++ % 4]}]\n`));
  }
  expect(k).toBe(240);
  const book = join(dir, "book.yaml");
  const manifest = readFileSync(book, "utf8");
  // Its folder holds entries, as a book that uses the Novel's events says.
  if (!/^ {2}event:/m.test(manifest)) writeFileSync(book, `${manifest.trimEnd()}\n${/^entity_fields:/m.test(manifest) ? "" : "entity_fields:\n"}  event:\n    - { key: characters, label: Who, holds: entries, type: character }\n    - { key: locations, label: Where, holds: entries, type: location }\n`);
  mkdirSync(join(dir, "bible/events"), { recursive: true });
  for (let i = 0; i < EVENTS; i++) {
    // The history two years apart; the rest five in every sixth week.
    const j = i - BEFORE;
    const at = j < 0 ? String(1300 + i * 2) : date(START + (Math.floor(j / 5) * 42 + 1 + (j % 5)) * DAY);
    const id = `evt_aaaa${ID_ALPHABET[Math.floor(i / 32)]}${ID_ALPHABET[i % 32]}`;
    writeFileSync(join(dir, "bible/events", `${id}.md`), `---\nid: ${id}\nname: Event ${i + 1}\nwhen: { at: "${at}" }\nfields:\n  characters: [char_7f3k2q]\n  locations: [${PLACES[i % 4]}]\n---\n`);
  }
  app.git(dir, "init", "-q");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Start");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible({ timeout: 15_000 });
  // Warm: the route's code, then another of its tabs.
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Story map" }).click();
  await page.getByRole("tab", { name: "Timeline" }).click();
  await expect(page.locator("[data-fold]").first()).toBeVisible();

  const opens: number[] = [];
  for (let i = 0; i < 3; i++) {
    await page.getByRole("tab", { name: "Presence" }).click();
    await expect(page.locator("[data-fold]")).toHaveCount(0);
    // From the click to the frame after its folds are drawn, timed in the page.
    opens.push(
      await page.evaluate(async () => {
        const tab = [...document.querySelectorAll<HTMLElement>('[role="tab"]')].find((t) => t.textContent === "Timeline")!;
        const start = performance.now();
        // Radix opens a tab on the mouse going down; a link, on the click.
        tab.dispatchEvent(new MouseEvent("mousedown", { bubbles: true, button: 0 }));
        tab.click();
        await new Promise<void>((done) => {
          const check = () => (document.querySelector("[data-fold]") ? requestAnimationFrame(() => done()) : requestAnimationFrame(check));
          requestAnimationFrame(check);
        });
        return performance.now() - start;
      }),
    );
  }
  const opened = [...opens].sort((a, b) => a - b)[1]!;

  const unfold = await page.evaluate(async () => {
    const fold = document.querySelector<HTMLElement>("[data-fold]")!;
    const start = performance.now();
    fold.click();
    await new Promise<void>((done) => {
      const check = () => (document.querySelector('[data-fold][aria-expanded="true"]') ? requestAnimationFrame(() => done()) : requestAnimationFrame(check));
      requestAnimationFrame(check);
    });
    return performance.now() - start;
  });

  const result = `timeline of 240 scenes and ${EVENTS} events: opens in ${opened.toFixed(0)} ms (median of ${opens.map((x) => x.toFixed(0)).join(", ")}); a fold in ${unfold.toFixed(0)} ms`;
  console.log(result);
  test.info().annotations.push({ type: "performance", description: result });
  expect(opened).toBeLessThan(1000);
  expect(unfold).toBeLessThan(200);
});
