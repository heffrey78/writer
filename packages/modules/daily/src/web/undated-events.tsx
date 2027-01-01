import { useQueryClient } from "@tanstack/react-query";
import { type Book, type Word } from "@writer/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useId, useMemo, useRef, useState, type FormEvent } from "react";
import { Link } from "react-router";
import { api, keys } from "@writer/web/api.ts";
import { ErrorAlert } from "@writer/web/ui/alert.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { isDay, type Day } from "../core/index.ts";
import { undatedEvents, type UndatedEvent } from "./events.ts";

const inFull = (day: Day) => new Date(`${day}T00:00:00Z`).toLocaleDateString("en-GB", { weekday: "long", day: "numeric", month: "long", year: "numeric", timeZone: "UTC" });

/**
 * The events that aren't on the calendar because nothing says when they happened (#551): how many, and
 * pressed, each with the day it may have been. None is put on a day until the writer says so, as the
 * first entry to name an event may have been written long after it. With none, there's nothing here.
 */
export function UndatedEvents({ novelId, novel, event, onDated, onLast }: { novelId: string; novel: Book; event: Word; onDated: (event: { id: string; name: string; day: Day }) => void; /** The last one has a day, and this is gone. */ onLast: () => void }) {
  const undated = useMemo(() => undatedEvents(novel), [novel]);
  const [open, setOpen] = useState(false);
  const id = useId();
  const list = useRef<HTMLUListElement>(null);
  if (!undated.length) return null;
  const Chevron = open ? ChevronDown : ChevronRight;
  /** To the next one's button, or the one before's, once this one's row has gone. */
  const dated = (i: number, at: { id: string; name: string; day: Day }) => {
    const next = undated[i + 1] ?? undated[i - 1];
    onDated(at);
    if (!next) onLast();
    else requestAnimationFrame(() => list.current?.querySelector<HTMLElement>(`[data-event="${next.entry.id}"] input`)?.focus());
  };
  return (
    <section aria-labelledby={`${id}-heading`} className="grid gap-2 text-sm">
      <h2 id={`${id}-heading`}>
        <button type="button" aria-expanded={open} aria-controls={open ? id : undefined} onClick={() => setOpen(!open)} className="inline-flex cursor-pointer items-center gap-1 rounded text-accent underline-offset-2 hover:underline max-md:min-h-11">
          <Chevron className="size-4" aria-hidden />
          {event.count(undated.length)} {undated.length === 1 ? "has" : "have"} no day yet
        </button>
      </h2>
      {open && (
        <ul id={id} ref={list} aria-label={`${event.Many} with no day`} className="grid divide-y divide-rule rounded-lg border border-rule bg-raised">
          {undated.map((u, i) => (
            <Row key={u.entry.id} novelId={novelId} undated={u} onDated={(day) => dated(i, { id: u.entry.id, name: u.entry.name, day })} />
          ))}
        </ul>
      )}
    </section>
  );
}

function Row({ novelId, undated: { entry, day: offered, from }, onDated }: { novelId: string; undated: UndatedEvent; onDated: (day: Day) => void }) {
  const queryClient = useQueryClient();
  const [day, setDay] = useState(offered ?? "");
  const [busy, setBusy] = useState(false);
  const [problem, setProblem] = useState<string>();
  const why = useId();
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    if (!isDay(day) || busy) return;
    setBusy(true);
    setProblem(undefined);
    try {
      const { hash } = await api.readFile(novelId, entry.file);
      await api.bible.updateEntity(novelId, entry.id, hash, { when: { at: day } });
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      onDated(day);
    } catch (err) {
      setProblem(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  };
  return (
    <li data-event={entry.id} className="grid gap-2 px-4 py-2">
      <form onSubmit={(e) => void submit(e)} className="flex flex-wrap items-center gap-x-3 gap-y-2">
        <div className="grid min-w-0 flex-1 basis-60">
          <Link to={`/novels/${novelId}/bible/${entry.id}`} className="justify-self-start font-medium underline-offset-2 hover:underline">
            {entry.name}
          </Link>
          <span id={why} className="text-muted">
            {!from
              ? "Nothing says when it was."
              : from.kind === "field"
                ? `${offered ? inFull(offered) : "Not read as a day"}: its ${from.label} is “${from.text}”${from.monthFirst ? ", read with the month first" : ""}.`
                : `${inFull(offered!)}: “${from.title}” is the first to name it.`}
          </span>
        </div>
        <input type="date" aria-label={`Day of “${entry.name}”`} aria-describedby={why} value={day} onChange={(e) => setDay(e.target.value)} required className="h-9 rounded-md border border-rule bg-raised px-2 text-sm text-ink max-md:h-11" />
        <Button type="submit" size="sm" disabled={!isDay(day) || busy} aria-label={`Put “${entry.name}” on this day`} className="max-md:h-11">
          Put on this day
        </Button>
      </form>
      {problem && <ErrorAlert title="Couldn't set its day">{problem}</ErrorAlert>}
    </li>
  );
}
