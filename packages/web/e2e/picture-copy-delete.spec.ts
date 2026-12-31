import { existsSync, mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, test, type App } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/**
 * The picture menu's book-wide items (#372): Copy to… another note (or a new one), a piece, an entry
 * or a board, the file shared; Delete from the book, every use named, all taken out with the file in
 * one change that Undo takes back; and a picture pasted onto a board, saved as Add a picture saves it.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
const NOTE = "notes/at-the-table.md";
const BOARD = "boards/the-belfry.yaml";
const SAVED = { intervals: [100, 250] };

const pageOf = (app: App, path: string) => {
  const book = new URL(app.launchUrl).pathname;
  return app.launchUrl.replace(book, `${book}/${path}`);
};
const items = (page: Page) => page.getByRole("menu").getByRole("menuitem");

/** The sample campaign with an empty board, and a picture of the bell in its note. */
async function withBell(page: Page, app: App) {
  const dir = app.bookRepo(sample, "campaign");
  mkdirSync(join(dir, "boards"));
  writeFileSync(join(dir, BOARD), "# A mood board. Kept by Writer.\nid: board_be1fry\ntitle: Moods of the bell\ncards: []\n");
  const note = join(dir, NOTE);
  writeFileSync(note, `${readFileSync(note, "utf8").trimEnd()}\n\n![A great green bell](/images/the-bell.jpg)\n\nWho rings it?\n`);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  mkdirSync(join(dir, "images"), { recursive: true });
  writeFileSync(join(dir, "images/the-bell.jpg"), await makePicture(page, { width: 600, height: 400, name: "the-bell.jpg" }));
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  return { dir, read, images: () => readdirSync(join(dir, "images")) };
}

async function openNote(page: Page, app: App) {
  await page.goto(pageOf(app, "note/note_tab1e0"));
  const prose = page.getByRole("textbox", { name: "Note: Jo wants Aya's debt to come back" });
  const bell = prose.getByRole("img", { name: "A great green bell" });
  await expect.poll(() => bell.evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth)).toBe(600);
  return { prose, bell };
}

async function copyTo(page: Page, bell: ReturnType<Page["locator"]>, place: string) {
  await bell.click({ button: "right" });
  await items(page).filter({ hasText: "Copy to…" }).click();
  const dialog = page.getByRole("dialog", { name: "Copy the picture to…" });
  await dialog.getByRole("button", { name: /Where to/ }).click();
  await page.getByRole("option", { name: place, exact: true }).click();
  return dialog;
}

test("Copy to… a board and a new note shares the one file; Delete from the book, on the Pictures page, names all three uses, takes them out with the file, and Undo puts them back", async ({ page, app }) => {
  const book = await withBell(page, app);
  const before = { note: book.read(NOTE), board: book.read(BOARD) };
  const { bell } = await openNote(page, app);

  // To the board: a card of the picture, with its description.
  const dialog = await copyTo(page, bell, "Moods of the bell");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await dialog.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied the picture to “Moods of the bell”." })).toBeVisible();
  await expect.poll(() => book.read(BOARD)).toMatch(/\ncards:\n {2}- \{ picture: images\/the-bell\.jpg, description: A great green bell, at: \[ -?\d+, -?\d+ \], size: \[ \d+, \d+ \] \}\n$/);

  // To a new note, named by the picture's description; the board isn't offered again.
  await bell.click({ button: "right" });
  await items(page).filter({ hasText: "Copy to…" }).click();
  await page.getByRole("dialog", { name: "Copy the picture to…" }).getByRole("button", { name: /Where to/ }).click();
  await expect(page.getByRole("option", { name: "Moods of the bell", exact: true })).toHaveCount(0);
  await page.getByRole("option", { name: "A new note", exact: true }).click();
  await page.getByRole("dialog", { name: "Copy the picture to…" }).getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied the picture to “A great green bell”." })).toBeVisible();
  const made = () => readdirSync(join(book.dir, "notes")).filter((f) => f !== "at-the-table.md");
  await expect.poll(made).toHaveLength(1);
  const newNote = `notes/${made()[0]}`;
  await expect.poll(() => book.read(newNote)).toContain("![A great green bell](/images/the-bell.jpg)\n");
  expect(book.images()).toEqual(["the-bell.jpg"]);
  const copied = { note: book.read(newNote), board: book.read(BOARD) };

  // Delete from the book: each use named, then all of them gone with the file, the rest byte for byte.
  await page.goto(pageOf(app, "pictures"));
  await page.getByRole("button", { name: "A great green bell", exact: true }).click({ button: "right" });
  await items(page).filter({ hasText: "Delete from the book…" }).click();
  const asking = page.getByRole("alertdialog", { name: "Delete “A great green bell” from the campaign?" });
  await expect(asking.getByRole("listitem")).toHaveText(["the note “A great green bell”", "the note “Jo wants Aya's debt to come back”", "the board “Moods of the bell”"]);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await asking.getByRole("button", { name: "Delete" }).click();
  const notice = page.getByRole("status").filter({ hasText: "Deleted the picture from the campaign: it was in 3 places." });
  await expect(notice).toBeVisible();
  await expect(page.getByRole("button", { name: "A great green bell", exact: true })).toHaveCount(0);
  expect(book.read(NOTE)).toBe(before.note.replace("![A great green bell](/images/the-bell.jpg)\n\n", ""));
  expect(book.read(BOARD)).toBe(before.board);
  expect(book.read(newNote)).not.toContain("the-bell.jpg");
  expect(existsSync(join(book.dir, "images/the-bell.jpg"))).toBe(false);
  expect(app.git(book.dir, "log", "-1", "--format=%s").trim()).toBe("Delete the picture “A great green bell” from the campaign");

  // Undo: every use and the file back as they were.
  await notice.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("button", { name: "A great green bell", exact: true })).toBeVisible();
  expect(book.read(NOTE)).toBe(before.note);
  expect(book.read(BOARD)).toBe(copied.board);
  expect(book.read(newNote)).toBe(copied.note);
  expect(book.images().filter((f) => f !== "_descriptions.yaml")).toEqual(["the-bell.jpg"]);
});

