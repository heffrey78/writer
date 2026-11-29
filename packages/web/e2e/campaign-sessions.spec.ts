import { existsSync, readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, palette, selectionSettled, test, type App } from "./fixtures.ts";

/** A session's prep and its notes from the table (#42, D23): a new session starts with a scene, Prep, from the Campaign's template, and a note made in play is pinned to the scene. */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Right sidebar" });

async function open(page: Page, app: App) {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  // Nothing yet, for a file still to be written.
  return (path: string) => (existsSync(join(dir, path)) ? readFileSync(join(dir, path), "utf8") : "");
}

test("a new session starts with one scene, Prep, from the prep, and a note from the table is pinned to the scene, ready to type", async ({ page, app }) => {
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
  expect(read(file)).toMatch(/^---\nid: scn_[0-9a-z]{6}\ntitle: Prep\nstatus: planned\n---\n## Strong start\n\n## Scenes\n\n## Secrets and clues\n\n## NPCs\n\n## Locations\n\n## Treasure\n\n## At the table\n$/);
  // It opens on its own, the prep in its text.
  await expect(page.getByRole("heading", { level: 1, name: "Session 3" })).toBeVisible();
  const session = page.getByRole("textbox", { name: "Session text" });
  for (const heading of ["Strong start", "Secrets and clues", "At the table"]) await expect(session.getByRole("heading", { name: heading })).toBeVisible();

  // In play: one action, and the caret is in a note on the scene, pinned on top of its notes.
  await session.getByRole("heading", { name: "At the table" }).click();
  await selectionSettled(page);
  await palette(page, "note from the table");
  const note = page.getByRole("textbox", { name: "Note: At the table: Prep, in Session 3" });
  await expect(note).toBeFocused();
  await page.keyboard.type("Aya bargained with Voss for the clapper.");
  const notes = sidebar(page).getByRole("list", { name: "Notes on “Prep, in Session 3”" });
  await expect(notes.getByRole("listitem").first().getByLabel("Pinned here")).toBeVisible();
  await expect.poll(() => read("notes/at-the-table-prep-in-session-3.md")).toMatch(/scenes:\n {2}- (scn_\w{6})\npinned:\n {2}- \1\n[\s\S]*---\n\n?Aya bargained with Voss for the clapper\.\n$/);
  // The scene's prep is as it was.
  expect(read(file)).toMatch(/## At the table\n$/);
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
  await panel.getByRole("listitem", { name: "3. The ambush" }).dragTo(panel.getByRole("listitem", { name: "1. Prep" }), { sourcePosition: { x: 12, y: 12 }, targetPosition: { x: 12, y: 12 } });
  await expect.poll(order).toEqual(["1. The ambush", "2. Prep", "3. The bargain"]);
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
});
