import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { asDesktop, axe, expect, launch, type App } from "./fixtures.ts";

/* A journal with to-dos, for the specs of a to-do's page and of the calendar (#476). */

const journal = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
export const PACK = '---\nid: task_pack00 # the count\ntitle: Pack for the count\ndue: 2026-10-16\nat: "09:00"\nkind: follow-up\n---\nFor the weekend.\n';

/** The sample journal with four to-dos on 16 October and a repeating one, on 14 October at noon. */
export async function openToDos(page: Page, app: App, path: string): Promise<{ dir: string; read: (name: string) => string }> {
  const dir = app.bookRepo(journal, "journal");
  mkdirSync(join(dir, "tasks"));
  const write = (name: string, text: string) => writeFileSync(join(dir, "tasks", name), text);
  write("pack-for-the-count.md", PACK);
  write("post-the-letters.md", "---\nid: task_p0st00\ntitle: Post the letters\ndue: 2026-10-16\n---\n");
  write("fill-the-feeders.md", "---\nid: task_feed00\ntitle: Fill the feeders\ndue: 2026-10-16\n---\n");
  write("paint-the-hide.md", "---\nid: task_h1de00\ntitle: Paint the hide\ndue: 2026-10-16\n---\n");
  write("morning-pages.md", "---\nid: task_m0rn1n\ntitle: Morning pages\ndue: 2026-10-01\nrepeat: on mon, wed\n---\n");
  write("_done.yaml", "- { task: task_m0rn1n, on: 2026-10-05 }\n");
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "To-dos");
  await page.clock.setFixedTime(new Date(2026, 9, 14, 12, 0));
  await asDesktop(page, { dictation: true });
  await app.restart(dir);
  await launch(page, app);
  await page.waitForURL(/\/novels\//);
  await page.goto(new URL(page.url()).href.replace(/\/novels\/([^/]+).*$/, `/novels/$1/${path}`));
  return { dir, read: (name) => readFileSync(join(dir, "tasks", name), "utf8") };
}

export async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** Nothing wider than a phone's screen, nor pushed past its margin. */
export const fits = async (page: Page) => {
  expect(await page.evaluate(() => Math.max(document.documentElement.scrollWidth, innerWidth))).toBeLessThanOrEqual(390);
  // Nor is anything in the page pushed past its own margin.
  expect(await page.getByRole("main").evaluate((m) => [...m.querySelectorAll("section input, section select, section button, [aria-label=Formatting], td button")].filter((e) => e.getBoundingClientRect().right > innerWidth - 16).map((e) => e.getAttribute("aria-label") ?? e.id))).toEqual([]);
};
