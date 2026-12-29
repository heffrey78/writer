import type { TaskFields } from "@writer/client";
import { formatRemind, formatRule, formatTime, parseRemind, parseRule, vocabulary, type Book, type Day, type Task } from "@writer/core";
import { SceneEditor, type SpellService } from "@writer/editor/react";
import type { Editor } from "@tiptap/core";
import { Command as Cmdk } from "cmdk";
import { ArrowLeft, Globe, Trash2, X } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link, useNavigate } from "react-router";
import { useQueryClient } from "@tanstack/react-query";
import { useStore } from "zustand";
import { api, keys } from "../api.ts";
import { mentionEntities } from "../bible/types.ts";
import { desktop } from "../desktop.ts";
import { DictateButton } from "../dictation/dictation-ui.tsx";
import { useNarrow } from "../narrow.ts";
import { useBookBar } from "../novel/bottom-bar.tsx";
import { FormattingBar } from "../novel/formatting-bar.tsx";
import { useNotice } from "../novel/notice.tsx";
import type { Workspace } from "../novel/workspace.ts";
import { onAndroid } from "../platform.ts";
import { rank } from "../palette.tsx";
import { useTextFocused, WritingBar } from "../novel/writing-bar.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Confirm } from "../ui/confirm.tsx";
import { Modal } from "../ui/dialog.tsx";
import { dayWords, placeOf, taskTitle, timeOf } from "./lists.ts";
import { PassageLine, taskPassage } from "./passage.tsx";
import { TickBox } from "./tick.tsx";
import { deviceZone, useTask, useTaskChanges, useToday } from "./use-tasks.ts";

/** The repeat rule's forms, to pick from or type over (D26). */
export const RULE_FORMS = ["daily", "every 2 days", "weekly", "on mon, wed, fri", "on sat, sun", "every 2 weeks", "every 2 weeks on fri", "monthly", "every 3 months", "every 12 months"];
/** The reminders' forms, to pick from or type over. */
export const REMIND_FORMS = ["at the time", "10 min before", "30 min before", "1 hour before", "on the day at 08:00", "the day before at 18:00", "3 days before at 09:00"];

const input = "h-9 w-full min-w-0 rounded-md border border-rule bg-raised px-2.5 text-sm text-ink placeholder:text-muted";

/**
 * A task's page (D26, #307, #477): its title, then when it's for in one short block (due day, time,
 * repeat, end, reminders), each saved as it's changed, then its details, saved as a note's prose is,
 * with mentions, dictation, and the formatting bar always in sight: many to-dos are checklists.
 */
export function TaskPage({ novelId, novel, workspace, id, spell }: { novelId: string; novel: Book; workspace: Workspace; id: string; spell?: { service: SpellService; onAddWord: (w: string) => void } | undefined }) {
  const today = useToday();
  const got = useTask(novelId, id, today);
  const w = vocabulary(novel.kind);
  if (got.isError) return <p className="px-6 py-6 text-muted">There's no such {w.task.one} in this {w.book.one}. <Link to={`/novels/${novelId}/tasks`} className="text-accent underline">All {w.task.many}</Link></p>;
  if (!got.data) return <p className="px-6 py-6 text-muted">Opening…</p>;
  return <TaskForm key={id} novelId={novelId} novel={novel} workspace={workspace} data={got.data} today={today} spell={spell} />;
}

type Got = NonNullable<ReturnType<typeof useTask>["data"]>;

