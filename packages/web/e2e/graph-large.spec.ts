import { cpSync, mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, sample, test, type App } from "./fixtures.ts";
import { choose, links, middle, nameOf, openRelationships, picture, showAs } from "./graph-picture.ts";

/*
 * The Relationships page with a novel's worth of characters (#536): sixty, a hundred, and one with
 * twenty links. Names stay a readable size and never lie over each other, however many there are.
 */

const FIRST = "Anselm Bryn Corin Dagny Edda Falk Greta Halvard Ines Joren Katla Leif Maren Nils Odile Pavel Runa Sten Tove Ulf".split(" ");
const LAST = "Holm Lund Brandt Moss Vey".split(" ");
const id = (i: number) => `char_${String(i).padStart(6, "0")}`;
const called = (i: number) => `${FIRST[i % 20]} ${LAST[Math.floor(i / 20)]}`;

/** The sample novel with `n` more characters: the first is linked to twenty, one in ten to nobody, the rest to a few. */
function cast(n: number): string {
  const dir = mkdtempSync(join(tmpdir(), "writer-cast-"));
  cpSync(sample, dir, { recursive: true });
  for (let i = 0; i < n; i++) {
    const fields: Record<string, number[]> = {};
    if (i === 0) Object.assign(fields, { allies: [1, 2, 3, 4, 5, 6, 7], rivals: [8, 10, 11, 12, 13, 14, 15], owes: [16, 17, 18, 20, 21, 22] });
    else if (i % 10 !== 9) Object.assign(fields, { [["allies", "owes", "rivals"][i % 3]!]: [(i * 7) % 40, (i * 3 + 1) % n].filter((x) => x !== i && x !== 0 && x % 10 !== 9) });
    const written = Object.entries(fields).filter(([, v]) => v.length);
    const yaml = written.map(([k, v]) => `  ${k}:\n${[...new Set(v)].map((x) => `    - ${id(x)}\n`).join("")}`).join("");
    writeFileSync(join(dir, `bible/characters/cast-${i}.md`), `---\nid: ${id(i)}\nname: ${called(i)}\n${yaml ? `fields:\n${yaml}` : ""}---\n`);
  }
  return dir;
}

