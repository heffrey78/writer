import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, caretAtEnd, expect, openView, palette, test, type App } from "./fixtures.ts";

/**
 * The Recipe book on screen (#493): made from the shelf, a recipe written in it and compiled, its
 * index, outline and map in a cook's words, on the desktop and at phone width, and synced.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-recipes", import.meta.url));
/** No other kind's words anywhere on the page. */
const othersWords = /\b(scenes?|story|manuscript|story bible|novel|characters?|plotlines?|point of view|sections?|codex|journal|campaign|non-fiction)\b/i;

async function open(page: Page, app: App) {
  const dir = app.bookRepo(sample, "recipes");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  return dir;
}

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The file under recipes/ whose name ends with `slug`.md, or "" before it's there. */
function recipe(dir: string, slug: string): string {
  const found = readdirSync(join(dir, "recipes"), { recursive: true, withFileTypes: true }).find((e) => e.isFile() && e.name.endsWith(`${slug}.md`));
  return found ? readFileSync(join(found.parentPath, found.name), "utf8") : "";
}

test("opens in its chapters and recipes, in a cook's words", async ({ page, app }) => {
  await open(page, app);
  await expect(page.getByRole("heading", { level: 1, name: "Weeknights" })).toBeVisible();
  const tree = page.getByRole("tree");
  for (const name of ["Weeknights", "Lemon chickpea stew", "Warm barley salad", "From the Oven", "Oat soda bread"]) await expect(tree.getByRole("treeitem", { name, exact: false }).first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText(othersWords);
  await audit(page);
});

test("its index, outline and map say its words, and an ingredient lists the recipes that use it", async ({ page, app }) => {
  await open(page, app);
  await palette(page, "index");
  await expect(page.getByRole("heading", { level: 1, name: "Index" })).toBeVisible();
  for (const type of ["Ingredients", "Sources"]) await expect(page.getByRole("heading", { level: 2, name: new RegExp(`^${type}`) })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(othersWords);
  await audit(page);
  await page.getByRole("main").getByRole("link", { name: /^Lemon/ }).first().click();
  const main = page.getByRole("main");
  for (const name of ["Lemon chickpea stew", "Warm barley salad"]) await expect(main.getByRole("link", { name: new RegExp(name) }).first()).toBeVisible();
  await expect(main).not.toContainText(othersWords);

  await openView(page, "Outline");
  for (const name of ["Makes", "Takes", "Sources"]) await expect(page.getByRole("columnheader", { name })).toBeVisible();
  await expect(page.getByRole("row", { name: /Oat soda bread/ }).getByRole("cell", { name: "1 loaf" })).toBeVisible();
  await expect(main).not.toContainText(othersWords);
  // A status by its label, not its key.
  await expect(page.getByRole("combobox", { name: "Status of “Pear and ginger traybake”" }).locator("option")).toHaveText(["to try", "adjusting", "keeper"]);
  await audit(page);
  await page.getByRole("radiogroup", { name: "Show the outline as" }).getByText("Cards").click();
  await expect(main.getByRole("listitem").getByText("to try", { exact: true })).toBeVisible();
  await expect(main).not.toContainText("to-try");

  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Recipe map" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Recipe map" })).toBeVisible();
  await expect(main).not.toContainText(othersWords);
});

