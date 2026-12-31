import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";
import { dropPicture, makePicture, pastePicture, pictureIn } from "./pictures.ts";

/**
 * Pictures that belong to the book (#527, D36): added on the Pictures page with nothing showing them yet
 * (#530), kept there with their description when what showed them lets them go (#529), found again there,
 * and deleted only there (#531).
 */

const IDEA = "notes/what-if-ben-never-sold.md";
const OWN = "images/_descriptions.yaml";
const SAVED = { timeout: 10_000 };

async function open(page: Page, app: App, path = "pictures") {
  const dir = app.novelRepo("varn");
  await app.restart(dir);
  const url = new URL(app.launchUrl);
  url.pathname = `${url.pathname}/${path}`;
  await page.goto(url.toString());
  const read = (p: string) => readFileSync(join(dir, p), "utf8");
  return { dir, read, own: () => (existsSync(join(dir, OWN)) ? read(OWN).split("\n").filter((l) => l.startsWith("- ")) : []), last: () => app.git(dir, "log", "-1", "--format=%s").trim(), clean: () => app.git(dir, "status", "--porcelain") };
}

const unused = (page: Page) => page.getByRole("list", { name: "Not used anywhere" }).getByRole("button");
const adding = (page: Page) => page.getByRole("dialog", { name: "Add pictures" });
const inBothThemes = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
};

test("pictures are chosen, dropped and pasted on the Pictures page, each with a description or none, and stay with nothing showing them", async ({ page, app }) => {
  const book = await open(page, app);
  await expect(page.getByText("No pictures in the novel yet.")).toBeVisible();

  // Two chosen at once, by the keyboard: one described, one not; a file that isn't an image is said, not added.
  const map = await makePicture(page, { width: 3000, height: 1500, name: "IMG_1.jpg" });
  const mill = await makePicture(page, { width: 600, height: 400, name: "Old Mill.jpg" });
  const chooser = page.waitForEvent("filechooser");
  await page.getByRole("button", { name: "Add pictures" }).focus();
  await page.keyboard.press("Enter");
  await (await chooser).setFiles([
    { name: "IMG_1.jpg", mimeType: "image/jpeg", buffer: map },
    { name: "Old Mill.jpg", mimeType: "image/jpeg", buffer: mill },
    { name: "plan.pdf", mimeType: "application/pdf", buffer: Buffer.from("%PDF") },
  ]);
  const dialog = adding(page);
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await expect(dialog.getByRole("alert")).toContainText("plan.pdf isn't an image");
  await expect(dialog.getByLabel("Description of picture 1")).toBeFocused();
  await expect(dialog.getByRole("button", { name: "Add 2 pictures" })).toBeEnabled();
  await inBothThemes(page);
  await page.keyboard.type("A map of Varn");
  await page.keyboard.press("Enter");
  await expect(dialog).toBeHidden();
  await expect(page.getByRole("status").filter({ hasText: "Added 2 pictures to the novel." })).toBeVisible();
  await expect(unused(page)).toHaveCount(2);
  await expect(page.getByRole("button", { name: "A map of Varn" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Add pictures" })).toBeFocused();
  await expect(page.getByRole("button", { name: "old-mill.jpg" })).toBeVisible();
  expect(pictureIn(book.dir, "images/a-map-of-varn.jpg")).toEqual({ type: "image/jpeg", width: 1600, height: 800 });
  expect(book.own()).toEqual(['- { picture: "images/a-map-of-varn.jpg", description: "A map of Varn" }']);
  expect(book.last()).toBe("Add the picture “images/old-mill.jpg”");
  expect(book.clean()).toBe("");

  // Dropped on the page, then another pasted into the dialog; one left out.
  await makePicture(page, { width: 500, height: 500, name: "seal.jpg" });
  await dropPicture(page, page.getByRole("heading", { level: 1 }));
  await expect(dialog.getByLabel("Description")).toBeFocused();
  await pastePicture(page);
  await expect(dialog.getByRole("listitem")).toHaveCount(2);
  await dialog.getByRole("button", { name: /^Leave out/ }).last().click();
  await dialog.getByLabel("Description").fill("The toll seal");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await expect(unused(page)).toHaveCount(3);

  // Pasted on the page itself.
  await page.getByRole("button", { name: "The toll seal" }).focus();
  await pastePicture(page);
  await expect(dialog.getByRole("listitem")).toHaveCount(1);
  await page.keyboard.press("Escape");
  await expect(dialog).toBeHidden();
  await expect(unused(page)).toHaveCount(3);

  // Described from its menu, and still so when it's opened again.
  await page.getByRole("button", { name: "old-mill.jpg" }).focus();
  await page.keyboard.press("Shift+F10");
  await page.getByRole("menuitem", { name: "Describe…" }).click();
  const describe = page.getByRole("dialog", { name: "Describe the picture" });
  await expect(describe.getByLabel("Description")).toBeFocused();
  await inBothThemes(page);
  await page.keyboard.type("The old mill");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("button", { name: "The old mill" })).toBeVisible();
  await page.reload();
  await expect(page.getByRole("button", { name: "The old mill" })).toBeVisible();
  expect(book.clean()).toBe("");
});

test("from the palette anywhere in the book, and its notice goes to the page", async ({ page, app }) => {
  await open(page, app, "notes");
  await expect(page.getByRole("heading", { level: 1, name: /^Notes/ })).toBeVisible();
  await palette(page, "add pictures to the novel");
  const dialog = adding(page);
  const chooser = page.waitForEvent("filechooser");
  await expect(dialog.getByRole("button", { name: "Choose pictures…" })).toBeFocused();
  await page.keyboard.press("Enter");
  await (await chooser).setFiles({ name: "ford.jpg", mimeType: "image/jpeg", buffer: await makePicture(page, { width: 400, height: 300 }) });
  await dialog.getByLabel("Description").fill("The ford");
  await dialog.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("status").getByRole("button", { name: "See Pictures" }).click();
  await expect(unused(page)).toHaveAccessibleName("The ford");
});

test("a picture let go by its only note is on the Pictures page with its description, found under Not used anywhere, and deleted there, by the keyboard, with Undo", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  const line = (name: string, alt: string) => `![${alt}](/images/${name}.jpg)\n`;
  writeFileSync(join(dir, IDEA), `${readFileSync(join(dir, IDEA), "utf8").trimEnd()}\n\n${line("plans", "Ben's plans")}`);
  writeFileSync(join(dir, "notes/the-varn-bridge.md"), `${readFileSync(join(dir, "notes/the-varn-bridge.md"), "utf8").trimEnd()}\n\n${line("bridge", "The bridge")}`);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  mkdirSync(join(dir, "images"), { recursive: true });
  for (const name of ["plans", "bridge"]) writeFileSync(join(dir, `images/${name}.jpg`), await makePicture(page, { width: 400, height: 300, name }));
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Pictures");
  const own = () => (existsSync(join(dir, OWN)) ? readFileSync(join(dir, OWN), "utf8") : "");

  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Pictures" }).click();
  await expect(unused(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: /^Not used anywhere/ })).toHaveCount(0);

  // Off the note, in its text.
  await page.getByRole("button", { name: "Ben's plans" }).click();
  await page.getByRole("dialog", { name: "Ben's plans" }).getByRole("button", { name: "Go to where it's used" }).click();
  const prose = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await expect(prose.locator(".ghw-picture.ProseMirror-selectednode")).toBeVisible();
  await page.keyboard.press("Delete");
  await expect.poll(own, SAVED).toContain(`- { picture: "images/plans.jpg", description: "Ben's plans" }\n`);

  // On the page: apart, and by itself with the filter, which the address keeps.
  const url = new URL(app.launchUrl);
  url.pathname = `${url.pathname}/pictures`;
  await page.goto(url.toString());
  await expect(unused(page)).toHaveAccessibleName("Ben's plans");
  const filter = page.getByRole("button", { name: "Not used anywhere 1" });
  await filter.click();
  await expect(page.getByRole("button", { name: "The bridge" })).toHaveCount(0);
  await expect(page.getByRole("status").filter({ hasText: "1 picture matches" })).toBeVisible();
  await expect(page).toHaveURL(/[?&]in=unused/);
  await inBothThemes(page);
  await filter.click();

  // Deleted with the Delete key, the focus going to what's left; Undo has it back, described.
  await unused(page).focus();
  await page.keyboard.press("Delete");
  const asking = page.getByRole("alertdialog", { name: "Delete “Ben's plans” from the novel?" });
  await expect(asking).toContainText("It's not used anywhere.");
  await page.keyboard.press("Escape");
  await expect(unused(page)).toBeFocused();
  await page.keyboard.press("Delete");
  await asking.getByRole("button", { name: "Delete" }).click();
  await expect(unused(page)).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Add pictures" })).toBeFocused();
  expect(existsSync(join(dir, "images/plans.jpg"))).toBe(false);
  expect(own()).not.toContain("plans.jpg");
  await page.getByRole("status").getByRole("button", { name: "Undo" }).click();
  await expect(unused(page)).toHaveAccessibleName("Ben's plans");

  // One in use, from its large view: where it's used is said first, and it goes from there too.
  await page.getByRole("button", { name: "The bridge" }).click();
  await page.getByRole("dialog", { name: "The bridge" }).getByRole("button", { name: "Delete from the book…" }).click();
  const used = page.getByRole("alertdialog", { name: "Delete “The bridge” from the novel?" });
  await expect(used.getByRole("listitem")).toHaveText(["the note “The Varn Bridge”"]);
  await used.getByRole("button", { name: "Delete" }).click();
  await expect(page.getByRole("button", { name: "The bridge" })).toHaveCount(0);
  expect(readFileSync(join(dir, "notes/the-varn-bridge.md"), "utf8")).not.toContain("bridge.jpg");
});