async function open(page: Page, app: App, n: number, view: "One at a time" | "All"): Promise<void> {
  const made = cast(n);
  const dir = app.bookRepo(made, "cast");
  rmSync(made, { recursive: true });
  await app.restart(dir);
  await page.goto(app.launchUrl);
  if (page.viewportSize()!.width < 768) {
    // A phone's bar has no place for it: by its address, as the palette goes there.
    await expect(page).toHaveURL(/\/novels\//);
    await page.goto(page.url().replace(/(\/novels\/[^/]+).*/, "$1/relationships"));
    await showAs(page, view);
  } else await openRelationships(page, view);
}

/** The picture's names: how large, how many lie over another, and any cut short. */
const measured = (page: Page) =>
  picture(page).evaluate((el) => {
    const names = [...el.querySelectorAll<HTMLElement>("[data-name]")];
    const boxes = names.map((n) => n.getBoundingClientRect());
    return {
      names: names.length,
      size: Math.min(...names.map((n) => parseFloat(getComputedStyle(n).fontSize))),
      over: boxes.filter((a, i) => boxes.some((b, j) => i !== j && a.left < b.right && b.left < a.right && a.top < b.bottom && b.top < a.bottom)).length,
      cut: names.filter((n) => n.firstElementChild!.scrollWidth > n.firstElementChild!.clientWidth).map((n) => n.textContent),
      sideways: document.documentElement.scrollWidth > document.documentElement.clientWidth,
    };
  });

/** Check the page in a wide font, as a writer's own device may have: a box's width is reckoned, not measured. */
async function inWiderFont(page: Page, check: () => Promise<void>): Promise<void> {
  const style = await page.addStyleTag({ content: `:root { --ghw-ui-font: "DejaVu Sans", Verdana, sans-serif !important; }` });
  await check();
  await style.evaluate((el: HTMLElement) => el.remove());
}

for (const n of [60, 100]) {
  test(`with ${n} more characters every name is legible, none over another, and one stop for Tab`, async ({ page, app }) => {
    await open(page, app, n, "All");
    const all = await measured(page);
    expect(all).toMatchObject({ over: 0, cut: [], sideways: false });
    await inWiderFont(page, async () => expect(await measured(page)).toMatchObject({ over: 0, cut: [], sideways: false }));
    expect(all.names).toBeGreaterThan(n * 0.8);
    expect(all.size).toBeGreaterThanOrEqual(13);
    await expect(picture(page).locator("[tabindex='0']")).toHaveCount(1);
    await expect(page.getByRole("region", { name: "Not linked yet" }).getByRole("button", { name: called(9), exact: true })).toBeVisible();

    // Any name can be reached by the arrows; one out of sight is brought into it.
    await picture(page).locator("[tabindex='0']").focus();
    for (let i = 0; i < 12; i++) await page.keyboard.press("ArrowDown");
    await expect(picture(page).locator(":focus")).toBeInViewport();
    await page.keyboard.press("Enter");
    await axe(page);
    await page.emulateMedia({ colorScheme: "dark" });
    await axe(page);
  });
}

test("an entry with twenty links reads whole: each kind named once, a line to each, none over another", async ({ page, app }) => {
  await open(page, app, 60, "One at a time");
  await choose(page, called(0));
  await expect(links(page, "Allied with").getByRole("link")).toHaveCount(7);
  await expect(page.getByRole("region", { name: called(0) }).getByRole("listitem")).toHaveCount(20);
  await expect(page.getByRole("region", { name: called(0) }).locator("svg path[stroke-width='2']")).toHaveCount(3);
  const over = await page.locator("[data-group]").evaluateAll((els) => {
    const b = els.map((e) => e.getBoundingClientRect());
    return b.some((x, i) => b.some((y, j) => i < j && x.left < y.right && y.left < x.right && x.top < y.bottom && y.top < x.bottom));
  });
  expect(over).toBe(false);
  await axe(page);
});

test.describe("on a phone", () => {
  test.use({ hasTouch: true, viewport: { width: 390, height: 844 } });
  test.skip(({ browserName }) => browserName !== "chromium", "Android's webview is Chromium");

  test("by touch: one entry's links as a list, and the picture, chosen and moved with a finger", async ({ page, app }) => {
    await open(page, app, 60, "One at a time");
    await expect(page.getByRole("slider")).toHaveCount(0);
    const small = async () =>
      page.getByRole("main").evaluate((main) =>
        [...main.querySelectorAll<HTMLElement>("button, a, label")].filter((e) => {
          const b = e.getBoundingClientRect();
          return b.height > 0 && b.height < 43.5 && !e.matches("[data-name]");
        }).map((e) => e.textContent || e.ariaLabel));
    expect(await small()).toEqual([]);
    // It opened on the most linked, with every link in the list.
    await expect(middle(page)).toHaveAccessibleName(`Links of ${called(0)}`);
    await expect(page.locator("[data-group] li")).toHaveCount(20);
    const first = page.locator("[data-group]").first().getByRole("link").first();
    const to = await first.textContent();
    await first.tap();
    await expect(middle(page)).toHaveAccessibleName(`Links of ${to}`);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth)).toBe(true);
    await axe(page);

    await showAs(page, "All");
    expect(await measured(page)).toMatchObject({ over: 0, cut: [], sideways: false, size: 14 });
    await inWiderFont(page, async () => expect(await measured(page)).toMatchObject({ over: 0, cut: [], sideways: false, size: 14 }));
    expect(await small()).toEqual([]);
    const name = picture(page).locator("[tabindex='0']");
    const says = (await name.getAttribute("aria-label"))!.replace(/, \d+ links?$/, "");
    await name.tap();
    await expect(nameOf(page, says)).toHaveAttribute("aria-pressed", "true");
    // The one chosen follows a finger, where the rest of the picture scrolls.
    const left = async () => parseFloat((await nameOf(page, says).evaluate((el) => (el as HTMLElement).style.left)) || "0");
    const before = await left();
    const box = (await nameOf(page, says).boundingBox())!;
    const [x, y] = [box.x + box.width / 2, box.y + box.height / 2];
    const cdp = await page.context().newCDPSession(page);
    const touch = (type: "touchStart" | "touchMove" | "touchEnd", points: { x: number; y: number }[]) => cdp.send("Input.dispatchTouchEvent", { type, touchPoints: points });
    await touch("touchStart", [{ x, y }]);
    for (let i = 1; i <= 6; i++) await touch("touchMove", [{ x: x + i * 5, y }]);
    await touch("touchEnd", []);
    await expect.poll(async () => Math.abs((await left()) - before - 30)).toBeLessThan(6);
    // Its links are said in words under the picture. (A tap within a moment of a drag is no click to Chromium.)
    await page.waitForTimeout(500);
    await page.getByRole("button", { name: `See ${says} alone` }).tap();
    await expect(middle(page)).toHaveAccessibleName(`Links of ${says}`);
  });
});