function TaskForm({ novelId, novel, workspace, data, today, spell }: { novelId: string; novel: Book; workspace: Workspace; data: Got; today: Day; spell?: { service: SpellService; onAddWord: (w: string) => void } | undefined }) {
  const { task, standing } = data;
  const w = vocabulary(novel.kind);
  const navigate = useNavigate();
  const show = useNotice((n) => n.show);
  const queryClient = useQueryClient();
  const changes = useTaskChanges(novelId, w.task.one);
  // Where its file is: a new title moves it, and the prose goes on in the new one at once.
  const [moved, setMoved] = useState<string>();
  const file = moved && moved !== task.file ? moved : task.file;
  const open = useStore(workspace.store, (s) => s.files[file]);
  useEffect(() => void workspace.open([file]), [workspace, file]);
  const mentions = useMemo(() => mentionEntities(novel), [novel]);
  const ids = { kind: useId(), prose: useId(), rules: useId(), reminds: useId() };
  const [deleting, setDeleting] = useState(false);
  const [zoning, setZoning] = useState(false);
  const [editor, setEditor] = useState<Editor>();
  const narrow = useNarrow();
  const inText = useTextFocused();
  const bookBar = useBookBar();
  // Cancelled: kept in the book as `dropped` (D26), out of every list.
  const off = task.status === "dropped";
  const title = taskTitle(task);
  // Writer doesn't ask for a type (#476), but keeps one the file has. Once shown, its field stays while
  // the page is open, so clearing it neither loses the keyboard's place nor the way to put it back.
  const [typed, setTyped] = useState(!!task.kind);
  if (task.kind && !typed) setTyped(true);

  /**
   * Write a change: what's typed in the prose first, so the change starts from it. Changes go one at a
   * time, each worked out from the task as the one before left it (a time set just before a zone).
   */
  const chain = useRef(Promise.resolve(true));
  const fresh = () => queryClient.getQueryData<Got>([...keys.tasks(novelId), "task", task.id, today])?.task ?? task;
  const save = (fields: TaskFields | ((t: Task) => TaskFields)): Promise<boolean> =>
    (chain.current = chain.current.then(() => write(typeof fields === "function" ? fields(fresh()) : fields)));
  const write = async (fields: TaskFields): Promise<boolean> => {
    await workspace.flush();
    const done = await changes.update(task.id, fields, workspace.store.getState().files[file]?.hash ?? data.hash);
    if (!done) return false;
    if (done.file !== file) {
      await workspace.open([done.file]);
      setMoved(done.file);
    } else await workspace.fileChanged({ type: "change", path: done.file, hash: null });
    return true;
  };
  const cancel = async () => {
    const was = task.status;
    if (await save({ status: "dropped" })) show({ message: `Cancelled “${title}”.`, action: { label: "Undo", run: () => void save({ status: was }) } });
  };
  const remove = async () => {
    await workspace.flush();
    const done = await changes.remove(task.id, workspace.store.getState().files[file]?.hash ?? data.hash);
    if (!done) return;
    void navigate(`/novels/${novelId}/tasks`);
    show({
      message: `Deleted “${title}”.`,
      action: { label: "Undo", run: () => void api.writeFile(novelId, done.file, done.removed, null).then(() => queryClient.invalidateQueries({ queryKey: keys.tasks(novelId) })) },
    });
  };

  const time = task.due && task.at !== undefined ? timeOf(task, standing?.now ?? task.due, deviceZone()) : undefined;
  const reminders = (task.remind ?? []).map(formatRemind);
  const appRemind = desktop || onAndroid;
  return (
    <div className="mx-auto grid w-full max-w-[calc(var(--ghw-prose-measure)+3rem)] grid-cols-1 content-start gap-5 px-6 py-6">
      <div className="-my-1 flex items-center justify-between gap-2">
        <Link to={`/novels/${novelId}/tasks`} className="inline-flex items-center gap-1 text-sm text-accent underline decoration-accent/35 underline-offset-[3px]">
          <ArrowLeft className="size-4" aria-hidden /> {w.task.Many}
        </Link>
        <div className="flex items-center gap-1">
          <Button size="sm" variant="ghost" onClick={() => void (off ? save({ status: "open" }) : cancel())}>
            {off ? "Reopen" : `Cancel ${w.task.one}`}
          </Button>
          <Button size="sm" variant="ghost" onClick={() => setDeleting(true)}>
            <Trash2 className="size-4" aria-hidden /> Delete
          </Button>
        </div>
      </div>
      <h1 className="sr-only">{title}</h1>
      <div className="flex items-center gap-3">
        {!task.repeat && <TickBox novelId={novelId} task={task} day={task.due} ticked={task.status === "done"} today={today} noun={w.task.one} label={`Done: ${title}`} className="size-5" />}
        <TitleField title={task.title ?? ""} onSave={(t) => save({ title: t.trim() || null })} />
      </div>
      {off && <p className="text-sm text-muted">Cancelled: it isn't in the lists. Reopen puts it back.</p>}
      <PassageLine novelId={novelId} novel={novel} passage={taskPassage(task, novel, (f) => workspace.current(f))} />

      {task.repeat && task.due && standing && (
        <section aria-label="Where it stands" className="grid gap-1.5 rounded-lg border border-rule bg-panel p-3 text-sm">
          {standing.now !== undefined ? (
            <label className="flex items-center gap-2">
              <TickBox novelId={novelId} task={task} day={standing.now} ticked={false} today={today} noun={w.task.one} label={`Done for ${dayWords(standing.now, today)}`} />
              Due {dayWords(standing.now, today)}
              {standing.missed > 0 && <span className="text-warn">· {standing.missed} missed</span>}
            </label>
          ) : (
            <p>{data.ticks.some((t) => t.on === today) ? `Done for today.` : "Nothing due now."}</p>
          )}
          {standing.next !== undefined && <p className="text-muted">Next: {dayWords(standing.next, today)}</p>}
        </section>
      )}

      <section aria-label="When" className="grid grid-cols-2 items-start gap-x-3 gap-y-2.5 sm:grid-cols-3">
        <DateField label="Due" value={task.due} onSave={(v) => save({ due: v ?? null })} hint={task.repeat ? "The day its series starts." : undefined} />
        <TimeField
          value={task.at}
          disabled={!task.due}
          onSave={(v) => save((t) => ({ at: v === undefined ? null : t.zone ? `${formatTime(v)} ${t.zone}` : formatTime(v) }))}
          hint={!task.due ? "A time needs a due day." : time && task.zone ? `${time.label}.` : "On this device's clock, wherever it is."}
          after={
            task.at !== undefined &&
            !task.zone && (
              <Button variant="ghost" className="w-9 px-0" aria-label="Fix to a time zone…" title="Fix to a time zone…" onClick={() => setZoning(true)}>
                <Globe className="size-4" aria-hidden />
              </Button>
            )
          }
        />
        <div className={task.repeat ? undefined : "max-sm:col-span-2"}>
          <TextField
            label="Repeats"
            listId={ids.rules}
            value={task.repeat ? formatRule(task.repeat) : ""}
            placeholder="Doesn't repeat"
            hint={task.due ? "Pick one or type it: “every 2 weeks on fri”." : "Pick one or type it. It starts today unless it has a due day."}
            check={(v) => (!v || parseRule(v) ? undefined : `Writer can't read “${v}” as a repeat. Try “daily”, “on mon, thu” or “every 2 weeks on fri”.`)}
            onSave={(v) => save((t) => (v ? { repeat: v, ...(t.due ? {} : { due: today }) } : { repeat: null, until: null }))}
          />
          <datalist id={ids.rules}>
            {RULE_FORMS.map((f) => (
              <option key={f} value={f} />
            ))}
          </datalist>
        </div>
        {task.repeat && <DateField label="Until" value={task.until} onSave={(v) => save({ until: v ?? null })} hint="The last day it may fall on. Empty: it goes on." />}
        {task.at !== undefined && task.zone && (
          <p className="col-span-full flex flex-wrap items-center gap-x-2 text-sm">
            <Globe className="size-4 text-muted" aria-hidden /> Fixed to {placeOf(task.zone)} time{time && <span className="text-muted">{time.label}</span>}
            <Button size="sm" variant="ghost" onClick={() => void save((t) => (t.at === undefined ? {} : { at: formatTime(t.at) }))}>
              Remove the time zone
            </Button>
          </p>
        )}
        {task.due ? (
          <div role="group" aria-labelledby={ids.reminds} className="col-span-2 grid gap-1">
            <span id={ids.reminds} className="text-sm font-medium">
              Reminders
            </span>
            <RemindField
              reminders={reminders}
              onRemove={(r) =>
                save((t) => {
                  const left = (t.remind ?? []).map(formatRemind).filter((x) => x !== r);
                  return { remind: left.length ? left : null };
                })
              }
              hint={appRemind ? "Pick one or type it: “2 hours before”, “the day before at 18:00”." : "Reminders come in the desktop and phone apps. They're kept with it here."}
              hintShown={!appRemind}
              // Whether it needs a time of day is the engine's to say: a time just set may not be in this copy yet.
              check={(v) => (!parseRemind(v) ? `Writer can't read “${v}” as a reminder. Try “30 min before” or “on the day at 08:00”.` : undefined)}
              onAdd={(v) => save((t) => ({ remind: [...(t.remind ?? []).map(formatRemind), v] }))}
            />
          </div>
        ) : (
          <p className="col-span-2 text-xs text-muted sm:self-end sm:pb-2.5">With a due day, it can have a time and reminders.</p>
        )}
        {typed && (
          <div className="grid gap-1">
            <label htmlFor={ids.kind} className="text-sm font-medium">
              Type
            </label>
            <select id={ids.kind} value={task.kind ?? ""} onChange={(e) => void save({ kind: e.target.value || null })} className={input}>
              <option value="">None</option>
              {task.kind && !novel.kind.issueKinds.some((k) => k.key === task.kind) && <option value={task.kind}>{task.kind}</option>}
              {novel.kind.issueKinds.map((k) => (
                <option key={k.key} value={k.key}>
                  {k.label}
                </option>
              ))}
            </select>
          </div>
        )}
      </section>

      <section aria-labelledby={ids.prose} className="grid grid-cols-1 gap-1">
        <div className="flex items-center justify-between">
          <h2 id={ids.prose} className="text-sm font-medium">
            Details
          </h2>
          <div className="text-sm text-muted">
            <DictateButton editor={editor} bar={narrow} />
          </div>
        </div>
        <FormattingBar editor={editor} phone={narrow} always className="sticky top-0 z-10 -mx-1 w-auto border-y border-rule bg-paper px-1 py-1" />
        {open ? (
          <SceneEditor
            key={file}
            sceneId={file}
            label={`${w.task.One}: ${title}`}
            placeholder={`What it's about, in your words. @ mentions ${w.entity.a}.`}
            markdown={open.body}
            onChange={(md) => workspace.change(file, md)}
            entities={mentions}
            onReady={setEditor}
            className="ghw-notes ghw-note-page"
            {...(spell ? { spell } : {})}
          />
        ) : (
          <p className="text-sm text-muted">Opening…</p>
        )}
      </section>
      {narrow && inText && (
        <>
          {/* Room under the text for the bar, which is over the page's foot. */}
          <div aria-hidden className="h-14" />
          <div data-covers-text className={cn("fixed inset-x-0 z-10 border-t border-rule bg-paper px-1 py-1", bookBar ? "bottom-[4.75rem]" : "bottom-0")}>
            <WritingBar editor={editor} dictate={<DictateButton editor={editor} bar />} selection={[]} formatting={false} />
          </div>
        </>
      )}
      {zoning && task.at !== undefined && <ZonePicker onClose={() => setZoning(false)} onPick={(zone) => void save((t) => (t.at === undefined ? {} : { at: `${formatTime(t.at)} ${zone}` })).then(() => setZoning(false))} />}
      <Confirm open={deleting} onOpenChange={setDeleting} title={`Delete “${title}”?`} description={`The ${w.task.one} goes from the ${w.book.one}, and its ticks with it. It stays in the history.`} action="Delete" danger onConfirm={() => void remove()} />
    </div>
  );
}

/** Its title, typed in place: saved when the focus leaves it, or with Enter. Empty, its first words stand for it. */
function TitleField({ title, onSave }: { title: string; onSave: (title: string) => Promise<boolean> }) {
  const [value, setValue] = useState(title);
  const editing = useRef(false);
  useEffect(() => {
    if (!editing.current) setValue(title);
  }, [title]);
  const save = () => {
    if (value.trim() !== title.trim()) void onSave(value).then((ok) => ok || setValue(title));
  };
  return (
    <input
      aria-label="Title"
      placeholder="Title"
      value={value}
      onFocus={() => (editing.current = true)}
      onChange={(e) => setValue(e.target.value)}
      onBlur={() => {
        editing.current = false;
        save();
      }}
      onKeyDown={(e) => e.key === "Enter" && (e.preventDefault(), save())}
      className="w-full min-w-0 rounded-sm bg-transparent py-0.5 text-2xl font-semibold text-ink outline-none placeholder:font-normal placeholder:text-muted focus-visible:ring-2 focus-visible:ring-accent/40"
    />
  );
}

/** A labelled field, with what's wrong with what's in it; its hint is for screen readers, so the fields stay in short rows. */
function Labelled({ label, hint, error, children }: { label: string; hint?: string | undefined; error?: string | undefined; children: (props: { id: string; "aria-describedby": string | undefined; "aria-invalid": boolean | undefined }) => ReactNode }) {
  const id = useId();
  const said = error ?? hint;
  return (
    <div className="grid content-start gap-1">
      <label htmlFor={id} className="text-sm font-medium">
        {label}
      </label>
      {children({ id, "aria-describedby": said ? `${id}-hint` : undefined, "aria-invalid": error ? true : undefined })}
      {said && (
        <p id={`${id}-hint`} className={error ? "text-xs text-warn" : "sr-only"} role={error ? "alert" : undefined}>
          {said}
        </p>
      )}
    </div>
  );
}

/** A day, saved when one is chosen or it's emptied. */
function DateField({ label, value, onSave, hint }: { label: string; value: Day | undefined; onSave: (v: Day | undefined) => Promise<boolean>; hint?: string | undefined }) {
  return (
    <Labelled label={label} hint={hint}>
      {(props) => <input {...props} type="date" value={value ?? ""} onChange={(e) => (e.target.value === "" || /^\d{4}-\d{2}-\d{2}$/.test(e.target.value)) && void onSave(e.target.value || undefined)} className={input} />}
    </Labelled>
  );
}

/** Its time of day: a time field, saved when a whole time is in it or it's emptied. */
function TimeField({ value, disabled, onSave, hint, after }: { value: number | undefined; disabled: boolean; onSave: (v: number | undefined) => Promise<boolean>; hint: string; /** Beside it: its time zone. */ after?: ReactNode }) {
  return (
    <Labelled label="Time" hint={hint}>
      {(props) => (
        <div className="flex items-center gap-0.5">
          <input
            {...props}
            type="time"
            disabled={disabled}
            value={value === undefined ? "" : formatTime(value)}
            onChange={(e) => {
              const m = /^(\d{2}):(\d{2})/.exec(e.target.value);
              if (e.target.value === "") void onSave(undefined);
              else if (m) void onSave(Number(m[1]) * 60 + Number(m[2]));
            }}
            className={cn(input, "disabled:opacity-50")}
          />
          {after}
        </div>
      )}
    </Labelled>
  );
}

/** Words picked from a list or typed (a repeat rule): checked, then saved when the focus leaves or with Enter. */
function TextField({ label, listId, value, placeholder, hint, check, onSave }: { label: string; listId: string; value: string; placeholder: string; hint: string; check: (v: string) => string | undefined; onSave: (v: string) => Promise<boolean> }) {
  const [typed, setTyped] = useState(value);
  const [error, setError] = useState<string>();
  useEffect(() => setTyped(value), [value]);
  const save = () => {
    const v = typed.trim();
    if (v === value) return setError(undefined);
    const wrong = check(v);
    setError(wrong);
    if (!wrong) void onSave(v);
  };
  return (
    <Labelled label={label} hint={hint} error={error}>
      {(props) => (
        <input
          {...props}
          list={listId}
          value={typed}
          placeholder={placeholder}
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
          onBlur={save}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && (e.preventDefault(), save())}
          className={input}
        />
      )}
    </Labelled>
  );
}

