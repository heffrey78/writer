import { readFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { asDesktop, axe, caretAtEnd, expect, hear, launch, palette, selectionSettled, test, type App } from "./fixtures.ts";

/**
 * Dictating into a note (#532), everywhere one is written: opened over the Notes page, and in the
 * right sidebar's Notes tab. A button in sight, the key, the right-click menu and the palette; the
 * words in the note's file; stopped without closing the note. With a stand-in shell that can hear.
 */

const NOTE = "notes/what-if-ben-never-sold.md";

/** The sample novel at `path`, in a page whose shell can hear. */
async function open(page: Page, app: App, path = "", model: "ready" | "missing" = "ready"): Promise<(file: string) => string> {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  // The book's address, from a browser tab: the desktop app's library would open it in a window of its own.
  const tab = await page.context().newPage();
  await tab.goto(app.launchUrl);
  await expect(tab).toHaveURL(/\/novels\/[^/]+/);
  const book = `/novels/${new URL(tab.url()).pathname.split("/")[2]!}`;
  await tab.close();
  await asDesktop(page, { dictation: true, model });
  await launch(page, app, book);
  if (path) await page.goto(new URL(`${book}/${path}`, page.url()).href);
  return (file) => readFileSync(join(dir, file), "utf8");
}

/** A new note on the open scene, in the Notes tab, with the caret in its words. */
async function noteOnScene(page: Page) {
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await palette(page, "new note on this scene");
  await page.getByRole("textbox", { name: "Title of the new note" }).fill("Count the flags");
  await page.keyboard.press("Enter");
  const text = page.getByRole("textbox", { name: "Note: Count the flags" });
  await expect(text).toBeFocused();
  await page.keyboard.type("Nine flags.");
  return text;
}

const listening = (page: Page) => page.getByRole("group", { name: "Dictation" });
const sidebar = (page: Page) => page.getByRole("complementary", { name: "Right sidebar" });
const theNote = (page: Page) => page.getByRole("dialog", { name: "What if Ben never sold the plans?" });

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
}

test("a note opened over the Notes page is dictated into from its button, the key, the right-click menu and the palette, and Stop leaves it open", async ({ page, app }) => {
  const read = await open(page, app, "note/note_w1fben");
  const text = theNote(page).getByRole("textbox", { name: /^Note: What if/ });
  await caretAtEnd(page, text);
  await selectionSettled(page);

  const button = theNote(page).getByRole("button", { name: "Dictate", exact: true });
  await expect(button).toHaveAttribute("aria-pressed", "false");
  await button.click();
  await expect(listening(page)).toContainText("Listening…");
  await expect(text).toBeFocused();
  await expect(theNote(page).getByRole("button", { name: "Stop dictating" })).toHaveAttribute("aria-pressed", "true");
  await audit(page);
  await hear(page, { kind: "settled", text: "She stays away." });
  await expect.poll(() => read(NOTE), { timeout: 10_000 }).toMatch(/She stays away\.\n$/);

  // The indicator is outside the dialog: a press on it stops dictation, and isn't one that closes the note.
  await listening(page).getByRole("button", { name: "Stop dictating" }).click();
  await expect(listening(page)).toHaveCount(0);
  await expect(text).toBeFocused();

  await page.keyboard.press("ControlOrMeta+Shift+D");
  await expect(listening(page)).toBeVisible();
  // Escape stops it, and doesn't close the note.
  await page.keyboard.press("Escape");
  await expect(listening(page)).toHaveCount(0);
  await expect(text).toBeVisible();

  await text.getByText("She stays away.").click({ button: "right" });
  await page.getByRole("menuitem", { name: "Dictate" }).click();
  await expect(listening(page)).toBeVisible();
  await theNote(page).getByRole("button", { name: "Stop dictating" }).click();
  await expect(listening(page)).toHaveCount(0);

  await caretAtEnd(page, text);
  await palette(page, "dictate");
  await expect(listening(page)).toBeVisible();
  await hear(page, { kind: "settled", text: "The bridge stands." });
  await expect.poll(() => read(NOTE), { timeout: 10_000 }).toMatch(/She stays away\. The bridge stands\.\n$/);
});