test.describe("on a phone, 412 × 915", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 412, height: 915 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("photos are added and one deleted by touch, everything a finger's size and within the screen", async ({ page, app }) => {
    const book = await open(page, app);
    const chooser = page.waitForEvent("filechooser");
    await page.getByRole("button", { name: "Add pictures" }).tap();
    const chosen = await chooser;
    expect(chosen.isMultiple()).toBe(true);
    const photo = await makePicture(page, { width: 3000, height: 4000 });
    await chosen.setFiles(["one", "two"].map((name) => ({ name: `${name}.jpg`, mimeType: "image/jpeg", buffer: photo })));
    const dialog = adding(page);
    const add = dialog.getByRole("button", { name: "Add 2 pictures" });
    await expect(add).toBeEnabled({ timeout: 15_000 });
    for (const button of await dialog.getByRole("button").all()) expect((await button.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(412);
    await inBothThemes(page);
    await dialog.getByLabel("Description of picture 1").fill("The ferry");
    await add.tap();
    await expect(unused(page)).toHaveCount(2);
    expect(pictureIn(book.dir, "images/the-ferry.jpg")).toEqual({ type: "image/jpeg", width: 1200, height: 1600 });

    await page.getByRole("button", { name: "The ferry" }).tap();
    await page.getByRole("dialog", { name: "The ferry" }).getByRole("button", { name: "Delete from the book…" }).tap();
    await page.getByRole("alertdialog").getByRole("button", { name: "Delete" }).tap();
    await expect(unused(page)).toHaveCount(1);
    expect(book.own()).toEqual([]);
  });
});
