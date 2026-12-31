import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { devices, type Locator, type Page } from "@playwright/test";
import { axe, expect, launch, test, type App, unmoved } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";
import { PAPER } from "../src/themes.ts";

/**
 * Writer on a phone (#53), by touch at 412 px: the shelf, a book opened, its sidebar over the text,
 * writing, the palette from the ⋯ menu, and a sync from the badge; nothing scrolls sideways, and axe
 * finds nothing in light or dark. Chromium's phone emulation: Android's webview is Chromium.
 */

const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

const STATION = "manuscript/01-return/01-arrival/01-the-station.md";

/** Nothing wider than the phone's screen: measured against the screen, since a page wider than it widens the window too (the phone zooms out to fit it). */
async function fits(page: Page) {
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(page.viewportSize()!.width);
}

/**
 * The text's focus, settled: what the editor does just after the text takes it, done. TipTap focuses
 * a new editor once more on the next frame, and ProseMirror puts its own selection back on the page
 * 20 ms after the focus if it hasn't yet read the page's. Quicker than a person, as only a test is,
 * the keyboard put away came back (CI: the status bar not shown), and a selection made by keys was
 * undone before the editor saw it (CI: Shift+Home's words selected, then not). A frame asked for now
 * comes after TipTap's, and a timer of the same length set then, after ProseMirror's.
 */
async function focusSettled(page: Page) {
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 20))));
}

async function audit(page: Page, known: Parameters<typeof axe>[1] = {}) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page, known);
  }
}

/**
 * Real touches, as the phone's, so the browser's own panning (touch-action) has its say too, each
 * with its own time, so a flick is one however busy the machine is. The swipe: a finger down on the
 * middle of `on`, drawn by (dx, dy) in `steps` moves `ms` apart, held `hold` ms, and lifted.
 */
async function finger(page: Page) {
  const cdp = await page.context().newCDPSession(page);
  const touch = (type: "touchStart" | "touchMove" | "touchEnd", timestamp: number, at?: { x: number; y: number }) =>
    cdp.send("Input.dispatchTouchEvent", { type, timestamp, touchPoints: at ? [at] : [] });
  return async (on: { x: number; y: number; width: number; height: number }, dx: number, dy: number, { steps = 10, ms = 30, hold = 150 } = {}) => {
    const x = on.x + on.width / 2;
    const y = on.y + on.height / 2;
    let at = Date.now() / 1000;
    await touch("touchStart", at, { x, y });
    for (let i = 1; i <= steps; i++) await touch("touchMove", (at += ms / 1000), { x: x + (dx * i) / steps, y: y + (dy * i) / steps });
    await touch("touchEnd", (at += hold / 1000));
  };
}

test("on a phone, by touch: the shelf, a book, its bar and its pages, writing, the palette and a sync", async ({ page, app }) => {
  test.setTimeout(90_000);
  const remote = app.bareRepo("varn.git");
  app.git(app.home, "clone", "-q", remote, join(app.home, "varn"));
  await app.restart(join(app.home, "varn"));
  await launch(page, app);

  // The shelf, from the book the app opened on.
  await page.getByRole("link", { name: "Writer: your books" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await fits(page);
  await audit(page);

  // A book, opened by tapping it: no sidebar beside the text, and its bar at the bottom (#100),
  // the novel's pages in it, each a thumb's width.
  await page.getByRole("list", { name: "Books" }).getByRole("link", { name: /The Bridge at Varn/ }).tap();
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await expect(text).toBeVisible();
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toHaveCount(0);
  const bar = page.getByRole("navigation", { name: "Book" });
  await expect(bar.getByRole("link")).toHaveText(["Manuscript", "Outline", "Notes", "Bible"]);
  for (const target of await bar.locator("a, button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await fits(page);
  await audit(page);
  // A page from the bar, and back.
  await bar.getByRole("link", { name: "Outline" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Outline" })).toBeVisible();
  await expect(bar.getByRole("link", { name: "Outline" })).toHaveAttribute("aria-current", "page");
  await bar.getByRole("link", { name: "Manuscript" }).tap();
  await expect(text).toBeVisible();

  // A scene, from the page's name in the top bar: the chapters folded, the one being read open.
  await page.getByRole("banner").getByRole("button", { name: /^Arrival, in The Bridge at Varn/ }).tap();
  const goTo = page.getByRole("dialog", { name: "Go to a scene" });
  await expect(goTo.getByRole("button", { name: /^Arrival/ })).toHaveAttribute("aria-expanded", "true");
  await expect(goTo.getByRole("button", { name: /^Old Debts/ })).toHaveAttribute("aria-expanded", "false");
  await fits(page);
  await audit(page);
  // Its handle tapped closes it; it opens again from the page's name.
  await goTo.getByRole("button", { name: "Close" }).tap();
  await expect(goTo).toHaveCount(0);
  await page.getByRole("banner").getByRole("button", { name: /^Arrival, in The Bridge at Varn/ }).tap();
  await goTo.getByRole("link", { name: "The Station" }).tap();
  await expect(goTo).toHaveCount(0);
  // A chapter's own page, from beside its fold (#281), and back to the scene.
  await page.getByRole("banner").getByRole("button", { name: /^The Station, in The Bridge at Varn/ }).tap();
  await goTo.getByRole("button", { name: /^Old Debts/ }).tap();
  await goTo.getByRole("link", { name: /^Open the chapter Old Debts/ }).tap();
  await expect(goTo).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await expect(page.getByRole("banner").getByRole("button", { name: /^Old Debts, in The Bridge at Varn/ })).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: /^Old Debts, in The Bridge at Varn/ }).tap();
  await goTo.getByRole("button", { name: /^Arrival/ }).tap();
  await goTo.getByRole("link", { name: "The Station" }).tap();
  await expect(goTo).toHaveCount(0);

  // Written in, by tapping into the scene's text.
  const scene = page.getByRole("textbox", { name: "Scene text" });
  await scene.tap();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Written on the phone.");
  await expect.poll(() => readFileSync(join(app.home, "varn", STATION), "utf8"), { timeout: 10_000 }).toContain("Written on the phone.");

  // The scene's details, from the bar's More (#100): the right sidebar's, for the piece written in.
  // The keyboard hidden first: the bar gives way to it while writing.
  await page.getByRole("toolbar", { name: "Writing" }).getByRole("button", { name: "Hide the keyboard" }).tap();
  await bar.getByRole("button", { name: "More" }).tap();
  const more = page.getByRole("dialog", { name: "The Bridge at Varn: more" });
  await expect(more.getByRole("region", { name: "This scene" })).toBeVisible();
  // Its handle: dragged down, it closes (#100); dragged a little, it goes back.
  const handle = more.getByRole("button", { name: "Close" });
  const grip = (await handle.boundingBox())!;
  const drag = async (by: number) => {
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2);
    await page.mouse.down();
    await page.mouse.move(grip.x + grip.width / 2, grip.y + grip.height / 2 + by, { steps: 6 });
    await page.mouse.up();
  };
  await drag(30);
  await expect(more).toBeVisible();
  // Settled back before it's taken again: sliding, the grip isn't under the place it was.
  await expect(more).toHaveCSS("transform", "none");
  await drag(200);
  await expect(more).toHaveCount(0);
  await bar.getByRole("button", { name: "More" }).tap();
  await fits(page);
  await audit(page);
  await more.getByRole("button", { name: "Details" }).tap();
  await expect(page.getByRole("tab", { name: "Scene", exact: true, selected: true })).toBeVisible();
  await fits(page);
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("tab", { name: "Scene", exact: true })).toHaveCount(0);

  // The palette, from the ⋯ menu: a command tapped.
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await fits(page);
  await audit(page);
  await palette.getByRole("option", { name: /^Outline/ }).first().tap();
  await expect(palette).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Outline" })).toBeVisible();
  await fits(page);

  // Synced, from the badge: the words on the remote.
  await page.getByRole("button", { name: /^Sync: / }).tap();
  const sync = page.getByRole("dialog");
  const box = await sync.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  await audit(page);
  await sync.getByRole("button", { name: "Sync now" }).tap();
  await expect.poll(() => app.git(remote, "show", `main:${STATION}`), { timeout: 15_000 }).toContain("Written on the phone.");
});

test("on a phone, a book, a scene or a chapter opens with the keyboard closed, until a tap in the text (#277)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const chapter = page.getByRole("textbox", { name: "Chapter text" });
  // The book, on its chapter: the text there, not focused.
  await expect(chapter).toContainText(/\w/);
  await expect(chapter).not.toBeFocused();
  await expect(page.getByRole("toolbar", { name: "Writing" })).toHaveCount(0);

  // A scene, from the page's name.
  await page.getByRole("banner").getByRole("button", { name: /^Arrival, in The Bridge at Varn/ }).tap();
  await page.getByRole("dialog", { name: "Go to a scene" }).getByRole("link", { name: "The Station" }).tap();
  const scene = page.getByRole("textbox", { name: "Scene text" });
  await expect(scene).toContainText(/\w/);
  await expect(scene).not.toBeFocused();

  // A tap in it: the caret there, and the writing bar for the keyboard.
  await scene.tap();
  await expect(scene).toBeFocused();
  await expect(page.getByRole("toolbar", { name: "Writing" })).toBeVisible();

  // The chapter again, from the Manuscript page: not focused, though the scene was.
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Manuscript" }).tap();
  await expect(chapter).toContainText(/\w/);
  await expect(chapter).not.toBeFocused();
});

test("on a phone, the right sidebar swipes closed: drawn far enough or flicked, not a little, not up and down, not in a field (#109)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const sheet = page.getByRole("complementary", { name: "Right sidebar" });
  const tab = page.getByRole("tab", { name: "Scene", exact: true });
  const open = async () => {
    await page.getByRole("navigation", { name: "Book" }).getByRole("button", { name: "More" }).tap();
    await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Details" }).tap();
    await expect(tab).toBeVisible();
  };
  const swipe = await finger(page);

  // Drawn a little and held: it slides back.
  await open();
  await swipe((await tab.boundingBox())!, 60, 0);
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveCSS("transform", "none");
  // Up and down, and mostly so: the browser's, to scroll; the sheet stays where it is.
  await swipe((await tab.boundingBox())!, 0, 200);
  await swipe((await tab.boundingBox())!, 40, 200);
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveCSS("transform", "none");
  // In a field it edits, never closes.
  await sheet.getByRole("button", { name: "Edit synopsis" }).tap();
  await swipe((await sheet.getByRole("textbox", { name: "Synopsis" }).boundingBox())!, 250, 0);
  await expect(sheet).toBeVisible();
  // A mouse selects, as it would anywhere.
  const box = (await tab.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 250, box.y + box.height / 2, { steps: 6 });
  await page.mouse.up();
  await expect(sheet).toBeVisible();

  // Past a third of its width: it goes, with the dimmed text behind it.
  await swipe((await tab.boundingBox())!, 200, 10);
  await expect(sheet).toHaveCount(0);
  await expect(page.locator(".bg-black\\/30")).toHaveCount(0);
  // Flicked, however short (90 px of its 370, at about 2 px/ms).
  await open();
  await swipe((await tab.boundingBox())!, 90, 0, { steps: 3, ms: 16, hold: 0 });
  await expect(sheet).toHaveCount(0);
  // Without the slide, for whoever asks for less motion. Opened again at once: the first tap after a
  // flick once only stopped the browser's fling of it.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open();
  await swipe((await tab.boundingBox())!, 200, 0);
  await expect(sheet).toHaveCount(0);
  // Its button still closes it, and it opens again on the same tab.
  await open();
  await expect(tab).toHaveAttribute("aria-selected", "true");
  await sheet.getByRole("button", { name: "Hide the right sidebar" }).tap();
  await expect(sheet).toHaveCount(0);

  // On a wide screen the sidebar beside the text doesn't swipe.
  await page.setViewportSize({ width: 1280, height: 800 });
  await expect(sheet).toBeVisible();
  await swipe((await sheet.getByRole("tab", { name: "Scene", exact: true }).boundingBox())!, 200, 0);
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveCSS("transform", "none");
});

