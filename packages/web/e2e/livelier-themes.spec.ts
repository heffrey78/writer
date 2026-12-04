import { mkdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Locator, Page } from "@playwright/test";
import { THEMES, tokensOf, type Mode } from "../src/themes.ts";
import { axe, expect, palette, test } from "./fixtures.ts";

/*
 * The livelier themes (#276): Brighter, Harbor, Lagoon and Marigold, each audited by axe, light and
 * dark, on a desktop and on a phone's 390 × 844, on every kind of page: the shelf, the writing view,
 * notes and a note, the index and an entry, a mood board, the bar's menus and a dialog. Their bars are
 * their own color, and what's on them reads; what opens from a bar is the page's again.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-campaign", import.meta.url));
const LIVELY = ["brighter", "harbor", "lagoon", "marigold"] as const;
const asRgb = (hex: string) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;
const backgroundOf = (l: Locator) => l.evaluate((el) => getComputedStyle(el).backgroundColor);

for (const id of LIVELY) {
  const theme = THEMES.find((t) => t.id === id)!;

  test(`${theme.name} reads on every page, light and dark, on a desktop and a phone (#276)`, async ({ page, app }) => {
    test.setTimeout(300_000);
    const dir = app.bookRepo(sample, "campaign");
    mkdirSync(join(dir, "boards"));
    writeFileSync(
      join(dir, "boards/the-belfry.yaml"),
      "# A mood board. Kept by Writer.\nid: board_be1fry\ntitle: The Belfry\ncards:\n  - { note: note_tab1e0, at: [ 36, 30 ], size: [ 252, 300 ] }\n  - { entry: npc_ma7ra1, at: [ 320, 30 ], size: [ 196, 230 ] }\n",
    );
    app.git(dir, "add", "-A");
    app.git(dir, "commit", "-qm", "A board");
    await app.restart(dir);
    await page.goto(app.launchUrl);
    await expect(page).not.toHaveURL(/token=/);
    await expect(page.locator("header")).toBeVisible();
    const book = /^(.*\/novels\/[^/]+)/.exec(page.url())![1]!;
    await page.evaluate((palette) => localStorage.setItem("ghw:appearance", JSON.stringify({ mode: "system", palette })), id);

    const pages: [string, (p: Page) => Promise<void>][] = [
      [`${app.url}/`, (p) => expect(p.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible()],
      [`${book}/scene/scn_0ne001`, (p) => expect(p.locator(".ghw-prose").first()).toBeVisible()],
      [`${book}/notes`, (p) => expect(p.getByText("Jo wants Aya's debt to come back").first()).toBeVisible()],
      [`${book}/note/note_tab1e0`, (p) => expect(p.getByRole("dialog").or(p.locator(".ghw-note-page")).first()).toBeVisible()],
      [`${book}/bible`, (p) => expect(p.getByText("Marta").first()).toBeVisible()],
      [`${book}/bible/npc_ma7ra1`, (p) => expect(p.getByRole("heading", { name: "Marta Hollin" }).first()).toBeVisible()],
    ];

    for (const [device, viewport] of [
      ["desktop", { width: 1280, height: 800 }],
      ["phone", { width: 390, height: 844 }],
    ] as const) {
      await page.setViewportSize(viewport);
      // `dialog`: wait for its own background to be the mode's before axe looks. In WebKit on CI it was
      // caught fading into dark, dark's text already on a background halfway there (#318).
      const check = async (where: string, dialog?: Locator) => {
        for (const mode of ["light", "dark"] as Mode[]) {
          await page.emulateMedia({ colorScheme: mode });
          const tokens = tokensOf(theme, mode);
          await expect.poll(() => backgroundOf(page.locator("body")), `${theme.name} ${mode}`).toBe(asRgb(tokens.paper));
          // The top bar is the theme's own bar.
          const header = page.locator("header").first();
          if (await header.isVisible()) await expect.poll(() => backgroundOf(header), `${where}: the bar, ${mode}`).toBe(asRgb(tokens.bar));
          if (dialog) {
            await expect.poll(() => backgroundOf(dialog), `${where}: the dialog, ${mode}`).toBe(asRgb(tokens.raised));
            // Two frames more, so a fade begun with that style is under way, and axe's wait sees it.
            await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
          }
          await axe(page).catch((e: Error) => {
            throw new Error(`${theme.name}, ${device}, ${mode}: ${where}\n${e.message}`);
          });
        }
        await page.emulateMedia({ colorScheme: "light" });
      };

      for (const [url, ready] of pages) {
        await page.goto(url);
        await ready(page);
        await expect(page.locator("html")).toHaveAttribute("data-palette", id);
        await check(url);
      }

      // A mood board, from its page in the book.
      await page.goto(`${book}/boards`);
      await page.getByRole("link", { name: "The Belfry" }).first().click();
      await expect(page.getByRole("heading", { level: 1, name: "The Belfry" })).toBeVisible();
      await check("the board");

      if (device === "phone") {
        // The book's bottom bar: the theme's bar too, and its More sheet the page's colors.
        const bar = page.getByRole("navigation", { name: "Book" });
        await expect(bar).toBeVisible();
        await expect.poll(() => backgroundOf(bar)).toBe(asRgb(tokensOf(theme, "light").bar));
        await bar.getByRole("button", { name: "More" }).click();
        await expect(page.getByRole("dialog")).toBeVisible();
        await check("the More sheet");
        await page.keyboard.press("Escape");
        await expect(page.getByRole("dialog")).toBeHidden();
      } else {
        // The ⋯ menu opens inside the bar, in the page's colors.
        await page.locator("header").getByRole("button", { name: "More" }).click();
        const menu = page.getByRole("menu");
        await expect(menu).toBeVisible();
        await expect.poll(() => backgroundOf(menu)).toBe(asRgb(tokensOf(theme, "light").raised));
        await check("the ⋯ menu");
        await page.keyboard.press("Escape");
      }

      // A dialog with a filled button: the Theme picker.
      await palette(page, "theme…");
      const picker = page.getByRole("dialog", { name: "Theme" });
      await expect(picker.getByRole("radio", { name: theme.name })).toBeChecked();
      const done = picker.getByRole("button", { name: "Done" });
      await expect.poll(() => backgroundOf(done)).toBe(asRgb(tokensOf(theme, "light")["accent-fill"]));
      await check("the Theme picker", picker);
      await page.keyboard.press("Escape");
    }
  });
}
