import { readFileSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import type { Locator, Page } from "@playwright/test";
import { expect, palette, selectionSettled, test, type App } from "./fixtures.ts";

/** A chapter, session or scene opens at the top of its page (#486), and what goes to a place in the text still goes there. */

const campaign = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
const recipes = fileURLToPath(new URL("../../../examples/sample-recipes", import.meta.url));
const title = (page: Page, name: string) => page.getByRole("heading", { level: 1, name });
const open = (page: Page, name: RegExp) => page.getByRole("tree").getByRole("treeitem", { name }).first().click();

const typewriter = (page: Page) => page.addInitScript(() => localStorage.setItem("writer:writing-modes", JSON.stringify({ state: { typewriter: true }, version: 0 })));

/** Where the page has scrolled to: the writing view's own area. */
const scrolled = (page: Page) =>
  page.locator("h1").evaluate((h1) => {
    for (let at = h1.parentElement; at; at = at.parentElement) if (/auto|scroll/.test(getComputedStyle(at).overflowY) && at.scrollHeight > at.clientHeight) return at.scrollTop;
    return -1;
  });

/** The caret is in the text and the page has settled at its top: nothing scrolls it a moment later. */
async function atTheTop(page: Page, text: Locator, name: string) {
  await expect(title(page, name)).toBeVisible();
  await expect(text).toBeFocused();
  await selectionSettled(page);
  await expect(title(page, name)).toBeInViewport({ ratio: 1 });
  expect(await scrolled(page)).toBe(0);
}

const caretInView = (page: Page) =>
  expect
    .poll(() =>
      page.evaluate(() => {
        const r = getSelection()!.getRangeAt(0).getBoundingClientRect();
        return r.height > 0 && r.top >= 0 && r.bottom <= innerHeight;
      }),
    )
    .toBe(true);

/** A campaign whose sessions have twelve scenes each: their list alone fills the screen. */
async function longSessions(app: App) {
  const dir = app.bookRepo(campaign, "campaign");
  for (const [folder, key] of [["01-session-1", "one"], ["02-session-2", "two"]] as const) {
    const at = join(dir, "sessions/01-the-drowned-bell", folder);
    const ids: string[] = [];
    for (let i = 2; i <= 12; i++) {
      const n = String(i).padStart(2, "0");
      ids.push(`scn_${key}0${n}`);
      writeFileSync(join(at, `${n}-scene-${i}.md`), `---\nid: scn_${key}0${n}\ntitle: Scene ${i}\nstatus: planned\n---\n\n${"The tide turns under the quay. ".repeat(30)}\n`);
    }
    const yaml = join(at, "_session.yaml");
    writeFileSync(yaml, readFileSync(yaml, "utf8").replace(/^scenes: \[(.*)\]$/m, (_, first: string) => `scenes: [${[first, ...ids].join(", ")}]`));
  }
  await app.restart(dir);
}

for (const on of [false, true]) {
  const mode = on ? "with typewriter scrolling" : "without typewriter scrolling";

  test(`a session opens on its title and details, its first scene further down, ${mode}; typing goes to the scene`, async ({ page, app }) => {
    if (on) await typewriter(page);
    await longSessions(app);
    await page.goto(app.launchUrl);
    const text = page.getByRole("textbox", { name: "Session text" });
    await expect(text).toBeFocused();
    await open(page, /^Session 2/);
    await atTheTop(page, text, "Session 2");
    await expect(page.getByRole("combobox", { name: "Session status" })).toBeInViewport({ ratio: 1 });
    // The case the owner met: the text begins below the screen.
    await expect(text.getByText(/^In the belfry/)).not.toBeInViewport();

    // From one scrolled well down, too.
    await text.getByText(/^The tide turns/).last().scrollIntoViewIfNeeded();
    expect(await scrolled(page)).toBeGreaterThan(1000);
    await open(page, /^Session 1/);
    await atTheTop(page, text, "Session 1");

    // The caret is at the text's start: the first key typed is there, and in sight.
    await page.keyboard.type("Later: ");
    await expect(text.locator("p").first()).toHaveText(/^Later: /);
    await caretInView(page);
  });

  test(`a chapter opens on its title, ${mode}`, async ({ page, app }) => {
    if (on) await typewriter(page);
    await app.restart(app.novelRepo("varn"));
    await page.goto(app.launchUrl);
    const text = page.getByRole("textbox", { name: "Chapter text" });
    await atTheTop(page, text, "Arrival");
    await text.locator("p").last().scrollIntoViewIfNeeded();
    expect(await scrolled(page)).toBeGreaterThan(100);
    await open(page, /^Old Debts,/);
    await atTheTop(page, text, "Old Debts");
    // A scene on its own page, the same.
    await open(page, /^The Station,/);
    await atTheTop(page, page.getByRole("textbox", { name: "Scene text" }), "The Station");
  });
}

test("typewriter scrolling leaves no gap above a recipe: its ingredients are where they are without it (#517)", async ({ page, app }) => {
  await app.restart(app.bookRepo(recipes, "recipes"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await page.goto(page.url().replace(/\/chapter\/.*/, "/scene/rcp_st3w01"));
  const text = page.getByRole("textbox", { name: "Recipe text" });
  const first = text.getByRole("heading", { name: "Ingredients" });
  await atTheTop(page, text, "Lemon chickpea stew");
  const without = (await first.boundingBox())!.y;
  await page.evaluate(() => localStorage.setItem("writer:writing-modes", JSON.stringify({ state: { typewriter: true }, version: 0 })));
  await page.reload();
  await expect(text).toHaveClass(/ghw-typewriter/);
  await atTheTop(page, text, "Lemon chickpea stew");
  expect((await first.boundingBox())!.y).toBeCloseTo(without, 0);
  await expect(first).toBeInViewport({ ratio: 1 });
});

test("an arrow key moves the caret on from a session's first line, and brings it into sight", async ({ page, app }) => {
  await longSessions(app);
  await page.goto(app.launchUrl);
  const text = page.getByRole("textbox", { name: "Session text" });
  await atTheTop(page, text, "Session 1");
  await page.keyboard.press("ArrowDown");
  await caretInView(page);
});

/** The sample novel, with a sentence naming Ben far down its last scene; opened. */
async function farDown(page: Page, app: App) {
  const dir = app.novelRepo("varn");
  const said = "Ben counted the herons on the last pier.";
  const last = join(dir, app.git(dir, "ls-files").split("\n").find((f) => f.endsWith("the-last-rivet.md"))!);
  writeFileSync(last, `${readFileSync(last, "utf8").trimEnd()}\n\n${"The river ran on.\n\n".repeat(60)}${said}\n`);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await atTheTop(page, page.getByRole("textbox", { name: "Chapter text" }), "Arrival");
  return said;
}

test("closing find still goes to the match, down the page", async ({ page, app }) => {
  const said = await farDown(page, app);
  await open(page, /^Varn Holds,/);
  await atTheTop(page, page.getByRole("textbox", { name: "Chapter text" }), "Varn Holds");
  await palette(page, "find and replace in");
  await page.getByRole("searchbox", { name: "Find", exact: true }).fill("counted the herons");
  // Enter goes to a match only once there is one.
  await expect(page.getByRole("search", { name: "Find and replace" })).toContainText("1 of 1 match");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("textbox", { name: "Chapter text" }).getByText(said)).toBeInViewport();
});

test("a passage opened from an entry is still gone to, down its scene", async ({ page, app }) => {
  const said = await farDown(page, app);
  await page.goto(`${app.url}${new URL(page.url()).pathname.replace(/\/chapter.*$/, "")}/bible/char_b3n0vs/page`);
  await page.getByRole("list", { name: "Passages naming Ben Varn" }).getByRole("button", { name: new RegExp(said) }).click();
  const text = page.getByRole("textbox", { name: "Scene text" });
  await expect(text).toBeFocused();
  await expect(text.getByText(said)).toBeInViewport();
  await expect.poll(() => page.evaluate(() => getSelection()?.toString())).toBe(said);
  await selectionSettled(page);
  await expect(text.getByText(said)).toBeInViewport();
});
