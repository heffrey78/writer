import { linkItemIndex, linkStyle, linkText, vocabulary, type Book, type Entity, type LinksAt } from "@writer/core";
import { Plus } from "lucide-react";
import { useId, useLayoutEffect, useMemo, useRef, useState, type MouseEvent } from "react";
import { Link } from "react-router";
import { LinkSays, useLinkMenus } from "../bible/add-link.tsx";
import { linkRowsOf, type LinkRow } from "../bible/link-rows.ts";
import { entityItems } from "../bible/pickers.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Picker } from "../ui/picker.tsx";
import { DASH, KeyLine } from "./key-line.tsx";

/** Room enough for the entry between two columns of its links; less, and they're one list. */
const WIDE = 760;

/**
 * One entry and its links (#542): it in the middle, its links around it by their kind, each kind
 * named once and with one line. Choosing a name puts it in the middle. In a narrow window, a list.
 */
export function OneView({
  novelId,
  novel,
  entity,
  at,
  here,
  show,
  hrefOf,
  onChoose,
  onAdd,
  onRelationship,
}: {
  novelId: string;
  novel: Book;
  entity: Entity;
  /** Where in the book its links are read. */
  at: LinksAt;
  /** The piece a link is offered to end at; none at the book's start. */
  here: string | undefined;
  /** Whether a link is shown: the kinds the picture draws, and the filters. */
  show: (kind: string, other: string) => boolean;
  /** This page with another entry in the middle, to open in a tab of its own. */
  hrefOf: (id: string) => string;
  onChoose: (id: string) => void;
  onAdd: () => void;
  /** Change a relationship of a book not yet moved (relationships.yaml). */
  onRelationship: (id: string) => void;
}) {
  const w = vocabulary(novel.kind);
  const id = useId();
  const menus = useLinkMenus(novelId, novel, entity, { at: here, shown: true });
  const type = novel.entityTypes.find((t) => t.key === entity.type)?.label ?? entity.type;
  const items = useMemo(() => entityItems(novel), [novel]);
  const nameOf = (x: string) => novel.entities.find((e) => e.id === x)?.name ?? x;
  const rows = linkRowsOf(novel, entity.id, at, true)
    .map((r) => ({ ...r, links: r.links.filter((l) => l.other !== entity.id && show(r.kind, l.other)) }))
    .filter((r) => r.links.length);

  // Two columns of about the same height, each kind in the book's order.
  const columns: [LinkRow[], LinkRow[]] = [[], []];
  const tall = [0, 0];
  for (const r of rows) {
    const side = tall[0]! <= tall[1]! ? 0 : 1;
    columns[side].push(r);
    tall[side]! += r.links.length + 2;
  }

  const frame = useRef<HTMLElement>(null);
  const card = useRef<HTMLDivElement>(null);
  const [wide, setWide] = useState(false);
  const [lines, setLines] = useState<{ key: string; d: string; kind: string }[]>([]);
  // A line from the middle to each kind, drawn to where the page has put them.
  const shape = rows.map((r) => `${r.side}:${r.kind}:${r.links.length}`).join(" ");
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const measure = () => {
      const box = el.getBoundingClientRect();
      setWide(box.width >= WIDE);
      const middle = card.current?.getBoundingClientRect();
      const groups = [...el.querySelectorAll<HTMLElement>("[data-group]")];
      if (!middle || box.width < WIDE) return setLines([]);
      const sides = [groups.filter((g) => g.dataset["side"] === "0"), groups.filter((g) => g.dataset["side"] === "1")] as const;
      setLines(
        sides.flatMap((list, side) =>
          list.map((g, i) => {
            const b = g.getBoundingClientRect();
            const x1 = (side ? middle.right : middle.left) - box.left;
            const y1 = middle.top - box.top + (middle.height * (i + 1)) / (list.length + 1);
            const x2 = (side ? b.left : b.right) - box.left;
            const y2 = b.top - box.top + Math.min(b.height / 2, 120);
            const mid = (x1 + x2) / 2;
            return { key: g.dataset["group"]!, kind: g.dataset["kind"]!, d: `M${x1},${y1} C${mid},${y1} ${mid},${y2} ${x2},${y2}` };
          }),
        ),
      );
    };
    measure();
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    for (const g of el.querySelectorAll("[data-group]")) watch.observe(g);
    return () => watch.disconnect();
  }, [shape, wide, entity.id]);

  // A name chosen here takes the middle, and the focus with it, which says whose links these now are.
  const chosen = useRef(false);
  useLayoutEffect(() => {
    if (!chosen.current) return;
    chosen.current = false;
    card.current?.querySelector("button")?.focus();
  }, [entity.id]);
  const choose = (x: string) => {
    chosen.current = true;
    onChoose(x);
  };
  const follow = (e: MouseEvent, x: string) => {
    if (e.button || e.metaKey || e.ctrlKey || e.shiftKey || e.altKey) return;
    e.preventDefault();
    choose(x);
  };

  const group = (r: LinkRow, side: number) => {
    const key = `${r.side}:${r.kind}`;
    return (
      <div key={key} data-group={key} data-kind={r.kind} data-side={side} role="group" aria-labelledby={`${id}-${key}`} className={cn("min-w-0", wide && "rounded-lg border border-rule bg-raised px-3.5 py-2")}>
        <h3 id={`${id}-${key}`} className="flex items-center gap-2 py-1 text-sm font-semibold">
          <KeyLine {...linkStyle(novel, r.kind)} />
          {r.label}
          {r.links.length > 1 && <span className="font-normal text-muted">{r.links.length}</span>}
        </h3>
        <ul className={cn(!wide && "divide-y divide-rule border-b border-rule")}>
          {r.links.map((l) => {
            const text = linkText(novel, l.link, entity.id);
            const called = text.slice(text.indexOf(": ") + 2);
            const holder = novel.entities.find((e) => e.id === l.link.from);
            const elsewhere = "shrink-0 text-xs text-accent underline underline-offset-2 max-md:flex max-md:h-11 max-md:items-center max-md:px-2";
            return (
              <li key={l.link.id} className="flex min-h-8 items-center justify-between gap-2 max-md:min-h-11">
                <span className="min-w-0 py-1 text-sm break-words max-md:text-base">
                  <Link to={hrefOf(l.other)} onClick={(e) => follow(e, l.other)} className="text-accent underline underline-offset-2 max-md:inline-block max-md:py-2.5">
                    {nameOf(l.other)}
                  </Link>
                  <LinkSays novel={novel} link={l.link} />
                </span>
                {l.link.relationship ? (
                  <button type="button" onClick={() => onRelationship(l.link.id)} aria-label={`Change “${called}”`} className={elsewhere}>
                    Change
                  </button>
                ) : holder && linkItemIndex(holder, l.link) === undefined ? (
                  // It comes of a field's change at a piece: changed in its row, on the page of the entry holding it.
                  <Link to={`/novels/${novelId}/bible/${holder.id}`} aria-label={`Change “${called}” on ${holder.name}'s page`} className={elsewhere}>
                    Change
                  </Link>
                ) : (
                  menus.menu(l)
                )}
              </li>
            );
          })}
        </ul>
      </div>
    );
  };

  // Beside a long column the entry stays by its top, in sight as the page scrolls.
  const long = Math.max(...tall) > 16;
  return (
    <section ref={frame} tabIndex={-1} aria-labelledby={`${id}-who`} className={cn("relative outline-none", wide ? "grid min-h-96 grid-cols-[minmax(0,1fr)_15rem_minmax(0,1fr)] gap-x-16" : "grid content-start gap-4")}>
      <h2 id={`${id}-who`} className="sr-only">
        {entity.name}
      </h2>
      {wide && (
        <svg aria-hidden className="pointer-events-none absolute inset-0 size-full overflow-visible">
          {lines.map((l) => {
            const style = linkStyle(novel, l.kind);
            return <path key={l.key} d={l.d} fill="none" strokeWidth={2} style={{ stroke: `var(--ghw-${style.slot})`, strokeDasharray: DASH[style.line] }} />;
          })}
        </svg>
      )}
      <div
        ref={card}
        className={cn(
          wide
            ? "relative col-start-2 row-start-1 grid justify-items-center gap-2.5 rounded-lg border-2 border-ink bg-raised px-4 py-5 [&_button[aria-labelledby]]:h-auto [&_button[aria-labelledby]]:min-h-9 [&_button[aria-labelledby]]:border-transparent [&_button[aria-labelledby]]:text-lg"
            : "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 [&_button[aria-labelledby]]:h-11 [&_button[aria-labelledby]]:border-2 [&_button[aria-labelledby]]:border-ink [&_button[aria-labelledby]]:text-lg",
          wide && (long ? "sticky top-6 self-start" : "self-center"),
          "[&_button[aria-labelledby]]:font-semibold",
        )}
      >
        <Picker label="Links of" hideLabel items={items} value={entity.id} onChange={(v) => v && v !== entity.id && choose(v)} className="w-full min-w-0" />
        <p className={cn("text-sm text-muted", !wide && "order-1")}>
          {type}
          {!wide && " · "}
          {!wide && <OpenEntry novelId={novelId} id={entity.id} one={w.entity.one} />}
        </p>
        <Button data-add-link onClick={onAdd} className="max-md:h-11">
          <Plus className="size-4" aria-hidden /> Add a link…
        </Button>
        {wide && <OpenEntry novelId={novelId} id={entity.id} one={w.entity.one} />}
      </div>
      {rows.length === 0 ? (
        <p className={cn("text-sm text-muted", wide && "col-start-3 self-center")}>No links here.</p>
      ) : wide ? (
        columns.map((list, side) => (
          <div key={side} className={cn("row-start-1 grid content-start gap-5", side ? "col-start-3" : "col-start-1", !long && "self-center")}>
            {list.map((r) => group(r, side))}
          </div>
        ))
      ) : (
        rows.map((r) => group(r, 0))
      )}
      {menus.dialogs}
    </section>
  );
}

const OpenEntry = ({ novelId, id, one }: { novelId: string; id: string; one: string }) => (
  <Link to={`/novels/${novelId}/bible/${id}`} className="text-sm text-accent underline underline-offset-2 max-md:inline-block max-md:py-3">
    Open the {one}
  </Link>
);
