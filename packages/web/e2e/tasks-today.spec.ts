import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/**
 * What's due now (D26, #308): each book's count on its card and the Today row on the shelf, ticked
 * there into its book; a journal's Today strip above today's entry; both at a phone's width, with To
 * do put in the bottom bar. Today is the device's own date: two time zones on one clock each see
 * their own, and write the same tick for the same day. Axe in light and dark.
 */

const sample = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));
const JOURNAL = "A Year at the Estuary";
const NONFICTION = "Small Ploughs";

/** A habit and a letter overdue in the journal, a fact check in the non-fiction book. */
function books(app: App) {
  const journal = app.bookRepo(sample("journal"), "journal");
  const nonfiction = app.bookRepo(sample("nonfiction"), "nonfiction");
  const task = (dir: string, name: string, text: string) => {
    mkdirSync(join(dir, "tasks"), { recursive: true });
    writeFileSync(join(dir, "tasks", name), text);
  };
  task(journal, "morning-pages.md", '---\nid: task_m0rn1n\ntitle: Morning pages\ndue: 2026-12-01\nrepeat: daily\nat: "07:30"\n---\n');
  task(journal, "post-the-letters.md", "---\nid: task_p0st00\ntitle: Post the letters\ndue: 2026-12-03\n---\n");
  task(nonfiction, "check-the-tide-tables.md", "---\nid: task_ch3ck0\ntitle: Check the tide tables\ndue: 2026-12-04\n---\n");
  return { journal, nonfiction };
}

/** Both books on the shelf, which the page shows. */
async function shelve(page: Page, app: App, dir: string) {
  const r = await page.request.post(`${app.url}/api/library`, { data: { path: dir }, headers: { origin: app.url } });
  expect(r.ok()).toBe(true);
  return ((await r.json()) as { novel: { id: string } }).novel.id;
}

const log = (dir: string) => (existsSync(join(dir, "tasks/_done.yaml")) ? readFileSync(join(dir, "tasks/_done.yaml"), "utf8") : "");

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** Nothing wider than the screen. */
async function fits(page: Page) {
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(page.viewportSize()!.width);
}

/** The shelf, the session had from the launch URL (which opens the book it was started on). */
async function toShelf(page: Page, app: App) {
  await page.goto(app.launchUrl);
  await expect(page).not.toHaveURL(/token=/);
  await page.goto(`${app.url}/`);
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
}

/** The book's cover on the shelf: its link, named for the book. */
const cover = (page: Page, title: string) => page.getByRole("list", { name: "Books" }).getByRole("link", { name: new RegExp(`^${title}`) });

// Noon on Friday 4 December on the device's clock.
const NOON = new Date(2026, 11, 4, 12, 0);

test("the shelf counts what's due in each book and lists it in a Today row, ticked there into its book", async ({ page, app }) => {
  test.setTimeout(120_000);
  const { journal, nonfiction } = books(app);
  await page.clock.setFixedTime(NOON);
  await app.restart(journal);
  await toShelf(page, app);
  await shelve(page, app, nonfiction);
  await page.reload();

  // Each card says how many are left, in its kind's words.
  await expect(cover(page, JOURNAL)).toHaveAccessibleDescription("2 to do today");
  await expect(cover(page, NONFICTION)).toHaveAccessibleDescription("1 task now");

  const today = page.getByRole("region", { name: "Today", exact: true });
  const inJournal = today.getByRole("list", { name: `${JOURNAL}: to do` });
  await expect(inJournal.getByRole("listitem")).toHaveText([/07:30\s*Morning pages\s*3 missed/, /Post the letters\s*Overdue: due yesterday/]);
  await expect(today.getByRole("list", { name: `${NONFICTION}: tasks` }).getByRole("listitem")).toHaveText(["Check the tide tables"]);
  await expect(page.getByRole("main")).not.toContainText(/\bissues?\b/i);
  await audit(page);

  // Ticked by keyboard: the occurrence goes in the journal's log, said, and the count goes down.
  const pages = inJournal.getByRole("checkbox", { name: "Morning pages" });
  await pages.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("status").filter({ hasText: "Ticked “Morning pages”." })).toBeAttached();
  await expect(pages).toBeChecked();
  await expect.poll(() => log(journal)).toContain("- { task: task_m0rn1n, on: 2026-12-04 }");
  await expect(cover(page, JOURNAL)).toHaveAccessibleDescription("1 to-do today");

  // A one-off is done today, in its own file; its book's count goes, and it stays ticked till tomorrow.
  const check = today.getByRole("checkbox", { name: "Check the tide tables" });
  await check.focus();
  await page.keyboard.press("Space");
  await expect(check).toBeChecked();
  await expect.poll(() => readFileSync(join(nonfiction, "tasks/check-the-tide-tables.md"), "utf8")).toMatch(/status: done\n(.*\n)*done: 2026-12-04\n/);
  await expect(cover(page, NONFICTION)).not.toHaveAttribute("aria-describedby");
  await expect(today.getByRole("link", { name: "Check the tide tables" })).toHaveClass(/line-through/);

  // From the palette, too.
  await palette(page, `Untick: Morning pages (${JOURNAL})`);
  await expect(page.getByRole("status").filter({ hasText: "“Morning pages” isn't ticked now." })).toBeAttached();
  await expect.poll(() => log(journal)).not.toContain("on: 2026-12-04");
  await expect(pages).not.toBeChecked();
  await audit(page);

  // A task's title opens its page in its book.
  await today.getByRole("link", { name: "Post the letters" }).click();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("Post the letters");

  // At a phone's width, nothing scrolls sideways.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${app.url}/`);
  await expect(inJournal.getByRole("listitem")).toHaveCount(2);
  await fits(page);
  await audit(page);
});