/**
 * Its reminders, each with a button to take it off, and one to add on the same line: a combobox of
 * the forms that also takes typed words; Enter or Add adds it.
 */
function RemindField({ reminders, onRemove, hint, hintShown, check, onAdd }: { reminders: string[]; onRemove: (r: string) => Promise<boolean>; hint: string; hintShown: boolean; check: (v: string) => string | undefined; onAdd: (v: string) => Promise<boolean> }) {
  const ids = { list: useId(), hint: useId() };
  const [typed, setTyped] = useState("");
  const [error, setError] = useState<string>();
  const add = async () => {
    const v = typed.trim();
    if (!v) return;
    const wrong = check(v);
    setError(wrong);
    if (!wrong && (await onAdd(v))) setTyped("");
  };
  return (
    <div className="grid gap-1">
      <div className="flex flex-wrap items-center gap-1.5">
        {reminders.length > 0 && (
          <ul aria-label="Reminders" className="contents">
            {reminders.map((r) => (
              <li key={r} className="inline-flex h-9 items-center gap-1 rounded-md border border-rule bg-raised pr-1 pl-2.5 text-sm">
                {r}
                <button type="button" aria-label={`Remove the reminder “${r}”`} onClick={() => void onRemove(r)} className="grid size-7 place-items-center rounded text-muted hover:bg-paper hover:text-ink">
                  <X className="size-3.5" aria-hidden />
                </button>
              </li>
            ))}
          </ul>
        )}
        <input
          aria-label="Add a reminder"
          aria-describedby={ids.hint}
          aria-invalid={error ? true : undefined}
          list={ids.list}
          value={typed}
          placeholder={reminders.length ? "Add another" : "Add a reminder"}
          autoComplete="off"
          onChange={(e) => setTyped(e.target.value)}
          onKeyDown={(e: KeyboardEvent<HTMLInputElement>) => e.key === "Enter" && (e.preventDefault(), void add())}
          className={cn(input, "w-auto min-w-36 flex-1")}
        />
        <datalist id={ids.list}>
          {REMIND_FORMS.map((f) => (
            <option key={f} value={f} />
          ))}
        </datalist>
        {typed.trim() && <Button onClick={() => void add()}>Add</Button>}
      </div>
      <p id={ids.hint} className={error ? "text-xs text-warn" : hintShown ? "text-xs text-muted" : "sr-only"} role={error ? "alert" : undefined}>
        {error ?? hint}
      </p>
    </div>
  );
}

