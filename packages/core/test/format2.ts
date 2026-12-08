/**
 * A format 3 novel's files as format 2 kept them: its settings in novel.yaml, with no kind. For the
 * tests of what's left of format 2 (D27 removes it); the sample novel itself is format 3.
 */
export function asFormat2(files: Record<string, string>): Record<string, string> {
  const { "book.yaml": manifest, ...rest } = files;
  if (manifest === undefined) throw new Error("No book.yaml to move back to novel.yaml");
  return { ...rest, "novel.yaml": manifest.replace(/^schema_version: 3\nkind: novel\n/, "schema_version: 2\n") };
}
