import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { devices, type Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/**
 * Cooking from a recipe (#494): opened from the recipe, its card and the palette; ticked off by
 * mouse, by keyboard and by touch at phone width; scaled; and kept on the device until it's finished. Finishing it
 * (#495): how it went kept as a note, the recipe's status, and when it was cooked before.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-recipes", import.meta.url));
const STEW = "recipes/01-weeknights/01-lemon-chickpea-stew.md";

/** Counts the holds on the screen, as the browser's wake lock would. */
async function countWakeLocks(page: Page) {
  await page.addInitScript(() => {
    const held = { now: 0 };
    Object.assign(window, { held });
    Object.defineProperty(navigator, "wakeLock", {
      configurable: true,
      value: {
        request: () => {
          held.now += 1;
          const lock = { released: false, release: () => (lock.released || (held.now -= 1), (lock.released = true), Promise.resolve()) };
          return Promise.resolve(lock);
        },
      },
    });
  });
}
const held = (page: Page) => page.evaluate(() => (window as unknown as { held: { now: number } }).held.now);

/** The sample's stew, open on its own page. */
async function stew(page: Page, app: App) {
  const dir = app.bookRepo(sample, "recipes");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  await page.goto(page.url().replace(/\/chapter\/.*/, "/scene/rcp_st3w01"));
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  return dir;
}

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

const step = (page: Page, n: number) => page.getByRole("region", { name: /^Steps/ }).getByRole("checkbox").nth(n - 1);
const now = (page: Page) => page.locator('[aria-current="step"]');
const said = (page: Page) => page.getByRole("main").getByRole("status").first();

test("cooks a recipe by mouse: ticked, scaled, left and resumed, and finished", async ({ page, app }) => {
  await countWakeLocks(page);
  const dir = await stew(page, app);
  const before = readFileSync(join(dir, STEW), "utf8");
  // From its title, and from its card beside the text.
  await expect(page.getByRole("link", { name: "Cook this" })).toHaveCount(2);
  expect(await held(page)).toBe(0);
  await page.getByRole("link", { name: "Cook this" }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Lemon chickpea stew" })).toBeFocused();
  await expect.poll(() => held(page)).toBe(1);

  const ingredients = page.getByRole("region", { name: "Ingredients 0 of 10" });
  await ingredients.getByRole("checkbox", { name: "2 tbsp olive oil" }).check();
  await expect(page.getByRole("region", { name: "Ingredients 1 of 10" })).toBeVisible();
  await expect(said(page)).toHaveText("1 of 10 ingredients ticked.");

  await expect(now(page)).toContainText("Warm the oil");
  await page.getByRole("button", { name: "Done: next step" }).click();
  await expect(step(page, 1)).toBeChecked();
  await expect(now(page)).toContainText("Stir in the garlic");
  await expect(said(page)).toHaveText("Step 1 done. Step 2: Stir in the garlic and cumin for 1 minute.");
  // Any tick can be taken back.
  await step(page, 1).uncheck();
  await expect(now(page)).toContainText("Warm the oil");
  await step(page, 1).check();

  await expect(page.getByText("As written", { exact: true })).toBeVisible();
  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "More servings" }).click();
  await expect(page.getByText("Makes 8 servings", { exact: true })).toBeVisible();
  await expect(page.getByText("Written for 4 servings. The steps keep their written amounts.")).toBeVisible();
  for (const line of ["4 tbsp olive oil", "4-6 cloves garlic, sliced", "3 tsp ground cumin", "1600 g / 56 oz tinned chickpeas, drained", "2 tin (400 g) chopped tomatoes", "1 lemon, zest and juice", "Salt and black pepper"]) {
    await expect(page.getByRole("checkbox", { name: line, exact: true })).toBeVisible();
  }
  await audit(page);

  // Left, its place is kept, and so it is when Writer is opened afresh.
  await page.getByRole("link", { name: "Leave" }).click();
  await expect.poll(() => held(page)).toBe(0);
  await expect(page.getByRole("link", { name: "Resume cooking" }).first()).toBeVisible();
  await page.reload();
  await page.getByRole("link", { name: "Resume cooking" }).first().click();
  await expect(page.getByText("Makes 8 servings", { exact: true })).toBeVisible();
  await expect(step(page, 1)).toBeChecked();

  for (let i = 0; i < 4; i++) await page.getByRole("button", { name: "Done: next step" }).click();
  await expect(said(page)).toHaveText("Step 5 done. Every step is done.");
  await page.getByRole("button", { name: "Finish cooking" }).click();
  await page.getByRole("button", { name: "Don’t keep this one" }).click();
  await expect(page.getByRole("link", { name: "Cook this" }).first()).toBeVisible();
  // A slip is taken back.
  await page.getByRole("button", { name: "Undo" }).click();
  await page.getByRole("link", { name: "Keep cooking" }).click();
  await expect(page.getByRole("region", { name: "Steps 5 of 5" })).toBeVisible();
  // Nothing of it is in the book.
  expect(readFileSync(join(dir, STEW), "utf8")).toBe(before);
  expect(app.git(dir, "status", "--porcelain").trim()).toBe("");
});

