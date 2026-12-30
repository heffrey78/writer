import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, withTestKinds, type App } from "./fixtures.ts";

/**
 * A detail that's a line of text (D34, #492): on a piece's card, a section's page and in the outline's
 * table. The field guide has one of each: a species' length and a family's best months.
 */

const guide = fileURLToPath(new URL("../../../examples/sample-field-guide", import.meta.url));
const CURLEW = "guide/01-the-estuary/01-mudflats/01-waders/01-curlew.md";
const WADERS = "guide/01-the-estuary/01-mudflats/01-waders/_family.yaml";
test.use({ entry: withTestKinds });

async function open(page: Page, app: App) {
  const dir = app.bookRepo(guide, "birds");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Family text" })).toBeFocused();
  return (path: string) => readFileSync(join(dir, path), "utf8");
}

test("a piece's is written, changed and taken off on its card by keyboard, and shows in the outline", async ({ page, app }) => {
  const read = await open(page, app);
  const before = read(CURLEW);
  await page.getByRole("tree").getByRole("treeitem", { name: /^Curlew/ }).click();
  await palette(page, "show the species's details");
  const panel = page.getByRole("region", { name: "Details of “Curlew”" });
  await expect(panel).toBeVisible();

  await panel.getByRole("button", { name: "Add…", exact: true }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Length" }).press("Enter");
  const box = panel.getByRole("textbox", { name: "Length" });
  await expect(box).toBeFocused();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.type("50 to 60 cm");
  await page.keyboard.press("Enter");
  const pencil = panel.getByRole("button", { name: "Edit length" });
  await expect(pencil).toBeFocused();
  await expect(panel).toContainText("50 to 60 cm");
  await expect.poll(() => read(CURLEW)).toContain("\nlength: 50 to 60 cm\n");
  expect(read(CURLEW).replace("length: 50 to 60 cm\n", "")).toBe(before);

  // From the menu, Tags takes the caret too, and Escape goes back.
  await panel.getByRole("button", { name: "Add…", exact: true }).press("Enter");
  await page.getByRole("menuitem", { name: "Tags" }).press("Enter");
  await expect(panel.getByRole("textbox", { name: "Tags" })).toBeFocused();
  await page.keyboard.press("Escape");
  await pencil.focus();

  // Escape leaves it as it was.
  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("50 to 60 cm");
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.type("a metre");
  await page.keyboard.press("Escape");
  await expect(panel).toContainText("50 to 60 cm");

  await palette(page, "outline");
  const row = page.getByRole("row", { name: /Curlew/ });
  await expect(page.getByRole("columnheader", { name: "Length" })).toBeVisible();
  await expect(row.getByRole("cell", { name: "50 to 60 cm" })).toBeVisible();
  await axe(page);
  expect(read(CURLEW)).not.toContain("a metre");

  // Emptied, its line goes and the file is as it was.
  await page.goBack();
  await panel.getByRole("button", { name: "Edit length" }).press("Enter");
  await expect(box).toBeFocused();
  await page.keyboard.press("ControlOrMeta+a");
  await page.keyboard.press("Backspace");
  await page.keyboard.press("Enter");
  await expect.poll(() => read(CURLEW)).toBe(before);
});

test("a section's is changed in place on its page, saved on leaving it, and put back by Escape", async ({ page, app }) => {
  const read = await open(page, app);
  const before = read(WADERS);
  const pencil = page.getByRole("button", { name: "Edit the best months" });
  const box = page.getByRole("textbox", { name: "Best months" });
  await pencil.press("Enter");
  await expect(box).toBeFocused();
  await axe(page);
  await page.keyboard.type("October to March");
  await page.keyboard.press("Enter");
  await expect(pencil).toBeFocused();
  await expect.poll(() => read(WADERS)).toContain("best_months: October to March\n");
  expect(read(WADERS).replace("best_months: October to March\n", "")).toBe(before);

  await page.keyboard.press("Enter");
  await expect(box).toHaveValue("October to March");
  await page.keyboard.type("nothing");
  await page.keyboard.press("Escape");
  await expect(pencil).toBeFocused();
  await expect(page.getByText("October to March", { exact: true })).toBeVisible();

  await page.keyboard.press("Enter");
  await box.fill("November");
  await page.keyboard.press("Tab");
  await expect.poll(() => read(WADERS)).toContain("best_months: November\n");
  expect(read(WADERS)).not.toContain("nothing");
});
