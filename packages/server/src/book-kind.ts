import { kindByKey, knownKind, MANIFEST, NOVEL_KIND, parseYaml, type BookKind } from "@writer/core";
import { filesPort } from "./ports.ts";

const decoder = new TextDecoder();

/**
 * A book's kind, from its manifest alone, without reading the rest: book.yaml's `kind`. A kind this
 * build doesn't ship, or none, reads as a novel here; nothing is written to such a book (tooNew).
 */
export async function readKind(root: string): Promise<BookKind> {
  const bytes = await filesPort().read(filesPort().join(root, MANIFEST));
  const key = bytes === undefined ? undefined : (parseYaml(decoder.decode(bytes), MANIFEST).data as { kind?: unknown } | undefined)?.kind;
  return (typeof key === "string" ? knownKind(key) : undefined) ?? kindByKey(NOVEL_KIND);
}
