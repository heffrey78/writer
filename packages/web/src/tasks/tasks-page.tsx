import { vocabulary, type Book, type Day } from "@writer/core";
import { Plus } from "lucide-react";
import { useId, useState, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { create } from "zustand";
import { useCommands } from "../commands.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Modal } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";
import { markFocus, type FocusMark } from "../ui/focus.ts";
import { PAGE } from "../ui/page.ts";
import type { Workspace } from "../novel/workspace.ts";
import { BringIssuesIn, BringIssuesInCommand } from "./bring-in.tsx";
import { dayHeading, listsOf, rowDetails, taskTitle, type Row } from "./lists.ts";
import { PassageLine, taskPassage } from "./passage.tsx";
import { QuickAdd } from "./quick-add.tsx";
import { TickBox } from "./tick.tsx";
import { deviceZone, useTaskChanges, useTaskList, useToday } from "./use-tasks.ts";

/**
 * The Tasks page (D26, #307), in the kind's words ("To do" in a journal): first the add line (#367),
 * then what's due now, with what's overdue marked, the occurrences missed counted and what was ticked
 * today struck through; the next seven days, by day; and what has no due day. Each ticks with Space.
 */
export function TasksPage({ novelId, novel, workspace }: { novelId: string; novel: Book; workspace: Workspace }) {
  const today = useToday();
  const list = useTaskList(novelId, today);
  const w = vocabulary(novel.kind);
  const ids = { now: useId(), next: useId(), anyTime: useId() };
  const lists = list.data && listsOf(list.data, deviceZone());
  const changes = useTaskChanges(novelId, w.task.one);
  const row = (r: Row) => <TaskRow key={r.key} novelId={novelId} novel={novel} workspace={workspace} row={r} today={today} />;
  return (
    <div className={cn(PAGE, "grid max-w-3xl content-start gap-6")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">{w.task.Many}</h1>
        <Button variant="primary" onClick={() => useNewTask.getState().open()}>
          <Plus className="size-4" aria-hidden /> New {w.task.one}
        </Button>
      </div>
      <BringIssuesIn novelId={novelId} novel={novel} />
      <QuickAdd noun={w.task} today={today} add={async (fields) => !!(await changes.create(fields))} onEscape={() => document.getElementById("main")?.focus()} />
      {list.isError ? (
        <p role="alert" className="text-warn">
          Couldn't read the {w.task.many}: {list.error.message}
        </p>
      ) : !lists ? (
        <p className="text-muted">Opening…</p>
      ) : (
        <>
          <Section id={ids.now} heading={w.now} empty={`Nothing due ${w.now === "Now" ? "now" : w.now.toLowerCase()}.`}>
            {lists.now.length > 0 && <ul aria-labelledby={ids.now} className="grid divide-y divide-rule rounded-lg border border-rule bg-raised">{lists.now.map(row)}</ul>}
          </Section>
          <Section id={ids.next} heading={w.next} empty="Nothing in the next seven days.">
            {lists.next.map((g) => (
              <DayGroup key={g.day} day={g.day} today={today}>
                {g.rows.map(row)}
              </DayGroup>
            ))}
          </Section>
          <Section id={ids.anyTime} heading="Any time" empty={`Every ${w.task.one} has a day.`}>
            {lists.anyTime.length > 0 && <ul aria-labelledby={ids.anyTime} className="grid divide-y divide-rule rounded-lg border border-rule bg-raised">{lists.anyTime.map(row)}</ul>}
          </Section>
        </>
      )}
    </div>
  );
}

function Section({ id, heading, empty, children }: { id: string; heading: string; empty: string; children: ReactNode }) {
  const shown = Array.isArray(children) ? children.length > 0 : !!children;
  return (
    <section aria-labelledby={id} className="grid gap-2">
      <h2 id={id} className="text-lg font-semibold">
        {heading}
      </h2>
      {shown ? children : <p className="text-sm text-muted">{empty}</p>}
    </section>
  );
}

function DayGroup({ day, today, children }: { day: Day; today: Day; children: ReactNode }) {
  const id = useId();
  return (
    <div className="grid gap-1.5">
      <h3 id={id} className="text-sm font-medium text-muted">
        {dayHeading(day, today)}
      </h3>
      <ul aria-labelledby={id} className="grid divide-y divide-rule rounded-lg border border-rule bg-raised">
        {children}
      </ul>
    </div>
  );
}

/** A task in a list: its box, its title (to its page), its time, and what's to know about it. */
function TaskRow({ novelId, novel, workspace, row, today }: { novelId: string; novel: Book; workspace: Workspace; row: Row; today: Day }) {
  const { task, item, time } = row;
  const w = vocabulary(novel.kind);
  const ticked = item ? !!item.ticked : task.status === "done";
  const kind = task.kind ? novel.kind.issueKinds.find((k) => k.key === task.kind) : undefined;
  const details = rowDetails(row, today);
  return (
    <li className="flex items-start gap-3 px-4 py-2.5">
      <TickBox novelId={novelId} task={task} day={item?.day} ticked={ticked} today={today} noun={w.task.one} className="mt-1" />
      <div className="grid min-w-0 flex-1 gap-0.5">
        <div className="flex flex-wrap items-baseline gap-x-2">
          {time && <span className="text-sm text-muted tabular-nums">{time}</span>}
          <Link to={`/novels/${novelId}/tasks/${task.id}`} className={cn("font-medium hover:underline", ticked && "text-muted line-through")}>
            {taskTitle(task)}
          </Link>
          {kind && (
            <span className="inline-flex items-center gap-1 text-xs text-muted">
              <span className="inline-block size-2 rounded-full" style={{ background: `#${kind.color}` }} aria-hidden />
              {kind.label}
            </span>
          )}
        </div>
        {details.length > 0 && <p className={cn("text-xs", item?.overdue ? "text-warn" : "text-muted")}>{details.join(" · ")}</p>}
        <PassageLine novelId={novelId} novel={novel} passage={taskPassage(task, novel, (f) => workspace.current(f))} />
      </div>
    </li>
  );
}

/** A new task being named, from the page's button or the palette. */
export const useNewTask = create<{ opened: boolean; open: () => void; close: () => void }>((set) => ({ opened: false, open: () => set({ opened: true }), close: () => set({ opened: false }) }));

/** A new task: its title, and a due day if it has one; the rest on its page, which it opens. */
function NewTask({ novelId, novel }: { novelId: string; novel: Book }) {
  const close = useNewTask((s) => s.close);
  const navigate = useNavigate();
  const w = vocabulary(novel.kind);
  const changes = useTaskChanges(novelId, w.task.one);
  const [title, setTitle] = useState("");
  const [due, setDue] = useState("");
  const [busy, setBusy] = useState(false);
  return (
    <Modal title={`New ${w.task.one}`} onClose={close}>
      <form
        className="grid gap-3"
        onSubmit={async (e) => {
          e.preventDefault();
          if (!title.trim() || busy) return;
          setBusy(true);
          const made = await changes.create({ title: title.trim(), ...(due ? { due } : {}) });
          setBusy(false);
          if (!made) return;
          close();
          void navigate(`/novels/${novelId}/tasks/${made.id}`);
        }}
      >
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required data-autofocus />
        <Field label="Due" type="date" value={due} onChange={(e) => setDue(e.target.value)} hint="Optional. Repeats, a time and reminders are on its page." />
        <div className="flex justify-end gap-2">
          <Button onClick={close}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!title.trim() || busy}>
            Add {w.task.one}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Quick add from the palette (#368), with where the focus and the caret were when it opened. */
export const useQuickAdd = create<{ returnTo: FocusMark | undefined; open: () => void; close: () => void }>((set) => ({ returnTo: undefined, open: () => set({ returnTo: markFocus() }), close: () => set({ returnTo: undefined }) }));

/** A small field over the page: Enter adds, closes, and puts the focus back where it was, the caret in the text. */
function QuickAddDialog({ novelId, novel, returnTo }: { novelId: string; novel: Book; returnTo: FocusMark }) {
  const close = useQuickAdd((s) => s.close);
  const today = useToday();
  const w = vocabulary(novel.kind);
  const changes = useTaskChanges(novelId, w.task.one);
  return (
    <Modal title={`Quick add ${w.task.a}`} onClose={close} returnTo={returnTo}>
      <QuickAdd noun={w.task} today={today} add={async (fields) => !!(await changes.create(fields))} onAdded={close} autoFocus />
    </Modal>
  );
}

/** The book's task commands, the new task dialog and quick add's, while a book is open. */
export function TaskCommands({ novelId, novel }: { novelId: string; novel: Book }) {
  const navigate = useNavigate();
  const opened = useNewTask((s) => s.opened);
  const quick = useQuickAdd((s) => s.returnTo);
  const w = vocabulary(novel.kind);
  useCommands(
    () => [
      { id: "tasks.go", title: w.task.Many, group: "Go to", keywords: ["tasks", "to do", "due", "today", "habits"], run: () => void navigate(`/novels/${novelId}/tasks`) },
      { id: "tasks.quick", title: `Quick add ${w.task.a}…`, group: w.task.Many, keywords: ["new", "task", "to do", "capture"], run: () => useQuickAdd.getState().open() },
      { id: "tasks.new", title: `Add ${w.task.a}…`, group: w.task.Many, keywords: ["new", "task", "to do", "due", "remind"], run: () => useNewTask.getState().open() },
      ...novel.tasks
        .filter((t) => t.status === "open")
        .map((t) => ({ id: `tasks.open.${t.id}`, title: `${w.task.One}: ${taskTitle(t)}`, group: "Go to", run: () => void navigate(`/novels/${novelId}/tasks/${t.id}`) })),
    ],
    [novelId, novel.tasks, w],
  );
  return (
    <>
      <BringIssuesInCommand novelId={novelId} novel={novel} />
      {opened && <NewTask novelId={novelId} novel={novel} />}
      {quick && <QuickAddDialog novelId={novelId} novel={novel} returnTo={quick} />}
    </>
  );
}
