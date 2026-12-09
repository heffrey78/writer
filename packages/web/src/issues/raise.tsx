import type { Book } from "@writer/core";
import { caretScene } from "@writer/editor";
import type { Editor } from "@tiptap/core";
import { create } from "zustand";

export interface Passage {
  /** The scene file, its ID and title. */
  path: string;
  scene: string;
  sceneTitle: string;
  quote: string;
  /** The entries mentioned in the passage. */
  mentions: string[];
}

/**
 * The selected passage: its words (mentions as written, paragraphs apart), within the scene where
 * the selection starts. Undefined with nothing selected.
 */
export function selectedPassage(editor: Editor, novel: Book): Passage | undefined {
  const { state } = editor;
  const { from, to, empty, $from } = state.selection;
  if (empty) return undefined;
  let end = to;
  let path: string | undefined;
  if (state.doc.type.name === "chapter") {
    const i = $from.index(0);
    let start = 0;
    for (let j = 0; j < i; j++) start += state.doc.child(j).nodeSize;
    const scene = state.doc.child(i);
    path = scene.attrs.id as string;
    end = Math.min(to, start + scene.nodeSize - 1);
  } else path = caretScene(editor);
  const quote = state.doc.textBetween(from, end, "\n\n", (leaf) => (leaf.type.name === "hardBreak" ? "\n" : String(leaf.attrs.label ?? ""))).trim();
  const scene = novel.allPieces.find((s) => s.file === path);
  if (!quote || !scene) return undefined;
  const mentions = new Set<string>();
  state.doc.nodesBetween(from, end, (node) => void (node.type.name === "mention" && node.attrs.id && mentions.add(String(node.attrs.id))));
  return { path: scene.file, scene: scene.id, sceneTitle: scene.title, quote, mentions: [...mentions] };
}

/** The passage a task is being added about, and the editor to go back to. */
export const useRaise = create<{ passage: Passage | undefined; editor: Editor | undefined; open: (passage: Passage, editor: Editor) => void; close: () => void }>((set, get) => ({
  passage: undefined,
  editor: undefined,
  open: (passage, editor) => set({ passage, editor }),
  close: () => {
    const editor = get().editor;
    set({ passage: undefined, editor: undefined });
    if (editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
  },
}));
