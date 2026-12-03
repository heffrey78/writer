import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, palette, textOpened, selectionSettled, test, type App } from "./fixtures.ts";

/** A session's prep and its notes from the table (#42, D23): a new session starts with a scene, Prep, from the Campaign's template, and a note made in play is pinned to the scene. */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Right sidebar" });

async function open(page: Page, app: App) {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await textOpened(page.getByRole("textbox", { name: "Session text" }));
  // Nothing yet, for a file still to be written.
  return (path: string) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path), "utf8") : "");
}

test("a new session starts with one scene, Prep, empty, and a note from the table is pinned to the scene, ready to type", async ({ page, app }) => {
  const read = await open(page, app);

  // From the palette, after the session the caret is in.
  await page.getByRole("tree").getByRole("treeitem", { name: /^Session 2/ }).click();
  const text = page.getByRole("textbox", { name: "Session text" });
  await text.getByText(/^In the belfry/).click();
  await selectionSettled(page);
  await palette(page, "new session");
  await page.getByRole("dialog", { name: "New session" }).getByRole("textbox", { name: "Title" }).fill("Session 3");
  await page.keyboard.press("Enter");
  const folder = "sessions/01-the-drowned-bell/03-session-3";
  await expect.poll(() => read(`${folder}/_session.yaml`)).toMatch(/^id: ses_[0-9a-z]{6}\ntitle: Session 3\nstatus: planned\nscenes:\n {2}- scn_[0-9a-z]{6}\n$/);
  const file = `${folder}/01-prep.md`;
  // Empty: the game master's prep is their own, no headings to clear first. Polled too: the
  // change writes its files one by one, the session's before its scene's.
  await expect.poll(() => read(file)).toMatch(/^---\nid: scn_[0-9a-z]{6}\ntitle: Prep\nstatus: planned\n---\n$/);
  // It opens on its own.
  await expect(page.getByRole("heading", { level: 1, name: "Session 3" })).toBeVisible();
  const session = page.getByRole("textbox", { name: "Session text" });
  await expect(session.getByRole("heading")).toHaveCount(0);

  // In play: one action, and the caret is in a note on the scene, pinned on top of its notes.
  await session.click();
  await selectionSettled(page);
  await palette(page, "note from the table");
  const note = page.getByRole("textbox", { name: "Note: At the table: Prep, in Session 3" });
  await expect(note).toBeFocused();
  await page.keyboard.type("Aya bargained with Voss for the clapper.");
  const notes = sidebar(page).getByRole("list", { name: "Notes on “Prep, in Session 3”" });
  await expect(notes.getByRole("listitem").first().getByLabel("Pinned here")).toBeVisible();
  await expect.poll(() => read("notes/at-the-table-prep-in-session-3.md")).toMatch(/scenes:\n {2}- (scn_\w{6})\npinned:\n {2}- \1\n[\s\S]*---\n\n?Aya bargained with Voss for the clapper\.\n$/);
  // The scene is as it was.
  expect(read(file)).toMatch(/---\n$/);
  await axe(page);
});

