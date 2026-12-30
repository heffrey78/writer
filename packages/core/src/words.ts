import { replaceBracketed, type Bracketed, type BracketRule } from "./bracketed.ts";

/*
 * Word counting, shared by the editor, the CLI and progress tracking so every count agrees.
 *
 * Words are what Intl.Segmenter calls word-like, so punctuation (and Markdown's own markers)
 * never count, contractions are one word and non-Latin scripts are segmented properly. Words
 * joined by a hyphen with no spaces ("well-known") count once, as word processors do; words
 * joined by a dash ("word—word") count separately.
 */

// Created on first use, so bundles that never count words (the vendored validator) drop it.
let segmenter: Intl.Segmenter | undefined;

// Hyphen-minus, hyphen, non-breaking hyphen.
const HYPHEN = /^[-‐‑]$/;

/** Words in plain text. */
export function countText(text: string): number {
  return wordList(text).length;
}

/** The words of plain text, in order, as counted: a hyphenated word is one ("well-known"). */
export function wordList(text: string): string[] {
  const words: string[] = [];
  let afterWord = false;
  let hyphen: string | undefined;
  segmenter ??= new Intl.Segmenter(undefined, { granularity: "word" });
  for (const { segment, isWordLike } of segmenter.segment(text)) {
    if (isWordLike) {
      if (hyphen !== undefined && words.length) words[words.length - 1] += hyphen + segment;
      else words.push(segment);
      afterWord = true;
      hyphen = undefined;
    } else {
      hyphen = afterWord && HYPHEN.test(segment) ? segment : undefined;
      afterWord = false;
    }
  }
  return words;
}

const ENTITIES: Record<string, string> = { amp: "&", nbsp: " ", mdash: "—", ndash: "–", hellip: "…", quot: '"', apos: "'", lt: "<", gt: ">", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“" };

const PICTURE: BracketRule = { open: "![", stop: /[\]\n]/g, close: /\]\(\s*<?/y, targetEnd: /[\s)>]/g, rest: />?(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\s*\)/y, empty: true };
const OTHER_IMAGE: BracketRule = { open: "![", stop: /[\]\n]/g, close: /\]\(/y, targetEnd: /[)\n]/g, rest: /\)/y, empty: true };
const LINK: BracketRule = { ...OTHER_IMAGE, open: "[" };
const FOOTNOTE: BracketRule = { open: "[^", stop: /[\]\n]/g, close: /\]/y, empty: false };
const REFERENCE_LINK: BracketRule = { open: "[", stop: /[\]\n]/g, close: /\]\[/y, targetEnd: /[\]\n]/g, rest: /\]/y, empty: false };
const TAG: BracketRule = { open: "<", stop: /[>\n]/g, close: />/y, empty: true };

// An escaped mark is what the writer typed, never the start or end of a link or a tag. While those are
// read, each of the 32 stands as one of Unicode's 32 noncharacters U+FDD0–U+FDEF, which no text holds.
const MARKS = "!\"#$%&'()*+,-./:;<=>?@[\\]^_`{|}~";
const hideEscaped = (text: string) => text.replace(/\\([!-/:-@[-`{-~])/g, (_, mark: string) => String.fromCharCode(0xfdd0 + MARKS.indexOf(mark)));
const showEscaped = (text: string) => text.replace(/[\ufdd0-\ufdef]/g, (hidden) => MARKS[hidden.charCodeAt(0) - 0xfdd0]!);

/**
 * Markdown prose as the text a reader sees: link and mention text without their targets,
 * pictures' captions without their alt text or path, HTML tags, footnote references, link
 * definitions and numbered lists' numbers removed, escapes and common character references
 * decoded. Emphasis and other markers are left, as they never count.
 */
export function proseText(markdown: string): string {
  const defined = hideEscaped(markdown).replace(/^ {0,3}\[(?!\^)[^\]\n]+\]:[ \t]*\S.*$/gm, ""); // link reference definitions (footnotes are prose)
  const captions = replaceBracketed(defined, PICTURE, (p) => ` ${p.rest![1] ?? p.rest![2] ?? ""} `); // pictures: their captions
  const numbered = replaceBracketed(captions, OTHER_IMAGE, () => " ")
    .replace(/^((?:[ \t]*>)*[ \t]*(?:[-*+]|\d{1,9}[.)])[ \t]+)\[[ \txX]\](?=[ \t])/gm, "$1") // checklist items' ticks (#273)
    .replace(/^[ \t]*(?:[-*+][ \t]+)*\d{1,9}[.)](?=[ \t]|$)/gm, ""); // numbered lists' numbers (D10), nested in bullets too
  const inside = (found: Bracketed) => found.inside;
  let text = replaceBracketed(numbered, LINK, inside); // links and mentions: [text](target)
  text = replaceBracketed(text, FOOTNOTE, () => ""); // footnote references
  text = replaceBracketed(text, REFERENCE_LINK, inside); // reference links: [text][ref]
  text = replaceBracketed(text, TAG, () => " ") // HTML tags and autolinks
    .replace(/&(?:#(\d+)|#x([0-9a-f]+)|([a-z][a-z0-9]*));/gi, (ref, dec?: string, hex?: string, name?: string) =>
      dec ? String.fromCodePoint(Number(dec)) : hex ? String.fromCodePoint(parseInt(hex, 16)) : (ENTITIES[name!.toLowerCase()] ?? " "),
    );
  return showEscaped(text);
}

/** Words in a Markdown body (a scene or note after its front matter). */
export function countWords(markdown: string): number {
  return countText(proseText(markdown));
}

/** The words of a Markdown body, as countWords counts them. */
export function markdownWords(markdown: string): string[] {
  return wordList(proseText(markdown));
}

/** A note's title while it has neither a title nor words. */
export const UNTITLED_NOTE = "Untitled note";

/** Whether a note has no title of the writer's: none in its file, or only spaces. */
export function untitledNote(title: unknown): boolean {
  return typeof title !== "string" || !title.trim();
}

/**
 * A note's first words, as its title when the writer gave it none (as Keep does): from the first line
 * with words, as a reader sees them, up to `most` words and 60 characters, "…" where the line goes on.
 * No words, "".
 */
export function firstWords(markdown: string, most = 6): string {
  const line = proseText(markdown)
    .split("\n")
    .map((l) => l.replace(/^[\s>#*+-]+/, "").replace(/[*_~`]+/g, "").trim())
    .find((l) => /[\p{L}\p{N}]/u.test(l));
  if (!line) return "";
  const words = line.split(/\s+/);
  let title = words.slice(0, most).join(" ");
  if (title.length > 60) title = title.slice(0, 60).replace(/\s+\S*$/, "") || title.slice(0, 60);
  return title.length < line.length ? `${title.replace(/[\s,;:.–—-]+$/, "")}…` : title;
}
