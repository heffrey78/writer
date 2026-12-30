import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test } from "./fixtures.ts";

/**
 * A journal keeper, a game master, a non-fiction writer and a cook never read "story" or "scene" (#125): on the
 * pages, in what a screen reader is told, or in the palette. A campaign's sessions have scenes of their
 * own (D23): there, only "story" isn't its word.
 */

const sample = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));
const NOVEL_WORDS = /\b(story|stories|scenes?)\b/i;

/** Every word of the page, and every name, hint and description given in attributes. */
const said = (page: Page) =>
  page.evaluate(() => {
    const attributes = ["aria-label", "title", "placeholder", "alt", "aria-description", "aria-valuetext"];
    const named = [...document.querySelectorAll("*")].flatMap((e) => attributes.flatMap((a) => e.getAttribute(a) ?? []));
    return [...document.body.innerText.split("\n"), ...named];
  });

async function clean(page: Page, where: string, words = NOVEL_WORDS) {
  await page.waitForTimeout(500);
  expect((await said(page)).filter((line) => words.test(line)), where).toEqual([]);
}
const STORY = /\b(story|stories)\b/i;

for (const [name, map] of [
  ["journal", "Journal map"],
  ["campaign", "Campaign map"],
  ["nonfiction", "Book map"],
  ["recipes", "Recipe map"],
] as const) {
  test(`a ${name} says its own words everywhere`, async ({ page, app }) => {
    test.setTimeout(120_000);
    const words = name === "campaign" ? STORY : NOVEL_WORDS;
    await app.restart(app.bookRepo(sample(name), name));
    await page.goto(app.launchUrl);
    const views = page.getByRole("navigation", { name: "Views" });
    await expect(views).toBeVisible();
    const id = new URL(page.url()).pathname.split("/")[2]!;
    const go = async (path: string) => {
      await page.goto(new URL(`/novels/${id}/${path}`, app.url).href);
      await expect(views).toBeVisible();
      await clean(page, path, words);
    };
    await clean(page, "where it opens", words);
    await expect(views.getByRole("link", { name: map })).toBeVisible();

    for (const path of ["outline/table", "outline/cards", "outline/table?order=time", "outline/cards?order=time", "relationships", "notes", "progress", "bible", "compare", "tasks"]) await go(path);
    // Its tasks (D26) say neither "issue" nor the novel's words.
    await go("tasks");
    await clean(page, "its tasks", /\bissues?\b/i);

    await views.getByRole("link", { name: map }).click();
    await expect(page.getByRole("heading", { level: 1, name: map })).toBeVisible();
    await clean(page, "the map", words);
    for (const tab of await page.getByRole("tab").all()) {
      await tab.click();
      await clean(page, `the map's ${await tab.textContent()}`, words);
    }

    // A piece's page, with its details beside it, and an entry's profile.
    await go("bible");
    await page.getByRole("main").locator('a[href*="/bible/"]').first().click();
    await clean(page, "an entry", words);
    await page.keyboard.press("Escape");

    // The index's filters, each kind of filter and its choices in the kind's words (#134).
    await go("bible");
    await page.getByRole("button", { name: "Filter", exact: true }).click();
    const filtering = page.getByRole("dialog", { name: /^Filter the/ });
    for (const by of await filtering.getByRole("combobox", { name: "By" }).locator("option").allTextContents()) {
      await filtering.getByRole("combobox", { name: "By" }).selectOption({ label: by });
      await clean(page, `the index's filter by ${by}`, words);
    }
    await page.keyboard.press("Escape");
    await page.goto(new URL(`/novels/${id}/outline/table`, app.url).href);
    await page.locator('a[href*="/scene/"]').first().click();
    await expect(views).toBeVisible();
    await clean(page, "a piece", words);
    await page.getByRole("tab", { name: "Notes" }).click();
    await clean(page, "a piece's notes", words);
    // Who's in it (#149), on the piece's own tab (#160), in the kind's words: "In this session".
    await page.getByRole("tablist", { name: "Right sidebar tabs" }).getByRole("tab").first().click();
    const here = page.getByRole("heading", { name: /^In this / });
    if (name === "campaign") await expect(here).toHaveText(/^In this scene · /);
    await clean(page, "who's in a piece", words);

    // Every command the palette offers.
    await page.keyboard.press("ControlOrMeta+k");
    await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
    await clean(page, "the palette", words);
  });
}
