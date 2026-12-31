import { readFileSync } from "node:fs";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, sample, test, type App, unmoved } from "./fixtures.ts";
import { choose, drawLine, line, links, middle, more, nameOf, openRelationships, picture, showAs, slider, step } from "./graph-picture.ts";

/*
 * The Relationships page (#536): one entry and its links at a time, all of them as a picture, and
 * where in the book. Its fixture is the sample novel, with its links in its entries (format 4), or as
 * it was before, with a relationships.yaml.
 */

const LAYOUTS = "diagrams/layouts.yaml";

async function open(page: Page, app: App, view: "One at a time" | "All" = "All", book = unmoved("sample-novel")) {
  const dir = app.bookRepo(book, "varn");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  await openRelationships(page, view);
  return { read: (path: string) => readFileSync(join(dir, path), "utf8") };
}

const both = async (page: Page) => {
  await page.emulateMedia({ colorScheme: "light" });
  await axe(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page);
  await page.emulateMedia({ colorScheme: "light" });
};

test("opens on the most linked entry, its links by kind; choosing a name puts it in the middle, and Back returns", async ({ page, app }) => {
  await open(page, app, "One at a time", sample);
  await expect(middle(page)).toHaveAccessibleName("Links of Ada Varn");
  await expect(links(page, "Allied with").getByRole("link")).toHaveText(["Ben Varn"]);
  await expect(links(page, "Mentee of").getByRole("link")).toHaveText(["Tomas Hale"]);
  await both(page);

  // By keyboard: the focus goes with the name, to the middle.
  await links(page, "Mentee of").getByRole("link", { name: "Tomas Hale" }).press("Enter");
  await expect(middle(page)).toHaveAccessibleName("Links of Tomas Hale");
  await expect(middle(page)).toBeFocused();
  await expect(links(page, "Mentor of").getByRole("link")).toHaveText(["Ada Varn"]);
  await page.goBack();
  await expect(middle(page)).toHaveAccessibleName("Links of Ada Varn");

  // Any entry by typing its name, and it's where the page opens next time.
  await choose(page, "Mirela Kost");
  await page.goto(page.url().replace(/\?.*/, ""));
  await expect(middle(page)).toHaveAccessibleName("Links of Mirela Kost");
  await page.getByRole("link", { name: "Open the entry" }).click();
  await expect(page.getByRole("region", { name: "Mirela Kost" })).toBeVisible();
});

test("the line for where in the book is marked where links change, goes from one to the next, and says what changed", async ({ page, app }) => {
  await open(page, app, "All", sample);
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "Scene 1 of 8: The Station, in Arrival");
  await expect(line(page, "Ada Varn, Allied with, Ben Varn")).toHaveCount(1);
  const [earlier, later] = [page.getByRole("button", { name: "Earlier change" }), page.getByRole("button", { name: "Later change" })];
  await expect(earlier).toBeDisabled();
  const marks = await page.locator("[data-change]").count();
  expect(marks).toBeGreaterThan(1);

  await later.press("Enter");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", "Scene 5 of 8: The Betrayal, in Night Crossing");
  const said = page.getByRole("status").filter({ hasText: "Changed here" });
  await expect(said).toContainText("At “The Betrayal”. Changed here: ");
  await expect(said).toContainText("Ada Varn and Ben Varn: Allied with, now Rivals with");
  await expect(line(page, "Ada Varn, Rivals with, Ben Varn")).toHaveCount(1);
  await expect(line(page, "Ada Varn, Allied with, Ben Varn")).toHaveCount(0);
  await both(page);

  // To the last, where the button is off and keeps the focus; and back.
  for (let i = 1; i < marks; i++) await later.press("Enter");
  await expect(later).toBeDisabled();
  await expect(later).toBeFocused();
  for (let i = 0; i < marks; i++) await earlier.press("Enter");
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /^Scene 1 of 8/);

  // The address keeps the place, and the scene can be picked by name.
  await step(page, 4);
  await expect(page).toHaveURL(/at=sc_0d9wm4/);
  await page.reload();
  await expect(slider(page)).toHaveAttribute("aria-valuetext", /^Scene 5 of 8/);
  await page.getByRole("button", { name: "Scene The Betrayal" }).click();
  await page.keyboard.type("last rivet");
  await page.keyboard.press("Enter");
  await expect(line(page, "Ada Varn, Allied with, Ben Varn")).toHaveCount(1);

  // One at a time, only what changes for the one in the middle.
  await showAs(page, "One at a time");
  await choose(page, "Tomas Hale");
  await expect(later).toBeDisabled();
  await expect(page.locator("[data-change]")).toHaveCount(0);
});