test("a session's page: its status, day and party, its scenes in order, folded, added, reordered by keyboard and drag, and an offer to mark it played (#217)", async ({ page, app }) => {
  const read = await open(page, app);
  await page.getByRole("tree").getByRole("treeitem", { name: /^Session 2/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Session 2" })).toBeVisible();
  // Its text takes the focus as it opens: only then is it settled.
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  const panel = page.getByRole("region", { name: "The session" });
  const yaml = "sessions/01-the-drowned-bell/02-session-2/_session.yaml";
  // The session's own: its status, day and party; and who and what its scenes name.
  await expect(panel.getByRole("combobox", { name: "Session status" })).toHaveValue("prepped");
  await expect(panel).toContainText("Day 3");
  await expect(panel).toContainText("Kith, Aya");
  await expect(panel).toContainText("Marta Hollin, Voss");
  // The party named once, beside its picker, and who's in it under the picker.
  // (The picker's own name is there too, for a screen reader only.)
  const shownAsParty = () => panel.evaluate((el) => [...el.querySelectorAll("*")].filter((e) => e.childElementCount === 0 && e.textContent === "Party" && !e.closest(".sr-only")).length);
  expect(await shownAsParty()).toBe(1);
  const picker = panel.getByRole("button", { name: /^Party/ });
  const members = panel.getByText("Kith, Aya", { exact: true });
  expect((await members.boundingBox())!.y).toBeGreaterThan((await picker.boundingBox())!.y + (await picker.boundingBox())!.height - 1);
  // The day, edited with the app's pencil.
  await panel.getByRole("button", { name: "Edit the day" }).click();
  const day = panel.getByRole("textbox", { name: /a day's number, or a date$/ });
  await day.fill("4");
  await day.press("Enter");
  await expect(panel).toContainText("Day 4");
  await expect.poll(() => read(yaml)).toMatch(/day: 4/);

  // Two more scenes, added in place: the field stays open for the next.
  await panel.getByRole("button", { name: "Add a scene to Session 2", exact: true }).click();
  const adding = page.getByRole("textbox", { name: "Title: Add a scene to Session 2" });
  for (const title of ["The ambush", "The bargain"]) {
    await adding.fill(title);
    await page.keyboard.press("Enter");
    await expect(panel.getByRole("listitem", { name: new RegExp(`\\. ${title}$`) })).toBeVisible();
  }
  await expect(adding).toBeFocused();
  await page.keyboard.press("Escape");
  const rows = panel.getByRole("list").getByRole("listitem");
  const order = () => rows.evaluateAll((items) => items.map((i) => i.getAttribute("aria-label")));
  await expect.poll(order).toEqual(["1. Prep", "2. The ambush", "3. The bargain"]);
  // Its order as the file wrote it: one line.
  expect(read(yaml)).toMatch(/\nscenes: \[scn_tw0002, scn_\w{6}, scn_\w{6}\]\n$/);

  // Folded: its text out of the way, said so.
  const text = page.getByRole("textbox", { name: "Session text" });
  await expect(text.getByText(/^In the belfry/)).toBeVisible();
  await panel.getByRole("button", { name: "Fold “Prep”" }).click();
  await expect(text.getByText(/^In the belfry/)).toBeHidden();
  await expect(panel.getByRole("button", { name: "Unfold “Prep”" })).toHaveAttribute("aria-expanded", "false");
  await panel.getByRole("button", { name: "Unfold “Prep”" }).click();
  await expect(text.getByText(/^In the belfry/)).toBeVisible();

  // Reordered from the keyboard, then by dragging.
  await panel.getByRole("combobox", { name: "Status of “The bargain”" }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(order).toEqual(["1. Prep", "2. The bargain", "3. The ambush"]);
  // By its handle, as in the outline: dropped on the upper half of a row, before it. On a desktop it's the only way to drag, and there are no arrows.
  await expect(panel.getByRole("button", { name: "Move “The ambush” up" })).toBeHidden();
  // Tried again until it lands, as in the outline: a drag as the list settles can miss in WebKit (CI).
  // Dropped there again, the scene stays where it is.
  await expect(async () => {
    await panel.getByRole("button", { name: "Move “The ambush”", exact: true }).dragTo(panel.getByRole("listitem", { name: /^1\. / }), { targetPosition: { x: 40, y: 4 } });
    await expect.poll(order, { timeout: 3_000 }).toEqual(["1. The ambush", "2. Prep", "3. The bargain"]);
  }).toPass({ timeout: 20_000 });
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Every scene played or skipped: Writer offers to mark the session played, and only when asked does.
  for (const [title, status] of [["The ambush", "played"], ["Prep", "played"], ["The bargain", "skipped"]] as const) {
    await panel.getByRole("combobox", { name: `Status of “${title}”` }).selectOption(status);
  }
  const mark = panel.getByRole("button", { name: "Mark Session 2 played" });
  await expect(mark).toBeVisible();
  expect(read(yaml)).toMatch(/^status: prepped$/m);
  await mark.click();
  await expect(panel.getByRole("combobox", { name: "Session status" })).toHaveValue("played");
  await expect.poll(() => read(yaml)).toMatch(/^status: played$/m);
  await expect(mark).toHaveCount(0);
  // The sidebar's tree shows the session's scenes.
  await expect(page.getByRole("tree").getByRole("treeitem", { name: /^The bargain/ })).toBeVisible();
});

test("on a phone, a session's page and its scenes in the dropdown (#217)", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app);
  const panel = page.getByRole("region", { name: "The session" });
  await expect(panel.getByRole("listitem", { name: "1. Prep" })).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: /go to a scene$/ }).click();
  const goTo = page.getByRole("dialog", { name: "Go to a scene" });
  await goTo.getByRole("button", { name: /^Session 2/ }).click();
  await expect(goTo.getByRole("button", { name: /^Session 2/ })).toHaveAttribute("aria-expanded", "true");
  await expect(goTo.getByRole("link", { name: /^Prep/ })).toHaveCount(1);
  await page.keyboard.press("Escape");
  await axe(page);

  // A session's own page, from beside its fold (#281): by keyboard, as a screen reader's user would.
  await page.getByRole("banner").getByRole("button", { name: /go to a scene$/ }).click();
  const sessionPage = goTo.getByRole("link", { name: "Open the session Session 2" });
  await expect(sessionPage).toHaveAttribute("title", "Open the session");
  await sessionPage.focus();
  await page.keyboard.press("Enter");
  await expect(goTo).toHaveCount(0);
  await expect(page).toHaveURL(/\/chapter\//);
  await expect(page.getByRole("banner").getByRole("button", { name: /^Session 2, in / })).toBeVisible();
  await expect(panel).toBeVisible();
  await page.getByRole("banner").getByRole("button", { name: /go to a scene$/ }).click();
  await expect(goTo.getByRole("link", { name: "Open the session Session 2" })).toHaveAttribute("aria-current", "page");
  expect((await goTo.getByRole("link", { name: "Open the session Session 2" }).boundingBox())!.width).toBeGreaterThanOrEqual(44);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
});

test("at the table: two scenes played, one skipped and moved to the next session, a note from the table on the scene being played (#218)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  const s2 = join(dir, "sessions/01-the-drowned-bell/02-session-2");
  writeFileSync(join(s2, "02-the-ambush.md"), "---\nid: scn_amb000\ntitle: The ambush\nstatus: prepped\n---\nThe Choir waits on the stair.\n");
  writeFileSync(join(s2, "03-the-bargain.md"), "---\nid: scn_barg00\ntitle: The bargain\nstatus: prepped\n---\nVoss offers the clapper for a price.\n");
  writeFileSync(join(s2, "_session.yaml"), readFileSync(join(s2, "_session.yaml"), "utf8").replace("scenes: [scn_tw0002]", "scenes: [scn_tw0002, scn_amb000, scn_barg00]"));
  const s3 = join(dir, "sessions/01-the-drowned-bell/03-session-3");
  mkdirSync(s3);
  writeFileSync(join(s3, "_session.yaml"), "id: ses_thr003\ntitle: Session 3\nstatus: planned\nscenes: [scn_thr003]\n");
  writeFileSync(join(s3, "01-prep.md"), "---\nid: scn_thr003\ntitle: Prep\nstatus: planned\n---\n");
  const arc = join(dir, "sessions/01-the-drowned-bell/_arc.yaml");
  writeFileSync(arc, readFileSync(arc, "utf8").replace("sessions: [ses_0ne001, ses_tw0002]", "sessions: [ses_0ne001, ses_tw0002, ses_thr003]"));
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Session 2's scenes, and Session 3");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  const read = (path: string) => readFileSync(join(dir, path), "utf8");

  await page.getByRole("tree").getByRole("treeitem", { name: /^Session 2/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Session 2" })).toBeVisible();
  await palette(page, "run at the table: session 2");
  await expect(page.getByRole("heading", { level: 1, name: "Session 2: at the table" })).toBeVisible();
  const scenes = page.getByRole("region", { name: "Scenes of Session 2" }).getByRole("listitem");
  const marks = () => scenes.evaluateAll((items) => items.map((i) => i.getAttribute("aria-label")));
  await expect.poll(marks).toEqual(["1. Prep, Playing now", "2. The ambush, to come", "3. The bargain, to come"]);
  // The scene being played, open, its words large.
  const text = page.getByRole("textbox", { name: "Scene text: Prep" });
  await expect(text).toContainText("In the belfry");
  const size = await text.evaluate((e) => parseFloat(getComputedStyle(e).fontSize));
  expect(size).toBeGreaterThan(20);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // A note from the table goes on the scene being played.
  await text.getByText(/^In the belfry/).click();
  await selectionSettled(page);
  await palette(page, "note from the table");
  await expect(page.getByRole("textbox", { name: "Note: At the table: Prep, in Session 2" })).toBeFocused();
  await page.keyboard.type("Voss lied about the bell.");
  await expect.poll(() => read("notes/at-the-table-prep-in-session-2.md")).toMatch(/scenes:\n {2}- scn_tw0002\n/);

  // Played: next scene, from the keyboard; the next one skipped; the last played.
  await page.getByRole("button", { name: "Played: next scene" }).focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(page.getByRole("status").filter({ hasText: "Prep played. Playing now: The ambush." })).toHaveCount(1);
  await expect.poll(marks).toEqual(["1. Prep, played", "2. The ambush, Playing now", "3. The bargain, to come"]);
  await page.getByRole("button", { name: "Skip it" }).click();
  await expect.poll(marks).toEqual(["1. Prep, played", "2. The ambush, skipped", "3. The bargain, Playing now"]);
  await page.getByRole("button", { name: "Played: next scene" }).click();
  await expect.poll(marks).toEqual(["1. Prep, played", "2. The ambush, skipped", "3. The bargain, played"]);
  await expect.poll(() => read("sessions/01-the-drowned-bell/02-session-2/02-the-ambush.md")).toMatch(/^status: skipped$/m);

  // The skipped one, to the next session: its file and ID go with it.
  await scenes.filter({ hasText: "The ambush" }).getByRole("button", { name: "Move to Session 3" }).click();
  await expect.poll(marks).toEqual(["1. Prep, played", "2. The bargain, played"]);
  await expect.poll(() => read("sessions/01-the-drowned-bell/03-session-3/_session.yaml")).toMatch(/scenes: \[scn_amb000, scn_thr003\]/);
  expect(read("sessions/01-the-drowned-bell/02-session-2/_session.yaml")).toMatch(/scenes: \[scn_tw0002, scn_barg00\]/);
});

test("at the table on a phone (#218)", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app);
  // Session 2, still to play, from its page.
  await page.goto(page.url().replace(/\/chapter\/.*$/, "/chapter/ses_tw0002"));
  await page.getByRole("region", { name: "The session" }).getByRole("link", { name: "Run at the table" }).click();
  await expect(page.getByRole("button", { name: "Played: next scene" })).toBeVisible();
  await page.getByRole("button", { name: "Played: next scene" }).click();
  await expect(page.getByRole("region", { name: "Scenes of Session 2" }).getByRole("listitem")).toHaveAttribute("aria-label", "1. Prep, played");
  await axe(page);
});

test("on a 390 px phone, a session's page with long titles and names is no wider than the screen; its scene rows wrap (#284)", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dir = app.bookRepo(sample, "campaign");
  const session = join(dir, "sessions/01-the-drowned-bell/02-session-2");
  const swap = (file: string, from: string, to: string) => writeFileSync(file, readFileSync(file, "utf8").replace(from, to));
  swap(join(session, "_session.yaml"), "title: Session 2", "title: Session 2, in which the Drowned Bell is finally rung beneath Saltmere");
  swap(join(session, "01-prep.md"), "title: Prep", "title: Preparations for the descent into the flooded undercroft of the belfry");
  swap(join(dir, "codex/npcs/voss.md"), "name: Voss", "name: Voss Hallowmere-Ashdown, Choirmaster of the Drowned Bell");
  swap(join(dir, "codex/player-characters/aya.md"), "name: Aya", "name: Aya Quillfeather-Montgomery-Saltmarsh");
  app.git(dir, "commit", "-qam", "Long names");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeVisible();
  const at = new URL(page.url());
  await page.goto(`${at.origin}${at.pathname.replace(/^(\/novels\/[^/]+).*/, "$1")}/chapter/ses_tw0002${at.search}`);
  const panel = page.getByRole("region", { name: "The session" });
  await expect(panel).toBeVisible();
  await expect(panel).toContainText("Aya Quillfeather-Montgomery-Saltmarsh");
  const row = panel.getByRole("listitem", { name: /^1\. Preparations for the descent/ });
  await expect(row).toBeVisible();
  // Nothing past the screen's edge: the page doesn't scroll sideways, and no part of it is cut off.
  const wide = await page.evaluate(() =>
    [...document.querySelectorAll("main *")].filter((el) => el.getBoundingClientRect().right > innerWidth + 1 && getComputedStyle(el).position !== "fixed").map((el) => `${el.tagName}.${el.className.toString().slice(0, 40)}`),
  );
  expect(wide).toEqual([]);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(await page.evaluate(() => document.documentElement.clientWidth));
  // The scene's row wraps: its title on a line of its own, wholly on the screen.
  const title = row.getByRole("link", { name: /^Preparations for the descent/ });
  const t = (await title.boundingBox())!;
  expect(t.x + t.width).toBeLessThanOrEqual(390);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
});

