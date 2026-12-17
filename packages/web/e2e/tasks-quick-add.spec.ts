import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, test } from "./fixtures.ts";

/**
 * Quick add (#366): the To do page's add line (#367). Three to-dos in a row by keyboard without
 * leaving the page, one due tomorrow by its day word and one today by its chip, each its own file in
 * tasks/ and said in the live region; Backspace takes a chosen day off, the chip's × keeps a day word
 * in the title. Axe in light and dark.
 */

const sample = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));

/** Noon on Friday 4 December on the device's clock. */
const NOON = new Date(2026, 11, 4, 12, 0);

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The text of the task file whose name starts with `slug`, or "" while there's none. */
const taskFile = (dir: string, slug: string) => {
  const name = existsSync(join(dir, "tasks")) ? readdirSync(join(dir, "tasks")).find((f) => f.startsWith(slug)) : undefined;
  return name ? readFileSync(join(dir, "tasks", name), "utf8") : "";
};

test("the To do page's add line: three in a row by keyboard, one due tomorrow by its word and one today by its chip, the line kept", async ({ page, app }) => {
  test.setTimeout(120_000);
  const dir = app.bookRepo(sample("journal"), "journal");
  await page.clock.setFixedTime(NOON);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(new URL(`/novels/${id}/tasks`, app.url).href);
  await expect(page.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();
  const url = page.url();

  const line = page.getByRole("textbox", { name: "Add a to-do" });
  await line.focus();
  const said = (text: string) => expect(page.getByRole("status").filter({ hasText: text })).toBeAttached();

  // A day word at the end is shown as a chip before it's added, and taken out of the title.
  await page.keyboard.type("Post the letters tomorrow");
  await expect(page.getByText("Due tomorrow", { exact: true })).toBeVisible();
  await expect(line).toHaveAccessibleDescription(/^Due tomorrow/);
  await audit(page);
  await page.keyboard.press("Enter");
  await expect(line).toHaveValue("");
  await expect(line).toBeFocused();
  await said("Added “Post the letters”, due tomorrow.");

  // One without a day: Any time.
  await page.keyboard.type("Mend the nets");
  await expect(page.getByText(/^Due /)).toHaveCount(0);
  await page.keyboard.press("Enter");
  await expect(line).toHaveValue("");
  await said("Added “Mend the nets”.");

  // Today by its chip, then on with the keyboard. Backspace in the empty line took a chosen day off first.
  await page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Tomorrow" }).click();
  await expect(line).toBeFocused();
  await expect(page.getByText("Due tomorrow", { exact: true })).toBeVisible();
  await page.keyboard.press("Backspace");
  await expect(page.getByText(/^Due /)).toHaveCount(0);
  const todayChip = page.getByRole("group", { name: "Due" }).getByRole("button", { name: "Today" });
  await todayChip.click();
  await expect(todayChip).toHaveAttribute("aria-pressed", "true");
  await expect(line).toBeFocused();
  await page.keyboard.type("Count the curlew");
  await page.keyboard.press("Enter");
  await said("Added “Count the curlew”, due today.");
  await expect(line).toBeFocused();
  await expect(todayChip).toHaveAttribute("aria-pressed", "false");

  // Never left the page; each is one file in tasks/, nothing worked out written but the due day.
  expect(page.url()).toBe(url);
  await expect.poll(() => taskFile(dir, "post-the-letters")).toMatch(/^---\nid: task_[0-9a-z]{6}\ntitle: Post the letters\ndue: 2026-12-05\n/);
  await expect.poll(() => taskFile(dir, "mend-the-nets")).toContain("title: Mend the nets\n");
  expect(taskFile(dir, "mend-the-nets")).not.toContain("due:");
  await expect.poll(() => taskFile(dir, "count-the-curlew")).toContain("due: 2026-12-04\n");

  // Each shows at once where it belongs.
  await expect(page.getByRole("list", { name: "Today" }).getByRole("link", { name: "Count the curlew" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Tomorrow" }).getByRole("link", { name: "Post the letters" })).toBeVisible();
  await expect(page.getByRole("list", { name: "Any time" }).getByRole("link", { name: "Mend the nets" })).toBeVisible();

  // The chip's × keeps a day word in the title.
  await page.keyboard.type("Read Sunday");
  await page.getByRole("button", { name: "Keep “Sunday” in the title" }).click();
  await expect(page.getByText(/^Due /)).toHaveCount(0);
  await expect(line).toBeFocused();
  await page.keyboard.press("Enter");
  await said("Added “Read Sunday”.");
  await expect.poll(() => taskFile(dir, "read-sunday")).toContain("title: Read Sunday\n");
  expect(taskFile(dir, "read-sunday")).not.toContain("due:");

  // A day picked.
  await page.keyboard.type("Clean the hide");
  await page.getByRole("button", { name: "Pick a day…" }).click();
  const picker = page.getByRole("textbox", { name: "Due day" });
  await expect(picker).toBeFocused();
  await picker.fill("2026-12-20");
  await picker.press("Enter");
  await expect(line).toBeFocused();
  await expect(page.getByText(/^Due Sun,? 20 Dec$/)).toBeVisible();
  await page.keyboard.press("Enter");
  await expect.poll(() => taskFile(dir, "clean-the-hide")).toContain("due: 2026-12-20\n");
  await audit(page);

  // Escape leaves the line.
  await line.focus();
  await page.keyboard.press("Escape");
  await expect(line).not.toBeFocused();
});
