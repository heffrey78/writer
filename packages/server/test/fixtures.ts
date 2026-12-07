import { execFileSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { registerKind } from "@writer/core";
import { diary, lines, pieceFile } from "../../core/test/kinds.ts";

export const sample = fileURLToPath(new URL("../../../examples/sample-novel", import.meta.url));

/** Run git in `dir`. */
export const gitIn = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/**
 * A temporary directory for a test file, with git isolated from the author's own config
 * (credential helpers, signing…). Returns it and a function for fresh paths inside it.
 */
export function scratch(prefix: string): { tmp: string; fresh: (name: string) => string; cleanUp: () => void } {
  const tmp = mkdtempSync(join(tmpdir(), `writer-${prefix}-`));
  const config = join(tmp, "gitconfig");
  writeFileSync(config, "[user]\n\tname = Test\n\temail = test@example.com\n[init]\n\tdefaultBranch = main\n");
  process.env.GIT_CONFIG_GLOBAL = config;
  process.env.GIT_CONFIG_NOSYSTEM = "1";
  let n = 0;
  return { tmp, fresh: (name) => join(tmp, `${name}-${++n}`), cleanUp: () => rmSync(tmp, { recursive: true, force: true }) };
}

/** A clock the test moves by hand: `schedule` has the shape the committer and syncer take. */
export function fakeClock() {
  let now = 0;
  const timers = new Set<{ at: number; fn: () => void }>();
  return {
    schedule(fn: () => void, ms: number) {
      const timer = { at: now + ms, fn };
      timers.add(timer);
      return () => void timers.delete(timer);
    },
    advance(ms: number) {
      const until = now + ms;
      for (;;) {
        const due = [...timers].filter((t) => t.at <= until).sort((a, b) => a.at - b.at)[0];
        if (!due) break;
        timers.delete(due);
        now = due.at;
        due.fn();
      }
      now = until;
    },
    /** Delays of the timers waiting now, soonest first. */
    pending: () => [...timers].map((t) => t.at - now).sort((a, b) => a - b),
  };
}

/** A git repository holding a copy of the sample novel, committed. */
export function novelRepo(dir: string): string {
  return bookRepo(dir, sample);
}

/** A git repository holding a copy of a sample book (`source`: examples/sample-campaign), committed. */
export function bookRepo(dir: string, source: string): string {
  cpSync(source, dir, { recursive: true });
  gitIn(dir, "init", "-q");
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-qm", "Start");
  return dir;
}

/** A diary's first day, in its pages. */
export const MONDAY = "pages/01-march/01-monday.md";
/** A person in the diary's index. */
export const DIARY_ADA = "index/characters/ada.md";

/**
 * A diary in format 3 (book.yaml naming its kind) in `dir`, committed: a month of one day under
 * pages/, and Ada under index/, where a novel has manuscript/ and bible/. Registers the diary kind.
 */
export function diaryRepo(dir: string): string {
  registerKind(diary);
  const files = {
    "book.yaml": lines("schema_version: 3", "id: bk_000001", "kind: diary", "title: The Year", "relationship_types:", "  - key: friend", "    label: friends with", "    symmetric: true"),
    "pages/_order.yaml": lines("months: [mon_000001]"),
    "pages/01-march/_month.yaml": lines("id: mon_000001", "title: March", "days: [day_000001]"),
    [MONDAY]: pieceFile("day_000001", "Monday", "Rain all day."),
    [DIARY_ADA]: lines("---", "id: char_000001", "name: Ada", "---", "An old friend."),
  };
  for (const [path, text] of Object.entries(files)) {
    mkdirSync(dirname(join(dir, path)), { recursive: true });
    writeFileSync(join(dir, path), text);
  }
  gitIn(dir, "init", "-q");
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-qm", "Start");
  return dir;
}

/** The sample's off-page events as format v1 kept them, in bible/events.yaml (D11). */
export const SAMPLE_EVENTS_V1 = readFileSync(fileURLToPath(new URL("../../core/test/fixtures/sample-events-v1.yaml", import.meta.url)), "utf8");

/**
 * Turn a copy of the sample novel in `dir` back into format 2: its settings in novel.yaml, with no kind.
 * For the tests of what's left of format 2 (D27 removes it). Committed if `commit` says so.
 */
export function asFormat2(dir: string, commit = false): string {
  const manifest = readFileSync(join(dir, "book.yaml"), "utf8");
  rmSync(join(dir, "book.yaml"));
  writeFileSync(join(dir, "novel.yaml"), manifest.replace(/^schema_version: 3\nkind: novel\n/, "schema_version: 2\n"));
  if (commit) {
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-qm", "Format 2");
  }
  return dir;
}

/** Turn a copy of the sample novel in `dir` back into format v1: its events in bible/events.yaml. Not committed. */
export function asFormatV1(dir: string): string {
  if (existsSync(join(dir, "book.yaml"))) asFormat2(dir);
  rmSync(join(dir, "bible/events"), { recursive: true, force: true });
  writeFileSync(join(dir, "bible/events.yaml"), SAMPLE_EVENTS_V1);
  const config = join(dir, "novel.yaml");
  writeFileSync(config, readFileSync(config, "utf8").replace(/^schema_version: \d+/m, "schema_version: 1"));
  return dir;
}
