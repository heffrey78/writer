import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { THEMES, tokensOf, type Mode } from "../src/themes.ts";
import { axe, expect, shelfAdd, test, type App } from "./fixtures.ts";

/**
 * A text line in a box shows focus quietly (#380, #382): clicked, its box's border turns the theme's
 * focus color and the line has no ring of its own, so there's one quiet border, not two bright ones.
 * The shelf's add line (in its popover over Add) and To do's, the notes' and pictures' searches, and the palette's field, in
 * light, dark and another theme. A chip reached by Tab keeps its ring. Axe in light and dark.
 */

const asRgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const paper = THEMES.find((t) => t.id === "paper")!;

/** The line's own outline, and its box's border color. */
const looks = (line: Locator) =>
  line.evaluate((el) => {
    const box = el.closest(".ghw-field");
    return { outline: getComputedStyle(el).outlineStyle, border: box ? getComputedStyle(box).borderTopColor : "no box" };
  });

/** One quiet border, in `theme`'s focus color for `mode`, and no ring inside it. */
async function quiet(page: Page, line: Locator, mode: Mode = "light", theme = paper) {
  await expect(line).toBeFocused();
  await page.emulateMedia({ colorScheme: mode });
  await expect.poll(() => looks(line), `${theme.name} ${mode}`).toEqual({ outline: "none", border: asRgb(tokensOf(theme, mode).focus) });
}

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

const pageOf = (app: App, path: string) => {
  const url = new URL(app.launchUrl);
  url.pathname = `${url.pathname.replace(/\/chapter.*$/, "")}/${path}`;
  url.search = "";
  return url.toString();
};

test("the add line on the shelf and on To do shows focus by one quiet border, light and dark, in another theme too; a chip keeps its ring", async ({ page, app }) => {
  test.setTimeout(120_000);
  await app.restart(app.bookRepo(fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url)), "journal"));
  await page.goto(app.launchUrl);
  await expect(page).not.toHaveURL(/token=/);
  const book = new URL(page.url()).pathname.split("/")[2]!;

  await page.goto(`${app.url}/`);
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  // The shelf's line opens from Add (#384), in a popover over it.
  await shelfAdd(page, "To-do");
  const shelfLine = page.getByRole("dialog", { name: "Add a to-do" }).getByRole("textbox", { name: /^Add a to-do/ });
  await shelfLine.click();
  await quiet(page, shelfLine, "light");
  await quiet(page, shelfLine, "dark");
  await audit(page);

  await page.goto(new URL(`/novels/${book}/tasks`, app.url).href);
  await expect(page.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();
  const line = page.getByRole("textbox", { name: "Add a to-do" });
  await line.click();
  await quiet(page, line, "light");
  await quiet(page, line, "dark");
  await audit(page);

  // Tab on to the day chips: the first keeps the keyboard ring, and the box goes quiet again.
  await page.emulateMedia({ colorScheme: "light" });
  const chip = page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Today" });
  for (let i = 0; i < 4 && !(await chip.evaluate((el) => el === document.activeElement)); i++) await page.keyboard.press("Tab");
  await expect(chip).toBeFocused();
  expect(await chip.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("solid");
  expect((await looks(line)).border).not.toBe(asRgb(tokensOf(paper, "light").focus));

  // Another theme: its own focus color.
  const study = THEMES.find((t) => t.id === "study")!;
  await page.evaluate(() => localStorage.setItem("ghw:appearance", JSON.stringify({ mode: "system", palette: "study" })));
  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "study");
  await line.click();
  await quiet(page, line, "light", study);
  await quiet(page, line, "dark", study);
  await audit(page);
});

test("the notes' and pictures' searches and the palette's field show no ring inside their box (#380)", async ({ page, app }) => {
  test.setTimeout(120_000);
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();

  // The palette's field is the dialog's top line: the dialog holds the focus.
  await page.keyboard.press("ControlOrMeta+k");
  const field = page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox");
  await expect(field).toBeFocused();
  expect(await field.evaluate((el) => getComputedStyle(el).outlineStyle)).toBe("none");
  await page.keyboard.press("Escape");

  await page.goto(pageOf(app, "notes"));
  const notes = page.getByRole("searchbox", { name: "Search the notes" });
  await notes.click();
  await quiet(page, notes, "light");
  await quiet(page, notes, "dark");
  await audit(page);

  await page.goto(pageOf(app, "pictures"));
  const pictures = page.getByRole("searchbox", { name: "Search the pictures' descriptions" });
  await pictures.click();
  await quiet(page, pictures, "light");
  await quiet(page, pictures, "dark");
  await audit(page);
});
