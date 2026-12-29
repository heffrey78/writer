import { resolve } from "node:path";
import { styleText } from "node:util";
import { boundName, spanAside, linksOf, validate, type Book, type Diagnostic } from "@writer/core";
import { nodeSource } from "@writer/core/node";

export interface ValidateOptions {
  json?: boolean;
  /** An entry's ID: print where it's linked from (each link, and the file it's written in), not the report. */
  links?: string;
}

/** Validate the novel in `dir`, print the report, and return the process exit code. */
export async function runValidate(dir: string, options: ValidateOptions = {}, out: (s: string) => void = console.log): Promise<number> {
  const root = resolve(dir);
  const result = await validate(nodeSource(root));
  if (options.links !== undefined) return linksReport(result.novel, options.links, out);

  if (options.json) {
    out(JSON.stringify({ root, errors: result.errors, warnings: result.warnings, diagnostics: result.diagnostics }, null, 2));
    return result.errors ? 1 : 0;
  }

  const byFile = new Map<string, Diagnostic[]>();
  for (const d of result.diagnostics) {
    const key = d.file ?? "(novel)";
    byFile.set(key, [...(byFile.get(key) ?? []), d]);
  }
  for (const [file, ds] of byFile) {
    out(styleText("underline", file));
    for (const d of ds) {
      const severity = d.severity === "error" ? styleText("red", "error  ") : styleText("yellow", "warning");
      const where = d.line !== undefined ? `line ${d.line}` : d.pointer ?? "";
      out(`  ${severity}  ${styleText("dim", d.code.padEnd(20))} ${where ? `${styleText("dim", where)}  ` : ""}${d.message}`);
    }
    out("");
  }

  const title = result.novel.config?.title ?? root;
  const summary = `${plural(result.errors, "error")}, ${plural(result.warnings, "warning")}`;
  out(result.errors ? styleText("red", `✖ ${title}: ${summary}`) : styleText("green", `✔ ${title}: ${summary}`));
  return result.errors ? 1 : 0;
}

function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? "" : "s"}`;
}

/**
 * Where an entry is linked from: each of its links, read from its end, with the file it's written in
 * (its own, the other entry's, or relationships.yaml in a book not yet moved) and when it holds.
 */
function linksReport(book: Book, id: string, out: (s: string) => void): number {
  const entry = book.entities.find((e) => e.id === id);
  if (!entry) {
    out(`There's no entry “${id}” in this book.`);
    return 1;
  }
  const name = (x: string) => book.entities.find((e) => e.id === x)?.name ?? x;
  const piece = (x: string) => {
    const name = boundName(book, x);
    return name === x ? x : `“${name}”`;
  };
  const mine = linksOf(book, id);
  out(`${entry.name} (${id}): ${plural(mine.length, "link")}`);
  for (const { link, other, label } of mine) {
    const file = link.relationship?.file ?? book.entities.find((e) => e.id === link.from)?.file ?? "";
    const span = [link.since ? `from ${piece(link.since)}` : "", link.until ? `until ${piece(link.until)}` : ""].filter(Boolean).join(" ");
    out(`  ${label} ${name(other)}${link.details}${span ? `, ${span}${spanAside(book, link)}` : ""}${link.note ? ` (${link.note})` : ""}  ${styleText("dim", file)}`);
  }
  return 0;
}