test("cooks by keyboard and the palette, and starts again", async ({ page, app }) => {
  await stew(page, app);
  await palette(page, "Cook this recipe");
  await expect(page.getByRole("heading", { level: 1, name: "Lemon chickpea stew" })).toBeFocused();
  await page.keyboard.press("Alt+ArrowDown");
  await page.keyboard.press("Alt+ArrowDown");
  await expect(now(page)).toContainText("Add the chickpeas");
  await palette(page, "Done: next step");
  await expect(now(page)).toContainText("Crush a few chickpeas");
  await step(page, 3).focus();
  await page.keyboard.press("Space");
  await expect(now(page)).toContainText("Add the chickpeas");
  await palette(page, "Fewer servings");
  await expect(page.getByText("Makes 3 servings", { exact: true })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: "1½ tbsp olive oil" })).toBeVisible();

  await palette(page, "Leave cooking");
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  await palette(page, "Cook this recipe again");
  await expect(page.getByRole("region", { name: "Steps 0 of 5" })).toBeVisible();
  await expect(page.getByText("Makes 4 servings", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect(page.getByRole("region", { name: "Steps 2 of 5" })).toBeVisible();
});

test("keeps a note written while cooking, there to finish with (#518)", async ({ page, app }) => {
  const dir = await stew(page, app);
  await page.getByRole("link", { name: "Cook this" }).first().click();
  const words = page.getByRole("textbox", { name: "How is it going?" });
  await expect(words).toHaveCount(0);
  await page.getByRole("button", { name: "Add a note" }).click();
  await expect(words).toBeFocused();
  await page.keyboard.type("Used two onions.");
  // The step to do now is still read above it, and ticked off without leaving the note.
  await page.keyboard.press("Alt+ArrowDown");
  await expect(now(page)).toContainText("Stir in the garlic");
  await expect(now(page)).toBeInViewport({ ratio: 1 });
  await expect(words).toBeFocused();
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(words).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Your note" })).toBeFocused();

  // Typed words outlast the page, and are gone on from.
  await page.reload();
  await palette(page, "Add to your note on this cooking");
  await expect(words).toBeFocused();
  await page.keyboard.type(" Less salt.");
  await expect(words).toHaveValue("Used two onions. Less salt.");
  await page.getByRole("button", { name: "Close note" }).click();

  // Starting again clears the ticks alone.
  await page.getByRole("button", { name: "Start again" }).click();
  await expect(page.getByText("Started Lemon chickpea stew again, with nothing ticked. Your note is still there.")).toBeVisible();
  await expect(page.getByRole("region", { name: "Steps 0 of 5" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Start again" })).toHaveCount(0);

  // What was said about it stays until it's dismissed, clear of the page's buttons.
  await page.getByRole("button", { name: "Finish…" }).click();
  await expect(wentHow(page)).toHaveValue("Used two onions. Less salt.");
  await wentHow(page).fill("Used two onions. Less salt. A keeper.");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Cooked once, on /).first()).toBeVisible();
  expect(readFileSync(join(dir, NOTE), "utf8")).toContain("Used two onions. Less salt. A keeper.");
});

test("keeps its ticks on the steps still there when the recipe changes, and says what a recipe is missing", async ({ page, app }) => {
  const dir = await stew(page, app);
  await page.getByRole("link", { name: "Cook this" }).first().click();
  await page.getByRole("button", { name: "Done: next step" }).click();
  await page.getByRole("button", { name: "Done: next step" }).click();
  // Changed on disk, as a sync would.
  const file = join(dir, STEW);
  writeFileSync(file, readFileSync(file, "utf8").replace("1. Warm the oil", "1. Open the tins.\n1. Warm the oil").replace("cumin for 1 minute", "cumin for 2 minutes"));
  await expect(page.getByRole("region", { name: "Steps 1 of 6" })).toBeVisible();
  await expect(page.getByRole("checkbox", { name: /^Warm the oil/ })).toBeChecked();
  await expect(now(page)).toContainText("Open the tins");

  // Another recipe, without its headings.
  const salad = join(dir, "recipes/01-weeknights/02-warm-barley-salad.md");
  writeFileSync(salad, readFileSync(salad, "utf8").replace(/## Ingredients[\s\S]*/, "Boil it all.\n"));
  await page.goto(page.url().replace("rcp_st3w01", "rcp_sa1ad0"));
  await expect(page.getByText("This recipe has no Ingredients heading. Add one, with what goes in as a list under it.")).toBeVisible();
  await expect(page.getByText("This recipe has no Method heading. Add one, with the steps under it.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Done: next step" })).toHaveCount(0);
  await audit(page);
  await page.getByRole("link", { name: "Open the recipe" }).first().click();
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toContainText("Boil it all.");
});

const LOG = "cooked.yaml";
const NOTE = "notes/cooked-lemon-chickpea-stew.md";
const today = () => new Date().toLocaleDateString("en-CA");
const wentHow = (page: Page) => page.getByRole("textbox", { name: "How did it go?" });

test("finishes a cooking: its day, its words and the recipe's status kept in one change, which Undo takes back", async ({ page, app }) => {
  const dir = await stew(page, app);
  const before = { log: readFileSync(join(dir, LOG), "utf8"), recipe: readFileSync(join(dir, STEW), "utf8") };
  const count = () => Number(app.git(dir, "rev-list", "--count", "HEAD"));
  const commits = count();
  await expect(page.getByText(/^Cooked /)).toHaveCount(0);
  await page.getByRole("link", { name: "Cook this" }).first().click();
  await page.getByRole("button", { name: "More servings" }).click();
  await page.getByRole("button", { name: "Finish…" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Finish cooking" })).toBeFocused();
  await expect(page.getByText(/^Today, .* · 5 servings$/)).toBeVisible();
  await expect(page.getByLabel("This recipe is")).toHaveValue("keeper");
  await wentHow(page).fill("Needed more lemon.\nAnd bread.");
  await page.getByLabel("This recipe is").selectOption("Adjusting");
  await audit(page);
  // Typed words outlast the page.
  await page.reload();
  await expect(wentHow(page)).toHaveValue("Needed more lemon.\nAnd bread.");
  await expect(page.getByLabel("This recipe is")).toHaveValue("adjusting");
  expect(count()).toBe(commits);

  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  const history = page.getByText(/^Cooked once, on /).first();
  await expect(history).toContainText("“Needed more lemon.");
  await expect(page.getByRole("link", { name: "Cook this" }).first()).toBeVisible();
  expect(count()).toBe(commits + 1);
  const note = /^id: (.*)$/m.exec(readFileSync(join(dir, NOTE), "utf8"))![1];
  expect(readFileSync(join(dir, LOG), "utf8")).toBe(`${before.log}- { recipe: rcp_st3w01, on: ${today()}, made: 5 servings, note: ${note} }\n`);
  expect(readFileSync(join(dir, STEW), "utf8")).toBe(before.recipe.replace("status: keeper", "status: adjusting"));
  expect(app.git(dir, "status", "--porcelain").trim()).toBe("");
  await audit(page);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect(wentHow(page)).toHaveValue("Needed more lemon.\nAnd bread.");
  await expect(page.getByLabel("This recipe is")).toHaveValue("adjusting");
  expect(readFileSync(join(dir, LOG), "utf8")).toBe(before.log);
  expect(readFileSync(join(dir, STEW), "utf8")).toBe(before.recipe);
  expect(existsSync(join(dir, NOTE))).toBe(false);

  // Let go, it asks first: something was typed.
  await page.getByRole("button", { name: "Don’t keep this one" }).click();
  const asks = page.getByRole("alertdialog", { name: "Don’t keep this one?" });
  await expect(asks).toBeVisible();
  await audit(page);
  await asks.getByRole("button", { name: "Cancel" }).click();
  await expect(wentHow(page)).toHaveValue("Needed more lemon.\nAnd bread.");
  await page.getByRole("button", { name: "Don’t keep this one" }).click();
  await asks.getByRole("button", { name: "Don’t keep it" }).click();
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  await expect(page.getByText(/^Cooked /)).toHaveCount(0);
  expect(readFileSync(join(dir, LOG), "utf8")).toBe(before.log);
});

test("finishes by keyboard and the palette with nothing written, and says when a recipe was cooked before", async ({ page, app }) => {
  const dir = await stew(page, app);
  await page.goto(page.url().replace("rcp_st3w01", "rcp_sa1ad0"));
  const history = page.getByText(/^Cooked 2 times, last on /).first();
  await expect(history).toContainText("“A teaspoon was too sweet");
  await palette(page, "Cook this recipe");
  await expect(page.getByRole("heading", { level: 1, name: "Warm barley salad" })).toBeFocused();
  await page.keyboard.press("Alt+ArrowDown");
  await expect(step(page, 1)).toBeChecked();
  await palette(page, "Leave cooking");
  await expect(page.getByRole("textbox", { name: "Recipe text" })).toBeVisible();
  await palette(page, "Finish cooking this recipe");
  await expect(page.getByRole("heading", { level: 1, name: "Finish cooking" })).toBeFocused();
  await palette(page, "Save this cooking");
  // The day alone: no note, and the recipe as it was.
  await expect(page.getByText(/^Cooked 3 times, last on /).first()).toBeVisible();
  expect(readFileSync(join(dir, LOG), "utf8")).toMatch(new RegExp(`- \\{ recipe: rcp_sa1ad0, on: ${today()}, made: 2 servings \\}\\n$`));
  expect(app.git(dir, "show", "--format=", "--name-only", "HEAD").trim()).toBe(LOG);

  const earlier = page.getByText("Earlier times").first();
  await earlier.focus();
  await page.keyboard.press("Enter");
  const times = page.getByRole("listitem").filter({ hasText: "2 servings" });
  await expect(times).toHaveCount(2);
  await audit(page);
  await times.first().getByRole("link").click();
  await expect(page.getByText("A teaspoon was too sweet with the roast carrots.").first()).toBeVisible();
});

test("keeps what was typed when a cooking can't be saved, and says why", async ({ page, app }) => {
  await stew(page, app);
  await palette(page, "Cook this recipe");
  await expect(page.getByRole("heading", { level: 1, name: "Lemon chickpea stew" })).toBeFocused();
  await palette(page, "Finish cooking");
  await wentHow(page).fill("Good.");
  await page.route("**/cooking/cooked", (route) => route.fulfill({ status: 409, contentType: "application/json", body: JSON.stringify({ error: { code: "STALE", message: "“cooked.yaml” changed since it was read." } }) }));
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByRole("alert")).toContainText("It wasn't saved");
  await expect(wentHow(page)).toHaveValue("Good.");
  await page.unroute("**/cooking/cooked");
  await page.getByRole("button", { name: "Save" }).click();
  await expect(page.getByText(/^Cooked once, on /).first()).toContainText("“Good.”");
});

/** A sound card for the test, as the machine's may have none: it counts the notes rung, or refuses as WebKit does without one. */
async function hearRings(page: Page, { refuses = false } = {}) {
  await page.addInitScript((refuses) => {
    const heard = { notes: 0 };
    const param = () => ({ value: 0, setValueAtTime() {}, exponentialRampToValueAtTime() {} });
    const node = () => ({ connect: (to: unknown) => to, frequency: param(), gain: param(), start: () => void (heard.notes += 1), stop() {} });
    class Sound {
      state = "suspended";
      currentTime = 0;
      destination = node();
      createOscillator = node;
      createGain = node;
      resume = () => (refuses ? Promise.reject(new DOMException("Failed to start the audio device", "InvalidStateError")) : Promise.resolve(void (this.state = "running")));
    }
    Object.assign(window, { heard, AudioContext: Sound });
  }, refuses);
}
const heard = (page: Page) => page.evaluate(() => (window as unknown as { heard: { notes: number } }).heard.notes);
const timers = (page: Page) => page.getByRole("region", { name: "Timers" });

test("times two steps at once, over every page, and rings until it's answered", async ({ page, app }) => {
  await hearRings(page);
  await countWakeLocks(page);
  await page.clock.install({ time: new Date("2026-12-30T18:00:00") });
  await stew(page, app);
  await expect(timers(page)).toHaveCount(0);
  await page.getByRole("link", { name: "Cook this" }).first().click();
  await page.getByRole("button", { name: "Start a timer for 1 minute, step 2" }).click();
  await expect(said(page)).toHaveText("Timer started for 1 minute, step 2. It rings only while this book is open and the device is awake.");
  await expect(page.getByText("Timer started. It rings only while this book is open and the device is awake.")).toBeVisible();
  // The step to do now has its time in the palette.
  await palette(page, "Start a timer for");
  await expect(timers(page).getByRole("listitem")).toHaveCount(2);
  await expect(timers(page).getByRole("link", { name: /^Step 2: Stir in the garlic/ })).toBeVisible();
  await audit(page);

  // On another page they go on, and the screen's kept on for them.
  await page.getByRole("link", { name: "Notes", exact: true }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: "Notes" })).toBeVisible();
  await expect.poll(() => held(page)).toBe(1);
  await page.clock.fastForward(30_000);
  await expect(timers(page).getByRole("timer").first()).toHaveText(/^0:(30|2\d)$/);
  expect(await heard(page)).toBe(0);
  await page.clock.fastForward(31_000);
  await expect(timers(page).getByRole("alert")).toHaveText(/^Time’s up\. Step 2: Stir in the garlic/);
  await expect.poll(() => heard(page)).toBeGreaterThan(0);
  const rung = await heard(page);
  await page.clock.runFor(4000);
  expect(await heard(page)).toBeGreaterThan(rung);
  await audit(page);

  // One more minute, then stopped: it's quiet.
  await timers(page).getByRole("button", { name: /^One more minute: Step 2/ }).click();
  await expect(timers(page).getByRole("alert")).toHaveText("");
  await page.clock.fastForward(61_000);
  await expect(timers(page).getByText(/^Time’s up/).last()).toBeVisible();
  await timers(page).getByRole("button", { name: /^Stop the timer: Step 2/ }).click();
  await expect(timers(page).getByRole("listitem")).toHaveCount(1);
  const quiet = await heard(page);
  await page.clock.runFor(6000);
  expect(await heard(page)).toBe(quiet);
  await palette(page, "Stop the timer: Step 1");
  await expect(timers(page)).toHaveCount(0);
  await expect.poll(() => held(page)).toBe(0);
});

test("says when the device can't play a timer's sound, and shows it all the same", async ({ page, app }) => {
  await hearRings(page, { refuses: true });
  await page.clock.install({ time: new Date("2026-12-30T18:00:00") });
  await stew(page, app);
  await palette(page, "Cook this recipe");
  await page.getByRole("button", { name: "Start a timer for 1 minute, step 2" }).click();
  await expect(page.getByText("Timer started. This device can’t play its sound, so watch for it at the top of the page.").first()).toBeVisible();
  await expect(said(page)).toContainText("can’t play its sound");
  await page.clock.fastForward(61_000);
  await expect(timers(page).getByRole("alert")).toHaveText(/^Time’s up/);
  expect(await heard(page)).toBe(0);
});

test("keeps a timer right through a reload, says how long ago one ended, and is answered over a dialog", async ({ page, app }) => {
  await page.clock.install({ time: new Date("2026-12-30T18:00:00") });
  await stew(page, app);
  await palette(page, "Cook this recipe");
  await page.getByRole("button", { name: "Start a timer for 1 minute, step 2" }).click();
  await page.clock.fastForward(20_000);
  await page.reload();
  await expect(timers(page).getByRole("timer")).toHaveText(/^0:(40|3\d)$/);
  // Away while it ended.
  const url = page.url();
  await page.goto("about:blank");
  await page.clock.fastForward(12 * 60_000);
  await page.goto(url);
  await expect(timers(page).getByRole("timer")).toHaveText("Time’s up, 11 minutes ago");

  // A note open over the page doesn't keep it from being answered, or close as it is.
  await page.goto(url.replace(/\/cook\/.*/, "/note/note_h0ney0"));
  const note = page.getByRole("dialog");
  await expect(note).toBeVisible();
  await timers(page).getByRole("button", { name: /^Stop the timer/ }).click();
  await expect(timers(page)).toHaveCount(0);
  await expect(note).toBeVisible();
});

test("leaves the writing its room under a timer, in focus mode too", async ({ page, app }) => {
  await stew(page, app);
  await palette(page, "Cook this recipe");
  await page.getByRole("button", { name: "Start a timer for 1 minute, step 2" }).click();
  await page.getByRole("link", { name: "Leave" }).click();
  const text = page.getByRole("textbox", { name: "Recipe text" });
  await text.click();
  await page.keyboard.press("ControlOrMeta+End");
  await page.keyboard.type(" Eat it hot.");
  const fits = async () => {
    await expect(timers(page)).toBeInViewport({ ratio: 1 });
    await expect(page.getByText("Eat it hot.")).toBeInViewport({ ratio: 1 });
    // Nothing of the window itself scrolls away.
    expect(await page.evaluate(() => document.documentElement.scrollHeight - innerHeight)).toBeLessThanOrEqual(0);
  };
  await fits();
  await palette(page, "Focus mode");
  await expect(page.getByRole("link", { name: "Writer: your books" })).toHaveCount(0);
  await page.keyboard.type(" At once.");
  await fits();
});

test.describe("on a phone", () => {
  const { viewport, deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("cooks by touch, one list at a time, with targets large enough to tap", async ({ page, app }) => {
    await stew(page, app);
    await page.getByRole("link", { name: "Cook this" }).first().tap();
    const show = page.getByRole("group", { name: "Show" });
    await expect(show.getByRole("button", { name: "Ingredients 0 of 10" })).toHaveAttribute("aria-pressed", "true");
    await page.getByText("1 onion, finely chopped").tap();
    await show.getByRole("button", { name: "Steps 0 of 5" }).tap();
    await expect(page.getByRole("checkbox", { name: /onion, finely chopped/ })).toHaveCount(0);
    await page.getByRole("button", { name: "Done: next step" }).tap();
    await expect(show.getByRole("button", { name: "Steps 1 of 5" })).toBeVisible();
    await expect(now(page)).toContainText("Stir in the garlic");
    await expect(now(page)).toBeInViewport();
    await expect(show.getByRole("button", { name: "Ingredients 1 of 10" })).toBeVisible();

    // What's tapped is 44px or more: a tick's target is its whole line.
    const small = await page.getByRole("main").evaluate((main) =>
      [...main.querySelectorAll<HTMLElement>("button, a, label")].filter((e) => e.getClientRects().length && (e.offsetHeight < 44 || e.offsetWidth < 44)).map((e) => `${e.textContent}: ${e.offsetWidth}×${e.offsetHeight}`),
    );
    expect(small).toEqual([]);
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(page.viewportSize()!.width);
    await audit(page);
    await show.getByRole("button", { name: /^Ingredients/ }).tap();
    await audit(page);

    // Timers stay at the top of the screen as the page scrolls.
    await show.getByRole("button", { name: /^Steps/ }).tap();
    await page.getByRole("button", { name: "Start a timer for 1 minute, step 2" }).tap();
    await page.evaluate(() => scrollTo(0, document.documentElement.scrollHeight));
    await expect(timers(page)).toBeInViewport({ ratio: 1 });
    const short = await timers(page).evaluate((strip) => [...strip.querySelectorAll<HTMLElement>("button, a")].filter((e) => e.offsetHeight < 44).map((e) => `${e.textContent}: ${e.offsetHeight}`));
    expect(short).toEqual([]);
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(page.viewportSize()!.width);
    await audit(page);

    // A note as it's cooked, with the step to do now still in sight above it.
    await page.getByRole("button", { name: "Add a note" }).tap();
    const words = page.getByRole("textbox", { name: "How is it going?" });
    await words.fill("Used two onions.");
    await expect(words).toBeInViewport({ ratio: 1 });
    await now(page).scrollIntoViewIfNeeded();
    const note = (await words.boundingBox())!;
    const step2 = (await now(page).boundingBox())!;
    expect(step2.y + step2.height).toBeLessThanOrEqual(note.y);
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(page.viewportSize()!.width);
    await audit(page);
    // Only what's needed beside it, as the keyboard takes its share of the screen.
    await expect(page.getByRole("button", { name: "Finish…" })).toHaveCount(0);
    await page.getByRole("button", { name: "Close note" }).tap();
    await page.getByRole("button", { name: "Finish…" }).tap();
    await expect(wentHow(page)).toHaveValue("Used two onions.");
    await wentHow(page).fill("Needed more lemon.");
    const tight = await page.getByRole("main").evaluate((main) => [...main.querySelectorAll<HTMLElement>("button, a, select, textarea")].filter((e) => e.getClientRects().length && e.offsetHeight < 44).map((e) => `${e.textContent}: ${e.offsetHeight}`));
    expect(tight).toEqual([]);
    expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(page.viewportSize()!.width);
    await audit(page);
    await page.getByRole("button", { name: "Save" }).tap();
    await expect(page.getByText(/^Cooked once, on /).first()).toBeVisible();
    await audit(page);
  });
});
