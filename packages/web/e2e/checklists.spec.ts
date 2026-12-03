import { readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Locator, type Page } from "@playwright/test";
import { axe, expect, test, type App } from "./fixtures.ts";

/** Checklists in a piece's text and in notes (#273): `- [ ]` shown as a checkbox, ticked by click, tap or Space, one character changed. */

const BRIDGE = "manuscript/01-return/01-arrival/02-the-bridge.md";
const IDEA = "notes/what-if-ben-never-sold.md";
const LIST = "- [ ] Pay the toll\n-  [X] Fold the *flags*,\n   all of them\n";

/** The sample novel with a checklist at the end of a scene and of a note, committed, and open. */
async function openWithChecklists(page: Page, app: App): Promise<string> {
  const dir = app.novelRepo("varn");
  for (const file of [BRIDGE, IDEA]) writeFileSync(join(dir, file), `${readFileSync(join(dir, file), "utf8").trimEnd()}\n\n${LIST}`);
  app.git(dir, "commit", "-qam", "Checklists");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  return dir;
}

/** The file now, against the file before: each position that differs, with the character it has now. */
function changes(before: string, now: string): [number, string][] {
  expect(now.length).toBe(before.length);
  return [...now].flatMap((ch, i) => (ch === before[i] ? [] : [[i, ch] as [number, string]]));
}

/** The position of the character between the brackets of the item that starts with `words`. */
const box = (text: string, words: string) => text.lastIndexOf("] ", text.indexOf(words)) - 1;

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** Tick by click, by Space on the box, and by Mod+Enter in the words; each a single character in the file. */
async function tickEveryWay(page: Page, text: Locator, read: () => string) {
  const original = read();
  const toll = text.getByRole("checkbox", { name: "Pay the toll" });
  const flags = text.getByRole("checkbox", { name: "Fold the flags, all of them" });
  await expect(toll).not.toBeChecked();
  await expect(flags).toBeChecked();
  await audit(page);

  await text.getByText("Fold the").click();
  await toll.click();
  await expect(toll).toBeChecked();
  // The click ticks the box without taking the caret out of the words.
  await expect(text).toBeFocused();
  await expect.poll(() => changes(original, read()), { timeout: 10_000 }).toEqual([[box(original, "Pay the toll"), "x"]]);

  await flags.focus();
  await page.keyboard.press("Space");
  await expect(flags).not.toBeChecked();
  await expect
    .poll(() => changes(original, read()), { timeout: 10_000 })
    .toEqual([
      [box(original, "Pay the toll"), "x"],
      [box(original, "Fold the"), " "],
    ]);

  // From the words, by keyboard: the box has no focus to say it, so the change is announced.
  await text.getByText("Pay the toll").click();
  // ProseMirror puts its own selection back 20 ms after the text takes focus if it hasn't read the page's yet: quicker than a person, wait for it.
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => setTimeout(done, 20))));
  await page.keyboard.press("ControlOrMeta+Enter");
  await expect(toll).not.toBeChecked();
  await expect(page.getByRole("status").filter({ hasText: "Not ticked: Pay the toll" })).toBeAttached();
  await expect.poll(() => changes(original, read()), { timeout: 10_000 }).toEqual([[box(original, "Fold the"), " "]]);
  await audit(page);
}

test("in a scene, a checklist item ticks by click, by Space and by Mod+Enter, one character each, and Enter makes another", async ({ page, app }) => {
  const dir = await openWithChecklists(page, app);
  const read = () => readFileSync(join(dir, BRIDGE), "utf8");
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await tickEveryWay(page, text, read);

  // A new item after a checklist item is one too, unticked; its words written, the list is written afresh.
  await page.keyboard.press("End");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Ring the bell");
  await expect(text.getByRole("checkbox", { name: "Ring the bell" })).not.toBeChecked();
  await expect.poll(read, { timeout: 10_000 }).toMatch(/\n- \[ \] Pay the toll\n- \[ \] Ring the bell\n- \[ \] Fold the \*flags\*, all of them\n$/);
});

test("in a note, a checklist item ticks by click, by Space and by Mod+Enter, one character each", async ({ page, app }) => {
  const dir = await openWithChecklists(page, app);
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
  const text = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await expect(text).toBeVisible();
  await tickEveryWay(page, text, () => readFileSync(join(dir, IDEA), "utf8"));
});

test.describe("on a phone", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("a tap on the box ticks it, in a note and in a scene, and the list fits the screen", async ({ page, app }) => {
    const dir = await openWithChecklists(page, app);
    const id = new URL(page.url()).pathname.split("/")[2]!;
    const fits = async () => expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(390);

    await page.goto(`${new URL(page.url()).origin}/novels/${id}/note/note_w1fben`);
    const note = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
    const before = readFileSync(join(dir, IDEA), "utf8");
    const toll = note.getByRole("checkbox", { name: "Pay the toll" });
    // A target a finger can hit: the box's label is at least 24 px square.
    const target = await toll.locator("..").boundingBox();
    expect(Math.min(target!.width, target!.height)).toBeGreaterThanOrEqual(24);
    await toll.tap();
    await expect(toll).toBeChecked();
    await expect.poll(() => changes(before, readFileSync(join(dir, IDEA), "utf8")), { timeout: 10_000 }).toEqual([[box(before, "Pay the toll"), "x"]]);
    await fits();
    await audit(page);

    await page.goto(`${new URL(page.url()).origin}/novels/${id}`);
    const scene = page.getByRole("textbox", { name: "Chapter text" });
    const original = readFileSync(join(dir, BRIDGE), "utf8");
    const flags = scene.getByRole("checkbox", { name: "Fold the flags, all of them" });
    await flags.scrollIntoViewIfNeeded();
    await flags.tap();
    await expect(flags).not.toBeChecked();
    await expect.poll(() => changes(original, readFileSync(join(dir, BRIDGE), "utf8")), { timeout: 10_000 }).toEqual([[box(original, "Fold the"), " "]]);
    await fits();
  });
});