test("on a phone, a new arc is in the dropdown at once, with nothing in it yet, and a session added to it from there is in it (#285)", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await open(page, app);
  const trigger = page.getByRole("banner").getByRole("button", { name: /go to a scene$/ });
  const goTo = page.getByRole("dialog", { name: "Go to a scene" });
  await trigger.click();
  // The sample's arc, its sessions in it.
  const bell = goTo.getByRole("list", { name: "The Drowned Bell" });
  await expect(bell.getByRole("button", { name: /^Session 1/ })).toBeVisible();
  await expect(bell.getByRole("button", { name: /^Session 2/ })).toBeVisible();
  await goTo.getByRole("button", { name: "New arc" }).click();
  const naming = page.getByRole("dialog", { name: "New arc" });
  await naming.getByRole("textbox").fill("Lake Living");
  await naming.getByRole("button", { name: "Add arc" }).click();
  await expect(naming).toHaveCount(0);
  // In the dropdown, still open, at once.
  const lake = goTo.getByRole("list", { name: "Lake Living" });
  await expect(lake).toBeVisible();
  await expect(goTo).toContainText("0 sessions");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await lake.getByRole("button", { name: "New session in Lake Living" }).click();
  const session = page.getByRole("dialog", { name: "New session" });
  await session.getByRole("textbox").fill("Canoes at Dawn");
  await session.getByRole("button", { name: "Add session" }).click();
  await expect(session).toHaveCount(0);
  // The new session opens; in the dropdown, it's in the new arc. Opening it closes the dropdown a
  // moment later, so it's opened again until it stays open with the session in it.
  await expect(page.getByRole("heading", { level: 1, name: "Canoes at Dawn" })).toBeVisible();
  await expect(async () => {
    if (!(await goTo.isVisible())) await trigger.click();
    await expect(goTo.getByRole("list", { name: "Lake Living" }).getByRole("button", { name: /^Canoes at Dawn/ })).toBeVisible({ timeout: 2_000 });
  }).toPass({ timeout: 15_000 });
  await expect(goTo.getByRole("list", { name: "The Drowned Bell" }).getByRole("button", { name: /^Canoes at Dawn/ })).toHaveCount(0);
});