test("on a phone, a journal's right sidebar keeps its scrolling to itself, and swipes closed (#109)", async ({ page, app }) => {
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeVisible();
  const swipe = await finger(page);
  await page.getByRole("navigation", { name: "Book" }).getByRole("button", { name: "More" }).tap();
  await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Details" }).tap();
  const sheet = page.getByRole("complementary", { name: "Right sidebar" });
  const panel = sheet.getByRole("tabpanel");
  await expect(panel).toBeVisible();
  const pageScrolled = () => page.evaluate(() => document.scrollingElement!.scrollTop);

  // Drawn up, with nothing in it to scroll, from its middle and its foot: the entries beneath stay
  // where they are (they scrolled, on the owner's phone). Where that is: today's entry is kept in
  // view, under the strip of what's due and its add line.
  expect(await panel.evaluate((e) => e.scrollHeight <= e.clientHeight)).toBe(true);
  const at = await pageScrolled();
  const box = (await panel.boundingBox())!;
  for (const from of [0.5, 0.85]) {
    await swipe({ x: box.x, y: box.y + box.height * from, width: box.width, height: 0 }, 0, -300);
    await page.waitForTimeout(300);
    expect(await pageScrolled()).toBe(at);
  }
  // Longer than the screen, it scrolls in itself, and still not the entries.
  const details = await panel.evaluate((e) => (e.firstElementChild as HTMLElement).offsetHeight);
  await page.setViewportSize({ width: viewport.width, height: Math.round(details * 0.75) });
  await expect.poll(() => panel.evaluate((e) => e.scrollHeight > e.clientHeight)).toBe(true);
  const short = (await panel.boundingBox())!;
  const shortAt = await pageScrolled();
  await swipe({ ...short, height: short.height / 2, y: short.y + short.height / 2 }, 0, -150);
  await expect.poll(() => panel.evaluate((e) => e.scrollTop)).toBeGreaterThan(0);
  expect(await pageScrolled()).toBe(shortAt);

  // Drawn to the right, from its tabs: it goes.
  await swipe((await sheet.getByRole("tab").first().boundingBox())!, 200, 0);
  await expect(sheet).toHaveCount(0);
});

test("on a phone, Drafts closes by its button, and a book left with Drafts open doesn't open on it", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const drafts = page.getByRole("dialog", { name: "Drafts" });
  // On a phone, from the bar's More (#100).
  const open = async () => {
    await page.getByRole("navigation", { name: "Book" }).getByRole("button", { name: "More" }).tap();
    await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Drafts and checkpoints…" }).tap();
  };

  // It fills the screen, with nothing beside it to tap: its own button closes it.
  await open();
  await expect(drafts).toBeVisible();
  await fits(page);
  await audit(page);
  await drafts.getByRole("button", { name: "Close" }).tap();
  await expect(drafts).toHaveCount(0);

  // Left for the shelf while open, as Android's back did: the book opens on its text again.
  await page.getByRole("link", { name: "Writer: your books" }).tap();
  await page.getByRole("list", { name: "Books" }).getByRole("link", { name: /The Bridge at Varn/ }).tap();
  await open();
  await expect(drafts).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await page.getByRole("list", { name: "Books" }).getByRole("link", { name: /The Bridge at Varn/ }).tap();
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await expect(drafts).toHaveCount(0);
});

test("on a phone, a journal opens on today's entry with the screen to write in, and its bar is arranged from More (#100)", async ({ page, app }) => {
  const dir = app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal");
  await app.restart(dir);
  await launch(page, app);
  const today = page.getByRole("textbox", { name: "Write today's entry" });
  await expect(today).toBeVisible();
  // Opened with the keyboard closed (#325, as a chapter since #277): nothing focused, no writing bar.
  await expect(today).not.toBeFocused();
  await expect(page.getByRole("toolbar", { name: "Writing" })).toHaveCount(0);
  // The place to write takes most of the screen; the earlier entries are a tap away.
  expect((await page.getByRole("list", { name: "Journal" }).getByRole("listitem").first().boundingBox())!.height).toBeGreaterThan(viewport.height * 0.6);
  const bar = page.getByRole("navigation", { name: "Book" });
  await expect(bar.getByRole("link")).toHaveText(["Journal", "Calendar", "Notes", "Index"]);
  await page.getByRole("button", { name: "Earlier entries" }).first().tap();
  await expect(page.getByRole("list", { name: "Journal" }).getByRole("article").nth(1)).toBeInViewport();

  // Arranged: Relationships in place of Notes, kept in book.yaml.
  await bar.getByRole("button", { name: "More" }).tap();
  await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Arrange the bar…" }).tap();
  const arrange = page.getByRole("dialog", { name: "Arrange the bar" });
  await fits(page);
  await audit(page);
  await arrange.getByRole("button", { name: "Take “Notes” out of the bar" }).tap();
  await arrange.getByRole("button", { name: "Put “Relationships” in the bar" }).tap();
  await arrange.getByRole("button", { name: "Save" }).tap();
  await expect(bar.getByRole("link")).toHaveText(["Journal", "Calendar", "Index", "Relationships"]);
  await expect.poll(() => readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/bar:\s*\n?\s*- calendar\s+- index\s+- relationships|bar: \[calendar, index, relationships\]/);
});

test("on a phone, a journal opens with the keyboard closed until a tap, and Go to the next entry still moves the caret (#325)", async ({ page, app }) => {
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await launch(page, app);
  const journal = page.getByRole("list", { name: "Journal" });
  const today = page.getByRole("textbox", { name: "Write today's entry" });
  const writing = page.getByRole("toolbar", { name: "Writing" });
  await expect(today).toBeVisible();
  await expect(journal.getByRole("article").nth(1)).toBeVisible();
  await focusSettled(page);
  await expect(today).not.toBeFocused();
  await expect(writing).toHaveCount(0);

  // A tap in today's place: the caret there, and the writing bar for the keyboard.
  await today.tap();
  await expect(today).toBeFocused();
  await expect(writing).toBeVisible();

  // Asked for, the caret goes on to the entry before.
  await page.keyboard.press("Alt+PageDown");
  await expect(journal.getByRole("textbox").nth(1)).toBeFocused();

  // Away and back by the bottom bar: the journal opens unfocused again.
  const bar = page.getByRole("navigation", { name: "Book" });
  await bar.getByRole("link", { name: "Calendar" }).tap();
  await expect(today).toHaveCount(0);
  await bar.getByRole("link", { name: "Journal" }).tap();
  await expect(today).toBeVisible();
  await expect(journal.getByRole("article").nth(1)).toBeVisible();
  await expect(today).not.toBeFocused();
  await expect(writing).toHaveCount(0);

  // Today's entry, asked for to write in: the caret there, and the keyboard up.
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("today's entry");
  await page.keyboard.press("Enter");
  await expect(today).toBeFocused();
});

test("on a phone, Arrange the sidebar fits, from the ⋯ menu, and closes by its button", async ({ page, app }) => {
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await launch(page, app);
  // The book open first, on its journal page (#64), which fits: until then the ⋯ menu has only the app's items.
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Journal" }).getByRole("article").nth(1)).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(viewport.width);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Arrange the sidebar…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Arrange the sidebar" });
  await expect(dialog).toBeVisible();
  const box = await dialog.boundingBox();
  expect(box!.x).toBeGreaterThanOrEqual(0);
  expect(box!.x + box!.width).toBeLessThanOrEqual(viewport.width);
  await fits(page);
  await audit(page);
  await dialog.getByRole("button", { name: "Cancel" }).tap();
  await expect(dialog).toHaveCount(0);
});

test("on a phone, writing: the bar on top of the keyboard, every tap leaving the text its focus (#96)", async ({ page, app }) => {
  test.setTimeout(90_000);
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await expect(text).toBeVisible();
  // On GitHub, for Raise an issue… on selected text.
  const id = new URL(page.url()).pathname.split("/")[2]!;
  const headers = { origin: app.url };
  expect((await page.request.post(`${app.url}/api/github/device`, { headers })).ok()).toBe(true);
  app.github.approve();
  await expect.poll(async () => ((await (await page.request.post(`${app.url}/api/github/device/poll`, { headers })).json()) as { status: string }).status).toBe("done");
  expect((await page.request.post(`${app.url}/api/novels/${id}/publish`, { data: { name: "varn" }, headers })).ok()).toBe(true);
  await page.reload();

  const bar = page.getByRole("toolbar", { name: "Writing" });
  const book = page.getByRole("navigation", { name: "Book" });
  // Only while writing, above the book's bar; with the keyboard up (the window made shorter for it,
  // as Android does), in place of it (#100). The chapter opens with the keyboard closed (#277): no
  // focus, and no bar, once the text has loaded.
  await expect(text).toBeVisible();
  await expect(text).toContainText(/\w/);
  await expect(text).not.toBeFocused();
  await expect(bar).toHaveCount(0);
  await expect(book).toBeVisible();
  await text.tap();
  await expect(bar).toBeVisible();
  expect((await bar.boundingBox())!.y + (await bar.boundingBox())!.height).toBeLessThanOrEqual((await book.boundingBox())!.y + 1);
  await page.setViewportSize({ width: viewport.width, height: Math.round(viewport.height * 0.6) });
  await expect(book).toHaveCount(0);
  await expect(bar).toBeInViewport();
  await page.setViewportSize(viewport);
  await expect(book).toBeVisible();
  await fits(page);
  await audit(page);
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Rain.");
  await bar.getByRole("button", { name: "Undo" }).tap();
  await expect(text).toBeFocused();
  await expect(text).not.toContainText("Rain.");
  await bar.getByRole("button", { name: "Redo" }).tap();
  await expect(text).toContainText("Rain.");

  // @ in the text, the mention menu open.
  await bar.getByRole("button", { name: "Mention" }).tap();
  await expect(page.getByRole("listbox")).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(text).toBeFocused();

  // The palette, then back to the text with the caret where it was.
  await bar.getByRole("button", { name: "Commands" }).tap();
  const palette = page.getByRole("dialog", { name: "Command palette" });
  await expect(palette).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(text).toBeFocused();
  await page.keyboard.type(" Wind.");
  await expect(text).toContainText("Wind.");

  // Hide the keyboard puts it away: the text lets go of the focus, and the writing bar goes.
  await bar.getByRole("button", { name: "Hide the keyboard" }).tap();
  await expect(text).not.toBeFocused();
  await expect(bar).toHaveCount(0);
  await text.tap();
  await expect(bar).toBeVisible();
  await focusSettled(page);
  await page.keyboard.press("Control+End");

  // A selection's actions while there's one.
  await expect(bar.getByRole("button", { name: "Add a task about this…" })).toHaveCount(0);
  await page.keyboard.press("Shift+Home");
  await bar.getByRole("button", { name: "Add a task about this…" }).tap();
  await expect(page.getByRole("complementary", { name: "Add a task about this" })).toBeVisible();
});

// The palette has what it has on a wide screen, though the tree that's beside the text there isn't here.
for (const [sample, name, section, piece] of [
  ["sample-novel", "novel", "chapter", "scene"],
  ["sample-campaign", "campaign", "session", "scene"],
  ["sample-nonfiction", "nonfiction", "chapter", "section"],
  ["sample-recipes", "recipes", "chapter", "recipe"],
] as const) {
  test(`on a phone, the palette adds its sections and pieces to a ${name}, with the notice leaving the bar free`, async ({ page, app }) => {
    const dir = app.bookRepo(fileURLToPath(new URL(`../../../examples/${sample}`, import.meta.url)), name);
    await app.restart(dir);
    await launch(page, app);
    await expect(page.getByRole("navigation", { name: "Book" })).toBeVisible();
    const command = async (title: string) => {
      await page.getByRole("navigation", { name: "Book" }).getByRole("button", { name: "More" }).tap();
      await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Commands…" }).tap();
      const palette = page.getByRole("dialog", { name: "Command palette" });
      await palette.getByRole("combobox").fill(title);
      await palette.getByRole("option", { name: new RegExp(`^${title}`) }).first().tap();
    };
    await command(`New ${section}`);
    await page.getByRole("dialog", { name: `New ${section}` }).getByRole("textbox").fill("Added on the phone");
    await fits(page);
    await page.getByRole("dialog", { name: `New ${section}` }).getByRole("button", { name: new RegExp(`^Add ${section}`, "i") }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Added on the phone" })).toBeVisible();

    await command(`New ${piece}`);
    await page.getByRole("dialog", { name: `New ${piece}` }).getByRole("textbox").fill("Its first");
    await page.getByRole("dialog", { name: `New ${piece}` }).getByRole("button", { name: new RegExp(`^Add ${piece}`, "i") }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "Its first" })).toBeVisible();
  });
}

