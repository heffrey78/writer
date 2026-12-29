import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, test, unmoved, type App } from "./fixtures.ts";

/*
 * Every kind's events are entries (D31, #474): a novel's off-page events are moved into them when the
 * writer asks, and Undo takes that back; an event is written as a scene, and a note made into one,
 * from its page; the outline in story time shows them, long stretches folded.
 */

const FLOOD = "bible/events/the-flood-of-09.md";

async function open(page: Page, app: App, dir: string, prepare?: (dir: string) => void) {
  if (prepare) {
    prepare(dir);
    app.git(dir, "add", "-A");
    app.git(dir, "commit", "-qm", "Prepare");
  }
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  return { dir, read: (path: string) => readFileSync(join(dir, path), "utf8"), subject: () => app.git(dir, "log", "-1", "--format=%s").trim() };
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("a novel's off-page events are moved into its entries when asked, from the keyboard, and their old addresses open them (#474)", async ({ page, app }) => {
  const book = await open(page, app, app.bookRepo(unmoved("sample-novel"), "varn"));
  const was = book.read(FLOOD);
  await palette(page, "off the page: the flood");
  await expect(page.getByRole("heading", { level: 2, name: "The flood of '09" })).toBeVisible();
  const address = page.url();
  expect(address).toContain("/event/evt_9ab3kd");

  await palette(page, "move the off-page events");
  const ask = page.getByRole("alertdialog").or(page.getByRole("dialog"));
  await expect(ask).toContainText("off-page events");
  await both(page);
  // Not until it's asked for.
  expect(book.read(FLOOD)).toBe(was);
  await ask.getByRole("button", { name: /^Move/ }).press("Enter");
  await expect(ask).toHaveCount(0);
  await expect.poll(() => book.read(FLOOD)).toContain("name: The flood of '09\nsummary: The father holds the seventh pier");
  await expect.poll(book.subject).toBe("Bible: 3 off-page events moved into the entries");
  // Its old address opens its entry, its time and those it names with it.
  await page.goto(address);
  await expect(page).toHaveURL(/\/bible\/evt_9ab3kd$/);
  const event = page.getByRole("region", { name: "The flood of '09" });
  await expect(event.getByText("2 Nov 2009 · 3 days")).toBeVisible();
  await expect(event).toContainText("Tomas Hale");
  await both(page);
  // The idea that mentions it still does.
  await expect(page.getByRole("region", { name: "In your notes" }).getByRole("link")).toHaveText(["What if Ben never sold the plans?"]);
});

test("the move is offered with the off-page events, and Undo takes it back whole (#474)", async ({ page, app }) => {
  const book = await open(page, app, app.bookRepo(unmoved("sample-novel"), "varn"));
  const was = [FLOOD, "book.yaml"].map(book.read);
  await palette(page, "story bible");
  await page.locator("section#off-the-page").getByRole("button", { name: /^Move the off-page events/ }).click();
  await page.getByRole("alertdialog").or(page.getByRole("dialog")).getByRole("button", { name: /^Move/ }).click();
  await expect(page.locator("section#off-the-page")).toHaveCount(0);
  await expect(page.getByRole("region", { name: /^Events/ }).getByRole("link", { name: /The flood of '09/ })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.locator("section#off-the-page")).toBeVisible();
  expect([FLOOD, "book.yaml"].map(book.read)).toEqual(was);
});

test("an event is written as a scene from its page: kept and naming it, or gone when nothing refers to it (#474)", async ({ page, app }) => {
  const book = await open(page, app, app.novelRepo("varn"));
  // A note mentions it: kept.
  await palette(page, "event: the flood");
  await page.getByRole("button", { name: "Write it as a scene" }).click();
  let dialog = page.getByRole("dialog", { name: "Write “The flood of '09” as a scene" });
  await expect(dialog.getByRole("radio", { name: "Remove it: the scene takes its place" })).toBeDisabled();
  await expect(dialog).toContainText("Something in the book refers to it, so it's kept.");
  await both(page);
  await page.keyboard.press("Escape");

  await palette(page, "event: the plans");
  await expect(page.getByRole("region", { name: "The plans are stolen" })).toBeVisible();
  await palette(page, "write the plans are stolen as a scene");
  dialog = page.getByRole("dialog", { name: "Write “The plans are stolen” as a scene" });
  await dialog.getByRole("combobox", { name: "Chapter" }).selectOption("ch_01dde6");
  await dialog.getByRole("button", { name: "Write the scene" }).press("Enter");
  await expect(page.getByRole("textbox", { name: /Scene text/ })).toBeVisible();
  const scene = book.read("manuscript/01-return/02-old-debts/03-the-plans-are-stolen.md");
  expect(scene).toContain("title: The plans are stolen\nsynopsis: Off page. Ben uses Tomas's key.\n");
  expect(scene).toContain("characters:\n  - char_b3n0vs\n");
  expect(book.read("bible/events/the-plans-are-stolen.md")).toContain(`scene: ${/^id: (sc_\w+)$/m.exec(scene)![1]}`);
  await expect(page.getByText("Shows the event “The plans are stolen”.")).toBeVisible();

  await palette(page, "event: ada leaves");
  await page.getByRole("button", { name: "Write it as a scene" }).click();
  dialog = page.getByRole("dialog", { name: "Write “Ada leaves for the polytechnic” as a scene" });
  await dialog.getByRole("radio", { name: "Remove it: the scene takes its place" }).check();
  await dialog.getByRole("button", { name: "Write the scene" }).click();
  await expect(page.getByRole("textbox", { name: /Scene text/ })).toBeVisible();
  expect(existsSync(join(book.dir, "bible/events/ada-leaves-for-the-polytechnic.md"))).toBe(false);
  expect(app.git(book.dir, "status", "--porcelain")).toBe("");
});

test("a note that says more than a summary holds becomes an event and stays, as what's said about it (#474)", async ({ page, app }) => {
  const book = await open(page, app, app.novelRepo("varn"));
  await palette(page, "note: what if ben");
  await page.getByRole("button", { name: "Make it an event or a scene" }).click();
  const dialog = page.getByRole("dialog", { name: /^Make “What if Ben/ });
  await expect(dialog.getByRole("radio", { name: "An event, and the note about it" })).toBeChecked();
  await expect(dialog.getByRole("radio", { name: "Remove it" })).toBeDisabled();
  await both(page);
  await dialog.getByRole("button", { name: "Make the event" }).press("Enter");
  await expect(page.getByRole("region", { name: "What if Ben never sold the plans?" }).getByRole("heading", { level: 2 }).first()).toBeVisible();
  await expect.poll(() => book.read("notes/what-if-ben-never-sold.md")).toMatch(/\nbecame: evt_\w{6}\n---\n[\s\S]*Unless the debt goes back to \[the flood\]\(#evt_9ab3kd\)\.\n$/);
});

test("the outline in story time shows events among the scenes, a long stretch of them folded until it's opened (#474)", async ({ page, app }) => {
  await open(page, app, app.novelRepo("varn"), (dir) => {
    ["1204", "1231", "1377", "1403", "1547"].forEach((year, k) => writeFileSync(join(dir, `bible/events/y${year}.md`), `---\nid: evt_aaaaa${"abcde"[k]}\nname: The year ${year}\nwhen: { at: "${year}" }\n---\n`));
  });
  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Outline" }).click();
  await page.getByRole("radiogroup", { name: "Order" }).getByText("Story time", { exact: true }).click();
  const table = page.getByRole("table");
  const fold = table.getByRole("button", { name: /1204 to 2009 · 6 events/ });
  await expect(fold).toHaveAttribute("aria-expanded", "false");
  // Those between scenes, too few to fold, are rows.
  await expect(table.getByRole("row", { name: /The plans are stolen/ })).toContainText("Event");
  await expect(table.getByRole("link", { name: "The year 1204" })).toHaveCount(0);
  await both(page);
  await fold.press("Enter");
  await expect(fold).toHaveAttribute("aria-expanded", "true");
  await expect(fold).toBeFocused();
  await expect(table.getByRole("link", { name: "The flood of '09" })).toBeVisible();
  await palette(page, "outline: fold 1204");
  await expect(fold).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("radiogroup", { name: "Show the outline as" }).getByText("Cards", { exact: true }).click();
  const cards = page.getByRole("list", { name: "In story time" });
  await expect(cards.getByRole("listitem", { name: "The plans are stolen, event" })).toBeVisible();
  await expect(cards.getByRole("button", { name: /1204 to 2009 · 6 events/ })).toBeVisible();
  await both(page);
});

test("a new campaign has events: its world's history, dated by year (#474)", async ({ page, app }) => {
  const dir = app.bookRepo(join(import.meta.dirname, "../../../examples/sample-campaign"), "bell");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "event: the sea takes");
  const event = page.getByRole("region", { name: "The sea takes the temple" });
  await expect(event.getByText("1390")).toBeVisible();
  await expect(event).toContainText("The Tide Choir");
  await expect(event.getByRole("button", { name: "Write it as a scene" })).toBeVisible();
  await both(page);
  await palette(page, "timeline");
  await expect(page.getByRole("tabpanel", { name: "Timeline" }).getByRole("link", { name: "The sea takes the temple", exact: true })).toBeVisible();
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, userAgent, hasTouch: true });

  test("the off-page events are moved, and one written as a scene, by touch, and it fits (#474)", async ({ page, app }) => {
    const book = await open(page, app, app.bookRepo(unmoved("sample-novel"), "varn"));
    const fits = async () => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)).toBeLessThanOrEqual(0);
    await palette(page, "story bible");
    await page.locator("section#off-the-page").getByRole("button", { name: /^Move the off-page events/ }).tap();
    const ask = page.getByRole("alertdialog").or(page.getByRole("dialog"));
    await fits();
    await ask.getByRole("button", { name: /^Move/ }).tap();
    await expect.poll(() => book.read(FLOOD)).toContain("name: The flood of '09");
    // The page has read the book again: they're entries here too.
    await expect(page.locator("section#off-the-page")).toHaveCount(0);
    await palette(page, "event: the plans");
    await page.getByRole("button", { name: "Write it as a scene" }).tap();
    const dialog = page.getByRole("dialog", { name: "Write “The plans are stolen” as a scene" });
    await both(page);
    await fits();
    await dialog.getByRole("button", { name: "Write the scene" }).tap();
    await expect.poll(() => readdirSync(join(book.dir, "manuscript"), { recursive: true, encoding: "utf8" }).some((f) => f.endsWith("the-plans-are-stolen.md"))).toBe(true);
  });
});