test("a link's menu ends it at the page's scene, edits it and removes it, without leaving the page", async ({ page, app }) => {
  const novel = await open(page, app, "One at a time", sample);
  await choose(page, "Tomas Hale");
  await step(page, 4);
  await page.getByRole("button", { name: "Change “Mentor of Ada Varn”" }).press("Enter");
  await page.getByRole("menuitem", { name: /^End it at / }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "End this link" });
  await expect(dialog.getByRole("button", { name: /^It no longer holds from/ })).toHaveAccessibleName("It no longer holds from The Betrayal");
  await axe(page);
  await dialog.getByRole("button", { name: "End it" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect(links(page, "Mentor of")).toHaveCount(0);
  await expect.poll(() => novel.read("bible/characters/tomas-hale.md")).toContain("until: sc_0d9wm4");

  // Removed at the start, where it still holds; the focus stays on the page.
  await slider(page).focus();
  await page.keyboard.press("Home");
  await page.getByRole("button", { name: /^Change “Mentor of Ada Varn/ }).click();
  await page.getByRole("menuitem", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(links(page, "Mentor of")).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Tomas Hale" })).toBeFocused();
});

test("names keep where they're put, by dragging or by keyboard, one line of the layout file each", async ({ page, app }) => {
  const novel = await open(page, app);
  const before = novel.read(LAYOUTS);
  const tomas = nameOf(page, "Tomas Hale");
  const box = (await tomas.boundingBox())!;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
  await page.mouse.down();
  await page.mouse.move(box.x + box.width / 2 + 60, box.y + box.height / 2 - 40, { steps: 8 });
  await page.mouse.up();
  await expect.poll(() => novel.read(LAYOUTS)).not.toBe(before);
  const changed = (a: string, b: string) => b.split("\n").filter((l) => !a.split("\n").includes(l));
  expect(changed(before, novel.read(LAYOUTS))).toEqual([expect.stringMatching(/^ {6}char_t0ma5h: \{ x: -?\d+, y: -?\d+ \}$/)]);
  // Dragged, not chosen.
  await expect(tomas).toHaveAttribute("aria-pressed", "false");

  const afterDrag = novel.read(LAYOUTS);
  const mirela = nameOf(page, "Mirela Kost");
  await mirela.focus();
  for (let i = 0; i < 5; i++) await page.keyboard.press("Shift+ArrowDown");
  await expect.poll(() => novel.read(LAYOUTS)).not.toBe(afterDrag);
  expect(changed(afterDrag, novel.read(LAYOUTS))).toEqual([expect.stringMatching(/^ {6}char_m1re1a: \{ x: 460, y: \d+ \}$/)]);

  // Back again, they're where they were left.
  const apart = async () => {
    const [a, b] = [(await tomas.boundingBox())!, (await mirela.boundingBox())!];
    return [Math.round(a.x - b.x), Math.round(a.y - b.y)];
  };
  const placed = await apart();
  await page.reload();
  await expect(tomas).toBeVisible();
  expect(await apart()).toEqual(placed);
});

test("filters narrow the page by kind of link, plotline and scenes, say they're on, and survive a reload", async ({ page, app }) => {
  await open(page, app);
  // The kinds are the picture's key, each turned off and on.
  await page.getByRole("button", { name: /^Allied with/ }).click();
  await expect(page.getByRole("button", { name: /^Allied with/ })).toHaveAttribute("aria-pressed", "false");
  await expect(line(page, "Ada Varn, Allied with, Ben Varn")).toHaveCount(0);
  await expect(line(page, "Ada Varn, Sibling of, Ben Varn")).toHaveCount(1);
  await page.reload();
  await expect(line(page, "Ada Varn, Sibling of, Ben Varn")).toHaveCount(1);
  await expect(line(page, "Ada Varn, Allied with, Ben Varn")).toHaveCount(0);

  await more(page, "Filters");
  const dialog = page.getByRole("dialog", { name: "Filters" });
  await expect(dialog.getByRole("checkbox", { name: "Allied with" })).not.toBeChecked();
  await axe(page);
  // Ben's Debt never involves Mirela.
  await dialog.getByRole("combobox", { name: "In scenes of the plotline" }).selectOption({ label: "Ben's Debt" });
  await expect(page.locator("[data-name=char_m1re1a]")).toHaveCount(0);
  await dialog.getByRole("combobox", { name: "In scenes of the plotline" }).selectOption({ label: "Any" });
  // The first chapter's scenes: Ada and Ben only.
  await dialog.getByRole("button", { name: /^to / }).click();
  await page.keyboard.type("walking the span");
  await page.keyboard.press("Enter");
  await expect(page.locator("[data-name]")).toHaveCount(2);
  await dialog.getByRole("button", { name: "Done" }).click();
  await expect(page.getByRole("button", { name: "More", exact: true }).and(page.locator("main button"))).toBeFocused();
  await expect(page.getByText("Filters are on.")).toBeVisible();
  await page.getByRole("main").getByRole("button", { name: "More", exact: true }).click();
  await expect(page.getByRole("menuitem", { name: "Filters (on)…" })).toBeVisible();
  await page.keyboard.press("Escape");

  // One at a time they hold too, until they're cleared.
  await showAs(page, "One at a time");
  await choose(page, "Ada Varn");
  await expect(links(page, "Mentee of")).toHaveCount(0);
  await page.getByRole("button", { name: "Clear filters" }).click();
  await expect(links(page, "Mentee of")).toHaveCount(1);

  // Other types of entry in the picture, on request.
  await showAs(page, "All");
  await more(page, "Filters");
  await dialog.getByRole("checkbox", { name: "Artifacts" }).check();
  await expect(page.locator("[data-name]", { hasText: "The Original Plans" })).toBeVisible();
});

test("the picture is one stop for Tab: arrows go from name to name, Enter brings out one's links and says them, Escape lets it go", async ({ page, app }) => {
  await open(page, app);
  await expect(picture(page).locator("[tabindex='0']")).toHaveCount(1);
  await nameOf(page, "Ada Varn").focus();
  await page.keyboard.press("ArrowRight");
  await expect(nameOf(page, "Ben Varn")).toBeFocused();
  await page.keyboard.press("ArrowDown");
  await expect(nameOf(page, "Mirela Kost")).toBeFocused();
  await page.keyboard.press("ArrowLeft");
  await expect(nameOf(page, "Tomas Hale")).toBeFocused();
  await expect(picture(page).locator("[tabindex='0']")).toHaveCount(1);
  await page.keyboard.press("Enter");
  await expect(nameOf(page, "Tomas Hale")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("status").filter({ hasText: "Tomas Hale: Mentor of Ada Varn." })).toBeVisible();
  await expect(line(page, "Ada Varn, Allied with, Ben Varn")).toHaveCSS("opacity", "0.2");
  await expect(line(page, "Tomas Hale, Mentor of, Ada Varn")).toHaveCSS("opacity", "1");
  await expect(page).toHaveURL(/sel=char_t0ma5h/);
  await both(page);
  await page.keyboard.press("Escape");
  await expect(nameOf(page, "Tomas Hale")).toHaveAttribute("aria-pressed", "false");
  await nameOf(page, "Mirela Kost").click();
  await page.getByRole("button", { name: "See Mirela Kost alone" }).click();
  await expect(middle(page)).toHaveAccessibleName("Links of Mirela Kost");
  await page.goBack();
  await expect(nameOf(page, "Mirela Kost")).toHaveAttribute("aria-pressed", "true");
});

const RELS = "bible/relationships.yaml";

test("in a book not yet moved, a line drawn between two characters adds a relationship, shown in both entries", async ({ page, app }) => {
  const novel = await open(page, app);
  await drawLine(page, "Tomas Hale", "Mirela Kost");
  const dialog = page.getByRole("dialog", { name: "Add a link to Tomas Hale" });
  await expect(dialog.getByRole("button", { name: /^With/ })).toHaveAccessibleName("With Mirela Kost");
  await dialog.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Rivals with" });
  await axe(page);
  await dialog.getByRole("button", { name: "Add link" }).click();
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => novel.read(RELS)).toMatch(/- id: rel_[0-9a-z]{6}\n {4}from: char_t0ma5h\n {4}to: char_m1re1a\n {4}type: rivals\n/);
  await expect(line(page, "Tomas Hale, Rivals with, Mirela Kost")).toHaveCount(1);

  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("character: mirela");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("region", { name: "Relationships" }).first()).toContainText("Rivals with Tomas Hale");
});

