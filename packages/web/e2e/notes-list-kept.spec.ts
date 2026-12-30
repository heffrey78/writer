import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { axe, expect, launch, palette, test, type App } from "./fixtures.ts";

/**
 * A note opens over the Notes screen as it stands: the search, the filters, the sort and the scroll
 * stay under it, its card marked, and closing it leaves them so. It used to open over every note,
 * newest first, and the filtered list came back only once it was closed.
 */

/** The sample novel with 40 more notes: every other one blue and about the ferry, enough to be taller than the window. */
async function open(page: Page, app: App): Promise<string> {
  const dir = app.novelRepo("varn");
  for (let i = 1; i <= 40; i++) {
    const n = String(i).padStart(2, "0");
    const words = `${i % 2 ? "The mill" : "The ferry"} in line one of note ${n}, long enough to wrap on a card in its column.`;
    writeFileSync(join(dir, "notes", `kept-${n}.md`), `---\nid: note_kept${n}\ntitle: Crossing ${n}\n${i % 2 ? "" : "color: blue\n"}tags: [${i % 2 ? "mill" : "ferry"}]\ncreated: 2026-10-${String((i % 28) + 1).padStart(2, "0")}T09:00:00\n---\n\n${words}\n`);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "More notes");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  return page.url().match(/^.*\/novels\/[^/]+/)![0];
}

const FILTERED = "q=crossing&sort=title&tag=ferry&color=blue";
const FERRY = Array.from({ length: 20 }, (_, i) => `Crossing ${String((i + 1) * 2).padStart(2, "0")}`);

/** The list, found by its element: under an open note the page behind is hidden from the accessibility tree. */
const list = (page: Page) => page.locator('ul[aria-label="Notes"]');
const card = (page: Page, title: string) => list(page).locator("a").filter({ hasText: title });
const titles = (page: Page) => list(page).locator("a").evaluateAll((all) => all.map((a) => a.textContent!.match(/Crossing \d\d/)?.[0] ?? a.textContent!));
const scrolled = (page: Page) =>
  list(page).evaluate((el) => {
    let top = document.scrollingElement!.scrollTop;
    for (let box = el.parentElement; box; box = box.parentElement) if (box !== document.scrollingElement) top += box.scrollTop;
    return top;
  });
const marked = (page: Page) => list(page).locator('[aria-current="page"]');
const note = (page: Page, title: string): Locator => page.getByRole("dialog").getByRole("textbox", { name: `Note: ${title}` });

/** The filtered list as it was, at the scroll it had, with the open note's card alone marked (or none). */
async function asItWas(page: Page, at: number, current?: string) {
  await expect.poll(() => titles(page)).toEqual(FERRY);
  expect(Math.abs((await scrolled(page)) - at)).toBeLessThanOrEqual(1);
  if (!current) return expect(marked(page)).toHaveCount(0);
  await expect(marked(page)).toHaveCount(1);
  await expect(marked(page)).toContainText(current);
}

test("a note opened by click, keyboard or the palette keeps the filtered, searched and sorted list under it, its card marked; closed, or Back, the list is as it was", async ({ page, app }) => {
  await page.setViewportSize({ width: 1280, height: 600 });
  const book = await open(page, app);
  await page.goto(`${book}/notes?${FILTERED}`);
  await expect.poll(() => titles(page)).toEqual(FERRY);

  // By click, scrolled down the list.
  await card(page, "Crossing 32").scrollIntoViewIfNeeded();
  const at = await scrolled(page);
  expect(at).toBeGreaterThan(50);
  await card(page, "Crossing 32").click();
  await expect(note(page, "Crossing 32")).toBeVisible();
  await asItWas(page, at, "Crossing 32");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await asItWas(page, at);
  await expect(card(page, "Crossing 32")).toBeFocused();

  // The next by keyboard, from where the focus came back; then Back.
  await page.keyboard.press("Tab");
  await expect(card(page, "Crossing 34")).toBeFocused();
  const next = await scrolled(page);
  await page.keyboard.press("Enter");
  await expect(note(page, "Crossing 34")).toBeVisible();
  await asItWas(page, next, "Crossing 34");
  await page.goBack();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await asItWas(page, next);

  // From the palette over the list, then on to another note from the first.
  await palette(page, "Note: Crossing 30");
  await expect(note(page, "Crossing 30")).toBeVisible();
  await asItWas(page, next, "Crossing 30");
  await palette(page, "Note: Crossing 28");
  await expect(note(page, "Crossing 28")).toBeVisible();
  await asItWas(page, next, "Crossing 28");
  await page.goBack();
  await expect(note(page, "Crossing 30")).toBeVisible();
  await asItWas(page, next, "Crossing 30");
  await page.getByRole("button", { name: "Close" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await asItWas(page, next);

  // Opened again by its address, as a reload does: the same list, and closing goes to it.
  await page.goto(`${book}/note/note_kept32?${FILTERED}`);
  await expect(note(page, "Crossing 32")).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(FERRY);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => titles(page)).toEqual(FERRY);
  await expect(page.getByRole("searchbox", { name: "Search the notes" })).toHaveValue("crossing");
});

test("an open note that isn't in the filtered list, from the palette, new, or edited out of it, leaves the filter alone, and the list says so; deleted, the filter stays", async ({ page, app }) => {
  const book = await open(page, app);
  const dir = join(app.home, "novels/varn");
  await page.goto(`${book}/notes?${FILTERED}`);
  await expect.poll(() => titles(page)).toEqual(FERRY);
  const status = page.locator("#main [role=status]").filter({ hasText: "match" });
  await expect(status).toHaveText("20 notes match");

  // One the filter leaves out.
  await palette(page, "Note: Crossing 07");
  await expect(note(page, "Crossing 07")).toBeVisible();
  await expect.poll(() => titles(page)).toEqual(FERRY);
  await expect(marked(page)).toHaveCount(0);
  await expect(status).toHaveText("20 notes match. The open note, “Crossing 07”, isn't one of them.");
  await page.keyboard.press("Escape");
  await expect(status).toHaveText("20 notes match");

  // A new one.
  await page.getByRole("button", { name: "New note" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Note", exact: true })).toBeFocused();
  await expect.poll(() => titles(page)).toEqual(FERRY);
  await expect(status).toContainText("isn't one of them");
  await page.keyboard.press("Escape");
  await expect(status).toHaveText("20 notes match");

  // One edited so it no longer matches: it goes from the list, which keeps its filter, and the focus stays on the page.
  await card(page, "Crossing 04").click();
  await expect(marked(page)).toContainText("Crossing 04");
  await palette(page, "Note color: Red");
  await expect(status).toHaveText("19 notes match. The open note, “Crossing 04”, isn't one of them.");
  await expect.poll(() => readFileSync(join(dir, "notes/kept-04.md"), "utf8")).toContain("\ncolor: red\n");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect(status).toHaveText("19 notes match");
  await expect(page.locator("#main")).toBeFocused();

  // One deleted.
  await card(page, "Crossing 06").click();
  await page.getByRole("dialog").getByRole("button", { name: "Delete" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await expect.poll(() => titles(page)).toEqual(FERRY.filter((t) => t !== "Crossing 04" && t !== "Crossing 06"));
});
