import { mkdirSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, test, type App, unmoved } from "./fixtures.ts";
import { makePicture } from "./pictures.ts";

/*
 * A picture the book has already, put where a new one can be (#556): in a text, a note and on a board
 * from its own file, with its description; framed into a new one for an entry and the cover.
 */

const sample = unmoved("sample-campaign");
const MAP = "images/map.jpg", SEAL = "images/seal.jpg";

async function open(page: Page, app: App) {
  const dir = app.bookRepo(sample, "campaign");
  mkdirSync(join(dir, "images"), { recursive: true });
  mkdirSync(join(dir, "boards"), { recursive: true });
  writeFileSync(join(dir, MAP), await makePicture(page, { width: 1200, height: 600 }));
  writeFileSync(join(dir, SEAL), await makePicture(page, { width: 900, height: 900 }));
  writeFileSync(join(dir, "images/_descriptions.yaml"), `- { picture: "${MAP}", description: "A map of Saltmere" }\n- { picture: "${SEAL}", description: "The harbour seal" }\n`);
  writeFileSync(join(dir, "boards/plans.yaml"), "# A mood board. Kept by Writer.\nid: board_p1ans0\ntitle: Plans\ncards: []\n");
  writeFileSync(join(dir, "notes/harbour.md"), "---\nid: note_harb0r\ntitle: The harbour\ncreated: 2026-01-01\n---\n\nShips come in at dusk.\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Two pictures");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await page.waitForURL(/\/novels\//);
  const book = page.url().replace(/(\/novels\/[^/?#]+).*$/, "$1");
  const images = () => readdirSync(join(dir, "images")).filter((n) => !n.startsWith("_")).sort();
  return { dir, book, images, read: (p: string) => readFileSync(join(dir, p), "utf8") };
}

const choices = (page: Page) => page.getByRole("dialog", { name: "Pictures in the campaign" });
const inBothThemes = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

test("into a note, by keyboard: found by its description, which comes with it, and no second copy (#557)", async ({ page, app }) => {
  const { book, images, read } = await open(page, app);
  await page.goto(`${book}/note/note_harb0r`);
  const prose = page.getByRole("textbox", { name: "Note: The harbour" });
  await prose.press("ControlOrMeta+End");
  await palette(page, "Insert a picture");
  const dialog = page.getByRole("dialog", { name: "Insert a picture" });
  await dialog.getByRole("button", { name: "From the campaign's pictures…" }).press("Enter");
  await expect(choices(page).getByLabel("Search")).toBeFocused();
  await expect(choices(page).getByRole("status")).toHaveText("2 pictures");
  await inBothThemes(page);
  await page.keyboard.type("nothing like it");
  await expect(choices(page).getByRole("status")).toHaveText("No picture matches.");
  await choices(page).getByLabel("Search").fill("saltmere");
  await expect(choices(page).getByRole("status")).toHaveText("1 picture");
  await choices(page).getByRole("button", { name: "A map of Saltmere" }).press("Enter");
  await expect(choices(page)).toBeHidden();
  await expect(dialog.getByLabel("Description")).toHaveValue("A map of Saltmere");
  await expect(dialog.getByLabel("Description")).toBeFocused();
  // Another instead: its own description takes the first one's place.
  await dialog.getByRole("button", { name: "From the campaign's pictures…" }).press("Enter");
  await choices(page).getByRole("button", { name: "The harbour seal" }).press("Enter");
  await expect(dialog.getByLabel("Description")).toHaveValue("The harbour seal");
  await inBothThemes(page);
  await dialog.getByLabel("Description").press("Enter");
  await expect(dialog).toBeHidden();
  await expect(prose.getByRole("img", { name: "The harbour seal" })).toBeVisible();
  await expect.poll(() => read("notes/harbour.md")).toContain(`![The harbour seal](/${SEAL})`);
  expect(images()).toEqual(["map.jpg", "seal.jpg"]);
});

test("into a session's text, and onto a board at its own shape (#557)", async ({ page, app }) => {
  const { dir, images, read } = await open(page, app);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "Insert a picture");
  await page.getByRole("dialog", { name: "Insert a picture" }).getByRole("button", { name: "From the campaign's pictures…" }).click();
  await choices(page).getByRole("button", { name: "A map of Saltmere" }).click();
  await page.getByRole("dialog", { name: "Insert a picture" }).getByRole("button", { name: "Insert" }).click();
  await expect(page.getByRole("textbox", { name: "Session text" }).getByRole("img", { name: "A map of Saltmere" })).toBeVisible();
  const saved = () => readdirSync(dir, { recursive: true, encoding: "utf8" }).some((f) => f.endsWith(".md") && read(f).includes(`![A map of Saltmere](/${MAP})`));
  await expect.poll(saved, { timeout: 15_000 }).toBe(true);

  await page.getByRole("navigation", { name: "Views" }).getByRole("list", { name: "Boards" }).getByRole("link", { name: "Plans" }).click();
  await page.getByRole("button", { name: "Add a picture" }).click();
  const adding = page.getByRole("dialog", { name: "Add a picture to the board" });
  await adding.getByRole("button", { name: "From the campaign's pictures…" }).click();
  await choices(page).getByRole("button", { name: "A map of Saltmere" }).click();
  await expect(adding.getByRole("img", { name: "A map of Saltmere" })).toBeVisible();
  await adding.getByRole("button", { name: "Add", exact: true }).click();
  await expect(adding).toBeHidden();
  await expect.poll(() => read("boards/plans.yaml")).toContain(`picture: ${MAP}, description: A map of Saltmere`);
  // Twice as wide as it's high, as the picture is.
  const [, width, height] = /size: \[ ?(\d+), (\d+) ?\]/.exec(read("boards/plans.yaml"))!;
  expect(Number(width) / Number(height)).toBeCloseTo(2, 1);
  expect(images()).toEqual(["map.jpg", "seal.jpg"]);
});

test("for an entry and the cover it's framed into a picture of its own, and the one chosen stays as it was (#557)", async ({ page, app }) => {
  const { dir, book, images, read } = await open(page, app);
  const was = readFileSync(join(dir, SEAL));
  await page.goto(`${book}/bible/npc_v0ss01`);
  await page.getByRole("button", { name: "From the campaign's pictures…" }).press("Enter");
  await choices(page).getByRole("button", { name: "The harbour seal" }).press("Enter");
  const framing = page.getByRole("dialog", { name: "Portrait of Voss" });
  await expect(framing).toContainText("seal.jpg · 900 × 900 px");
  await framing.getByRole("button", { name: "Use this portrait" }).click();
  await expect(framing).toBeHidden();
  await expect(page.getByRole("img", { name: "Portrait of Voss" })).toBeVisible();
  await expect.poll(() => read("codex/npcs/voss.md")).toContain("image: images/voss.jpg");
  expect(images()).toEqual(["map.jpg", "seal.jpg", "voss.jpg"]);
  expect(readFileSync(join(dir, SEAL)).equals(was)).toBe(true);

  // Changed for another of the book's, from its pencil.
  await page.getByRole("button", { name: "Change the portrait" }).click();
  await page.getByRole("menuitem", { name: "From the campaign's pictures…" }).click();
  await choices(page).getByRole("button", { name: "A map of Saltmere" }).click();
  await expect(framing).toContainText("map.jpg · 1200 × 600 px");
  await inBothThemes(page);
  await framing.getByRole("button", { name: "Cancel" }).click();

  await palette(page, "Compile the");
  const compile = page.getByRole("dialog", { name: /^Compile/ });
  await compile.getByRole("button", { name: "From the campaign's pictures…" }).click();
  await choices(page).getByRole("button", { name: "The harbour seal" }).click();
  await page.getByRole("button", { name: "Use this cover" }).click();
  await expect.poll(() => read("book.yaml")).toContain("cover: images/cover.jpg");
  expect(readFileSync(join(dir, SEAL)).equals(was)).toBe(true);
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("from Picture on the bar above the keyboard, and on a board, by touch (#557)", async ({ page, app }) => {
    const { book, images, read } = await open(page, app);
    await page.goto(`${book}/note/note_harb0r`);
    const prose = page.getByRole("textbox", { name: "Note: The harbour" });
    await prose.tap();
    const bar = page.getByRole("toolbar", { name: "Writing" });
    await bar.getByRole("button", { name: "Picture" }).tap();
    const from = bar.getByRole("button", { name: "Choose from the campaign's pictures" });
    expect((await from.boundingBox())!.height).toBeGreaterThanOrEqual(48);
    await from.tap();
    await expect(choices(page).getByRole("button", { name: "The harbour seal" })).toBeVisible();
    await inBothThemes(page);
    // Left without choosing: back in the note, with nothing else to close.
    await choices(page).getByRole("button", { name: "Cancel" }).tap();
    await expect(choices(page)).toHaveCount(0);
    await expect(page.getByRole("dialog", { name: "Insert a picture" })).toHaveCount(0);
    await prose.tap();
    await bar.getByRole("button", { name: "Picture" }).tap();
    await from.tap();
    await choices(page).getByRole("button", { name: "The harbour seal" }).tap();
    const dialog = page.getByRole("dialog", { name: "Insert a picture" });
    await expect(dialog.getByRole("img", { name: "The harbour seal" })).toBeVisible();
    await dialog.getByRole("button", { name: "Insert" }).tap();
    await expect.poll(() => read("notes/harbour.md")).toContain(`![The harbour seal](/${SEAL})`);
    expect(images()).toEqual(["map.jpg", "seal.jpg"]);

    await page.goto(`${book}/bible/npc_v0ss01`);
    const entry = page.getByRole("button", { name: "From the campaign's pictures…" });
    await expect(entry).toBeVisible();
    expect((await entry.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    // No wider than the slot over it, so the name keeps its room.
    expect((await entry.boundingBox())!.width).toBeLessThanOrEqual((await page.getByRole("button", { name: "Add a portrait" }).boundingBox())!.width + 1);
  });
});
