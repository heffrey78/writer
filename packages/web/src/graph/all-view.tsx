import { bookLinks, linksAt, linkStyle, type Book, type LinkKind, type LinksAt } from "@writer/core";
import type { GraphView, Point } from "@writer/core/diagrams";
import { useId, useMemo } from "react";
import { linkRowsOf } from "../bible/link-rows.ts";
import { cn } from "../ui/cn.ts";
import { GraphCanvas } from "./graph-canvas.tsx";
import { KeyLine } from "./key-line.tsx";

const TEXT_BUTTON = "cursor-pointer text-accent underline underline-offset-2 max-md:min-h-11";

/**
 * Every linked entry and the links between them (#543): the kinds of link as the picture's key, which
 * turns each on and off; the picture; the chosen name's links in words; and the entries with none.
 */
export function AllView({
  novel,
  view,
  at,
  kinds,
  on,
  selected,
  onToggle,
  onSelect,
  onAlone,
  onConnect,
  onMoved,
}: {
  novel: Book;
  view: GraphView;
  at: LinksAt;
  kinds: readonly LinkKind[];
  /** The kinds turned on. */
  on: readonly string[];
  selected: string | undefined;
  onToggle: (kind: string) => void;
  onSelect: (id: string | undefined) => void;
  onAlone: (id: string) => void;
  onConnect: (from: string, to: string) => void;
  onMoved: (positions: Record<string, Point>) => void;
}) {
  const id = useId();
  const linked = useMemo(() => view.nodes.filter((n) => n.linked), [view]);
  const alone = view.nodes.filter((n) => !n.linked);
  const chosen = linked.find((n) => n.id === selected);

  // The key: each kind the picture has somewhere in the book, and how many of it there are here.
  const key = useMemo(() => {
    const ids = new Set(linked.map((n) => n.id));
    const within = (l: { from: string; to: string }) => l.from !== l.to && ids.has(l.from) && ids.has(l.to);
    const some = new Set(bookLinks(novel).filter(within).map((l) => l.kind));
    const counts = new Map<string, Set<string>>();
    for (const l of linksAt(novel, at)) {
      if (!within(l)) continue;
      const pair = l.symmetric ? [l.from, l.to].sort().join(" ") : `${l.from} ${l.to}`;
      counts.set(l.kind, (counts.get(l.kind) ?? new Set()).add(pair + l.details));
    }
    const shown = kinds.filter((k) => some.has(k.key));
    return shown.map((k) => ({ ...k, count: counts.get(k.key)?.size ?? 0, name: shown.some((x) => x !== k && x.label === k.label) ? k.title : k.label }));
  }, [novel, at, kinds, linked]);

  const names = new Set(view.nodes.map((n) => n.id));
  const nameOf = (x: string) => novel.entities.find((e) => e.id === x)?.name ?? x;
  const said = chosen
    ? linkRowsOf(novel, chosen.id, at, true)
        .filter((r) => on.includes(r.kind))
        .map((r) => ({ label: r.label, names: r.links.filter((l) => l.other !== chosen.id && names.has(l.other)).map((l) => nameOf(l.other)) }))
        .filter((r) => r.names.length)
        .map((r) => `${r.label} ${r.names.join(", ")}.`)
    : [];

  return (
    <>
      {key.length > 0 && (
        <div role="group" aria-label="Kinds of link" className="flex flex-wrap gap-2 max-md:-mx-6 max-md:flex-nowrap max-md:overflow-x-auto max-md:px-6 max-md:py-0.5">
          {key.map((k) => {
            const shown = on.includes(k.key);
            return (
              <button
                key={k.key}
                type="button"
                aria-pressed={shown}
                title={shown ? "Turn off" : "Turn on"}
                onClick={() => onToggle(k.key)}
                className={cn("inline-flex h-8 shrink-0 cursor-pointer items-center gap-2 rounded-md border px-2.5 text-sm max-md:h-11", shown ? "border-rule bg-raised hover:bg-panel" : "border-dashed border-rule text-muted line-through hover:text-ink")}
              >
                <KeyLine {...linkStyle(novel, k.key)} />
                {k.name}
                <span className="text-muted">{k.count}</span>
              </button>
            );
          })}
        </div>
      )}
      {linked.length > 0 ? (
        <div className="ghw-graph h-[60dvh] min-h-80 overflow-hidden rounded-lg border border-rule bg-raised md:h-0 md:min-h-96 md:flex-1">
          <GraphCanvas nodes={linked} edges={view.edges} labelled={view.labelled} label="All relationships" onNodesMoved={onMoved} selected={chosen?.id} onSelect={onSelect} onConnect={onConnect} />
        </div>
      ) : (
        <p className="rounded-lg border border-rule bg-raised p-6 text-muted">No links yet. Choose a name to add its first.</p>
      )}
      {linked.length > 0 && (
        <div className="flex min-h-10 flex-wrap items-baseline gap-x-3 gap-y-1 text-sm">
          <p role="status" className="min-w-0">
            {chosen ? (
              <>
                <strong className="font-semibold">{chosen.label}</strong>: {said.join(" ") || "no links here."}
              </>
            ) : (
              <span className="text-muted">Choose a name to bring out its links.</span>
            )}
          </p>
          {chosen && (
            <button type="button" className={TEXT_BUTTON} onClick={() => onAlone(chosen.id)}>
              See {chosen.label} alone
            </button>
          )}
        </div>
      )}
      {alone.length > 0 && (
        <section aria-labelledby={`${id}-alone`} className="text-sm">
          <h2 id={`${id}-alone`} className="inline font-semibold">
            Not linked yet
          </h2>{" "}
          <ul className="mt-1 flex flex-wrap gap-x-4 gap-y-1">
            {alone.map((n) => (
              <li key={n.id}>
                <button type="button" className={TEXT_BUTTON} onClick={() => onAlone(n.id)}>
                  {n.label}
                </button>
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}
