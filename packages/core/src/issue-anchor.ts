/*
 * Issues about a passage of the prose (heffrey78/gh-writer#9, D1): the issue's body reads well on github.com (the note,
 * the passage quoted, where it is), and ends with a hidden footer that tells Writer which scene and
 * words it's about: <!-- writer {"scene":"sc_…","quote":"…","commit":"…"} -->. Issues raised before
 * Writer had its own name (#336) say <!-- gh-writer {…} -->, which is still read.
 */

/** What an issue is about: a passage of a scene, as it read when the issue was raised. */
export interface IssueAnchor {
  /** The scene's ID (sc_…): found again wherever its file moves. */
  scene: string;
  /** The passage's words. */
  quote: string;
  /** The commit the scene was at, when known. */
  commit?: string;
}

const FOOTER = /<!-- (?:gh-)?writer (\{[\s\S]*?\}) -->/g;

/**
 * The hidden footer for `anchor`: JSON in an HTML comment, with "--", "<" and ">" written as \u
 * escapes, so no quote can end the comment early or show as markup.
 */
export function writeAnchor(anchor: IssueAnchor): string {
  return footer({ scene: anchor.scene, quote: anchor.quote, ...(anchor.commit ? { commit: anchor.commit } : {}) });
}

/**
 * A mirrored task's footer (D26, #309): the same hidden comment, with the task's ID and its schedule
 * as the file writes them (`at` with its zone, if it names one; `repeat` in words), beside the
 * passage's `scene` and `quote` when it's about one. readAnchor ignores the keys it doesn't know, so
 * older copies of Writer still find the passage.
 */
export interface TaskFooter {
  task: string;
  scene?: string;
  quote?: string;
  due?: string;
  at?: string;
  repeat?: string;
  until?: string;
}

const TASK_KEYS = ["task", "scene", "quote", "due", "at", "repeat", "until"] as const;

export function writeTaskFooter(f: TaskFooter): string {
  const data: Record<string, string> = {};
  for (const key of TASK_KEYS) {
    const value = f[key];
    if (value !== undefined && value !== "") data[key] = value;
  }
  return footer(data);
}

/** The task footer in an issue's body (the last footer), or undefined when it names no task. */
export function readTaskFooter(body: string): TaskFooter | undefined {
  const last = [...body.matchAll(FOOTER)].at(-1);
  if (!last) return undefined;
  try {
    const data = JSON.parse(last[1]!) as Record<string, unknown>;
    if (typeof data.task !== "string" || !data.task) return undefined;
    const out: TaskFooter = { task: data.task };
    for (const key of TASK_KEYS) {
      const value = data[key];
      if (key !== "task" && typeof value === "string" && value) out[key] = value;
    }
    return out;
  } catch {
    return undefined;
  }
}

/** An issue's body without its hidden footers. */
export const withoutFooters = (body: string) => body.replace(FOOTER, "");

function footer(data: Record<string, string>): string {
  const json = JSON.stringify(data)
    .replace(/-(?=-)/g, "\\u002d")
    .replace(/</g, "\\u003c")
    .replace(/>/g, "\\u003e");
  return `<!-- writer ${json} -->`;
}

/** The anchor in an issue's body (the last footer, if edited in twice), or undefined. */
export function readAnchor(body: string): IssueAnchor | undefined {
  const last = [...body.matchAll(FOOTER)].at(-1);
  if (!last) return undefined;
  try {
    const data = JSON.parse(last[1]!) as Record<string, unknown>;
    if (typeof data.scene !== "string" || typeof data.quote !== "string" || !data.quote) return undefined;
    return { scene: data.scene, quote: data.quote, ...(typeof data.commit === "string" ? { commit: data.commit } : {}) };
  } catch {
    return undefined;
  }
}

export interface PassageIssue {
  /** The author's note (Markdown); may be empty. */
  details: string;
  quote: string;
  sceneTitle: string;
  /** The scene file on GitHub at the commit, when known. */
  link?: string;
  anchor: IssueAnchor;
}

/** An issue's body for a passage: the note, the passage quoted, where it's from, and the hidden anchor. */
export function passageIssueBody({ details, quote, sceneTitle, link, anchor }: PassageIssue): string {
  const quoted = quote
    .trim()
    .split("\n")
    .map((line) => (line.trim() ? `> ${line}` : ">"))
    .join("\n");
  const from = link ? `From [*${sceneTitle}*](${link}).` : `From *${sceneTitle}*.`;
  return [details.trim(), quoted, from, writeAnchor(anchor)].filter(Boolean).join("\n\n");
}
