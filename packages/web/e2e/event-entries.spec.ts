import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, sample, test, type App } from "./fixtures.ts";

/*
 * Events as entries (D31, #471): a type of the book's own whose entries each have a time, read under the
 * name and edited with the scene's editor, a date that may be only a year, and a field naming the scene
 * that tells it.
 */

const TYPE = "  - key: event\n    prefix: hap\n    folder: happenings\n    label: Event\n    is: happening\n";
const DROWNING = "bible/happenings/the-drowning.md";
const OLD_TOOL = "// An older Writer's\n";

async function open(page: Page, app: App, more: Record<string, string> = {}) {
  const dir = app.bookRepo(sample, "varn");
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  for (const [path, text] of Object.entries({ ".github/writer/validate.mjs": OLD_TOOL, ...more })) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), path === "book.yaml" ? read(path).replace("entity_types:\n", `entity_types:\n${text}`) : text);
  }
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "As it was");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  return { read };
}

const withEvent = { "book.yaml": TYPE, [DROWNING]: "---\nid: hap_dr0wn1\nname: The drowning\n---\n" };

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("a new type of events: an entry of it is dated by its year, from the keyboard (#471)", async ({ page, app }) => {
  const { read } = await open(page, app);
  await palette(page, "story bible");
  await page.getByRole("button", { name: "New type" }).press("Enter");
  const type = page.getByRole("dialog", { name: "New entry type" });
  await type.getByRole("textbox", { name: "Name, singular" }).fill("Age");
  await type.getByRole("checkbox", { name: "These are events, each with a time of its own" }).press("Space");
  await both(page);
  await type.getByRole("button", { name: "Add type" }).press("Enter");
  await expect(type).toHaveCount(0);
  await expect.poll(() => read("book.yaml")).toContain("    label: Age\n    is: happening\n");
  // The book's own tools read it: they came up to date with it.
  expect(read(".github/writer/validate.mjs")).not.toBe(OLD_TOOL);
});

test("an event's time is read under its name, and edited there as a scene's is (#471)", async ({ page, app }) => {
  const { read } = await open(page, app, withEvent);
  await palette(page, "event: the drowning");
  await page.getByRole("button", { name: "Add when it happened" }).press("Enter");
  await page.getByRole("combobox", { name: "When it happens" }).selectOption("date");
  const date = page.getByRole("textbox", { name: "Date" });
  await date.fill("1390-13");
  await date.press("Enter");
  await expect(page.getByText("Like 1912-04-14, 1912-04-14T23:40, 1912-04 or 1912")).toBeVisible();
  await date.fill("1390");
  await date.press("Enter");
  // Straight on to the next, before the first is saved: both are kept.
  await page.getByRole("textbox", { name: "Duration" }).fill("P1D");
  await page.keyboard.press("Enter");
  await expect.poll(() => read(DROWNING)).toBe('---\nid: hap_dr0wn1\nname: The drowning\nwhen:\n  at: "1390"\nduration: P1D\n---\n');
  await both(page);
  await page.keyboard.press("Escape");
  await expect(page.getByRole("main").getByText("1390 · 1 day")).toBeVisible();
  await expect(page.getByRole("button", { name: "Edit when and how long" })).toBeFocused();
  await both(page);

  // By its command; a day of the story and its time, one straight after the other.
  await palette(page, "change when the drowning happened");
  await page.getByRole("combobox", { name: "When it happens" }).selectOption("day");
  await page.getByRole("textbox", { name: "Day", exact: true }).fill("-3");
  await page.getByRole("textbox", { name: "Time", exact: true }).fill("06:00");
  await page.keyboard.press("Enter");
  await expect.poll(() => read(DROWNING)).toContain('when:\n  day: -3\n  time: "06:00"\n');
  await page.getByRole("button", { name: "Done" }).press("Enter");
  await expect(page.getByRole("main").getByText("Day -3, 06:00 · 1 day")).toBeVisible();

  // Any other entry has none.
  await palette(page, "character: ada");
  await expect(page.getByRole("heading", { name: "Ada Varn" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add when it happened" })).toHaveCount(0);
});

test("a field holds the scene that tells an event, picked by its title and a link to it (#471)", async ({ page, app }) => {
  const { read } = await open(page, app, withEvent);
  await palette(page, "event: the drowning");
  await expect(page.getByRole("button", { name: "Add when it happened" })).toBeVisible();
  await palette(page, "fields of events");
  const dialog = page.getByRole("dialog", { name: "Fields of events" });
  await expect(dialog.getByRole("checkbox", { name: "These are events, each with a time of its own" })).toBeChecked();
  await dialog.getByRole("button", { name: "Add a field" }).press("Enter");
  const field = dialog.getByRole("listitem").first();
  await field.getByRole("textbox", { name: "Label" }).fill("Told in");
  await field.getByRole("combobox", { name: "Holds" }).selectOption({ label: "A scene" });
  await both(page);
  await dialog.getByRole("button", { name: "Save" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  expect(read("book.yaml")).toContain("    is: happening\n    fields:\n      - key: told_in\n        holds: piece\n");

  await page.getByRole("button", { name: "Add told in" }).press("Enter");
  await page.getByRole("button", { name: /^Told in/ }).press("Enter");
  await page.keyboard.type("the flood");
  await page.getByRole("option", { name: /The Flood/ }).click();
  const link = page.getByRole("main").getByRole("link", { name: "“The Flood”" });
  await expect(link).toBeVisible();
  await expect.poll(() => read(DROWNING)).toMatch(/fields:\n {2}told_in: sc_[0-9a-z]{6}\n/);
  await both(page);
  await link.press("Enter");
  await expect(page).toHaveURL(/\/scene\/sc_/);
});

test("a scene may be dated by its year too, and the book's own tools are brought up to read it (#471)", async ({ page, app }) => {
  const { read } = await open(page, app);
  await page.getByRole("tree", { name: "Manuscript" }).getByRole("treeitem", { name: /^The Flood,/ }).click();
  await palette(page, "show the scene's details");
  const panel = page.getByRole("region", { name: "Details of “The Flood”" });
  await panel.getByRole("button", { name: "Edit when" }).click();
  await panel.getByRole("textbox", { name: "Date" }).fill("2009-11");
  await page.keyboard.press("Enter");
  await expect.poll(() => read(".github/writer/validate.mjs")).not.toBe(OLD_TOOL);
  await panel.getByRole("button", { name: "Done" }).click();
  await expect(panel).toContainText("Nov 2009");
  await palette(page, "timeline");
  await expect(page.getByRole("main")).toContainText("Nov 2009");
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, userAgent, hasTouch: true });

  test("an event's time is set by touch, and it fits (#471)", async ({ page, app }) => {
    const { read } = await open(page, app, withEvent);
    await palette(page, "event: the drowning");
    await page.getByRole("button", { name: "Add when it happened" }).tap();
    await page.getByRole("combobox", { name: "When it happens" }).selectOption("date");
    await page.getByRole("textbox", { name: "Date" }).tap();
    await page.getByRole("textbox", { name: "Date" }).fill("1390-10");
    await page.getByRole("button", { name: "Done" }).tap();
    await expect(page.getByRole("main").getByText("Oct 1390")).toBeVisible();
    await expect.poll(() => read(DROWNING)).toContain("at: 1390-10");
    await both(page);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
  });
});