test("in a book not yet moved, a relationship is ended at the page's scene, or removed, from its dialog; new entries start here too", async ({ page, app }) => {
  const novel = await open(page, app, "One at a time");
  await choose(page, "Ada Varn");
  await step(page, 4);
  await page.getByRole("button", { name: "Change “Mentee of Tomas Hale”" }).press("Enter");
  const dialog = page.getByRole("dialog", { name: "Relationship" });
  await axe(page);
  await dialog.getByRole("button", { name: "End it at “The Betrayal”…" }).click();
  const end = page.getByRole("dialog", { name: "End this relationship" });
  await expect(end.getByRole("button", { name: /^It no longer holds from/ })).toHaveAccessibleName("It no longer holds from The Betrayal");
  await end.getByRole("button", { name: "End it" }).click();
  await expect.poll(() => novel.read(RELS)).toContain("  - id: rel_m3nt0r\n    from: char_t0ma5h\n    to: char_7f3k2q\n    type: mentor\n    until: sc_0d9wm4\n");
  await expect(links(page, "Mentee of")).toHaveCount(0);

  await page.getByRole("button", { name: /^Change “Sibling of Ben Varn/ }).click();
  await page.getByRole("dialog", { name: "Relationship" }).getByRole("button", { name: "Remove" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect.poll(() => novel.read(RELS)).not.toContain("rel_q2m9xa");

  // A new character takes the middle, to be linked.
  await more(page, "New entry…");
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Ilse Varn");
  await page.keyboard.press("Enter");
  await expect(middle(page)).toHaveAccessibleName("Links of Ilse Varn");
  await expect(page.getByText("No links here.")).toBeVisible();
  await showAs(page, "All");
  await page.getByRole("region", { name: "Not linked yet" }).getByRole("button", { name: "Ilse Varn" }).click();
  await expect(middle(page)).toHaveAccessibleName("Links of Ilse Varn");
});

test("a relationship's removal, slow to finish, leaves open what was opened since", async ({ page, app }) => {
  await open(page, app, "One at a time");
  await choose(page, "Ada Varn");
  await page.getByRole("button", { name: /^Change “Sibling of Ben Varn/ }).click();
  await page.getByRole("dialog", { name: "Relationship" }).getByRole("button", { name: "Remove" }).click();
  // Its answer held back: the app hears the files changed and reads the book again before it comes.
  let release = () => {};
  const held = new Promise<void>((done) => (release = done));
  await page.route("**/bible/relationships/*/delete", async (route) => {
    const response = await route.fetch();
    await held;
    await route.fulfill({ response });
  });
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  await expect(links(page, "Sibling of")).toHaveCount(0);
  await more(page, "New entry…");
  const name = page.getByRole("dialog").getByRole("textbox", { name: "Name" });
  await name.fill("Ilse Varn");
  // Finished: the book is read once more, and then its dialog would close.
  const read = page.waitForResponse((r) => /\/api\/novels\/[^/]+$/.test(r.url()));
  release();
  await read;
  await page.waitForTimeout(300);
  await expect(name).toHaveValue("Ilse Varn");
});

test("with reduced motion, lines change without animating", async ({ page, app }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await open(page, app);
  await expect(line(page, "Ada Varn, Sibling of, Ben Varn")).toHaveCSS("animation-name", "none");
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await expect(line(page, "Ada Varn, Sibling of, Ben Varn")).toHaveCSS("animation-name", "ghw-edge-in");
});

test("each kind of link is drawn in its palette colour and line, light and dark", async ({ page, app }) => {
  await open(page, app);
  const stroke = (says: string) =>
    line(page, says)
      .locator("path")
      .evaluate((p) => [getComputedStyle(p).stroke, getComputedStyle(p).strokeDasharray]);
  // Allied with: series-6 (green), solid; Sibling of: by its place, series-1 (blue).
  expect(await stroke("Ada Varn, Allied with, Ben Varn")).toEqual(["rgb(0, 131, 0)", "none"]);
  expect(await stroke("Ada Varn, Sibling of, Ben Varn")).toEqual(["rgb(42, 120, 214)", "none"]);
  await page.emulateMedia({ colorScheme: "dark" });
  await expect.poll(() => stroke("Ada Varn, Sibling of, Ben Varn")).toEqual(["rgb(57, 135, 229)", "none"]);
  // Rivals with: series-8 (red), dashed.
  await step(page, 4);
  await expect.poll(() => stroke("Ada Varn, Rivals with, Ben Varn")).toEqual(["rgb(230, 103, 103)", "6px, 4px"]);
});

for (const [book, place] of [["sample-journal", "journal"], ["sample-campaign", "campaign"], ["sample-nonfiction", "text"], ["sample-recipes", "recipes"]] as const) {
  test(`${book} says its own words, one at a time, in the picture, its menu and its filters`, async ({ page, app }) => {
    const dir = app.bookRepo(join(sample, "..", book), book);
    await app.restart(dir);
    await page.goto(app.launchUrl);
    await openRelationships(page, "One at a time");
    const main = page.locator("main");
    const novels = book === "sample-campaign" ? /\b(everyone|anyone|manuscript|chapters?|story)\b/i : /\b(everyone|anyone|manuscript|scenes?|characters?|plotlines?|story)\b/i;
    await expect(slider(page)).toHaveAccessibleName(`Position in the ${place}`);
    await expect(main).not.toContainText(novels);
    await showAs(page, "All");
    await expect(main).not.toContainText(novels);
    await both(page);
    await more(page, "Filters");
    await expect(page.getByRole("dialog", { name: "Filters" })).not.toContainText(novels);
  });
}
