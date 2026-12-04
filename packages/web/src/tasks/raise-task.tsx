import { vocabulary, type Book } from "@writer/core";
import { X } from "lucide-react";
import { useEffect, useId, useRef, useState } from "react";
import { useNavigate } from "react-router";
import { useRaise, type Passage } from "../issues/raise.tsx";
import { useNotice } from "../novel/notice.tsx";
import { Button } from "../ui/button.tsx";
import { Field } from "../ui/field.tsx";
import { useTaskChanges } from "./use-tasks.ts";

/**
 * Add a task about the selected passage (D26), beside the text, as an issue is raised in a gh-writer
 * novel: its kind, a title, a due day and a note. The task keeps the passage as `piece` and `quote`,
 * and a marker shows it in the margin.
 */
export function RaiseTaskPanel({ novelId, novel }: { novelId: string; novel: Book }) {
  const { passage, close } = useRaise();
  if (!passage) return null;
  return <RaiseTask key={`${passage.scene}:${passage.quote}`} novelId={novelId} novel={novel} passage={passage} close={close} />;
}

function RaiseTask({ novelId, novel, passage, close }: { novelId: string; novel: Book; passage: Passage; close: () => void }) {
  const navigate = useNavigate();
  const show = useNotice((n) => n.show);
  const w = vocabulary(novel.kind);
  const changes = useTaskChanges(novelId, w.task.one);
  const [kind, setKind] = useState("");
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const ids = { heading: useId(), note: useId() };
  const panel = useRef<HTMLElement>(null);
  useEffect(() => panel.current?.querySelector<HTMLInputElement>("input[type=text], input:not([type])")?.focus(), []);

  const add = async () => {
    if (!title.trim() || busy) return;
    setBusy(true);
    const made = await changes.create({ title: title.trim(), piece: passage.scene, quote: passage.quote, ...(due ? { due } : {}), ...(kind ? { kind } : {}), ...(note.trim() ? { body: `${note.trim()}\n` } : {}) });
    setBusy(false);
    if (!made) return;
    close();
    show({ message: `Added “${title.trim()}” about the passage.`, action: { label: "Open it", run: () => void navigate(`/novels/${novelId}/tasks/${made.id}`) } });
  };

  return (
    <aside
      ref={panel}
      aria-labelledby={ids.heading}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          close();
        }
      }}
      className="grid content-start gap-3 border-rule bg-panel p-4 text-sm lg:overflow-y-auto lg:border-l"
    >
      <div className="flex items-start justify-between gap-2">
        <h2 id={ids.heading} className="font-semibold">
          Add {w.task.a} about this
        </h2>
        <button type="button" onClick={close} aria-label="Back to the text" className="rounded p-1 text-muted hover:bg-paper">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      <blockquote className="border-l-2 border-rule pl-3 text-muted italic">
        <span className="line-clamp-4 whitespace-pre-line">{passage.quote}</span>
        <span className="mt-1 block text-xs not-italic">in “{passage.sceneTitle}”</span>
      </blockquote>
      <form
        className="grid gap-3"
        onSubmit={(e) => {
          e.preventDefault();
          void add();
        }}
      >
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required />
        <fieldset className="grid gap-1.5">
          <legend className="mb-1.5 font-medium">Kind</legend>
          <div className="flex flex-wrap gap-1.5">
            {[{ key: "", label: "None", color: undefined as string | undefined }, ...novel.kind.issueKinds].map((k) => (
              <label key={k.key} className="inline-flex cursor-pointer items-center gap-1.5 rounded-full border border-rule bg-raised px-2.5 py-1 has-[:checked]:border-accent has-[:checked]:bg-accent-soft has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent/40">
                <input type="radio" name="task-kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="sr-only" />
                {k.color && <span className="inline-block size-2 rounded-full" style={{ background: `#${k.color}` }} aria-hidden />}
                {k.label}
              </label>
            ))}
          </div>
        </fieldset>
        <Field label="Due" type="date" value={due} onChange={(e) => setDue(e.target.value)} hint="Optional." />
        <div className="grid gap-1.5">
          <label htmlFor={ids.note} className="font-medium">
            Note
          </label>
          <textarea id={ids.note} value={note} onChange={(e) => setNote(e.target.value)} rows={4} className="rounded-md border border-rule bg-raised px-3 py-2" placeholder="Optional" />
        </div>
        <div className="flex justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!title.trim() || busy}>
            Add {w.task.one}
          </Button>
        </div>
      </form>
    </aside>
  );
}