test("a note in the Notes tab beside the text is dictated into from its own button, and the scene isn't", async ({ page, app }) => {
  const read = await open(page, app);
  const text = await noteOnScene(page);
  const button = sidebar(page).getByRole("button", { name: "Dictate" });
  await button.click();
  await expect(listening(page)).toContainText("Listening…");
  await expect(text).toBeFocused();
  await hear(page, { kind: "settled", text: "One missing." });
  await expect.poll(() => read("notes/count-the-flags.md"), { timeout: 10_000 }).toMatch(/Nine flags\. One missing\.\n$/);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).not.toContainText("One missing.");
  await audit(page);
  await sidebar(page).getByRole("button", { name: "Stop dictating" }).click();
  await expect(listening(page)).toHaveCount(0);
  await expect(text).toBeFocused();
});

test("the first Dictate in a note offers the speech model over it, then dictates into the note", async ({ page, app }) => {
  await open(page, app, "note/note_w1fben", "missing");
  const text = page.getByRole("textbox", { name: /^Note: What if/ });
  await caretAtEnd(page, text);
  await theNote(page).getByRole("button", { name: "Dictate", exact: true }).click();
  await page.getByRole("dialog", { name: "Dictation needs its speech model" }).getByRole("button", { name: "Download it (419 MB)" }).click();
  await page.getByRole("dialog", { name: "The speech model is in" }).getByRole("button", { name: "Dictate" }).click();
  await expect(listening(page)).toContainText("Listening…");
  await hear(page, { kind: "settled", text: "She stays away." });
  await expect(text).toContainText("She stays away.");
});

test("in a browser tab, a note offers no Dictate", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await noteOnScene(page);
  await expect(page.getByRole("button", { name: "Dictate" })).toHaveCount(0);
  await sidebar(page).getByRole("link", { name: "Open the note" }).click();
  await expect(page.getByRole("dialog").getByRole("textbox", { name: "Note: Count the flags" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Dictate" })).toHaveCount(0);
});

test.describe("on a phone", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("a note is dictated into by touch: from the bar above the keyboard on its page, and from its own button in the Notes tab", async ({ page, app }) => {
    const read = await open(page, app);
    const text = await noteOnScene(page);
    // The Notes tab is a sheet over the writing bar: the note's own button is the one in reach.
    const button = sidebar(page).getByRole("button", { name: "Dictate" });
    await expect(button).toBeInViewport({ ratio: 1 });
    const size = (await button.boundingBox())!;
    expect(Math.min(size.width, size.height)).toBeGreaterThanOrEqual(44);
    await button.tap();
    await expect(listening(page)).toContainText("Listening…");
    await expect(text).toBeFocused();
    await hear(page, { kind: "settled", text: "One missing." });
    await expect.poll(() => read("notes/count-the-flags.md"), { timeout: 10_000 }).toMatch(/Nine flags\. One missing\.\n$/);
    await audit(page);
    await listening(page).getByRole("button", { name: "Stop dictating" }).tap();
    await expect(listening(page)).toHaveCount(0);

    await sidebar(page).getByRole("link", { name: "Open the note" }).tap();
    const note = page.getByRole("dialog", { name: "Count the flags" });
    await note.getByText("One missing.").tap();
    await note.getByRole("toolbar", { name: "Writing" }).getByRole("button", { name: "Dictate" }).tap();
    await expect(listening(page)).toContainText("Listening…");
    await hear(page, { kind: "settled", text: "The wind took it." });
    await expect(note.getByRole("textbox", { name: "Note: Count the flags" })).toContainText("The wind took it.");
    await audit(page);
    await listening(page).getByRole("button", { name: "Stop dictating" }).tap();
    await expect(listening(page)).toHaveCount(0);
    await expect(note).toBeVisible();
  });
});