test("made from the shelf, a recipe is written with its ingredients in the index, and compiled", async ({ page, app }) => {
  await open(page, app);
  await page.getByRole("link", { name: "Writer: your books" }).click();
  await page.getByRole("list", { name: "Books" }).getByRole("button", { name: "New book" }).click();
  const making = page.getByRole("dialog", { name: "New book" });
  await making.getByRole("radio", { name: "Recipe book" }).check();
  await making.getByRole("textbox", { name: "Title" }).fill("Suppers");
  await making.getByRole("button", { name: "Create" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "The First Chapter" })).toBeVisible();
  await expect(page.getByRole("tree").getByRole("treeitem", { name: /Recipe 1/ })).toBeVisible();
  await expect(page.locator("body")).not.toContainText(othersWords);

  // A new recipe starts with its two headings, to try.
  await page.keyboard.press("ControlOrMeta+k");
  const commands = page.getByRole("dialog", { name: "Command palette" });
  await commands.getByRole("combobox").fill("new recipe");
  await commands.getByRole("option", { name: "New recipe", exact: true }).click();
  const adding = page.getByRole("dialog", { name: "New recipe" });
  await adding.getByRole("textbox").fill("Leek broth");
  await adding.getByRole("button", { name: "Add recipe" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Leek broth" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Status: to try" })).toBeVisible();
  const text = page.getByRole("textbox", { name: "Recipe text" });
  for (const name of ["Ingredients", "Method"]) await expect(text.getByRole("heading", { name })).toBeVisible();
  const dir = join(app.home, "writer", "suppers");
  expect(recipe(dir, "leek-broth")).toMatch(/\nstatus: to-try\n---\n## Ingredients\n\n## Method\n$/);

  // An ingredient made as it's written: mentioned, on the card, and in the index.
  await caretAtEnd(page, text);
  await page.keyboard.press("Enter");
  await page.keyboard.type("1. Soften the @leeks");
  const list = page.getByRole("listbox");
  await expect(list.getByRole("option", { name: "New ingredient “leeks”" })).toBeVisible();
  await list.getByRole("option", { name: "New ingredient “leeks”" }).click();
  await page.keyboard.type("for 10 minutes.");
  await expect.poll(() => recipe(dir, "leek-broth")).toMatch(/## Method\n\n1\. Soften the \[leeks\]\(#ing_[0-9a-z]{6}\) for 10 minutes\.\n/);
  await expect.poll(() => recipe(dir, "leek-broth")).toMatch(/\ningredients:\n {2}- ing_[0-9a-z]{6}\n/);

  await palette(page, "Compile the");
  const compiling = page.getByRole("dialog", { name: /^Compile the/ });
  await expect(compiling).not.toContainText(othersWords);
  await audit(page);
  await compiling.getByRole("button", { name: "Compile" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Compiled suppers.docx, suppers.epub, suppers.pdf." })).toBeVisible();
});

test("at phone width: its pages by touch, and a recipe's own", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await app.restart(app.bookRepo(sample, "recipes"));
  await page.goto(app.launchUrl);
  const bar = page.getByRole("navigation", { name: "Book" });
  await expect(bar.getByRole("link")).toHaveText(["Recipes", "Index", "Notes", "Boards"]);
  await audit(page);
  await bar.getByRole("link", { name: "Index" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Index" })).toBeVisible();
  await audit(page);
  await page.goto(new URL(`${new URL(page.url()).pathname.split("/").slice(0, 3).join("/")}/scene/rcp_sa1ad0`, app.url).href);
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toContainText("For the dressing");
  await expect(page.locator("body")).not.toContainText(othersWords);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth)).toBe(true);
  await audit(page);
});

test("at phone width: the outline is in More and the palette, and filters by ingredient; a bar arranged with it keeps it (#521)", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  const dir = app.bookRepo(sample, "recipes");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const bar = page.getByRole("navigation", { name: "Book" });
  await bar.getByRole("button", { name: "More" }).click();
  await page.getByRole("dialog").getByRole("link", { name: "Outline" }).click();
  await expect(page).toHaveURL(/\/outline/);
  await page.goto(`${page.url().replace(/\/outline.*$/, "/outline/cards")}`);
  await page.getByRole("combobox", { name: "Ingredient", exact: true }).selectOption({ label: "Lemon" });
  const main = page.getByRole("main");
  for (const name of ["Lemon chickpea stew", "Warm barley salad"]) await expect(main.getByRole("link", { name }).first()).toBeVisible();
  await expect(main.getByRole("link", { name: "Oat soda bread" })).toHaveCount(0);
  await bar.getByRole("link", { name: "Boards" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Boards" })).toBeVisible();
  await palette(page, "outline");
  await expect(page).toHaveURL(/\/outline/);

  // As a writer who arranged it before has it in the book's file.
  writeFileSync(join(dir, "book.yaml"), `${readFileSync(join(dir, "book.yaml"), "utf8")}sidebar:\n  bar: [outline, index, notes]\n`);
  await expect(bar.getByRole("link")).toHaveText(["Recipes", "Outline", "Index", "Notes"]);
});

test("syncs what's written in a recipe, and brings in what another device wrote", async ({ page, app }) => {
  const seed = app.bookRepo(sample, "seed");
  const remote = join(app.home, "recipes.git");
  app.git(app.home, "clone", "-q", "--bare", seed, remote);
  const [here, other] = [join(app.home, "here"), join(app.home, "other")];
  for (const d of [here, other]) app.git(app.home, "clone", "-q", remote, d);
  const bread = "recipes/02-from-the-oven/01-oat-soda-bread.md";
  writeFileSync(join(other, bread), `${readFileSync(join(other, bread), "utf8")}\nGood toasted.\n`);
  app.git(other, "commit", "-qam", "A line on the bread");
  app.git(other, "push", "-q");

  await app.restart(here);
  await page.goto(app.launchUrl);
  await page.getByRole("tree").getByRole("treeitem", { name: /^Warm barley salad/ }).click();
  const text = page.getByRole("textbox", { name: "Recipe text" });
  await caretAtEnd(page, text);
  await page.keyboard.press("Enter");
  await page.keyboard.type("Eat it warm.");
  await expect.poll(() => recipe(here, "warm-barley-salad")).toContain("Eat it warm.");
  await page.getByRole("button", { name: /^Sync: / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  await expect.poll(() => app.git(remote, "show", "main:recipes/01-weeknights/02-warm-barley-salad.md"), { timeout: 20_000 }).toContain("Eat it warm.");
  await expect.poll(() => recipe(here, "oat-soda-bread")).toContain("Good toasted.");
});

test("the right sidebar has a tab for an ingredient or a source only once one is open, called by what it is", async ({ page, app }) => {
  await page.setViewportSize({ width: 1400, height: 900 });
  // Left on the entry's tab in another book.
  await page.addInitScript(() => localStorage.getItem("ghw.rightSidebar") ?? localStorage.setItem("ghw.rightSidebar", JSON.stringify({ open: true, tab: "entry", width: 352 })));
  await open(page, app);
  const sidebar = page.getByRole("complementary", { name: "Right sidebar" });
  const tabs = sidebar.getByRole("tab");
  await expect(tabs).toHaveText(["Recipe", "Notes"]);
  await expect(sidebar.getByRole("tab", { name: "Recipe" })).toHaveAttribute("aria-selected", "true");
  await expect(sidebar.getByRole("tabpanel", { name: "Recipe" })).toBeVisible();
  // The keys go round the tabs there are.
  await sidebar.getByRole("tab", { name: "Recipe" }).press("End");
  await expect(sidebar.getByRole("tab", { name: "Notes" })).toBeFocused();
  await page.keyboard.press("ArrowRight");
  await expect(sidebar.getByRole("tab", { name: "Recipe" })).toBeFocused();
  // As its strip, too.
  await sidebar.getByRole("button", { name: "Hide the right sidebar" }).click();
  await expect(sidebar.getByRole("button")).toHaveCount(3);
  await sidebar.getByRole("button", { name: "Show the right sidebar" }).click();

  const openFrom = async (id: string, name: string) => {
    await page.locator(`.ghw-mention[data-mention="${id}"]`).first().hover();
    await page.getByRole("dialog", { name }).getByRole("button", { name: "Open entry" }).click();
  };
  await openFrom("ing_ch1ck0", "Chickpeas");
  await expect(tabs).toHaveText(["Recipe", "Notes", "Ingredient"]);
  await expect(sidebar.getByRole("tab", { name: "Ingredient" })).toHaveAttribute("aria-selected", "true");
  await expect(sidebar.getByRole("region", { name: "Chickpeas" })).toBeFocused();
  await audit(page);
  await openFrom("src_1antrn", "The Lantern Street noticeboard");
  await expect(tabs).toHaveText(["Recipe", "Notes", "Source"]);
  await sidebar.getByRole("button", { name: "Previous entry" }).click();
  await expect(tabs).toHaveText(["Recipe", "Notes", "Ingredient"]);
});
