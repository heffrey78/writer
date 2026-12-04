import { vocabulary, type Book, type Entity, type Task } from "@writer/core";
import { useId } from "react";
import { Link } from "react-router";
import { dayWords, taskTitle } from "./lists.ts";
import { tasksAbout } from "./passage.tsx";
import { useToday } from "./use-tasks.ts";

/** Open tasks first, then the rest; each by due day, those without one last. */
const order = (a: Task, b: Task) => Number(a.status !== "open") - Number(b.status !== "open") || (a.due ?? "~").localeCompare(b.due ?? "~");

function TaskLinks({ novelId, tasks }: { novelId: string; tasks: Task[] }) {
  const today = useToday();
  return (
    <ul className="grid gap-1 text-sm">
      {[...tasks].sort(order).map((t) => (
        <li key={t.id}>
          <Link to={`/novels/${novelId}/tasks/${t.id}`} className={t.status === "open" ? "underline-offset-2 hover:underline" : "text-muted line-through underline-offset-2 hover:underline"}>
            {taskTitle(t)}
          </Link>
          {t.due && t.status === "open" && <span className="text-muted"> · due {dayWords(t.due, today)}</span>}
        </li>
      ))}
    </ul>
  );
}

/** A piece's tasks, in its details (D26): those about it or a passage in it. */
export function PieceTasks({ novelId, novel, pieceId }: { novelId: string; novel: Book; pieceId: string }) {
  const w = vocabulary(novel.kind);
  const tasks = novel.tasks.filter((t) => t.piece === pieceId && t.status !== "dropped");
  return (
    <section aria-label={w.task.Many} className="grid gap-1.5 border-t border-rule pt-3">
      <h3 className="text-xs font-semibold tracking-wide text-muted uppercase">{w.task.Many}</h3>
      {tasks.length ? <TaskLinks novelId={novelId} tasks={tasks} /> : <p className="text-muted">None about this {w.piece.one}</p>}
    </section>
  );
}

/** An entry's tasks, on its profile (D26): those that name it or mention it. */
export function EntryTasks({ novelId, novel, entity }: { novelId: string; novel: Book; entity: Entity }) {
  const w = vocabulary(novel.kind);
  const headingId = useId();
  const tasks = tasksAbout(novel, entity.id).filter((t) => t.status !== "dropped");
  return (
    <section aria-labelledby={headingId} className="grid gap-2">
      <h2 id={headingId} className="font-semibold">
        {w.task.Many} <span className="text-sm font-normal text-muted">{tasks.filter((t) => t.status === "open").length}</span>
      </h2>
      {tasks.length ? <TaskLinks novelId={novelId} tasks={tasks} /> : <p className="text-sm text-muted">Nothing to do about {entity.name}.</p>}
    </section>
  );
}
