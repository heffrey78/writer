import { mkdirSync, rmSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { expect, test, type App } from "./fixtures.ts";

/**
 * #308: opening the shelf with ten books and a thousand tasks is no slower than without them. The
 * books come from the library as before, and what's due is asked for beside it, so the covers don't
 * wait for it; the Today row follows soon after. Runs alone, after the other tests.
 */

const journal = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const BOOKS = 10;
const TASKS = 100;
const TODAY = "2026-12-04";

/** A hundred tasks in a book: thirty daily habits ticked every day this year, and seventy one-offs over the year. */
function tasksIn(dir: string) {
  mkdirSync(join(dir, "tasks"), { recursive: true });
  const ticks: string[] = [];
  for (let i = 0; i < TASKS; i++) {
    const id = `task_${String(i).padStart(6, "0")}`;
    const daily = i < 30;
    const due = daily ? "2026-01-01" : `2026-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 28) + 1).padStart(2, "0")}`;
    writeFileSync(join(dir, "tasks", `t-${i}.md`), `---\nid: ${id}\ntitle: Task ${i}\ndue: ${due}\n${daily ? 'repeat: daily\nat: "07:30"\n' : ""}---\nSomething to do.\n`);
    if (daily) for (let d = 0; d < 330; d++) ticks.push(`- { task: ${id}, on: ${new Date(Date.UTC(2026, 0, 1 + d)).toISOString().slice(0, 10)} }`);
  }
  writeFileSync(join(dir, "tasks", "_done.yaml"), `${ticks.join("\n")}\n`);
}

/** Ms from asking for the shelf to every cover on it, and to the Today row (when there's one). */
async function openShelf(page: Page, app: App, today: boolean): Promise<{ covers: number; row?: number }> {
  const start = Date.now();
  await page.goto(`${app.url}/`, { waitUntil: "commit" });
  await expect(page.getByRole("list", { name: "Books" }).getByRole("link")).toHaveCount(BOOKS, { timeout: 10_000 });
  const covers = Date.now() - start;
  if (!today) return { covers };
  await expect(page.getByRole("region", { name: "Today", exact: true })).toBeVisible({ timeout: 10_000 });
  return { covers, row: Date.now() - start };
}

test("the shelf opens as quickly with ten books and a thousand tasks", async ({ page, app }) => {
  test.setTimeout(120_000);
  await page.clock.setFixedTime(new Date(2026, 11, 4, 12, 0));
  const dirs = Array.from({ length: BOOKS }, (_, i) => app.bookRepo(journal, `journal-${i}`));
  await app.restart(dirs[0]!);
  await page.goto(app.launchUrl);
  await expect(page).not.toHaveURL(/token=/);
  for (const dir of dirs.slice(1)) expect((await page.request.post(`${app.url}/api/library`, { data: { path: dir }, headers: { origin: app.url } })).ok()).toBe(true);

  // Without tasks, then with them: each the best of three, warm.
  const best = async (today: boolean) => {
    const runs = [];
    for (let i = 0; i < 3; i++) runs.push(await openShelf(page, app, today));
    return { covers: Math.min(...runs.map((r) => r.covers)), row: Math.min(...runs.map((r) => r.row ?? Infinity)) };
  };
  const before = await best(false);
  for (const dir of dirs) tasksIn(dir);
  const after = await best(true);
  for (const dir of dirs) rmSync(join(dir, "tasks"), { recursive: true });

  const result = `${BOOKS} books, ${BOOKS * TASKS} tasks: covers ${before.covers} ms without, ${after.covers} ms with; the Today row at ${after.row} ms (today ${TODAY})`;
  console.log(result);
  test.info().annotations.push({ type: "performance", description: result });
  expect(after.covers).toBeLessThan(before.covers * 1.5 + 150);
  expect(after.row).toBeLessThan(1500);
});