test("Copy to… a piece and an entry adds the picture at the end of its words, the rest byte for byte", async ({ page, app }) => {
  const book = await withBell(page, app);
  const ENTRY = "codex/npcs/marta.md";
  const PIECE = "sessions/01-the-drowned-bell/01-session-1/01-prep.md";
  const before = { entry: book.read(ENTRY), piece: book.read(PIECE) };
  const { bell } = await openNote(page, app);

  let dialog = await copyTo(page, bell, "Marta Hollin");
  await dialog.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied the picture to “Marta Hollin”." })).toBeVisible();
  // Its words were none: the picture is its first.
  expect(book.read(ENTRY)).toBe(`${before.entry}![A great green bell](/images/the-bell.jpg)\n`);

  await bell.click({ button: "right" });
  await items(page).filter({ hasText: "Copy to…" }).click();
  dialog = page.getByRole("dialog", { name: "Copy the picture to…" });
  await dialog.getByRole("button", { name: /Where to/ }).click();
  await page.getByRole("option", { name: "Prep", exact: true }).first().click();
  await dialog.getByRole("button", { name: "Copy", exact: true }).click();
  await expect(page.getByRole("status").filter({ hasText: "Copied the picture to “Prep”." })).toBeVisible();
  expect(book.read(PIECE)).toBe(`${before.piece.trimEnd()}\n\n![A great green bell](/images/the-bell.jpg)\n`);
  expect(book.images()).toEqual(["the-bell.jpg"]);
});

test("a picture pasted onto a board is described and saved under images/, as Add a picture does", async ({ page, app }) => {
  const book = await withBell(page, app);
  await page.goto(pageOf(app, "boards/board_be1fry"));
  await expect(page.getByRole("heading", { level: 1, name: "Moods of the bell" })).toBeVisible();
  const png = await makePicture(page, { width: 320, height: 200, name: "pasted.png" });
  await page.evaluate((bytes) => {
    const data = new DataTransfer();
    data.items.add(new File([new Uint8Array(bytes)], "pasted.png", { type: "image/png" }));
    document.body.dispatchEvent(new ClipboardEvent("paste", { clipboardData: data, bubbles: true, cancelable: true }));
  }, [...png]);
  const adding = page.getByRole("dialog", { name: "Add a picture to the board" });
  await adding.getByLabel("Description").fill("A pasted plan");
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await expect(page.locator('.react-flow__node[aria-label="Picture: A pasted plan"]')).toBeVisible();
  await expect.poll(() => book.read(BOARD), SAVED).toContain("picture: images/a-pasted-plan.");
  expect(book.images().sort()).toEqual([expect.stringMatching(/^a-pasted-plan\.(jpg|png)$/), "the-bell.jpg"]);
});
