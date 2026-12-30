import { markdownTree } from "@writer/core";

/*
 * A recipe read from its text (D34): the list under Ingredients, and the steps under Method, each a
 * list item or a paragraph. A deeper heading under either names a group ("For the dressing"). All
 * else is prose, and nothing here changes a word of it.
 */

export interface Line {
  /** Its words, plain: what's shown, and what a tick stays with when the text changes. */
  text: string;
  /** Its key among its list: its words, and which it is of any others with the same ones. */
  key: string;
  /** The heading it's under, below Ingredients or Method. */
  group?: string;
}

export interface Recipe {
  ingredients: Line[];
  steps: Line[];
  /** Which headings the text has: without them, the page says what to add. */
  has: { ingredients: boolean; steps: boolean };
}

const HEADINGS: Record<string, "ingredients" | "steps"> = { ingredients: "ingredients", method: "steps", steps: "steps", directions: "steps", instructions: "steps" };

interface Node {
  type: string;
  value?: string;
  depth?: number;
  children?: Node[];
}

/** A line's words: a mention's or a link's own, without pictures, hidden notes or footnotes' numbers. */
function words(node: Node): string {
  if (node.type === "text" || node.type === "inlineCode") return node.value ?? "";
  if (node.type === "break") return " ";
  return (node.children ?? []).map(words).join("");
}

const tidy = (text: string) => text.replace(/[^\S\u00a0]+/g, " ").trim();

/** Each item of a list as a line, then those of a list inside it. */
function items(list: Node): string[] {
  return (list.children ?? []).flatMap((item) => {
    const inner = item.children ?? [];
    return [tidy(inner.filter((c) => c.type !== "list").map(words).join(" ")), ...inner.filter((c) => c.type === "list").flatMap(items)];
  });
}

export function readRecipe(markdown: string): Recipe {
  const found = { ingredients: [] as Omit<Line, "key">[], steps: [] as Omit<Line, "key">[] };
  const has = { ingredients: false, steps: false };
  let under: { list: "ingredients" | "steps"; depth: number; group?: string } | undefined;
  for (const node of (markdownTree(markdown) as Node).children ?? []) {
    if (node.type === "heading") {
      const title = tidy(words(node));
      const list = HEADINGS[title.toLowerCase().replace(/\s*:$/, "")];
      const depth = node.depth ?? 1;
      if (list) {
        under = { list, depth };
        has[list] = true;
      } else if (under && depth > under.depth) under = { ...under, group: title || undefined };
      else under = undefined;
      continue;
    }
    if (!under) continue;
    const texts = node.type === "list" ? items(node) : node.type === "paragraph" && under.list === "steps" ? [tidy(words(node))] : [];
    for (const text of texts) if (text) found[under.list].push({ text, ...(under.group ? { group: under.group } : {}) });
  }
  const keyed = (lines: Omit<Line, "key">[]): Line[] => {
    const seen = new Map<string, number>();
    return lines.map((l) => {
      const n = seen.get(l.text) ?? 0;
      seen.set(l.text, n + 1);
      return { ...l, key: `${n}:${l.text}` };
    });
  };
  return { ingredients: keyed(found.ingredients), steps: keyed(found.steps), has };
}
