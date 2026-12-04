import { vocabulary, type Book, type Task } from "@writer/core";
import type { Editor } from "@tiptap/core";
import { X } from "lucide-react";
import { useEffect, useId, useRef } from "react";
import { Link } from "react-router";
import { create } from "zustand";
import { Button } from "../ui/button.tsx";
import { dayWords, taskTitle } from "./lists.ts";
import { TickBox } from "./tick.tsx";
import { useToday } from "./use-tasks.ts";

/** The tasks opened from a marker beside the text (D26), and the editor to go back to. */
export const useTaskPanel = create<{ ids: string[]; editor: Editor | undefined; open: (ids: string[], editor: Editor) => void; close: () => void }>((set, get) => ({
  ids: [],
  editor: undefined,
  open: (ids, editor) => set({ ids, editor }),
  close: () => {
    const editor = get().editor;
    set({ ids: [], editor: undefined });
    if (editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
  },
}));

/** Tasks about a passage, beside the text: ticked there, or opened on their page; closing returns to the text. */
export function TaskPanel({ novelId, novel }: { novelId: string; novel: Book }) {
  const { ids, close } = useTaskPanel();
  const ref = useRef<HTMLElement>(null);
  const headingId = useId();
  const today = useToday();
  const w = vocabulary(novel.kind);
  useEffect(() => {
    if (ids.length) ref.current?.focus();
  }, [ids]);
  if (!ids.length) return null;
  const tasks = ids.flatMap((id) => novel.tasks.find((t) => t.id === id) ?? []);
  return (
    <aside
      ref={ref}
      tabIndex={-1}
      aria-labelledby={headingId}
      onKeyDown={(e) => {
        if (e.key === "Escape" && !e.defaultPrevented) {
          e.preventDefault();
          close();
        }
      }}
      className="grid content-start gap-3 border-rule bg-panel p-4 text-sm outline-none lg:overflow-y-auto lg:border-l"
    >
      <Button size="sm" variant="ghost" onClick={close} className="justify-self-end">
        <X className="size-4" aria-hidden /> Back to the text
      </Button>
      <h2 id={headingId} className="font-semibold">
        {w.task.Many} about this passage
      </h2>
      <ul className="grid gap-3">
        {tasks.map((t) => (
          <PanelTask key={t.id} novelId={novelId} task={t} today={today} noun={w.task.one} />
        ))}
      </ul>
    </aside>
  );
}

function PanelTask({ novelId, task, today, noun }: { novelId: string; task: Task; today: string; noun: string }) {
  return (
    <li className="flex items-start gap-2">
      {!task.repeat && <TickBox novelId={novelId} task={task} day={task.due} ticked={task.status === "done"} today={today} noun={noun} className="mt-0.5" />}
      <div className="grid gap-0.5">
        <Link to={`/novels/${novelId}/tasks/${task.id}`} className="font-medium underline-offset-2 hover:underline">
          {taskTitle(task)}
        </Link>
        {task.due && <span className="text-xs text-muted">Due {dayWords(task.due, today)}</span>}
        {task.quote && <blockquote className="line-clamp-3 border-l-2 border-rule pl-2 text-xs text-muted italic">{task.quote}</blockquote>}
      </div>
    </li>
  );
}