test("a journal's page shows what's due today above today's entry, ticked there, and To do goes in a phone's bar", async ({ page, app }) => {
  test.setTimeout(120_000);
  const { journal } = books(app);
  await page.clock.setFixedTime(NOON);
  await app.restart(journal);
  await page.goto(app.launchUrl);

  const strip = page.getByRole("main").getByRole("region", { name: "Today", exact: true });
  await expect(strip.getByRole("listitem")).toHaveText([/07:30\s*Morning pages\s*3 missed/, /Post the letters\s*Overdue: due yesterday/]);
  // Above today's entry.
  const write = page.getByRole("textbox", { name: "Write today's entry" });
  await expect(write).toBeVisible();
  expect((await strip.boundingBox())!.y).toBeLessThan((await write.boundingBox())!.y);
  await audit(page);

  const pages = strip.getByRole("checkbox", { name: "Morning pages" });
  await pages.focus();
  await page.keyboard.press("Space");
  await expect(page.getByRole("status").filter({ hasText: "Ticked “Morning pages”." })).toBeAttached();
  await expect.poll(() => log(journal)).toContain("- { task: task_m0rn1n, on: 2026-12-04 }");
  await expect(strip.getByRole("link", { name: "Morning pages" })).toHaveClass(/line-through/);
  // From the palette, in the journal's words.
  await palette(page, "Tick: Post the letters");
  await expect.poll(() => readFileSync(join(journal, "tasks/post-the-letters.md"), "utf8")).toContain("done: 2026-12-04");
  await expect(strip.getByRole("checkbox", { name: "Post the letters" })).toBeChecked();
  await strip.getByRole("link", { name: "All to do" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();

  // On a phone: the strip fits, and To do is put in the bottom bar.
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(app.launchUrl.replace(/\?token=.*/, ""));
  await expect(strip.getByRole("listitem")).toHaveCount(2);
  await fits(page);
  await audit(page);
  const bar = page.getByRole("navigation", { name: "Book" });
  await expect(bar.getByRole("link")).toHaveText(["Journal", "Calendar", "Notes", "Index"]);
  await bar.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Arrange the bar…" }).click();
  const arrange = page.getByRole("dialog", { name: "Arrange the bar" });
  await arrange.getByRole("button", { name: "Take “Notes” out of the bar" }).click();
  await arrange.getByRole("button", { name: "Put “To do” in the bar" }).click();
  await arrange.getByRole("button", { name: "Save" }).click();
  await expect(bar.getByRole("link")).toHaveText(["Journal", "Calendar", "Index", "To do"]);
  await expect.poll(() => readFileSync(join(journal, "book.yaml"), "utf8")).toMatch(/bar:\s*\n?\s*- calendar\s+- index\s+- tasks|bar: \[calendar, index, tasks\]/);
  await bar.getByRole("link", { name: "To do" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();
  await fits(page);
});

test("today is each device's own date: two time zones on one clock see their own, and write the same tick for the same day", async ({ page, app, browser }) => {
  test.setTimeout(120_000);
  const { journal } = books(app);
  await app.restart(journal);
  const zones = { auckland: await browser.newContext({ timezoneId: "Pacific/Auckland" }), angeles: await browser.newContext({ timezoneId: "America/Los_Angeles" }) };
  try {
    const auckland = await zones.auckland.newPage();
    const angeles = await zones.angeles.newPage();
    // 20:00 UTC on 4 December: Saturday morning in Auckland, Friday noon in Los Angeles.
    for (const p of [auckland, angeles]) {
      await p.clock.setFixedTime(new Date("2026-12-04T20:00:00Z"));
      await toShelf(p, app);
    }
    const habit = (p: Page) => p.getByRole("region", { name: "Today", exact: true }).getByRole("checkbox", { name: "Morning pages" });
    const overdue = (p: Page) => p.getByRole("region", { name: "Today", exact: true }).getByRole("listitem").filter({ hasText: "Post the letters" });
    // Due on the 3rd: two days overdue in Auckland, one in Los Angeles.
    await expect(overdue(auckland)).toContainText(/Overdue: due Thu,? 3 Dec/);
    await expect(overdue(angeles)).toContainText("Overdue: due yesterday");

    // Each ticks its own today's occurrence.
    await habit(angeles).click();
    await expect.poll(() => log(journal)).toContain("on: 2026-12-04");
    await auckland.reload();
    await expect(habit(auckland)).not.toBeChecked();
    await habit(auckland).click();
    await expect.poll(() => log(journal)).toContain("on: 2026-12-05");
    const both = log(journal);

    // Ten hours on, it's Saturday in both: Los Angeles sees Auckland's tick as its own today's, and unticked and ticked again it's the same line.
    for (const p of [auckland, angeles]) await p.clock.setFixedTime(new Date("2026-12-05T10:00:00Z"));
    await angeles.reload();
    await expect(habit(angeles)).toBeChecked();
    await habit(angeles).click();
    await expect.poll(() => log(journal)).not.toContain("on: 2026-12-05");
    await habit(angeles).click();
    await expect.poll(() => log(journal)).toContain("on: 2026-12-05");
    expect(log(journal)).toBe(both);
  } finally {
    await zones.auckland.close();
    await zones.angeles.close();
  }
});
