import { nextParagraphBreak, placeWords, showPlaceMarker } from "@writer/editor";
import { proseText, type Book } from "@writer/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { useLocation, useNavigate } from "react-router";
import { api, keys } from "../api.ts";
import { useCommands } from "../commands.ts";
import { useNotice } from "../novel/notice.tsx";
import { useWritingEditor } from "../novel/writing-view.tsx";
import type { Workspace } from "../novel/workspace.ts";
import { Button } from "../ui/button.tsx";
import { dictationKeys } from "./dictations.ts";

/** How long Place here waits for the piece's file to have the words before keeping the dictation. */
const SAVE_MS = 10_000;

/**
 * A dictation placed where the writer chooses (#254, #260): the piece opens with ?placing=<id>, and
 * this bar holds the words until the writer has put the caret where they go and pressed Place here.
 * They go in through the editor's own change path, saved and undone as typing is; the dictation is
 * let go only once the piece's file has them (D25).
 */
export function PlacingBar({ novelId, novel, workspace }: { novelId: string; novel: Book; workspace: Workspace }) {
  const location = useLocation();
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const id = new URLSearchParams(location.search).get("placing");
  const pieceId = /\/scene\/([^/?]+)/.exec(location.pathname)?.[1];
  const piece = novel.pieces.find((p) => p.id === pieceId);
  const editor = useWritingEditor((s) => s.editor);
  const dictation = useQuery({ queryKey: dictationKeys.one(id ?? ""), enabled: !!id, queryFn: () => api.dictations.read(id!), staleTime: Infinity, gcTime: 0 });
  const [placing, setPlacing] = useState(false);
  const words = dictation.data ? dictation.data.text.split(/\s+/).filter(Boolean).length : 0;
  const open = !!id && !!piece && !!dictation.data;

  // The marker at the caret while the writer chooses.
  useEffect(() => {
    if (!open || !editor || editor.isDestroyed) return;
    editor.commands.focus(null, { scrollIntoView: true });
    return showPlaceMarker(editor, "The words go here");
  }, [open, editor]);

  const done = () => void navigate({ pathname: location.pathname }, { replace: true });

  const place = async () => {
    if (!open || !editor || editor.isDestroyed || placing) return;
    const text = dictation.data!.text;
    if (!placeWords(editor, text)) return;
    setPlacing(true);
    const show = useNotice.getState().show;
    // The piece's file has the words: their first, as a reader sees them, in it.
    const first = proseText(text).split(/\s+/).filter(Boolean).slice(0, 6).join(" ");
    const saved = async () => {
      const until = Date.now() + SAVE_MS;
      while (Date.now() < until) {
        await workspace.autosave.flush();
        const file = await api.readFile(novelId, piece!.file).catch(() => undefined);
        if (file && proseText(file.content).replace(/\s+/g, " ").includes(first)) return true;
        await new Promise((r) => setTimeout(r, 200));
      }
      return false;
    };
    // The editor's own pause first: its change reaches the workspace a moment after it's made.
    editor.commands.blur();
    editor.commands.focus(null, { scrollIntoView: false });
    if (!(await saved())) {
      setPlacing(false);
      return show({ message: "The words are in the text, but not saved yet. The dictation is kept on this device until they are." });
    }
    await api.dictations.remove(id!).catch(() => {});
    await queryClient.invalidateQueries({ queryKey: dictationKeys.all });
    setPlacing(false);
    done();
    show({
      message: `Placed in ‘${piece!.title}’. The dictation is let go.`,
      action: {
        label: "Undo",
        run: () => {
          if (editor.isDestroyed) return;
          editor.commands.undo();
          // Kept again on the device, as it was, waiting to be placed.
          void api.dictations.write(id!, text, null).then(() => queryClient.invalidateQueries({ queryKey: dictationKeys.all }));
        },
      },
    });
    void queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
  };

  useCommands(() => (open ? [{ id: "dictation.placeHere", title: "Place the dictation here", group: "Writing", keys: "Mod-Enter", run: () => void place() }] : []), [open, editor, placing]);
  // Ctrl+Enter from the text, where the caret is.
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Enter" || !(e.ctrlKey || e.metaKey)) return;
      e.preventDefault();
      e.stopPropagation();
      void place();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!open) return null;
  return (
    <section aria-label="Placing the dictation" className="fixed inset-x-0 bottom-0 z-[60] flex flex-wrap items-center gap-2 border-t border-rule bg-raised px-4 py-2.5 pb-[max(0.625rem,env(safe-area-inset-bottom))] shadow-lg">
      <p role="status" className="min-w-0 flex-1 basis-60 text-sm text-muted">
        Put the caret where the {words} dictated {words === 1 ? "word goes" : "words go"}, then Place here. Inside a paragraph, it's split there.
      </p>
      <Button onMouseDown={keep} onClick={() => editor && nextParagraphBreak(editor)}>
        Between paragraphs ↓
      </Button>
      <Button variant="ghost" onClick={() => void navigate(`/dictate/${id}/place`)}>
        Back to the picker
      </Button>
      <Button variant="primary" onMouseDown={keep} onClick={() => void place()} disabled={placing}>
        {placing ? "Placing…" : "Place here"}
      </Button>
    </section>
  );
}

const keep = (e: { preventDefault(): void }) => e.preventDefault();
