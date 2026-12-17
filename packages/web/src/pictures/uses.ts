import { vocabulary, word, type BookKind, type PictureUse } from "@writer/core";
import { modulePictureFiles, moduleRecordTypes } from "../modules.tsx";

/*
 * A picture's uses (#372, #375) in the writer's words, and where each one is: what Delete from the
 * book lists and Go to where it's used opens.
 */

/** A use, said in a list: "the scene “The toll”", "Ben's portrait", "the board “Varn”". */
export function labelOfUse(kind: BookKind, use: PictureUse): string {
  const w = vocabulary(kind);
  switch (use.kind) {
    case "piece":
      return `the ${w.piece.one} “${use.title}”`;
    case "note":
      return `the note “${use.title}”`;
    case "entry":
      return use.portrait ? `${use.title}'s picture` : `the ${w.entity.one} “${use.title}”`;
    case "record": {
      const type = moduleRecordTypes(kind).find((t) => t.type === use.type);
      return `the ${type ? word(type.def.noun).one : "record"} “${use.title}”`;
    }
    case "file": {
      const type = modulePictureFiles(kind).find((t) => t.type === use.type);
      return `the ${type?.one ?? "file"} “${use.title}”`;
    }
    case "cover":
      return `the ${w.book.one}'s cover`;
  }
}

/** The page a use is on, under /novels/:id; none for the cover, which has no page of its own. */
export function pathOfUse(novelId: string, kind: BookKind, use: PictureUse): string | undefined {
  const base = `/novels/${novelId}`;
  switch (use.kind) {
    case "piece":
      return `${base}/scene/${use.id}`;
    case "note":
      return `${base}/note/${use.id}`;
    case "entry":
      return `${base}/bible/${use.id}`;
    case "record":
      return `${base}/${use.type}/${use.id}`;
    case "file": {
      const type = modulePictureFiles(kind).find((t) => t.type === use.type);
      return type && `${base}/${type.path(use.id)}`;
    }
    case "cover":
      return undefined;
  }
}
