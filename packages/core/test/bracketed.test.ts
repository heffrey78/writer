import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { withoutTrailing } from "../src/bracketed.ts";
import { slugify } from "../src/edit.ts";
import { merge3 } from "../src/merge.ts";
import { mentions, pictures } from "../src/model.ts";
import { sentenceStarts } from "../src/passages.ts";
import { removePictureFromText, replacePictureInText } from "../src/pictures.ts";
import { proseText } from "../src/words.ts";

/*
 * The expressions these functions were written with (#417). They found the right things, but a long run
 * of "[" or spaces took them minutes. What's found must stay what they found.
 */
const MENTION = /\[([^\]\n]*)\]\(#([a-z]{2,8}_[0-9a-hjkmnp-tv-z]{6})\)/g;
const PICTURE = /!\[([^\]\n]*)\]\(\s*<?([^\s)>]+)>?(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\s*\)/g;
const ESCAPED_PICTURE = /!\[(?:[^\]\n\\]|\\.)*\]\(\s*<?([^\s)>]+)>?(?:\s+(?:"[^"\n]*"|'[^'\n]*'))?\s*\)/g;
const lineByLine = <T>(text: string, re: RegExp, to: (m: RegExpMatchArray, line: number) => T) => text.split("\n").flatMap((l, i) => [...l.matchAll(re)].map((m) => to(m, i + 1)));
const proseBefore = (text: string) =>
  text
    .replace(/!\[[^\]\n]*\]\(\s*<?[^\s)>]*>?(?:\s+(?:"([^"\n]*)"|'([^'\n]*)'))?\s*\)/g, (_, double?: string, single?: string) => ` ${double ?? single ?? ""} `)
    .replace(/!\[[^\]\n]*\]\([^)\n]*\)/g, " ")
    .replace(/\[([^\]\n]*)\]\([^)\n]*\)/g, "$1")
    .replace(/\[\^[^\]\n]+\]/g, "")
    .replace(/\[([^\]\n]+)\]\[[^\]\n]*\]/g, "$1")
    .replace(/<[^>\n]*>/g, " ");

const pieces = (...all: string[]) => fc.array(fc.constantFrom(...all), { maxLength: 24 }).map((p) => p.join(""));
const markdown = pieces("![", "[", "]", "](", ")", "(", "<", ">", '"', "'", " ", "\n", "a", "!", "^", "][", "[^", "/images/a.png", "](/images/a.png)", "](#per_abc123)", ' "a"');
const escaped = pieces("![", "[", "]", "](", ")", "\\", "\\\\", "\\]", "<", ">", '"', " ", "\n", "a", "/images/a.png", "](/images/a.png)");
const runs = { numRuns: 5000 };

describe("text in brackets, read once", () => {
  it("finds the mentions and pictures the expressions found", () => {
    fc.assert(
      fc.property(markdown, (text) => {
        expect(mentions(text)).toEqual(lineByLine(text, MENTION, (m, line) => ({ text: m[1], id: m[2], line })));
        expect(pictures(text)).toEqual(lineByLine(text, PICTURE, (m, line) => ({ alt: m[1], src: m[2], ...((m[3] ?? m[4]) ? { caption: m[3] ?? m[4] } : {}), line })));
      }),
      runs,
    );
  });

  it("reads prose as the expressions did", () => {
    fc.assert(fc.property(markdown, (text) => void expect(proseText(`x${text}`)).toBe(proseBefore(`x${text}`))), runs);
  });

  it("replaces the pictures the expression found, by their address alone", () => {
    fc.assert(
      fc.property(escaped, (text) => {
        const before = text.replace(ESCAPED_PICTURE, (whole, src: string) => {
          const at = whole.lastIndexOf(src);
          return src === "/images/a.png" ? `${whole.slice(0, at)}/images/b.png${whole.slice(at + src.length)}` : whole;
        });
        expect(replacePictureInText(text, "images/a.png", "images/b.png")).toBe(before);
      }),
      runs,
    );
    expect(replacePictureInText("![Was /images/a.png](/images/a.png)", "images/a.png", "images/$&.png")).toBe("![Was /images/a.png](/images/$&.png)");
  });

  it("finds the sentences the expressions found, and what ends in a run of something", () => {
    fc.assert(
      fc.property(pieces(".", "!", "?", "…", "”", '"', ")", " ", "\n", "a", "Mr", "B"), (text) => {
        const starts = [0];
        for (const m of text.matchAll(/[.!?…]+[”’"')\]]*\s+/gu)) {
          const upTo = text.slice(0, m.index + m[0].trimEnd().length).replace(/[”’"')\]]+$/u, "");
          if (/(?:^|[\s(“"‘'])(?:Mr|Mrs|Ms|Mx|Dr|Prof|St|Mt|Sr|Jr|vs|etc|e\.g|i\.e|cf|No|Capt|Col|Gen|Lt|Sgt|Rev)\.$|(?:^|[\s(“"‘'.])\p{Lu}\.$/u.test(upTo)) continue;
          if (m.index + m[0].length < text.length) starts.push(m.index + m[0].length);
        }
        expect(sentenceStarts(text)).toEqual(starts);
      }),
      runs,
    );
    fc.assert(fc.property(pieces("/", "\\", "a"), (text) => void expect(withoutTrailing(text, "/\\")).toBe(text.replace(/[/\\]+$/, ""))));
  });

  // Each took from 1 to 4 seconds at 80,000 characters, and four times that at twice the length.
  it("takes long runs of brackets, spaces and marks in its stride", () => {
    const long = (s: string) => s.repeat(200_000 / s.length);
    const started = performance.now();
    for (const s of ["[", "![", "![\\", "![](!", "](", "<", "[^", "[a][", "!", '."']) {
      const text = `${long(s)}x`;
      mentions(text);
      pictures(text);
      proseText(text);
      removePictureFromText(text, "images/a.png");
      replacePictureInText(text, "images/a.png", "images/b.png");
      sentenceStarts(text);
    }
    for (const s of ["\t", " ", "-"]) {
      const text = `a${long(s)}b`;
      slugify(text);
      withoutTrailing(text, s);
      const file = `---\n!${text}\n---\n`;
      merge3(file, `${file}ours\n`, `${file}theirs\n`);
    }
    expect(performance.now() - started).toBeLessThan(5000);
  });
});
