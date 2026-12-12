import { readdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { caretAtEnd, expect, selectionSettled, test } from "./fixtures.ts";

/**
 * Today's entry open while a sync rebases the journal (#352). The rebase puts the entry's text as
 * GitHub has it back for a moment, then picks the commits made here again, the last of them the
 * entry's newest words. The open entry must end on those words: the older text, read halfway,
 * once left it without its last paragraphs.
 */

const sample = fileURLToPath(new URL("../../../examples/sample-journal", import.meta.url));
const DAY = "2026-12-11";
/** Rebases in a row, each a chance to read the entry halfway. */
const ROUNDS = 6;
/** Commits made here before each round's words, picked again before the entry's (as the index items made from mentions were). */
const LOCAL = 12;

const text = (page: Page) => page.getByRole("textbox", { name: "Write today's entry" });
const badge = (page: Page) => page.getByRole("button", { name: /^Sync: / });

/** The file holding `words` under entries/, relative to the book. */
function fileWith(dir: string, words: string): string | undefined {
  for (const e of readdirSync(join(dir, "entries"), { recursive: true, withFileTypes: true })) {
    if (!e.isFile() || !e.name.endsWith(".md")) continue;
    const path = join(e.parentPath, e.name);
    if (readFileSync(path, "utf8").includes(words)) return path.slice(dir.length + 1);
  }
  return undefined;
}

/** A file as `main` on GitHub has it, or "" before it's there. */
function onRemote(remote: string, path: string, git: (dir: string, ...args: string[]) => string): string {
  try {
    return git(remote, "show", `main:${path}`);
  } catch {
    return "";
  }
}

async function syncNow(page: Page) {
  await badge(page).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  await page.keyboard.press("Escape");
}

test("today's entry keeps its newest words through syncs that rebase the journal", async ({ page, app }) => {
  test.setTimeout(180_000);
  const seed = app.bookRepo(sample, "seed");
  const remote = join(app.home, "journal.git");
  app.git(app.home, "clone", "-q", "--bare", seed, remote);
  const here = join(app.home, "here");
  const other = join(app.home, "other");
  app.git(app.home, "clone", "-q", remote, here);
  app.git(app.home, "clone", "-q", remote, other);

  await page.clock.setFixedTime(new Date(`${DAY}T07:30:00`));
  await app.restart(here);
  await page.goto(app.launchUrl);
  await expect(text(page)).toBeFocused();
  await selectionSettled(page);
  await page.keyboard.type("Another late start today.");
  await expect.poll(() => fileWith(here, "Another late start today."), { timeout: 10_000 }).toBeDefined();
  const entry = fileWith(here, "Another late start today.")!;
  await syncNow(page);
  await expect.poll(() => onRemote(remote, entry, app.git), { timeout: 20_000 }).toContain("Another late start today.");

  for (let round = 1; round <= ROUNDS; round++) {
    const words = `Paragraph ${round} of the morning.`;
    for (let i = 1; i <= LOCAL; i++) app.git(here, "commit", "-q", "--allow-empty", "-m", `Made here ${round}.${i}`);
    await caretAtEnd(page, text(page));
    await page.keyboard.press("Enter");
    await page.keyboard.type(words);
    await expect.poll(() => readFileSync(join(here, entry), "utf8"), { timeout: 10_000 }).toContain(words);

    // A commit on GitHub that leaves the entry alone, as the Action's diagram snapshots do: the sync rebases onto it.
    app.git(other, "pull", "-q", "--rebase");
    writeFileSync(join(other, "README.md"), `${readFileSync(join(other, "README.md"), "utf8")}\nRound ${round}.\n`);
    app.git(other, "commit", "-qam", `From elsewhere ${round}`);
    app.git(other, "push", "-q");

    await syncNow(page);
    await expect.poll(() => onRemote(remote, entry, app.git), { timeout: 20_000 }).toContain(words);
    await expect(badge(page)).toHaveAccessibleName("Sync: Synced");
    // The older text, read halfway, would come in after the sync: give it the time to.
    await page.waitForTimeout(500);
    for (let r = 1; r <= round; r++) await expect(text(page)).toContainText(`Paragraph ${r} of the morning.`);
  }
  expect(readFileSync(join(here, entry), "utf8")).toContain(`Paragraph ${ROUNDS} of the morning.`);
});
