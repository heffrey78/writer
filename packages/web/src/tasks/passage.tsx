import { mentions, resolveAnchor, vocabulary, type Book, type Piece, type Task } from "@writer/core";
import { Link } from "react-router";
import { textOf } from "../issues/anchors.ts";

/** Where a task about a passage stands: its piece (wherever it moved), and whether the passage is still there. */
export interface TaskPassage {
  quote: string;
  piece: Piece | undefined;
  /** False: the passage was rewritten or deleted, or its piece is gone. */
  found: boolean;
}

/**
 * The passage a task is about (`piece` and `quote`), as the book stands: `bodyOf` gives a piece's text
 * as it is now when it's open. A task about a whole piece, with no quote, is found while the piece is.
 */
export function taskPassage(task: Pick<Task, "piece" | "quote">, novel: Book, bodyOf: (file: string) => string | undefined = () => undefined): TaskPassage | undefined {
  if (!task.piece) return undefined;
  // About what's a section now (a session moved to scenes, D23): its first piece, where its words went.
  const section = novel.allSections.find((s) => s.id === task.piece);
  const id = section ? (novel.allPieces.find((p) => p.id === section.childIds[0]) ?? novel.allPieces.find((p) => p.sectionId === section.id))?.id : task.piece;
  const piece = novel.allPieces.find((p) => p.id === id);
  const quote = task.quote ?? "";
  return { quote, piece, found: !!piece && (!quote || !!resolveAnchor(textOf(bodyOf(piece.file) ?? piece.body), quote)) };
}

/** The tasks that name an entry (`entries`) or mention it in their prose (D20: what's said about an entry is where it's mentioned). */
export const tasksAbout = (novel: Book, id: string): Task[] => novel.tasks.filter((t) => t.entries.includes(id) || mentions(t.body).some((m) => m.id === id));

/** A task's passage under its title: where it is, or that it's gone, with what it read. */
export function PassageLine({ novelId, novel, passage }: { novelId: string; novel: Book; passage: TaskPassage | undefined }) {
  if (!passage) return null;
  const w = vocabulary(novel.kind);
  const quote = passage.quote.length > 120 ? `${passage.quote.slice(0, 117)}…` : passage.quote;
  if (!passage.found) {
    return (
      <p className="text-xs text-warn">
        The passage it's about is gone{passage.piece ? ` from “${passage.piece.title}”` : ""}.{quote && ` It read: “${quote}”`}
      </p>
    );
  }
  return (
    <p className="text-xs text-muted">
      {quote ? `About “${quote}” in ` : `About the ${w.piece.one} `}
      <Link to={`/novels/${novelId}/scene/${passage.piece!.id}`} className="underline">
        {passage.piece!.title}
      </Link>
    </p>
  );
}