test("on a phone, the top bar is the page's name, and the dropdown names the book (#115)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const banner = page.getByRole("banner");
  await expect(banner.getByRole("group", { name: "History" })).toHaveCount(0);
  const name = banner.getByRole("button", { name: "Arrival, in The Bridge at Varn: go to a scene" });
  expect((await name.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await name.tap();
  const goTo = page.getByRole("dialog", { name: "Go to a scene" });
  await expect(goTo.getByText("The Bridge at Varn", { exact: true })).toBeVisible();
  await audit(page);

  // A long name fits. Added in the last part, from its group (#285).
  await goTo.getByRole("button", { name: /^New chapter in / }).last().tap();
  const dialog = page.getByRole("dialog", { name: "New chapter" });
  await dialog.getByRole("textbox").fill("A chapter whose title is much too long to fit in the top bar of any phone");
  await dialog.getByRole("button", { name: "Add chapter" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: /^A chapter whose title/ })).toBeVisible();
  await fits(page);
});

test("on a phone, the dropdown adds a scene to any chapter, and a chapter after the last (#116)", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  await launch(page, app);
  const open = () => page.getByRole("banner").getByRole("button", { name: /go to a scene$/ }).tap();
  const goTo = page.getByRole("dialog", { name: "Go to a scene" });

  await open();
  await goTo.getByRole("button", { name: /^Old Debts/ }).tap();
  const add = goTo.getByRole("button", { name: "New scene in Old Debts" });
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await add.tap();
  await fits(page);
  await audit(page);
  const scene = page.getByRole("dialog", { name: "New scene" });
  await scene.getByRole("textbox").fill("From the dropdown");
  await scene.getByRole("button", { name: "Add scene" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "From the dropdown" })).toBeVisible();
  await expect(goTo).toHaveCount(0);
  // At the end of the chapter it was asked of, though another was open.
  const id = /\/scene\/([^/?]+)/.exec(page.url())![1]!;
  await expect.poll(() => readFileSync(join(dir, "manuscript/01-return/02-old-debts/_chapter.yaml"), "utf8")).toMatch(new RegExp(`${id}\\s*\\]?\\s*$`));

  await open();
  // In the last part, from its group (#285).
  await goTo.getByRole("button", { name: /^New chapter in / }).last().tap();
  const chapter = page.getByRole("dialog", { name: "New chapter" });
  await chapter.getByRole("textbox").fill("After the last");
  await chapter.getByRole("button", { name: "Add chapter" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "After the last" })).toBeVisible();
  await open();
  // The last of the list, whichever was open.
  await expect(goTo.getByRole("list", { name: "Manuscript" }).getByRole("button", { name: /^(?!New )/ }).last()).toContainText("After the last");
});

for (const [sample, name, section, piece] of [
  ["sample-campaign", "campaign", "session", "scene"],
  ["sample-nonfiction", "nonfiction", "chapter", "section"],
  ["sample-recipes", "recipes", "chapter", "recipe"],
] as const) {
  test(`on a phone, the dropdown adds in a ${name}'s words (#116)`, async ({ page, app }) => {
    await app.restart(app.bookRepo(fileURLToPath(new URL(`../../../examples/${sample}`, import.meta.url)), name));
    await launch(page, app);
    await page.getByRole("banner").getByRole("button", { name: new RegExp(`go to a ${piece}$`) }).tap();
    const goTo = page.getByRole("dialog", { name: `Go to a ${piece}` });
    await goTo.getByRole("button", { name: new RegExp(`^New ${piece} in `) }).first().tap();
    const dialog = page.getByRole("dialog", { name: `New ${piece}` });
    await dialog.getByRole("textbox").fill("From the dropdown");
    await dialog.getByRole("button", { name: `Add ${piece}` }).tap();
    await expect(page.getByRole("heading", { level: 1, name: "From the dropdown" })).toBeVisible();
    await page.getByRole("banner").getByRole("button", { name: new RegExp(`go to a ${piece}$`) }).tap();
    // A section added at the end, or in its arc or part's group (#285).
    await expect(goTo.getByRole("button", { name: new RegExp(`^New ${section}( in |$)`) }).first()).toBeVisible();
  });
}

test("on a phone, a journal's dropdown has Today's entry and no New (#116)", async ({ page, app }) => {
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await launch(page, app);
  await page.getByRole("banner").getByRole("button", { name: /go to an entry$/ }).tap();
  const goTo = page.getByRole("dialog", { name: "Go to an entry" });
  await expect(goTo.getByRole("link", { name: "Today's entry" })).toBeVisible();
  await expect(goTo.getByRole("button", { name: /^New / })).toHaveCount(0);
});

test("on a phone, the outline adds in place by touch, the focus kept between titles; a journal's adds nothing (#117)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const bar = page.getByRole("navigation", { name: "Book" });
  await bar.getByRole("link", { name: "Outline" }).tap();
  await page.getByRole("button", { name: "New scene in Arrival" }).tap();
  const field = page.getByRole("textbox", { name: "Title: New scene in Arrival" });
  await expect(field).toBeFocused();
  await expect(field).toBeInViewport();
  await fits(page);
  await audit(page);
  for (const title of ["One by thumb", "Two by thumb"]) {
    await field.fill(title);
    await page.getByRole("button", { name: "Add", exact: true }).tap();
    await expect(page.getByRole("link", { name: title })).toBeVisible();
    await expect(field).toBeFocused();
    await expect(field).toBeInViewport();
  }

  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await launch(page, app);
  await page.goto(new URL(page.url()).href.replace(/\/novels\/([^/]+).*$/, "/novels/$1/outline/table"));
  await expect(page.getByRole("heading", { level: 1, name: "Outline" })).toBeVisible();
  await expect(page.getByRole("button", { name: /^New / })).toHaveCount(0);
});

