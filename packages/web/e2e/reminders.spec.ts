import { existsSync, readdirSync, readFileSync, writeFileSync, mkdirSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { todayOf } from "@writer/core";
import type { Page } from "@playwright/test";
import { asDesktop, axe, calls, expect, launch, palette, test, type App } from "./fixtures.ts";

/**
 * Reminders in the desktop app (#312, D26), the page's half, with a stand-in for the shell: the
 * reminders it hands the shell in the journal's words, the note for those missed while Writer was
 * closed, the banner for one the shell fires (read out politely, never taking the focus, put away by
 * Esc), Reminders… in the palette with Done and Snooze by keyboard, and the tray setting. The shell's
 * timer, notifications and tray are checked by its own tests and by hand on the built app.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));

/** The sample journal with a daily habit at midnight, reminded at the time, from five days ago. */
async function journal(page: Page, app: App, shell: Parameters<typeof asDesktop>[1] = {}) {
  const dir = app.bookRepo(sample, "journal");
  mkdirSync(join(dir, "tasks"), { recursive: true });
  const due = todayOf(new Date(Date.now() - 5 * 86_400_000));
  writeFileSync(join(dir, "tasks", "morning-pages.md"), `---\nid: task_m0rn1n\ntitle: Morning pages\ndue: ${due}\nrepeat: daily\nat: "00:00"\nremind: at the time\n---\n\nThree pages, longhand.\n`);
  await app.restart(dir);
  await asDesktop(page, shell);
  await launch(page, app);
  return dir;
}

type Handed = { reminders: { title: string; body: string; book: string; task: string; at: number; data: unknown }[] };

/** The shell fires the first reminder it was handed. */
async function fire(page: Page) {
  const handed = (await calls(page, "reminders_schedule")) as Handed[];
  const first = handed.at(-1)!.reminders[0]!;
  await page.evaluate((data) => (window as unknown as { writer: { run(c: { name: string; arg: string }): void } }).writer.run({ name: "reminder", arg: JSON.stringify({ action: "fired", reminders: [data] }) }), first.data);
  return first;
}

test("hands the shell the shelf's reminders in the kind's words, and lists those missed while Writer was closed", async ({ page, app }) => {
  await journal(page, app, { missedSince: Date.now() - 2 * 86_400_000 });
  await expect.poll(async () => ((await calls(page, "reminders_schedule")) as Handed[]).at(-1)?.reminders.length ?? 0).toBeGreaterThan(0);
  const [first] = ((await calls(page, "reminders_schedule")) as Handed[]).at(-1)!.reminders;
  expect(first).toMatchObject({ title: "To do: Morning pages", body: expect.stringMatching(/^A Year at the Estuary · /), task: "task_m0rn1n" });
  expect(first!.at).toBeGreaterThan(Date.now());

  const note = page.getByRole("region", { name: "Missed reminders" });
  await expect(note).toContainText(/While Writer was closed: \d+ reminders?/);
  await expect(page.locator("[aria-live=polite]").filter({ hasText: "While Writer was closed" })).toHaveCount(1);
  await note.getByRole("button", { name: "Show them" }).click();
  const dialog = page.getByRole("dialog", { name: "Reminders" });
  await expect(dialog.getByRole("listitem").filter({ hasText: "To do: Morning pages" }).first()).toBeVisible();
});

test("a reminder the shell fires shows as a banner, read out and never taking the focus; Esc puts it away", async ({ page, app }) => {
  await journal(page, app);
  await expect.poll(async () => (await calls(page, "reminders_schedule")).length).toBeGreaterThan(0);
  // The journal opens on today's entry, with the focus there: the banner leaves it there.
  const writing = page.getByRole("textbox", { name: "Write today's entry" });
  await expect(writing).toBeFocused();
  await fire(page);
  const banner = page.getByRole("region", { name: "Reminder" });
  await expect(banner).toContainText("To do: Morning pages · A Year at the Estuary");
  await expect(page.locator("[aria-live=polite]").filter({ hasText: "To do: Morning pages" })).toHaveCount(1);
  await expect(writing).toBeFocused();
  // Done and Snooze come first.
  await expect(banner.getByRole("button").first()).toHaveText("Done");
  await expect(banner.getByRole("button").nth(1)).toHaveText("Snooze 10 minutes");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.press("Escape");
  await expect(banner).toHaveCount(0);
});

test("Reminders… lists what's due, with Done and Snooze by keyboard: Done ticks the occurrence, Snooze stays on this device", async ({ page, app }) => {
  const dir = await journal(page, app);
  await expect.poll(async () => (await calls(page, "reminders_schedule")).length).toBeGreaterThan(0);
  const fired = await fire(page);
  await page.keyboard.press("Escape");
  await palette(page, "Reminders…");
  const dialog = page.getByRole("dialog", { name: "Reminders" });
  const item = dialog.getByRole("listitem").filter({ hasText: "To do: Morning pages" }).first();
  await expect(item).toBeVisible();
  await axe(page);

  await item.getByRole("button", { name: "Snooze 1 hour" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText(/^Snoozed till .*: Morning pages$/)).toBeVisible();
  await expect.poll(() => (existsSync(join(app.home, "config", "snoozes")) ? readdirSync(join(app.home, "config", "snoozes")) : [])).toEqual([
    expect.stringMatching(new RegExp(`^${fired.book}\\.task_m0rn1n\\.\\d{4}-\\d{2}-\\d{2}\\.json$`)),
  ]);
  expect(existsSync(join(dir, "tasks", "_done.yaml"))).toBe(false);

  // Fired again while Reminders… is open: listed there at once.
  await fire(page);
  const again = dialog.getByRole("listitem").filter({ hasText: "To do: Morning pages" }).first();
  await again.getByRole("button", { name: "Done" }).focus();
  await page.keyboard.press("Enter");
  await expect(dialog.getByText("Done: Morning pages")).toBeVisible();
  const on = (fired.data as { occurrence: string }).occurrence;
  await expect.poll(() => (existsSync(join(dir, "tasks", "_done.yaml")) ? readFileSync(join(dir, "tasks", "_done.yaml"), "utf8") : "")).toContain(on);
  await expect(dialog.getByText("Nothing's due.")).toBeVisible();
});

test("the tray setting is in the palette; where no tray can be shown it says why and stays off", async ({ page, app }) => {
  await journal(page, app, { tray: { on: false, available: false, why: "This desktop doesn't show tray icons." } });
  await palette(page, "Keep Writer running in the tray");
  const why = page.getByRole("dialog", { name: "Keep Writer running in the tray" });
  await expect(why).toContainText("This desktop doesn't show tray icons.");
  await axe(page);
  await page.keyboard.press("Escape");
  expect(await calls(page, "set_tray")).toEqual([]);

  const other = await page.context().newPage();
  await asDesktop(other, { tray: { on: false, available: true } });
  await launch(other, app);
  await palette(other, "Keep Writer running in the tray");
  await expect.poll(() => calls(other, "set_tray")).toEqual([{ on: true }]);
});

test("in a browser there are no reminders and no Reminders… command", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "journal");
  await app.restart(dir);
  await launch(page, app);
  await page.keyboard.press("ControlOrMeta+k");
  await page.keyboard.type("Reminders");
  await expect(page.getByRole("dialog", { name: "Command palette" }).getByRole("option", { name: /Reminders…/ })).toHaveCount(0);
});
