import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { OLDER_FORMAT } from "@writer/core";
import { asOlderFormat, axe, expect, launch, test } from "./fixtures.ts";

/**
 * A novel saved in a newer format than this copy reads is never shown as an empty book to write in
 * (D11, heffrey78/gh-writer#208), and neither is one in gh-writer's older format (#334).
 */

test("a novel in a newer format says to update Writer, and nothing in it can be changed", async ({ page, app }) => {
  const dir = app.novelRepo("varn");
  const config = join(dir, "book.yaml");
  writeFileSync(config, readFileSync(config, "utf8").replace(/^schema_version: \d+/m, "schema_version: 99"));
  app.git(dir, "commit", "-qam", "From a newer Writer");
  await app.restart(dir);
  await page.goto(app.launchUrl);

  await expect(page.getByRole("heading", { level: 1, name: "This novel needs a newer Writer" })).toBeVisible();
  await expect(page.getByRole("link", { name: "Get the latest Writer" })).toHaveAttribute("href", "https://github.com/heffrey78/writer/releases/latest");
  await expect(page.getByRole("tree", { name: "Manuscript" })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  await page.getByRole("link", { name: "Back to your books" }).click();
  await expect(page.getByRole("heading", { name: "Your books" })).toBeVisible();
  expect(app.git(dir, "status", "--porcelain")).toBe("");
});

test("a folder in gh-writer's format isn't put on the shelf: Writer says what to do, and changes nothing", async ({ page, app }) => {
  const dir = asOlderFormat(app.novelRepo("varn"));
  const head = app.git(dir, "rev-parse", "HEAD");
  await launch(page, app);
  await page.getByRole("button", { name: "Open a folder" }).click();
  await page.getByRole("dialog", { name: "Open a folder" }).getByRole("textbox", { name: "Folder" }).fill(dir);
  await page.getByRole("dialog", { name: "Open a folder" }).getByRole("button", { name: "Open", exact: true }).click();
  await expect(page.getByRole("alert")).toContainText("Couldn't open that folder");
  await expect(page.getByRole("alert")).toContainText(OLDER_FORMAT);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.press("Escape");
  await expect(page.getByRole("list", { name: "Books" }).getByRole("link")).toHaveCount(0);
  expect([app.git(dir, "rev-parse", "HEAD"), app.git(dir, "status", "--porcelain")]).toEqual([head, ""]);
});

test("a book on the shelf that went back to gh-writer's format says what to do, and nothing in it can be changed", async ({ page, app }) => {
  const dir = asOlderFormat(app.novelRepo("varn"));
  mkdirSync(join(app.home, "config"), { recursive: true });
  writeFileSync(join(app.home, "config", "library.json"), JSON.stringify({ version: 1, novels: [{ id: "lib_01dfmt", path: dir, title: "The Bridge at Varn", lastOpened: new Date().toISOString() }] }));
  await app.restart();
  await launch(page, app, "/novels/lib_01dfmt");

  await expect(page.getByRole("heading", { level: 1, name: "This book is in an older format" })).toBeVisible();
  await expect(page.getByRole("main")).toContainText(OLDER_FORMAT);
  await expect(page.getByRole("tree", { name: "Manuscript" })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }

  await page.getByRole("link", { name: "Back to your books" }).click();
  await expect(page.getByRole("heading", { name: "Your books" })).toBeVisible();
  expect(app.git(dir, "status", "--porcelain")).toBe("");
});
