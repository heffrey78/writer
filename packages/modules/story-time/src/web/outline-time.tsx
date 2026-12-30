import { carrierOf, carryingField, countWords, entryIds, pieceValues, readFields, proseText, recordEntries, statusWord, typesThatAre, vocabulary, word, type Book, type Entity, type ModuleRecord, type Piece } from "@writer/core";
import { ChevronDown, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { Link, useSearchParams } from "react-router";
import { useCommands } from "@writer/web/commands.ts";
import { FieldFilters, STATUS_TONE } from "@writer/web/novel/corkboard.tsx";
import { filterParams, filtersOf, shows, type CorkboardFilter } from "@writer/web/novel/corkboard-order.ts";
import { StatusSelect, Synopsis, useSceneEdit } from "@writer/web/novel/outline.tsx";
import type { Workspace } from "@writer/web/novel/workspace.ts";
import { Button } from "@writer/web/ui/button.tsx";
import { cn } from "@writer/web/ui/cn.ts";
import { entriesNamed, entryWords, eventCount, eventTypes, foldedRows, foldsUndated, storyTimeline, timedTypes, when, type TimelineItem } from "../core/index.ts";

/*
 * The outline in story time (heffrey78/gh-writer#165): the scenes in the order things happen, with the
 * events placed among them (entries that are, D31, and off-page events not moved into the entries yet),
 * drawn so they're never taken for scenes (dashed cards, italic rows, "Event"). Dated items first, then
 * relative days; then the undated scenes in reading order, and the undated events. A long stretch of
 * events with no scene in it is folded, as the timeline folds it, so a world's history doesn't bury the
 * scenes. Nothing moves here: it's reading order that's rearranged.
 */

/** An event as a row or a card shows it, whichever way the book keeps it. */
interface EventItem {
  id: string;
  title: string;
  /** Its page, under the book. */
  to: string;
  when?: string;
  /** What's said of it, as a line of plain text. */
  note: string;
  /** What it's in, or is: "Off the page", "Event". */
  group: string;
  /** The entries it names, of a type. */
  named(type: string): string[];
}

type Row = { scene: Piece; when?: string } | { event: EventItem } | { fold: { id: string; label: string; count: string; open: boolean } };

/** Where the open folds are kept in the address, so coming back from an event finds them. */
const OPEN = "open";
const UNDATED = "undated";

const line = (text: string) => text.replace(/\s+/g, " ").trim();

function entryItem(novel: Book, e: Entity, at?: string): EventItem {
  const named = entriesNamed(novel, e);
  return { id: e.id, title: e.name, to: `bible/${e.id}`, ...(at ? { when: at } : {}), note: line(e.summary ?? ""), group: novel.entityTypes.find((t) => t.key === e.type)?.label ?? e.type, named: (type) => named.get(type) ?? [] };
}

function recordItem(novel: Book, r: ModuleRecord, at?: string): EventItem {
  return { id: r.id, title: r.title, to: `${r.type}/${r.id}`, ...(at ? { when: at } : {}), note: line(proseText(r.body)), group: timedTypes(novel.kind).find((t) => t.key === r.type)?.group ?? r.type, named: (type) => recordEntries(novel, r, type) };
}

const eventItem = (novel: Book, i: Exclude<TimelineItem, { kind: "scene" }>) => (i.kind === "entry" ? entryItem(novel, i.entry, when(i)) : recordItem(novel, i.record, when(i)));

/** Every scene and event that shows, in story-time order, long stretches of events folded; and how many events there are. */
function inStoryTime(novel: Book, open: ReadonlySet<string>, filter?: { scene: (s: Piece) => boolean; event: (e: EventItem) => boolean }): { rows: Row[]; scenes: number; events: string[] } {
  const t = storyTimeline(novel);
  const items = t.items.filter((i) => !filter || (i.kind === "scene" ? filter.scene(i.scene) : filter.event(eventItem(novel, i))));
  const undatedScenes = t.undatedScenes.filter((s) => !filter || filter.scene(s));
  const undated = [...t.undatedRecords.map((r) => ({ type: r.type, event: recordItem(novel, r) })), ...t.undatedEntries.map((e) => ({ type: e.type, event: entryItem(novel, e) }))].filter((u) => !filter || filter.event(u.event));
  const fold = foldsUndated(undated);
  // How many of each type: a record's always said, an entry's where there are some.
  const count = (type: string) => items.filter((i) => (i.kind === "entry" ? i.entry.type : i.kind === "record" ? i.record.type : "") === type).length + undated.filter((u) => u.type === type).length;
  return {
    rows: [
      ...foldedRows(items, open).map((r): Row => {
        if (r.fold) return { fold: { id: r.fold.id, label: r.fold.label, count: eventCount(novel, r.fold.items), open: r.open } };
        return r.item.kind === "scene" ? { scene: r.item.scene, when: when(r.item) } : { event: eventItem(novel, r.item) };
      }),
      ...undatedScenes.map((scene): Row => ({ scene })),
      ...(fold ? [{ fold: { id: UNDATED, label: "No time", count: `${undated.length} events`, open: open.has(UNDATED) } }] : []),
      ...(!fold || open.has(UNDATED) ? undated.map((u): Row => ({ event: u.event })) : []),
    ],
    scenes: items.filter((i) => i.kind === "scene").length + undatedScenes.length,
    events: [...timedTypes(novel.kind).map((x) => word(x.noun).count(count(x.key))), ...eventTypes(novel).flatMap((x) => (count(x) ? [entryWords(novel, x).count(count(x))] : []))],
  };
}

/** The open folds, and opening or folding one; each is a command too. */
function useFolds(novel: Book): { open: ReadonlySet<string>; toggle: (id: string) => void } {
  const [params, setParams] = useSearchParams();
  const asked = params.get(OPEN) ?? "";
  const open = useMemo(() => new Set(asked.split(",").filter(Boolean)), [asked]);
  const toggle = (id: string) => {
    const now = new Set(open);
    if (!now.delete(id)) now.add(id);
    const next = new URLSearchParams(params);
    if (now.size) next.set(OPEN, [...now].join(","));
    else next.delete(OPEN);
    setParams(next, { replace: true });
  };
  const folds = useMemo(() => inStoryTime(novel, open).rows.flatMap((r) => ("fold" in r ? [r.fold] : [])), [novel, open]);
  useCommands(
    () => folds.map((f) => ({ id: `outline.fold.${f.id}`, title: `Outline: ${f.open ? "fold" : "open"} ${f.label}, ${f.count}`, group: vocabulary(novel.kind).content.One, keywords: ["events", "history", "show", "hide"], run: () => toggle(f.id) })),
    [folds, asked],
  );
  return { open, toggle };
}

/** A fold's button: when it covers, and how much it holds. */
function FoldButton({ fold, toggle }: { fold: Extract<Row, { fold: unknown }>["fold"]; toggle: (id: string) => void }) {
  const Icon = fold.open ? ChevronDown : ChevronRight;
  return (
    <button type="button" aria-expanded={fold.open} onClick={() => toggle(fold.id)} className="flex min-h-8 w-full cursor-pointer items-center gap-1.5 rounded px-1 text-left text-sm font-medium hover:bg-panel focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none max-md:min-h-11">
      <Icon className="size-4 shrink-0 text-muted" aria-hidden />
      <span>
        {fold.label} <span className="font-normal text-muted">· {fold.count}</span>
      </span>
    </button>
  );
}

const notMoved = (novel: Book) => `${vocabulary(novel.kind).time.In}, nothing is moved: switch to reading order to rearrange the book.`;
const number = new Intl.NumberFormat();

export function OutlineTimeTable({ novelId, novel, workspace }: { novelId: string; novel: Book; workspace: Workspace }) {
  const { open, toggle } = useFolds(novel);
  const { rows } = useMemo(() => inStoryTime(novel, open), [novel, open]);
  const w = vocabulary(novel.kind);
  const carrying = carryingField(novel.kind);
  // The threads its pieces follow (plotlines), for a kind with them.
  const threading = readFields(novel.kind).find((f) => f.threads);
  const people = typesThatAre(novel, "person");
  const columns = 6 + (carrying ? 1 : 0) + (threading ? 1 : 0);
  const edit = useSceneEdit(novelId, workspace);
  const name = (id: string | undefined) => novel.entities.find((e) => e.id === id)?.name;
  const names = (ids: string[] | undefined) => (ids ?? []).map(name).filter(Boolean).join(", ") || <span className="text-muted not-italic">—</span>;
  return (
    <div className="grid gap-2">
      <p className="text-sm text-muted">{notMoved(novel)}</p>
      <div className="overflow-x-auto">
        <table className="w-full min-w-[56rem] border-collapse text-sm">
          <caption className="sr-only">Every {[w.piece.one, ...timedTypes(novel.kind).map((t) => word(t.noun).one), ...eventTypes(novel).map((t) => entryWords(novel, t).one)].join(" and ")} in {w.time.order}</caption>
          <thead>
            <tr className="border-b border-rule text-left text-xs text-muted">
              <th scope="col" className="w-36 py-2 pr-3 font-medium">
                When
              </th>
              <th scope="col" className="w-48 py-2 pr-3 font-medium">
                {w.piece.One}
              </th>
              <th scope="col" className="py-2 pr-3 font-medium">
                Synopsis
              </th>
              <th scope="col" className="w-28 py-2 pr-3 font-medium">
                Status
              </th>
              {carrying && (
                <th scope="col" className="w-28 py-2 pr-3 font-medium">
                  {carrying.label}
                </th>
              )}
              <th scope="col" className="w-40 py-2 pr-3 font-medium">
                Characters
              </th>
              {threading && (
                <th scope="col" className="w-36 py-2 pr-3 font-medium">
                  {threading.label}
                </th>
              )}
              <th scope="col" className="w-16 py-2 text-right font-medium">
                Words
              </th>
            </tr>
          </thead>
          <tbody>
            {rows.map((item) =>
              "fold" in item ? (
                <tr key={item.fold.id} className="border-b border-dashed border-rule bg-paper">
                  <td colSpan={columns} className="py-1">
                    <FoldButton fold={item.fold} toggle={toggle} />
                  </td>
                </tr>
              ) : "scene" in item ? (
                <tr key={item.scene.id} className="border-b border-rule align-top">
                  <td className="py-2 pr-3 text-muted">{item.when ?? "No time"}</td>
                  <td className="py-2 pr-3">
                    <Link to={`/novels/${novelId}/scene/${item.scene.id}`} className="font-medium underline-offset-2 hover:underline">
                      {item.scene.title}
                    </Link>
                  </td>
                  <td className="py-1 pr-3">
                    <Synopsis scene={item.scene} onSave={(v) => void edit(item.scene, "synopsis", v)} />
                  </td>
                  <td className="py-1 pr-3">
                    <StatusSelect scene={item.scene} onChange={(v) => void edit(item.scene, "status", v)} />
                  </td>
                  {carrying && <td className="py-2 pr-3">{name(carrierOf(novel.kind, item.scene)) ?? <span className="text-muted">—</span>}</td>}
                  <td className="py-2 pr-3">{names(item.scene.characters)}</td>
                  {threading && <td className="py-2 pr-3">{names(entryIds(threading, pieceValues(novel, item.scene)[threading.key]))}</td>}
                  <td className="py-2 text-right tabular-nums">{number.format(countWords(item.scene.body))}</td>
                </tr>
              ) : (
                <tr key={item.event.id} className="border-b border-dashed border-rule bg-paper align-top italic">
                  <td className="py-2 pr-3 text-muted">{item.event.when ?? "No time"}</td>
                  <td className="py-2 pr-3">
                    <Link to={`/novels/${novelId}/${item.event.to}`} className="underline-offset-2 hover:underline">
                      {item.event.title}
                    </Link>
                  </td>
                  <td className="py-2 pr-3 text-muted">{item.event.note && <p className="line-clamp-2" title={item.event.note}>{item.event.note}</p>}</td>
                  <td className="py-2 pr-3 text-xs font-medium tracking-wide text-muted not-italic uppercase">{item.event.group}</td>
                  {carrying && <td className="py-2 pr-3 text-muted not-italic">—</td>}
                  <td className="py-2 pr-3">{names(people.flatMap((t) => item.event.named(t)))}</td>
                  {threading && <td className="py-2 pr-3">{names("entityType" in threading.type ? item.event.named(threading.type.entityType) : [])}</td>}
                  <td className="py-2 text-right text-muted not-italic">—</td>
                </tr>
              ),
            )}
          </tbody>
        </table>
      </div>
    </div>
  );
}

/**
 * Whether an event shows with the cards' filters: those about its people, places and plotlines (by entry
 * type); one field's filter (a point of view) or status is a scene's, and leaves events out.
 */
const eventShows = (novel: Book, e: EventItem, f: CorkboardFilter) => !f["status"] && filtersOf(novel).every((d) => !f[d.param] || (!d.field && e.named(d.entityType).includes(f[d.param]!)));

export function OutlineTimeCards({ novelId, novel }: { novelId: string; novel: Book }) {
  const [params, setParams] = useSearchParams();
  const filter: CorkboardFilter = Object.fromEntries(filterParams(novel).flatMap((k) => (params.get(k) ? [[k, params.get(k)!]] : [])));
  const { open, toggle } = useFolds(novel);
  const { rows, scenes, events } = inStoryTime(novel, open, { scene: (x) => shows(novel, x, filter), event: (x) => eventShows(novel, x, filter) });
  const filtered = Object.keys(filter).length > 0;
  const name = (id: string | undefined) => novel.entities.find((e) => e.id === id)?.name;
  const setFilter = (key: keyof CorkboardFilter, value: string) => {
    const next = new URLSearchParams(params);
    if (value) next.set(key, value);
    else next.delete(key);
    setParams(next, { replace: true });
  };
  const w = vocabulary(novel.kind);
  return (
    <div className="grid gap-4">
      <div role="group" aria-label="Filters" className="flex flex-wrap items-end gap-3">
        <FieldFilters novel={novel} filter={filter} setFilter={setFilter} />
        {filtered && (
          <Button size="sm" onClick={() => setParams({ order: "time" }, { replace: true })}>
            Clear filters
          </Button>
        )}
      </div>
      <p role="status" className="text-sm text-muted">
        {filtered ? `${scenes} of ${w.piece.count(novel.pieces.length)} match` : w.piece.count(novel.pieces.length)}
        {events.map((x) => `, and ${x}`)}. {notMoved(novel)}
      </p>
      <ol aria-label={w.time.In} className="grid grid-cols-[repeat(auto-fill,minmax(14rem,1fr))] gap-3">
        {rows.map((item) =>
          "fold" in item ? (
            <li key={item.fold.id} className={cn("rounded-md border border-dashed border-muted bg-paper p-1", item.fold.open ? "col-span-full" : "grid content-start")}>
              <FoldButton fold={item.fold} toggle={toggle} />
            </li>
          ) : "scene" in item ? (
            <li key={item.scene.id} aria-label={item.scene.title} className={cn("grid content-start gap-1.5 rounded-md border border-l-4 border-rule bg-raised p-3 text-sm shadow-sm", STATUS_TONE[item.scene.status])}>
              <span className="text-xs text-muted">{item.when ?? "No time"}</span>
              <Link to={`/novels/${novelId}/scene/${item.scene.id}`} className="font-semibold underline-offset-2 hover:underline">
                {item.scene.title}
              </Link>
              {item.scene.synopsis && <p className="text-muted">{item.scene.synopsis}</p>}
              <p className="text-xs text-muted">
                {statusWord(novel.kind, item.scene.status)}
                {carrierOf(novel.kind, item.scene) && ` · ${name(carrierOf(novel.kind, item.scene))}`}
              </p>
            </li>
          ) : (
            <li key={item.event.id} aria-label={`${item.event.title}, ${item.event.group.toLowerCase()}`} className="grid content-start gap-1.5 rounded-md border border-dashed border-muted bg-paper p-3 text-sm italic">
              <span className="text-xs text-muted not-italic">
                {item.event.when ?? "No time"} · <span className="font-medium tracking-wide uppercase">{item.event.group}</span>
              </span>
              <Link to={`/novels/${novelId}/${item.event.to}`} className="font-semibold underline-offset-2 hover:underline">
                {item.event.title}
              </Link>
              {item.event.note && <p className="text-muted">{item.event.note}</p>}
            </li>
          ),
        )}
      </ol>
    </div>
  );
}