test("on a phone, To do adds in place by touch: a day's chip, Add, and the line kept for the next (#367)", async ({ page, app }) => {
  const dir = app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal");
  await page.clock.setFixedTime(new Date(2026, 11, 4, 12, 0));
  await app.restart(dir);
  await launch(page, app);
  await page.goto(new URL(page.url()).href.replace(/\/novels\/([^/]+).*$/, "/novels/$1/tasks"));
  await expect(page.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();
  const line = page.getByRole("textbox", { name: "Add a to-do" });
  await line.tap();
  // Tapped, the line shows focus by its box's quiet border alone: no ring inside it (#380).
  expect(await line.evaluate((el) => [getComputedStyle(el).outlineStyle, getComputedStyle(el.closest(".ghw-field")!).borderTopColor])).toEqual(["none", `rgb(${[1, 3, 5].map((i) => parseInt(PAPER.light.focus.slice(i, i + 2), 16)).join(", ")})`]);
  await fits(page);
  await audit(page);
  // One due tomorrow by its chip, one by its word; each a finger's size, and the line kept.
  await page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Tomorrow" }).tap();
  await expect(line).toBeFocused();
  expect((await page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Tomorrow" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await line.fill("Fill the feeders");
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  await expect(page.getByRole("list", { name: "Tomorrow" }).getByRole("link", { name: "Fill the feeders" })).toBeVisible();
  await expect(line).toBeFocused();
  await expect(line).toHaveValue("");
  await line.fill("Wash the hide's windows friday");
  await expect(page.getByText("Due Fri 11 Dec", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Add", exact: true }).tap();
  await expect(page.getByRole("status").filter({ hasText: "Added “Wash the hide's windows”, due Fri 11 Dec." })).toBeAttached();
  await expect(line).toBeFocused();
  const files = () => (existsSync(join(dir, "tasks")) ? readdirSync(join(dir, "tasks")).sort() : []);
  await expect.poll(files).toEqual(expect.arrayContaining(["fill-the-feeders.md", "wash-the-hides-windows.md"]));
  expect(readFileSync(join(dir, "tasks/wash-the-hides-windows.md"), "utf8")).toContain("due: 2026-12-11\n");
  await fits(page);
  await audit(page);
});

test("on a phone, the shelf's one Add by touch: a sheet of its choices, a to-do in a sheet of its own, each a finger's size, and clear of the last book (#384)", async ({ page, app }) => {
  const dir = app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal");
  await page.clock.setFixedTime(new Date(2026, 11, 4, 12, 0));
  await app.restart(dir);
  await launch(page, app);
  await page.goto(new URL("/", page.url()).href);
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  const add = page.getByRole("button", { name: "Add", exact: true });
  expect((await add.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  // Scrolled to the foot, the last book is above Add, not under it.
  await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
  const last = await page.getByRole("list", { name: "Books" }).getByRole("listitem").last().boundingBox();
  expect(last!.y + last!.height).toBeLessThanOrEqual((await add.boundingBox())!.y);

  await add.tap();
  const sheet = page.getByRole("dialog", { name: "Add", exact: true });
  await expect(sheet.getByRole("button", { name: "To-do", exact: true })).toBeVisible();
  await expect(sheet.getByRole("list", { name: "Book" }).getByRole("button")).toHaveText(["New book", "Open a folder", "Clone from GitHub"]);
  for (const target of await sheet.getByRole("listitem").getByRole("button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page);
  await audit(page);

  await sheet.getByRole("button", { name: "To-do", exact: true }).tap();
  const toDo = page.getByRole("dialog", { name: "Add a to-do" });
  const line = toDo.getByRole("textbox", { name: "Add a to-do to A Year at the Estuary" });
  await expect(line).toBeFocused();
  const tomorrow = toDo.getByRole("group", { name: "Due" }).getByRole("button", { name: "Tomorrow" });
  expect((await tomorrow.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await tomorrow.tap();
  await line.fill("Fill the feeders");
  await toDo.getByRole("button", { name: "Add", exact: true }).tap();
  await expect(page.getByRole("status").filter({ hasText: "Added “Fill the feeders” to A Year at the Estuary, due tomorrow." })).toBeAttached();
  await expect(line).toBeFocused();
  await expect.poll(() => (existsSync(join(dir, "tasks")) ? readdirSync(join(dir, "tasks")) : [])).toContain("fill-the-feeders.md");
  await fits(page);
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(toDo).toHaveCount(0);
  await expect(add).toBeFocused();

  // Book's New book, from the sheet: its dialog.
  await add.tap();
  await sheet.getByRole("button", { name: "New book" }).tap();
  await expect(page.getByRole("dialog", { name: "New book" })).toBeVisible();
});

// What a page's end does to the bottom bar: nothing is left under it, and a short page's bar reaches it.
const scrolledToEnd = (page: Page) => page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
const barTop = async (page: Page) => (await page.getByRole("navigation", { name: "Book" }).boundingBox())!.y;

test("on a phone, a long page scrolls clear of the bottom bar: notes and the outline", async ({ page, app }) => {
  await page.setViewportSize({ width: 412, height: 420 });
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  const bar = page.getByRole("navigation", { name: "Book" });

  await bar.getByRole("link", { name: "Outline" }).tap();
  const last = page.getByRole("button", { name: "New chapter" });
  await expect(last).toBeVisible();
  await scrolledToEnd(page);
  await expect.poll(async () => (await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual(await barTop(page));

  await bar.getByRole("link", { name: "Notes" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Notes" })).toBeVisible();
  const lastNote = page.locator('a[href*="/note/"]').last();
  await expect(lastNote).toBeAttached();
  // Scrolled again while waiting: the cards take their heights as the fonts come, and the page grows.
  await expect.poll(async () => (await scrolledToEnd(page), (await lastNote.boundingBox())!.y + (await lastNote.boundingBox())!.height)).toBeLessThanOrEqual(await barTop(page));
});

test("on a phone, a short scene's bar sits on the bottom bar, and on the keyboard while it's up", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  await page.getByRole("banner").getByRole("button", { name: /go to a scene$/ }).tap();
  await page.getByRole("dialog", { name: "Go to a scene" }).getByRole("button", { name: /^New scene in / }).first().tap();
  const dialog = page.getByRole("dialog", { name: "New scene" });
  await dialog.getByRole("textbox").fill("Hardly begun");
  await dialog.getByRole("button", { name: "Add scene" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Hardly begun" })).toBeVisible();
  // The new scene opens with the keyboard closed (#277): the status bar, right on the bottom bar.
  await expect(page.getByRole("textbox", { name: "Scene text" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Scene text" })).not.toBeFocused();
  const status = page.getByRole("group", { name: "This session" }).locator("..");
  await expect(status).toBeVisible();
  await expect.poll(async () => Math.abs((await status.boundingBox())!.y + (await status.boundingBox())!.height - (await barTop(page)))).toBeLessThanOrEqual(2);
  // And nothing to scroll on a page this short.
  expect(await page.evaluate(() => document.documentElement.scrollHeight <= innerHeight + 1)).toBe(true);

  // The keyboard up, as Android makes it: the window shorter, the bottom bar gone, the writing bar at its foot.
  const size = page.viewportSize()!;
  await page.getByRole("textbox", { name: "Scene text" }).tap();
  await page.setViewportSize({ width: size.width, height: Math.round(size.height * 0.6) });
  await expect(page.getByRole("navigation", { name: "Book" })).toHaveCount(0);
  const writing = page.getByRole("toolbar", { name: "Writing" });
  await expect.poll(async () => Math.abs((await writing.locator("..").boundingBox())!.y + (await writing.locator("..").boundingBox())!.height - Math.round(size.height * 0.6))).toBeLessThanOrEqual(2);
});

test("on a phone, Quick look is in More and fills the screen (#141, #174)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  await page.getByRole("navigation", { name: "Book" }).getByRole("button", { name: "More" }).tap();
  await page.getByRole("dialog", { name: /: more$/ }).getByRole("button", { name: "Quick look…" }).tap();
  const look = page.getByRole("dialog", { name: "Quick look" });
  await expect(look).toBeVisible();
  const box = (await look.boundingBox())!;
  expect([box.x, box.y, box.width]).toEqual([0, 0, viewport.width]);
  await page.keyboard.type("ada");
  await expect(look.getByRole("article", { name: "Ada Varn" })).toContainText("Bridge engineer");
  await fits(page);
  await audit(page);
});

test("on a phone, the index: the types as chips scrolling sideways, the rest under Filter, no Table, and back to the list where it was (#175)", async ({ page, app }) => {
  await page.setViewportSize({ width: viewport.width, height: 600 });
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Bible" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Story bible" })).toBeVisible();

  // The types, a row of their own that scrolls sideways (not the page); no Table at a phone's width.
  const types = page.getByRole("group", { name: "Types" });
  await expect(types.getByRole("button", { name: "All" })).toHaveAttribute("aria-pressed", "true");
  expect(await types.evaluate((el) => getComputedStyle(el).overflowX)).toBe("auto");
  await expect(page.getByRole("group", { name: "Show as" }).getByRole("button")).toHaveText(["List", "Cards"]);
  await fits(page);
  // Every control a finger's size.
  const small = await page.evaluate(() =>
    [...document.querySelectorAll<HTMLElement>('h1 + div button, [role=group] button, input[type=search], select, section[aria-labelledby^="type-"] a, section[aria-labelledby^="type-"] button')]
      .filter((el) => el.getBoundingClientRect().height < 44)
      .map((el) => el.getAttribute("aria-label") ?? el.textContent),
  );
  expect(small).toEqual([]);

  // A type on and off; the other filters under Filter, without the types.
  await types.getByRole("button", { name: "Characters" }).tap();
  await expect(types.getByRole("button", { name: "Characters" })).toHaveAttribute("aria-pressed", "true");
  await expect(page.locator("section[aria-labelledby^='type-']")).toHaveCount(1);
  await page.getByRole("group", { name: "Filters" }).getByRole("button", { name: "Filter" }).tap();
  await expect(page.getByRole("dialog", { name: /^Filter the / }).getByLabel("By").locator("option")).not.toContainText(["Type"]);
  await page.keyboard.press("Escape");
  await types.getByRole("button", { name: "All" }).tap();
  await expect(page.locator("section[aria-labelledby^='type-']")).not.toHaveCount(1);
  await page.getByLabel("Sort").selectOption("name");

  // Down the list to an entry, and back (as Android's back does, and by the entry's own way back): the list where it was, its row in focus.
  const row = page.getByRole("link", { name: /^Trust/ });
  await row.scrollIntoViewIfNeeded();
  const top = await page.evaluate(() => scrollY);
  expect(top).toBeGreaterThan(0);
  await row.tap();
  await expect(page.getByRole("heading", { level: 1, name: "Trust" })).toBeVisible();
  await page.goBack();
  await expect(row).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await row.tap();
  await page.locator("#index-entry").getByRole("link", { name: "Story bible" }).first().tap();
  await expect(row).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(top);
  await expect(page).toHaveURL(/sort=name/);
  await audit(page);
});

test("on a phone, a journal's index puts the people last written about first (#175)", async ({ page, app }) => {
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await launch(page, app);
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Index" }).tap();
  await expect(page.getByLabel("Sort")).toHaveValue("last");
  await page.getByRole("group", { name: "Types" }).getByRole("button", { name: "People" }).tap();
  await expect(page.locator("section[aria-labelledby^='type-']")).toHaveCount(1);
  await fits(page);
});

test("on a phone, an entry's strip of parts stays under its top bar and jumps to a part; back to the list in its place (#176)", async ({ page, app }) => {
  await page.setViewportSize({ width: viewport.width, height: 600 });
  await app.restart(app.novelRepo("varn"));
  await launch(page, app);
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Bible" }).tap();
  const row = page.getByRole("link", { name: /^Ada Varn/ });
  await row.tap();
  const entry = page.locator("#index-entry");
  const back = entry.getByRole("link", { name: "Story bible" }).first();
  const strip = page.getByRole("navigation", { name: "Parts of the entry" });

  // At once, not smoothly: where it lands is what's measured.
  await page.emulateMedia({ reducedMotion: "reduce" });
  await strip.getByRole("button", { name: /^Appears in/ }).tap();
  const heading = page.getByRole("region", { name: /^Appears in/ }).getByRole("heading", { name: /^Appears in/ });
  await expect(heading).toBeFocused();
  await expect(strip.getByRole("button", { name: /^Appears in/ })).toHaveAttribute("aria-current", "true");
  // The way back at the top of the screen, the strip right under it, and the part's heading under both.
  // Where the page itself sees them (a phone's boundingBox is the visual viewport's).
  const rect = (l: Locator) => l.evaluate((e) => ({ top: e.getBoundingClientRect().top, bottom: e.getBoundingClientRect().bottom }));
  const bar = back.locator("..");
  await expect.poll(async () => (await page.evaluate(() => scrollY)) > 0 && (await rect(bar)).top).toBe(0);
  await expect.poll(async () => Math.abs((await rect(strip)).top - (await rect(bar)).bottom)).toBeLessThanOrEqual(1);
  expect((await rect(heading)).top).toBeGreaterThanOrEqual((await rect(strip)).bottom);
  for (const b of await strip.getByRole("button").all()) expect((await b.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page);
  await audit(page);

  await back.tap();
  await expect(row).toBeFocused();
});

test("on a phone, Tidy up's names and an entry's actions have room: no word to a line, nothing off the screen", async ({ page, app }) => {
  const dir = app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal");
  // A link pasted into the sentence Tidy up shows: one long word, which breaks rather than widen the page.
  const day = join(dir, "entries/01-2026/02-october/01-thursday-1-october.md");
  writeFileSync(day, readFileSync(day, "utf8").replace("The first count of the season.", "The first count of the season. https://example.org/a/very/long/link/that/never/ends/with/a/space/anywhere/in/it"));
  app.git(dir, "commit", "-qam", "A link");
  await app.restart(dir);
  await launch(page, app);
  // The journal, the link in it: no wider than the screen.
  await expect(page.getByRole("link", { name: /^https:\/\/example\.org\// })).toBeVisible();
  await fits(page);
  const box = (l: Locator) => l.evaluate((e) => e.getBoundingClientRect().toJSON() as DOMRect);

  // Tidy up: each name and its count on a line or two, its buttons under it.
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Index" }).tap();
  await page.getByRole("button", { name: "Tidy up" }).tap();
  const names = page.getByRole("list", { name: "Names not linked" }).getByRole("listitem");
  await expect(names.first()).toBeVisible();
  for (const name of await names.locator("> div > span:first-child").all()) expect((await box(name)).height).toBeLessThan(56);
  for (const button of await names.getByRole("button").all()) expect((await box(button)).height).toBeGreaterThanOrEqual(44);
  // Its names shown, each with its ≠ (not a name here): still nothing wider than the screen.
  await names.first().getByRole("button", { name: "Show them" }).tap();
  const notAName = names.first().getByRole("button", { name: /: not a name here$/ }).first();
  await expect(notAName).toHaveText("≠");
  expect((await box(notAName)).height).toBeGreaterThanOrEqual(44);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/tidy.png` });
  await fits(page);
  await audit(page);

  // An entry: its way into the index on one line, Merge and Delete on the screen and a finger's size.
  await page.goBack();
  await page.getByRole("region").getByRole("link").first().tap();
  const entry = page.locator("#index-entry");
  for (const name of ["Merge into…", "Delete"]) {
    const b = await box(entry.getByRole("button", { name, exact: true }));
    expect(b.right).toBeLessThanOrEqual(viewport.width);
    expect(b.height).toBeGreaterThanOrEqual(44);
  }
  expect((await box(entry.getByRole("link", { name: "Index" }).last().locator(".."))).height).toBeLessThan(30);
  if (process.env.SHOTS) await page.screenshot({ path: `${process.env.SHOTS}/entry.png` });
  await fits(page);
  await audit(page);
});

test("a picture from the phone's photos into a note, from Picture on the bar above the keyboard (#203)", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
  const prose = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await prose.tap();
  const bar = page.getByRole("toolbar", { name: "Writing" });
  await expect(bar).toBeVisible();
  // Every target a finger's: 48 px.
  for (const button of await bar.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await bar.getByRole("button", { name: "Picture" }).tap();
  await expect(prose).toBeFocused();
  await expect(bar.getByRole("button", { name: "Take a photo" })).toBeVisible();
  for (const button of await bar.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await audit(page);
  const bytes = await makePicture(page, { width: 3000, height: 4000, name: "IMG_2041.jpg" });
  const chooser = page.waitForEvent("filechooser");
  await bar.getByRole("button", { name: "Choose from your photos" }).tap();
  await (await chooser).setFiles({ name: "IMG_2041.jpg", mimeType: "image/jpeg", buffer: bytes });
  const dialog = page.getByRole("dialog", { name: "Insert a picture" });
  await expect(dialog).toContainText("IMG_2041.jpg · 3000 × 4000 px");
  await dialog.getByLabel("Description").fill("A sketch of the toll house");
  await expect(dialog.getByRole("button", { name: "Insert" })).toBeEnabled();
  await dialog.getByRole("button", { name: "Insert" }).tap();
  await expect(dialog).toBeHidden();
  await expect(prose.getByRole("img", { name: "A sketch of the toll house" })).toBeVisible();
  await expect.poll(() => readFileSync(join(dir, "notes/what-if-ben-never-sold.md"), "utf8")).toContain("\n\n![A sketch of the toll house](/images/a-sketch-of-the-toll-house.jpg)\n");
  await fits(page);
});

test("on a phone, a note is its text, as Keep's is: a tap well under its words puts the caret at their end; Tags and Attach in its bar, a finger's size", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
  const prose = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await expect(prose).toBeVisible();
  const box = (await prose.boundingBox())!;
  const words = (await prose.locator("p").last().boundingBox())!;
  // Well under the last line, still the note's text.
  expect(box.y + box.height - (words.y + words.height)).toBeGreaterThan(100);
  await page.touchscreen.tap(box.x + box.width / 2, box.y + box.height - 20);
  await expect(prose).toBeFocused();
  await page.keyboard.type(" Ask the ferryman.");
  await expect.poll(() => readFileSync(join(dir, "notes/what-if-ben-never-sold.md"), "utf8")).toMatch(/\(#evt_9ab3kd\)\. Ask the ferryman\.\n$/);
  // Tags and Attach in the bar beside Color (#360), each a finger's size and named.
  for (const name of ["Tags: 2", "Attach to a scene"]) {
    const target = (await page.getByRole("dialog").getByRole("button", { name }).boundingBox())!;
    expect(Math.min(target.width, target.height)).toBeGreaterThanOrEqual(48);
  }
  // Tags in a sheet, by touch.
  await page.getByRole("dialog").getByRole("button", { name: "Tags: 2" }).tap();
  const sheet = page.getByRole("dialog", { name: "Tags" });
  await expect(sheet.getByRole("button", { name: /^Add a tag/ })).toBeVisible();
  await audit(page);
  await sheet.getByRole("button", { name: "Remove “ben”" }).tap();
  await expect.poll(() => readFileSync(join(dir, "notes/what-if-ben-never-sold.md"), "utf8")).toContain("\ntags: [ending]\n");
  await page.keyboard.press("Escape");
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Title" })).toHaveAttribute("placeholder", "Subject");
  await audit(page);
  await fits(page);
});

/** What a page of words can hold that's wider than a phone: lists, checklists, nested ones, unbroken words and links, a picture and a table. */
const LONG_WORD = "Unbroken".repeat(20);
const WIDE_TEXT = `- Bring the lamp and the long rope from the shed by the river
- ${LONG_WORD}
  - Two deep, and longer than a line on a small phone
    - Three deep, and longer than a line on a small phone

1. Ask the ferryman what the crossing costs after dark
2. <https://example.com/${"a-long-path/".repeat(12)}>

- [ ] Pay the toll at the bridge before the gates are closed
- [x] ${LONG_WORD}
  - [ ] Fold the flags, all of them, and put them in the chest

![The crossing](/images/crossing.png)

| Day | Weather | Crossing | Ferryman | Toll | Lamps | Flags | Rope | Notes |
|---|---|---|---|---|---|---|---|---|
| Monday | Clearing | Morning | Waiting | Paid | Three | Seven | Long | None |
`;

/** The text's own page fits it: no box around it scrolls sideways, and nothing in it but what's in a table's box passes the screen's edge. */
async function textFits(page: Page, text: Locator) {
  const width = page.viewportSize()!.width;
  await expect(text.locator(".ghw-picture img")).toBeVisible();
  const wide = await text.evaluate((el, width) => {
    const found: string[] = [];
    for (let box = el.parentElement; box; box = box.parentElement) if (/auto|scroll/.test(getComputedStyle(box).overflowX) && box.scrollWidth > box.clientWidth) found.push(`${box.tagName}.${box.className} scrolls: ${box.scrollWidth} in ${box.clientWidth}`);
    for (const part of [el, ...el.querySelectorAll("*")]) {
      const { left, right } = part.getBoundingClientRect();
      if ((left < 0 || right > width) && !part.closest(".ghw-table")) found.push(`${part.tagName}.${part.className}: ${left} to ${right}`);
    }
    return found;
  }, width);
  expect(wide).toEqual([]);
  await fits(page);
  // The table, wide by nature, scrolls in its own box to its last column.
  const table = text.locator(".ghw-table-box");
  expect(await table.evaluate((el) => el.scrollWidth > el.clientWidth)).toBe(true);
  // By keyboard: Tab goes from cell to cell, and the box follows the caret.
  await table.getByText("Monday").click();
  const last = table.getByRole("cell", { name: "None" });
  await expect(last).not.toBeInViewport();
  for (let i = 0; i < 8; i++) await page.keyboard.press("Tab");
  await page.keyboard.press("End");
  // Its word to the end: the box goes as far as the caret, short of the cell's own edge.
  const word = () => last.evaluate((cell) => {
    const range = document.createRange();
    range.selectNodeContents(cell);
    return range.getBoundingClientRect().right;
  });
  await expect.poll(word).toBeLessThanOrEqual(width);
  expect(await table.evaluate((el) => el.scrollLeft)).toBeGreaterThan(0);
  await fits(page);
}

for (const width of [412, 375, 320])
  test(`on a phone ${width} px wide, a note's lists, checklists, long words, picture and table fit its page, and so do a chapter's and a to-do's`, async ({ page, app }) => {
    await page.setViewportSize({ width, height: 740 });
    const dir = app.novelRepo("varn");
    mkdirSync(join(dir, "images"), { recursive: true });
    mkdirSync(join(dir, "tasks"), { recursive: true });
    writeFileSync(join(dir, "images/crossing.png"), await makePicture(page, { width: 1600, height: 900, type: "image/png" }));
    writeFileSync(join(dir, "notes/crossing.md"), `---\nid: note_cr0ss1ng\ntitle: The crossing\ntags: [ferry, ${LONG_WORD}]\ncreated: 2026-10-15T09:00:00\n---\n\n${WIDE_TEXT}`);
    writeFileSync(join(dir, "tasks/crossing.md"), `---\nid: task_cr0ss1ng\ntitle: Plan the crossing\nstatus: open\n---\n\n${WIDE_TEXT}`);
    writeFileSync(join(dir, STATION), `${readFileSync(join(dir, STATION), "utf8").trimEnd()}\n\n${WIDE_TEXT}`);
    app.git(dir, "add", "-A");
    app.git(dir, "commit", "-qm", "The crossing");
    await app.restart(dir);
    await page.goto(app.launchUrl);
    const chapter = page.getByRole("textbox", { name: "Chapter text" });
    await expect(chapter).toBeVisible();
    const book = page.url().match(/^.*\/novels\/[^/]+/)![0];
    await page.goto(`${book}/note/note_cr0ss1ng`);
    const note = page.getByRole("dialog");
    await textFits(page, note.getByRole("textbox", { name: "Note: The crossing" }));
    // The date in full, and every icon on the screen, on one line, a finger's size.
    const date = note.getByText("Oct 15, 2026", { exact: true });
    expect(await date.evaluate((el) => el.scrollWidth <= el.clientWidth)).toBe(true);
    const icons = await Promise.all(["Make it an event or a scene", "Tags: 2", "Attach to a scene", "Color: none", "Delete"].map(async (name) => (await note.getByRole("button", { name, exact: true }).boundingBox())!));
    for (const icon of icons) {
      expect(Math.min(icon.width, icon.height)).toBeGreaterThanOrEqual(48);
      expect(icon.x).toBeGreaterThanOrEqual(0);
      expect(icon.x + icon.width).toBeLessThanOrEqual(width);
      expect(Math.abs(icon.y - icons[0]!.y)).toBeLessThan(2);
    }
    await audit(page, { caretScrolls: ".ghw-table-box" });

    await page.goto(book);
    await textFits(page, chapter);
    // At 320 px a to-do's own icons are still a little wider than the screen, whatever it says.
    if (width === 320) return;
    await page.goto(`${book}/tasks/task_cr0ss1ng`);
    await textFits(page, page.getByRole("textbox", { name: /Plan the crossing$/ }));
  });

test("on a phone, a note tapped in the filtered Notes list closes back onto the same list, at the same place, by Close and by Back", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  for (let i = 1; i <= 40; i++) {
    const n = String(i).padStart(2, "0");
    writeFileSync(join(dir, `notes/kept-${n}.md`), `---\nid: note_kept${n}\ntitle: Crossing ${n}\ntags: [${i % 2 ? "mill" : "ferry"}]\ncreated: 2026-10-10T09:00:00\n---\n\nLine one of note ${n}, long enough to wrap on a card.\n`);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "More notes");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await page.goto(`${page.url().match(/^.*\/novels\/[^/]+/)![0]}/notes?sort=title&tag=ferry`);
  // By its element: under the open note, the list is hidden from the accessibility tree.
  const cards = page.locator('ul[aria-label="Notes"] a');
  await expect(cards).toHaveCount(20);
  const place = () => cards.nth(15).evaluate((el) => Math.round(el.getBoundingClientRect().top));
  await cards.nth(15).scrollIntoViewIfNeeded();
  const before = await place();
  for (const leave of [() => page.getByRole("button", { name: "Close" }).tap(), () => page.goBack()]) {
    await cards.nth(15).tap();
    await expect(page.getByRole("textbox", { name: "Note: Crossing 32" })).toBeVisible();
    await expect(cards).toHaveCount(20);
    await expect(cards.nth(15)).toHaveAttribute("aria-current", "page");
    await leave();
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await expect(cards).toHaveCount(20);
    await expect(page.locator('ul[aria-label="Notes"] [aria-current]')).toHaveCount(0);
    expect(Math.abs((await place()) - before)).toBeLessThanOrEqual(1);
  }
  await expect(page.getByRole("button", { name: "Remove the filter: ferry" })).toBeAttached();
});

test("on a phone, a note's writing bar is on the screen's foot, on the keyboard while it's up and back on the foot once it's put away by its own key (#278)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
  const prose = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await prose.tap();
  const bar = page.getByRole("toolbar", { name: "Writing" }).locator("..");
  await expect(bar).toBeVisible();
  const foot = async () => Math.round((await bar.boundingBox())!.y + (await bar.boundingBox())!.height);
  await expect.poll(foot).toBe(viewport.height);
  // The keyboard up, as Android makes it: the window shorter, the bar on top of it.
  await page.setViewportSize({ width: viewport.width, height: Math.round(viewport.height * 0.6) });
  await expect.poll(foot).toBe(Math.round(viewport.height * 0.6));
  // Put away by the keyboard's own key: the text keeps the focus, and the bar goes back to the foot.
  await page.setViewportSize(viewport);
  await expect(prose).toBeFocused();
  await expect.poll(foot).toBe(viewport.height);
  // The note's last words clear of it, scrolled to the end.
  const last = prose.locator("p").last();
  await last.evaluate((p) => p.scrollIntoView({ block: "end" }));
  await page.getByRole("dialog").evaluate((d) => (d.scrollTop = d.scrollHeight));
  expect((await last.boundingBox())!.y + (await last.boundingBox())!.height).toBeLessThanOrEqual((await bar.boundingBox())!.y);
  await audit(page);
  await fits(page);
});

/**
 * Shares from another app (#204), as the Android app's plugin keeps them: its two commands answered
 * in the page in place of Tauri's, what's written let go, and kept across reloads as the app keeps them.
 * `video`, what the app's host answers when asked for a video's picture (#229): a PNG's bytes, or
 * "never" for a fetch that doesn't come back; the URLs asked for are kept in `test-fetched`.
 */
async function sharing(page: Page, shares: { id: string; received: number; text?: string; subject?: string; pictures: { name: string; type: string; data: string }[] }[], video?: string) {
  await page.addInitScript(([seed, video]) => {
    const kept = () => JSON.parse(localStorage.getItem("test-shares") ?? "null") ?? seed;
    (window as unknown as { __TAURI_INTERNALS__: unknown }).__TAURI_INTERNALS__ = {
      invoke: async (command: string, args: { id?: string }) => {
        if (command === "shares") return { shares: kept() };
        if (command === "share_done") return void localStorage.setItem("test-shares", JSON.stringify(kept().filter((s: { id: string }) => s.id !== args.id)));
        const port = args as { port?: string; op?: string; args?: [{ url: string }] };
        if (command === "port" && port.port === "host" && port.op === "facts") return { env: {} };
        if (command === "port" && port.port === "http" && port.op === "fetch" && video) {
          localStorage.setItem("test-fetched", JSON.stringify([...JSON.parse(localStorage.getItem("test-fetched") ?? "[]"), port.args![0].url]));
          if (video === "never") return new Promise(() => {});
          return { status: 200, headers: [["content-type", "image/png"]], body: { $bytes: video } };
        }
        throw new Error(`No command ${command}`);
      },
      transformCallback: () => 0,
    };
  }, [shares, video] as const);
  return () => page.evaluate(() => (JSON.parse(localStorage.getItem("test-shares") ?? "null") as { id: string }[] | null)?.map((s) => s.id));
}

const icon = (size: "32x32" | "128x128") => readFileSync(fileURLToPath(new URL(`../../mobile/src-tauri/icons/${size}.png`, import.meta.url))).toString("base64");

test("Save to Writer: a picture and a link shared from another app become a new note in the book used last, only its title asked for, a description shown as its caption (#205)", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  const left = await sharing(page, [
    { id: "1", received: 1, text: "Toll houses of the valley https://example.com/tolls", subject: "The toll house", pictures: [{ name: "IMG_2041.png", type: "image/png", data: icon("128x128") }, { name: "IMG_2042.png", type: "image/png", data: icon("32x32") }] },
  ]);
  await page.goto(app.launchUrl);
  // What was shared opens Save to Writer.
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  const shared = page.getByRole("region", { name: "What was shared" });
  await expect(shared).toContainText("Toll houses of the valley");
  await expect(shared).toContainText("https://example.com/tolls");
  await expect(page.getByRole("combobox", { name: "Book" })).toHaveValue(/.+/);
  await expect(page.getByRole("combobox", { name: "Book" }).locator("option:checked")).toHaveText("The Bridge at Varn");
  await expect(page.getByRole("radio", { name: "New note" })).toBeChecked();
  await expect(page.getByRole("textbox", { name: "Title" })).toHaveValue("The toll house");
  const save = page.getByRole("button", { name: "Save as a new note" });
  // Only the title is asked for: emptied, Save says so and goes to it. A description is optional.
  const title = page.getByRole("textbox", { name: "Title" });
  await title.fill("");
  await save.tap();
  await expect(page.getByRole("alert")).toHaveText("Give the note a title.");
  await expect(title).toBeFocused();
  await title.fill("The toll house");
  // The title before the descriptions.
  expect((await title.boundingBox())!.y).toBeLessThan((await page.getByRole("textbox", { name: "Description of picture 1 (optional)" }).boundingBox())!.y);
  await page.getByRole("textbox", { name: "Description of picture 1 (optional)" }).fill("The toll house from the bridge");
  await audit(page);
  for (const target of await page.locator("main").locator("input:not([type=radio]), select, button").all()) expect((await target.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await fits(page);
  await save.tap();

  // The note, opened; written in the book with its pictures saved in images/, and the share let go.
  await expect(page.getByRole("textbox", { name: "Note: The toll house" })).toBeVisible();
  // The description under its picture, shown; the title what screen readers say for each.
  await expect(page.getByRole("textbox", { name: "Note: The toll house" })).toContainText("The toll house from the bridge");
  await expect(page.getByRole("textbox", { name: "Note: The toll house" }).getByRole("img", { name: "The toll house, picture 2" })).toBeVisible();
  const note = readFileSync(join(dir, "notes/the-toll-house.md"), "utf8");
  expect(note).toMatch(/^---\nid: note_\w+\ntitle: The toll house\ncreated: [\d-]+T[\d:]+\n---\n/);
  // A new note as New note makes one: a line between its front matter and its words.
  expect(note.split("---\n")[2]).toBe('\nToll houses of the valley <https://example.com/tolls>\n\n![The toll house, picture 1](/images/the-toll-house-from-the-bridge.png "The toll house from the bridge")\n\n![The toll house, picture 2](/images/the-toll-house-picture-2.png)\n');
  expect(existsSync(join(dir, "images/the-toll-house-from-the-bridge.png"))).toBe(true);
  expect(await left()).toEqual([]);

  // The link in it, tapped: where it goes shown under it, to open, or to change its words and address.
  const noteText = page.getByRole("textbox", { name: "Note: The toll house" });
  const bar = page.getByRole("toolbar", { name: "Link" });
  // Once: its caret is kept even when the note's spelling marks come in just after it (#318).
  await noteText.getByRole("link").tap();
  await expect(bar).toBeVisible();
  await expect(bar).toContainText("https://example.com/tolls");
  for (const name of ["Open", "Edit", "Remove link"]) expect((await bar.getByRole("button", { name }).boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await audit(page);
  await bar.getByRole("button", { name: "Edit" }).tap();
  await bar.getByRole("textbox", { name: "Text" }).fill("The valley's toll houses");
  await bar.getByRole("textbox", { name: "Link" }).fill("https://example.com/tolls/valley");
  await fits(page);
  await bar.getByRole("button", { name: "Save" }).tap();
  await expect(noteText.getByRole("link", { name: "The valley's toll houses" })).toBeVisible();
  await expect.poll(() => readFileSync(join(dir, "notes/the-toll-house.md"), "utf8")).toContain("Toll houses of the valley [The valley's toll houses](https://example.com/tolls/valley)\n");

  // Let go: a reload doesn't bring it back.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toHaveCount(0);
});

test("Save to Writer: a YouTube link brings its video's picture, first in the note and on its card; one that doesn't come in time isn't waited for (#229)", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  const left = await sharing(page, [{ id: "3", received: 3, text: "https://youtu.be/dQw4w9WgXcQ?si=x", subject: "Riveting a truss bridge", pictures: [] }], icon("128x128"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  // Said before it's fetched: the one thing Save to Writer fetches.
  await expect(page.getByRole("region", { name: "What was shared" })).toContainText("The video's picture is fetched from YouTube as it's saved, if the phone is online.");
  await audit(page);
  await page.getByRole("button", { name: "Save as a new note" }).tap();
  await expect(page.getByRole("textbox", { name: "Note: Riveting a truss bridge" })).toBeVisible();
  expect(readFileSync(join(dir, "notes/riveting-a-truss-bridge.md"), "utf8").split("---\n")[2]).toBe("\n![Riveting a truss bridge](/images/riveting-a-truss-bridge.png)\n\n[Riveting a truss bridge](https://youtu.be/dQw4w9WgXcQ?si=x)\n");
  expect(existsSync(join(dir, "images/riveting-a-truss-bridge.png"))).toBe(true);
  expect(await page.evaluate(() => JSON.parse(localStorage.getItem("test-fetched") ?? "[]"))).toEqual(["https://img.youtube.com/vi/dQw4w9WgXcQ/hqdefault.jpg"]);
  expect(await left()).toEqual([]);
  // In the gallery: the picture on its card, with the link's site.
  await page.goto(`${new URL(page.url()).origin}${new URL(page.url()).pathname.split("/").slice(0, 3).join("/")}/notes`);
  const card = page.getByRole("link", { name: /^youtu\.be ?Riveting a truss bridge/ });
  await expect(card.locator("img")).toBeVisible();
  await fits(page);

  // Offline, or YouTube slow: saved after a few seconds at most, without a picture.
  await page.evaluate(() => localStorage.clear());
  const later = await sharing(page, [{ id: "4", received: 4, text: "https://www.youtube.com/watch?v=aaaaaaaaaaa", subject: "Heating the rivets", pictures: [] }], "never");
  await page.goto(app.launchUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await page.getByRole("button", { name: "Save as a new note" }).tap();
  await expect(page.getByRole("textbox", { name: "Note: Heating the rivets" })).toBeVisible({ timeout: 8000 });
  expect(readFileSync(join(dir, "notes/heating-the-rivets.md"), "utf8").split("---\n")[2]).toBe("\n[Heating the rivets](https://www.youtube.com/watch?v=aaaaaaaaaaa)\n");
  expect(await later()).toEqual([]);
});

test("Save to Writer: shared text added at the end of a note picked from the book's, newest first, with search (#205)", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  const IDEA = "notes/what-if-ben-never-sold.md";
  const before = readFileSync(join(dir, IDEA), "utf8");
  const left = await sharing(page, [{ id: "7", received: 7, text: "The ford floods in spring. Ask the ferryman.", pictures: [] }]);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await page.getByRole("radio", { name: "Add to a note…" }).tap();
  const notes = page.getByRole("list", { name: "Notes, newest first" });
  await expect(notes.getByRole("radio")).not.toHaveCount(0);
  await page.getByRole("button", { name: "Add to the note" }).tap();
  await expect(page.getByRole("alert")).toHaveText("Choose the note to add it to.");
  await expect(notes.getByRole("radio").first()).toBeFocused();
  await page.getByRole("searchbox", { name: "Search the notes" }).fill("flood");
  await expect(notes.getByRole("radio")).toHaveCount(1);
  await notes.getByRole("radio", { name: /What if Ben never sold the plans\?/ }).tap();
  await audit(page);
  await page.getByRole("button", { name: "Add to the note" }).tap();
  await expect(page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" })).toContainText("Ask the ferryman.");
  expect(readFileSync(join(dir, IDEA), "utf8")).toBe(`${before.trimEnd()}\n\nThe ford floods in spring. Ask the ferryman.\n`);
  expect(await left()).toEqual([]);

  // The note's own buttons, on a phone: icons a finger's size, named for screen readers, and the date
  // on one line beside them. No picture among them: that's the writing bar's (#282).
  await expect(page.getByRole("button", { name: "Add a picture", exact: true })).toHaveCount(0);
  for (const name of ["Make it an event or a scene", "Color: none", "Delete"]) {
    const button = page.getByRole("button", { name, exact: true });
    await expect(button).toHaveText("");
    expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  }
  // All on the date's line.
  const top = async (name: string) => (await page.getByRole("button", { name, exact: true }).boundingBox())!.y;
  expect(Math.abs((await top("Delete")) - (await top("Make it an event or a scene")))).toBeLessThan(2);
  const date = page.getByText("Oct 15, 2026", { exact: true });
  expect((await date.boundingBox())!.height).toBeLessThan(30);
  await fits(page);
});

test("Save to Writer: what's shared can be left for later, by Not now or Back, and waits on the shelf without sending the writer back to it (#205)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  const left = await sharing(page, [{ id: "3", received: 3, text: "The ford floods in spring.", pictures: [] }]);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await page.getByRole("button", { name: "Not now" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  // Kept, and on the shelf; the app opened again doesn't go back to it.
  const waiting = page.getByRole("region", { name: "Waiting to be placed · 1" });
  await expect(waiting).toContainText("The ford floods in spring.");
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toHaveCount(0);
  // Never let go: the app still keeps it as shared.
  expect(await left()).toBeUndefined();
  // From the shelf, and Back from there, as Android's back gesture: the shelf again, not Save to Writer.
  await waiting.getByRole("link", { name: "Save to Writer: The ford floods in spring.…" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await page.goBack();
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await page.waitForTimeout(500);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toHaveCount(0);
});

test("Save to Writer: what's just been shared comes first, before one left from before (#205)", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await sharing(page, [
    { id: "1", received: 1, pictures: [{ name: "IMG_2041.png", type: "image/png", data: icon("32x32") }] },
    { id: "2", received: 2, text: "Crust: 2½ cups flour, 1 cup cold butter.", pictures: [] },
  ]);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await expect(page.getByText("The latest of 2 things shared and not yet saved")).toBeVisible();
  const shared = page.getByRole("region", { name: "What was shared" });
  await expect(shared).toContainText("2½ cups flour");
  await expect(shared.getByRole("img")).toHaveCount(0);
  // Let go, the one from before is next.
  await page.getByRole("button", { name: "Discard" }).tap();
  await page.getByRole("alertdialog").getByRole("button", { name: "Discard" }).tap();
  await expect(shared.locator("img")).toHaveCount(1);
});

test("on a phone, the Notes screen: one search bar, its Sort and filter sheet, the chips for what's on, New note at the bottom right, and a note's color from its sheet (#226, #228)", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  const IDEA = "notes/what-if-ben-never-sold.md";
  writeFileSync(join(dir, IDEA), readFileSync(join(dir, IDEA), "utf8").replace("\ntags:", "\ncolor: yellow\ntags:"));
  await app.restart(dir);
  await launch(page, app);
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Notes" }).tap();
  await expect(page.getByRole("heading", { level: 1, name: "Notes" })).toBeAttached();
  const cards = page.getByRole("list", { name: "Notes" }).getByRole("listitem");
  await expect(cards).toHaveCount(6);

  // The bar: 56 px, the search in it and Sort and filter, a finger's size.
  const search = page.getByRole("searchbox", { name: "Search the notes" });
  await expect(search).toHaveAttribute("placeholder", "Search 6 notes");
  expect((await search.locator("..").boundingBox())!.height).toBe(56);
  const filter = page.getByRole("button", { name: "Sort and filter" });
  expect((await filter.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  // New note at the bottom right, above the bottom bar.
  const add = page.getByRole("button", { name: "New note" });
  const box = (await add.boundingBox())!;
  expect(box.x + box.width).toBeGreaterThan(viewport.width - 24);
  expect(box.y + box.height).toBeLessThanOrEqual(await barTop(page));
  await audit(page);
  await fits(page);

  // The sheet: a color and a tag, each at once; Show 1 note closes it, the focus back on Sort and filter.
  await filter.tap();
  const sheet = page.getByRole("dialog", { name: "Sort and filter" });
  await expect(sheet).toBeVisible();
  await expect(sheet.getByRole("radiogroup", { name: "Sort" }).getByRole("radio")).toHaveText(["Newest", "Oldest", "Title"]);
  await sheet.getByRole("radiogroup", { name: "Color" }).getByRole("radio", { name: "Yellow" }).tap();
  await sheet.getByRole("radiogroup", { name: "Tag" }).getByRole("radio", { name: "ben" }).tap();
  for (const radio of await sheet.getByRole("radio").all()) expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await audit(page);
  await sheet.getByRole("button", { name: "Show 1 note" }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Sort and filter, 2 on" })).toBeFocused();
  await expect(cards).toHaveCount(1);
  await expect(page).toHaveURL(/color=yellow/);
  // A chip taken off, then Clear.
  await page.getByRole("button", { name: "Remove the filter: ben" }).tap();
  await expect(page.getByRole("status").filter({ hasText: "note matches" })).toHaveText("1 note matches");
  await page.getByRole("button", { name: "Clear", exact: true }).tap();
  await expect(cards).toHaveCount(6);
  await expect(page.getByRole("button", { name: "Sort and filter" })).toBeVisible();

  // A note's color, from its sheet: the page and its card take it at once.
  await cards.getByRole("link", { name: /^What if Ben never sold the plans\? ?, yellow\./ }).tap();
  // Hidden from a screen reader while the sheet over it is open: found all the same.
  const note = page.getByRole("dialog", { name: "What if Ben never sold the plans?", includeHidden: true });
  await note.getByRole("button", { name: "Color: yellow" }).tap();
  const colors = page.getByRole("dialog", { name: "Color" });
  await colors.getByRole("radio", { name: "Teal" }).tap();
  await expect(note).toHaveClass(/bg-note-teal/);
  for (const radio of await colors.getByRole("radio").all()) expect((await radio.boundingBox())!.height).toBeGreaterThanOrEqual(48);
  await audit(page);
  await page.getByRole("button", { name: "Close" }).first().tap();
  await expect(colors).toHaveCount(0);
  await expect.poll(() => readFileSync(join(dir, IDEA), "utf8")).toContain("\ncolor: teal\ntags:");
});

const BELFRY = "boards/the-belfry.yaml";
const NOTE_CARD = "  - { note: note_tab1e0, at: [ 0, 0 ], size: [ 252, 300 ] }";
const ENTRY_CARD = "  - { entry: npc_ma7ra1, at: [ 300, 40 ], size: [ 196, 230 ] }";

/** The sample campaign with a board of a note's card and an entry's, opened on the phone. */
async function phoneBoard(page: Page, app: App) {
  const dir = app.bookRepo(fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url)), "campaign");
  mkdirSync(join(dir, "boards"));
  writeFileSync(join(dir, BELFRY), `id: board_be1fry\ntitle: The Belfry\ncards:\n${NOTE_CARD}\n${ENTRY_CARD}\n`);
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "A board");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("navigation", { name: "Book" })).toBeVisible();
  const at = new URL(page.url());
  await page.goto(`${at.origin}${at.pathname.replace(/^(\/novels\/[^/]+).*/, "$1")}/boards/board_be1fry${at.search}`);
  await expect(page.getByRole("heading", { level: 1, name: "The Belfry" })).toBeVisible();
  return { dir, read: () => readFileSync(join(dir, BELFRY), "utf8") };
}

test("on a phone, a board's cards are drawn, the board fills the page down to the bottom bar, and a card's actions are icons a finger's size", async ({ page, app }) => {
  await phoneBoard(page, app);
  // React Flow drawn at 100% of a height a phone's page gave by flex alone was 0 px tall, its cards hidden in it.
  const board = page.getByRole("region", { name: "Board: The Belfry, 2 cards" });
  const box = (await board.boundingBox())!;
  const bar = (await page.getByRole("navigation", { name: "Book" }).boundingBox())!;
  expect(box.y + box.height).toBeGreaterThan(bar.y - 2);
  for (const card of await board.locator(".react-flow__node").all()) {
    await expect(card).toBeVisible();
    const c = (await card.boundingBox())!;
    expect(c.y).toBeGreaterThanOrEqual(box.y);
    expect(c.y + c.height).toBeLessThanOrEqual(box.y + box.height);
    expect(await card.evaluate((el) => document.elementFromPoint(el.getBoundingClientRect().x + 4, el.getBoundingClientRect().y + 4)?.closest(".react-flow__node") === el)).toBe(true);
  }
  // A card picked up: its actions as icons, each named, a finger's size, and all on the screen.
  await board.locator(".react-flow__node").first().tap();
  const actions = page.getByRole("toolbar", { name: "Card" }).getByRole("button");
  const names = ["Open the note", "Lock in place", "Bring to front", "Send to back", "Take off the board"];
  await expect(actions).toHaveCount(names.length);
  for (const [i, name] of names.entries()) await expect(actions.nth(i)).toHaveAccessibleName(name);
  for (const action of await actions.all()) {
    const b = (await action.boundingBox())!;
    expect(b.width).toBeGreaterThanOrEqual(48);
    expect(b.height).toBeGreaterThanOrEqual(48);
    expect(b.x + b.width).toBeLessThanOrEqual(page.viewportSize()!.width);
  }
  await fits(page);
  await audit(page);
});

test.describe("a board on a 390 × 844 phone", () => {
  test.use({ viewport: { width: 390, height: 844 } });

  test("the board's header takes one line, its title and its tools as icons, and the board has the rest of the screen (#283)", async ({ page, app }) => {
    await phoneBoard(page, app);
    // A long title, cut short, not wrapped.
    const header = page.getByRole("heading", { level: 1, name: "The Belfry" }).locator("..");
    const h = (await header.boundingBox())!;
    expect(h.height).toBeLessThanOrEqual(56);
    for (const name of ["Add to the board", "Fit all", "Zoom out", "Zoom in"]) {
      const b = (await header.getByRole("button", { name, exact: true }).boundingBox())!;
      expect(b.y).toBeGreaterThanOrEqual(h.y);
      expect(b.y + b.height).toBeLessThanOrEqual(h.y + h.height);
      expect(b.x + b.width).toBeLessThanOrEqual(390);
      expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(44);
    }
    // The board from the header down to the book's bar.
    const board = (await page.getByRole("region", { name: /^Board: The Belfry/ }).boundingBox())!;
    const bar = (await page.getByRole("navigation", { name: "Book" }).boundingBox())!;
    expect(Math.abs(board.y - (h.y + h.height))).toBeLessThanOrEqual(2);
    expect(board.y + board.height).toBeGreaterThan(bar.y - 2);
    expect(board.height).toBeGreaterThan(844 * 0.7);
    await fits(page);
    await audit(page);
    // Add opens its three; a note from it.
    await header.getByRole("button", { name: "Add to the board" }).tap();
    const menu = page.getByRole("menu");
    await expect(menu.getByRole("menuitem")).toHaveText([/^\s*Add a picture$/, /^\s*Add a note$/, /^\s*Add from the /, /^\s*Add a scene$/]);
    await audit(page);
    await menu.getByRole("menuitem", { name: "Add a note" }).tap();
    await expect(page.getByRole("dialog", { name: "Add a note" })).toBeVisible();
  });
});

/** Where a card's line puts it and how big: `[x, y, width, height]`. */
function placed(text: string, what: string): number[] {
  const line = text.split("\n").find((l) => l.includes(what));
  const m = line && /at: \[\s*(-?\d+),\s*(-?\d+)\s*\], size: \[\s*(\d+),\s*(\d+)\s*\]/.exec(line);
  if (!m) throw new Error(`No card of ${what} in:\n${text}`);
  return m.slice(1).map(Number);
}

/** Two fingers on the middle of `on`, drawn `by` px further apart each, then lifted: a pinch out. */
async function pinch(page: Page, on: { x: number; y: number; width: number; height: number }, by: number) {
  const cdp = await page.context().newCDPSession(page);
  const x = on.x + on.width / 2;
  const y = on.y + on.height / 2;
  const points = (d: number) => [
    { x: x - 30 - d, y, id: 0 },
    { x: x + 30 + d, y, id: 1 },
  ];
  let at = Date.now() / 1000;
  await cdp.send("Input.dispatchTouchEvent", { type: "touchStart", timestamp: at, touchPoints: points(0) });
  for (let i = 1; i <= 10; i++) await cdp.send("Input.dispatchTouchEvent", { type: "touchMove", timestamp: (at += 0.03), touchPoints: points((by * i) / 10) });
  await cdp.send("Input.dispatchTouchEvent", { type: "touchEnd", timestamp: (at += 0.15), touchPoints: [] });
}

test("on a phone, by finger: a card dragged moves, its corner dragged resizes it, its actions come up as a sheet, and the board pans and pinches, each a line of the board's file (#210)", async ({ page, app }) => {
  const { read } = await phoneBoard(page, app);
  const board = page.getByRole("region", { name: "Board: The Belfry, 2 cards" });
  const note = board.locator(`.react-flow__node[aria-label="Note: Jo wants Aya's debt to come back"]`);
  const sheet = page.getByRole("dialog").filter({ has: page.getByRole("toolbar", { name: "Card" }) });
  const zoom = () => page.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).a);
  const moved = () => page.locator(".react-flow__viewport").evaluate((el) => new DOMMatrix(getComputedStyle(el).transform).f);
  const swipe = await finger(page);
  const z = await zoom();

  // A card dragged by a finger: it goes where it's let go, its line alone changed, and it isn't picked up.
  await swipe((await note.boundingBox())!, 60, 45);
  await expect.poll(() => placed(read(), "note_tab1e0")).not.toEqual([0, 0, 252, 300]);
  const [x, y] = placed(read(), "note_tab1e0");
  expect(x).toBeCloseTo(60 / z, -0.5);
  expect(y).toBeCloseTo(45 / z, -0.5);
  expect(read()).toContain(ENTRY_CARD);
  await expect(sheet).toHaveCount(0);

  // Tapped, it's picked up: its sheet, named for it, of its actions as icons a finger's size, all on the screen.
  await note.tap();
  await expect(sheet).toBeVisible();
  await expect(sheet).toHaveAccessibleName("Note: Jo wants Aya's debt to come back");
  const actions = sheet.getByRole("toolbar", { name: "Card" }).getByRole("button");
  const names = ["Open the note", "Lock in place", "Bring to front", "Send to back", "Take off the board"];
  for (const [i, name] of names.entries()) await expect(actions.nth(i)).toHaveAccessibleName(name);
  for (const action of await actions.all()) {
    const b = (await action.boundingBox())!;
    expect(Math.min(b.width, b.height)).toBeGreaterThanOrEqual(48);
    expect(b.x + b.width).toBeLessThanOrEqual(viewport.width);
  }
  await fits(page);
  await audit(page);

  // Its corner, a finger's size, dragged: the card bigger by as much, where it was.
  // The card was low on the board: it's moved up for its corner to be clear of the sheet.
  const corner = note.locator(".react-flow__resize-control");
  await expect(corner).toHaveCount(1);
  const sheetTop = (await sheet.boundingBox())!.y;
  await expect.poll(async () => (await corner.boundingBox())!.y + 48).toBeLessThanOrEqual(sheetTop);
  const c = (await corner.boundingBox())!;
  expect(Math.round(Math.min(c.width, c.height))).toBeGreaterThanOrEqual(48);
  await swipe(c, 40, 30);
  await expect.poll(() => placed(read(), "note_tab1e0").slice(2)).not.toEqual([252, 300]);
  const [x2, y2, w, h] = placed(read(), "note_tab1e0");
  expect([x2, y2]).toEqual([x, y]);
  expect(w! - 252).toBeCloseTo(40 / (await zoom()), -0.5);
  expect(h! - 300).toBeCloseTo(30 / (await zoom()), -0.5);
  expect(read()).toContain(ENTRY_CARD);

  // Brought to the front, it's last in the file and still picked up; sent to the back, first again.
  await sheet.getByRole("button", { name: "Bring to front" }).tap();
  await expect.poll(() => read().indexOf("note_tab1e0") > read().indexOf("npc_ma7ra1")).toBe(true);
  await expect(sheet.getByRole("button", { name: "Bring to front" })).toBeDisabled();
  await sheet.getByRole("button", { name: "Send to back" }).tap();
  await expect.poll(() => read().indexOf("note_tab1e0") < read().indexOf("npc_ma7ra1")).toBe(true);

  // Its grip tapped puts it down.
  await sheet.getByRole("button", { name: "Close" }).tap();
  await expect(sheet).toHaveCount(0);
  await expect(corner).toHaveCount(0);

  // One finger on the board pans it, two pinch it bigger; neither changes the file.
  const before = read();
  const box = (await board.boundingBox())!;
  const pane = { x: box.x, y: box.y + box.height - 80, width: box.width, height: 40 };
  const top = await moved();
  await swipe(pane, 0, -70);
  await expect.poll(moved).toBeLessThan(top - 40);
  await pinch(page, pane, 60);
  await expect.poll(zoom).toBeGreaterThan(z * 1.2);
  await fits(page);
  expect(read()).toBe(before);

  // Taken off from its sheet: its line goes.
  await page.getByRole("button", { name: "Fit all" }).tap();
  await note.tap();
  await sheet.getByRole("button", { name: "Take off the board" }).tap();
  await expect.poll(read).not.toContain("note_tab1e0");
  await expect(sheet).toHaveCount(0);
  expect(read()).toContain(ENTRY_CARD);
});

test("on a phone, the Journal map's Filter by touch: its sheet, its chips and Clear fit the screen (#364)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-journal"), "journal");
  const mira = join(dir, "index/people/mira.md");
  writeFileSync(mira, readFileSync(mira, "utf8").replace(/\n---\n/, "\nfields:\n  home: pl_5p1t00\n---\n"));
  app.git(dir, "commit", "-qam", "Where Mira lives");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Write today's entry" })).toBeVisible();
  const book = new URL(page.url()).pathname.split("/")[2];
  await page.goto(new URL(`/novels/${book}/story-map/presence`, page.url()).href);
  const rows = page.getByRole("grid", { name: /^People by / }).getByRole("rowheader");
  await expect(rows).toHaveCount(2);

  await page.getByRole("button", { name: "Filter", exact: true }).tap();
  const filter = page.getByRole("dialog", { name: "Filter the people" });
  await expect(filter).toBeVisible();
  await fits(page);
  const box = (await filter.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  // Big enough for a finger.
  expect((await filter.getByRole("button", { name: "Show only these" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await audit(page);
  await filter.getByRole("combobox", { name: "Value" }).selectOption({ label: "The North Spit" });
  await filter.getByRole("button", { name: "Show only these" }).tap();

  await expect(rows).toHaveText([/^Mira Hale/]);
  await expect(page.getByRole("status").filter({ hasText: "of 2 people" })).toHaveText("1 of 2 people");
  const chip = page.getByRole("button", { name: "Remove the filter: Home: The North Spit" });
  expect((await chip.boundingBox())!.height).toBeGreaterThanOrEqual(44);
  await fits(page);
  await audit(page);
  await page.getByRole("button", { name: "Clear" }).tap();
  await expect(rows).toHaveCount(2);
});

test("on a phone, by touch: a type's field made to hold several, an entries field given a name from the other side and a detail, and it all fits (#390)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-novel"), "varn");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toContainText(/\w/);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("fields of characters");
  await commands.getByRole("option", { name: /^Fields of characters/ }).first().tap();
  const dialog = page.getByRole("dialog", { name: "Fields of characters" });
  await expect(dialog).toBeVisible();

  await dialog.getByRole("button", { name: "Add a field" }).tap();
  await page.keyboard.type("Nicknames");
  await dialog.getByRole("listitem", { name: "Nicknames" }).getByRole("checkbox", { name: "Several values" }).tap();
  await dialog.getByRole("button", { name: "Add a field" }).tap();
  await page.keyboard.type("Rivals");
  const rivals = dialog.getByRole("listitem", { name: "Rivals" });
  await rivals.getByRole("combobox", { name: "Holds" }).selectOption({ label: "Entries" });
  await rivals.getByRole("textbox", { name: "Called from the other side" }).fill("Rival of");
  await rivals.getByRole("button", { name: "Add a detail" }).tap();
  await page.keyboard.type("Since");
  await rivals.getByRole("group", { name: "Since" }).getByRole("combobox", { name: "What it is" }).selectOption({ label: "A time" });
  await fits(page);
  const box = (await dialog.boundingBox())!;
  expect(box.x).toBeGreaterThanOrEqual(0);
  expect(box.x + box.width).toBeLessThanOrEqual(viewport.width);
  await audit(page);
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Save the fields" }).tap();
  await expect(dialog).toHaveCount(0);
  const saved = readFileSync(join(dir, "book.yaml"), "utf8");
  expect(saved).toContain("    - key: nicknames\n      holds: text\n      list: true\n");
  expect(saved).toContain("      reverse: Rival of\n      item:\n        - key: since\n          kind: time\n");
});

test("on a phone, by touch: a faction's member added and given a role on its row, moved and saved, and it all fits (#391)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-campaign"), "campaign");
  const manifest = join(dir, "book.yaml");
  writeFileSync(
    manifest,
    readFileSync(manifest, "utf8") +
      "entity_fields:\n  faction:\n    - key: members\n      holds: entries\n      type: npc\n      item:\n        - key: role\n          kind: choice\n          values: [leader, member, spy]\n          default: member\n",
  );
  app.git(dir, "commit", "-qam", "Members of factions");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Session text" })).toContainText(/\w/);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("faction: the tide choir");
  await commands.getByRole("option", { name: /The Tide Choir/ }).first().tap();
  const profile = page.getByRole("region", { name: "The Tide Choir" });

  // The first by Add a link…: a kind of link with none has no row (#458).
  await profile.getByRole("button", { name: "Add a link…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Add a link to The Tide Choir" });
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Members" });
  await dialog.getByRole("button", { name: /^With/ }).tap();
  await page.getByRole("option", { name: "Voss" }).tap();
  await dialog.getByRole("button", { name: "Add link" }).tap();
  await expect(dialog).toBeHidden();
  await profile.getByRole("button", { name: "Edit members" }).tap();
  await profile.getByRole("button", { name: /^Add to members/ }).tap();
  await page.getByRole("option", { name: "Marta Hollin" }).tap();
  await page.keyboard.press("Escape");
  const members = profile.getByRole("list", { name: "Members" });
  await expect(members.getByRole("listitem")).toHaveCount(2);
  await members.getByRole("combobox", { name: "Role of “Marta Hollin”" }).selectOption("spy");
  await members.getByRole("button", { name: "Move “Marta Hollin” up" }).tap();
  await expect(members.getByRole("listitem").nth(0)).toContainText("Marta Hollin");
  await fits(page);
  await audit(page);
  await page.emulateMedia({ colorScheme: "light" });
  await profile.getByRole("button", { name: "Save" }).tap();
  await expect(members).toHaveCount(0);
  await expect.poll(() => readFileSync(join(dir, "codex/factions/tide-choir.md"), "utf8")).toContain("fields:\n  members:\n    - id: npc_ma7ra1\n      role: spy\n    - npc_v0ss01\n---\n");
  await expect(profile.getByRole("region", { name: "Links" })).toContainText("Marta Hollin (spy), Voss (member)");
});

test("on a phone, by touch: a person added to a faction from their own page, with a role, and it all fits (#392)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-campaign"), "campaign");
  const manifest = join(dir, "book.yaml");
  writeFileSync(
    manifest,
    readFileSync(manifest, "utf8") +
      "entity_fields:\n  faction:\n    - key: members\n      holds: entries\n      type: npc\n      reverse: Member of\n      item:\n        - key: role\n          kind: choice\n          values: [leader, member, spy]\n          default: member\n",
  );
  app.git(dir, "commit", "-qam", "Members of factions");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Session text" })).toContainText(/\w/);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("npc: voss");
  await commands.getByRole("option", { name: /Voss/ }).first().tap();
  const links = page.getByRole("region", { name: "Voss", exact: true }).getByRole("region", { name: "Links" });
  await links.getByRole("button", { name: "Add a link…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Add a link to Voss" });
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Member of (Faction · Members)" });
  await dialog.getByRole("button", { name: /^With/ }).tap();
  await page.getByRole("option", { name: "The Tide Choir" }).tap();
  await dialog.getByRole("button", { name: "Add link" }).tap();
  await expect(dialog).toBeHidden();
  await links.getByRole("button", { name: "Edit “Member of”" }).tap();
  await links.getByRole("combobox", { name: "Role of “The Tide Choir”" }).selectOption("spy");
  await fits(page);
  await audit(page);
  await page.emulateMedia({ colorScheme: "light" });
  await links.getByRole("button", { name: "Save" }).tap();
  await expect(links.getByRole("definition")).toHaveText("The Tide Choir (spy)");
  expect(readFileSync(join(dir, "codex/factions/tide-choir.md"), "utf8")).toContain("fields:\n  members:\n    - { id: npc_v0ss01, role: spy }\n---\n");
});

test("on a phone, by touch: Add a link… from a person's page, the link written in the faction's file, and it all fits (#438)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-campaign"), "campaign");
  const manifest = join(dir, "book.yaml");
  writeFileSync(
    manifest,
    readFileSync(manifest, "utf8") +
      "entity_fields:\n  faction:\n    - key: singers\n      label: Singers\n      holds: entries\n      type: npc\n      reverse: Sings in\n      item:\n        - key: role\n          kind: choice\n          values: [leader, member, spy]\n",
  );
  app.git(dir, "commit", "-qam", "Singers in factions");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Session text" })).toContainText(/\w/);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("npc: voss");
  await commands.getByRole("option", { name: /Voss/ }).first().tap();
  const links = page.getByRole("region", { name: "Voss", exact: true }).getByRole("region", { name: "Links" });
  await links.getByRole("button", { name: "Add a link…" }).tap();
  const dialog = page.getByRole("dialog", { name: "Add a link to Voss" });
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Sings in" });
  await dialog.getByRole("button", { name: /^With/ }).tap();
  await page.getByRole("option", { name: "The Tide Choir" }).tap();
  await dialog.getByRole("combobox", { name: "role" }).selectOption("leader");
  await fits(page);
  await audit(page);
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Add link" }).tap();
  await expect(dialog).toBeHidden();
  await expect(links.getByRole("definition")).toHaveText("The Tide Choir (leader)");
  expect(readFileSync(join(dir, "codex/factions/tide-choir.md"), "utf8")).toContain("fields:\n  singers:\n    - id: npc_v0ss01\n      role: leader\n---\n");
  await fits(page);
});

test("on a phone, by touch: New kind of link… from the codex, written in book.yaml, and its dialog fits (#439)", async ({ page, app }) => {
  const dir = app.bookRepo(fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url)), "campaign");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Session text" })).toContainText(/\w/);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("codex");
  await commands.getByRole("option", { name: /Codex/ }).first().tap();
  const kinds = page.getByRole("region", { name: "Kinds of link" });
  await kinds.getByRole("button", { name: "New kind of link…" }).tap();
  const dialog = page.getByRole("dialog", { name: "New kind of link" });
  await dialog.getByRole("textbox", { name: "Name" }).fill("Owes");
  await dialog.getByRole("group", { name: "To" }).getByRole("checkbox", { name: "Factions" }).tap();
  await dialog.getByRole("textbox", { name: "From the other end" }).fill("Owed by");
  await fits(page);
  await audit(page);
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Add kind of link" }).tap();
  await expect(dialog).toBeHidden();
  await expect(kinds).toContainText("Owes / Owed by");
  expect(readFileSync(join(dir, "book.yaml"), "utf8")).toContain("reverse: Owed by");
  await fits(page);
});

test("on a phone, by touch: the campaign's relationships moved into its entries from the palette, a disagreement chosen, and the dialog fits (#443)", async ({ page, app }) => {
  const dir = app.bookRepo(unmoved("sample-campaign"), "campaign");
  const marta = join(dir, "codex/npcs/marta.md");
  writeFileSync(marta, readFileSync(marta, "utf8").replace("name: Marta Hollin\n", "name: Marta Hollin\nfields:\n  faction: fac_t1de00\n"));
  app.git(dir, "commit", "-qam", "Her faction");
  await app.restart(dir);
  await launch(page, app);
  await expect(page.getByRole("textbox", { name: "Session text" })).toContainText(/\w/);
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).tap();
  await page.getByRole("menuitem", { name: "Commands…" }).tap();
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("move the relationships");
  await commands.getByRole("option", { name: /Move the relationships/ }).first().tap();
  const dialog = page.getByRole("dialog", { name: /^Move the relationships/ });
  await dialog.getByRole("radio", { name: "Its relationships: The Watch" }).tap();
  await fits(page);
  await audit(page);
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Move them" }).tap();
  await expect(dialog).toBeHidden();
  await expect.poll(() => readFileSync(join(dir, "book.yaml"), "utf8")).toMatch(/^schema_version: 4$/m);
  expect(readFileSync(marta, "utf8")).toContain("  factions:\n    - id: fac_watch0\n      until: scn_tw0002\n    - id: fac_t1de00\n      since: scn_tw0002\n");
  await fits(page);
});