/** Every IANA zone this device knows, as places: "New York", under "America". */
function zones(): { zone: string; place: string; region: string }[] {
  const known = (Intl as { supportedValuesOf?: (key: string) => string[] }).supportedValuesOf?.("timeZone") ?? [];
  return [...new Set([...known, "UTC"])].map((zone) => ({ zone, place: zone.split("/").slice(1).join(" · ").replace(/_/g, " ") || zone, region: zone.includes("/") ? zone.split("/")[0]! : "Other" }));
}

/**
 * Fix a task's time to a zone (D26), for something fixed to another place: a searchable list of the
 * zones by city, by keyboard. The zone is written after the time in `at`.
 */
function ZonePicker({ onClose, onPick }: { onClose: () => void; onPick: (zone: string) => void }) {
  const all = useMemo(zones, []);
  const regions = [...new Set(all.map((z) => z.region))];
  const [search, setSearch] = useState("");
  return (
    <Modal title="Fix to a time zone" onClose={onClose} className="w-[min(32rem,calc(100vw-2rem))]">
      <p className="text-sm text-muted">Its time is then that place's, and every device shows it in its own time too. A call, or a session with players far away.</p>
      <Cmdk label="Search time zones" filter={rank} loop className="rounded-md border border-rule">
        <Cmdk.Input value={search} onValueChange={setSearch} data-autofocus placeholder="Type a city: New York, Tokyo…" className="ghw-dialog-line h-9 w-full border-b border-rule bg-transparent px-3 text-sm outline-none" />
        <Cmdk.List className="max-h-72 overflow-y-auto p-1">
          <Cmdk.Empty className="px-3 py-4 text-center text-sm text-muted">No zone matches</Cmdk.Empty>
          {regions.map((region) => (
            <Cmdk.Group key={region} heading={region} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:py-1 [&_[cmdk-group-heading]]:text-xs [&_[cmdk-group-heading]]:font-semibold [&_[cmdk-group-heading]]:text-muted">
              {all
                .filter((z) => z.region === region)
                .map((z) => (
                  <Cmdk.Item key={z.zone} value={z.zone} keywords={[z.place, z.zone]} onSelect={() => onPick(z.zone)} className="flex cursor-pointer items-center justify-between gap-2 rounded px-2 py-1.5 text-sm data-[selected=true]:bg-accent-soft">
                    {z.place}
                    <span className="text-xs">{z.zone}</span>
                  </Cmdk.Item>
                ))}
            </Cmdk.Group>
          ))}
        </Cmdk.List>
      </Cmdk>
      <div className="flex justify-end">
        <Button onClick={onClose}>Cancel</Button>
      </div>
    </Modal>
  );
}
