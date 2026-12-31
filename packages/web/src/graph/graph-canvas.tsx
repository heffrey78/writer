import { graphLines, LABEL_HEIGHT, LABEL_SIZE, labelWidth, NAME_HEIGHT, NAME_SIZE, nameWidth, type GraphEdge, type GraphLine, type GraphNode, type Point } from "@writer/core/diagrams";
import { memo, useCallback, useEffect, useId, useLayoutEffect, useMemo, useRef, useState, type KeyboardEvent, type PointerEvent } from "react";
import { useNarrow } from "../narrow.ts";
import { cn } from "../ui/cn.ts";
import { DASH } from "./key-line.tsx";

export type { GraphEdge, GraphNode } from "@writer/core/diagrams";

export interface GraphCanvasProps {
  nodes: readonly GraphNode[];
  edges: readonly GraphEdge[];
  /** The picture's accessible name. */
  label: string;
  /** Few enough lines that each says its kind. */
  labelled?: boolean;
  /** Names moved by dragging or with Shift and the arrow keys, once they settle. */
  onNodesMoved?: (positions: Record<string, Point>) => void;
  /** The name chosen: its links stand out, the rest are faint. */
  selected?: string | undefined;
  /** The writer chose a name (a click, or Enter on it), or cleared the choice. */
  onSelect?: (id: string | undefined) => void;
  /** A line was drawn from one name to another: a new link. */
  onConnect?: (from: string, to: string) => void;
}

/** Clear space around the picture. */
const PAD = 24;
/** On a phone names are drawn a little larger, and further apart, for a finger to tell them apart. */
const PHONE = { spread: 1.25, size: 14 };

const ARROWS: Record<string, Point> = { ArrowLeft: { x: -1, y: 0 }, ArrowRight: { x: 1, y: 0 }, ArrowUp: { x: 0, y: -1 }, ArrowDown: { x: 0, y: 1 } };

/** The nearest name in an arrow's direction: what lies along it before what lies to its side. */
function nearest(from: GraphNode, nodes: readonly GraphNode[], way: Point): GraphNode | undefined {
  const centre = (n: GraphNode) => ({ x: n.x + nameWidth(n.label) / 2, y: n.y });
  const a = centre(from);
  let best: { node: GraphNode; far: number } | undefined;
  for (const node of nodes) {
    if (node.id === from.id) continue;
    const b = centre(node);
    const along = (b.x - a.x) * way.x + (b.y - a.y) * way.y;
    if (along <= 0) continue;
    const aside = Math.abs((b.x - a.x) * way.y) + Math.abs((b.y - a.y) * way.x);
    // Up and down, names are close and wide: a step aside there costs less.
    const far = along + aside * (way.y ? 0.6 : 3);
    if (!best || far < best.far) best = { node, far };
  }
  return best?.node;
}

type Look = "plain" | "chosen" | "near" | "faint";

const Name = memo(function Name({ id, label, x, y, width, links, look, tabIndex, size, line }: { id: string; label: string; x: number; y: number; width: number; links: number; look: Look; tabIndex: number; size: number; line: boolean }) {
  return (
    <button
      type="button"
      data-name={id}
      tabIndex={tabIndex}
      aria-pressed={look === "chosen"}
      aria-label={`${label}, ${links} link${links === 1 ? "" : "s"}`}
      title={label}
      className={cn(
        "group/name absolute flex cursor-pointer items-center justify-center rounded-md border px-1 whitespace-nowrap select-none",
        // A finger's reach above and below the name.
        "max-md:after:absolute max-md:after:-inset-y-[9px] max-md:after:inset-x-0",
        look === "plain" && "border-rule bg-raised text-ink hover:border-ink",
        look === "near" && "z-10 border-muted bg-raised text-ink",
        look === "chosen" && "z-10 touch-none border-ink bg-raised text-ink ring-1 ring-ink",
        look === "faint" && "border-transparent bg-raised text-muted hover:border-ink hover:text-ink",
      )}
      style={{ left: x, top: y, width, height: NAME_HEIGHT, fontSize: size }}
    >
      <span className="truncate">{label}</span>
      {line && (
        <span
          data-draw
          aria-hidden
          title="Drag to another name to add a link"
          className={cn(
            "absolute top-1/2 -right-2 z-20 size-3.5 -translate-y-1/2 cursor-crosshair touch-none rounded-full border-2 border-raised bg-accent max-md:size-5 max-md:-right-4 max-md:after:absolute max-md:after:-inset-3",
            look !== "chosen" && "opacity-0 group-hover/name:opacity-100",
          )}
        />
      )}
    </button>
  );
});

const Line = memo(function Line({ d, says, tone, line, directed, look, label, lx, ly, arrow }: { d: string; says: string; tone: string; line: "solid" | "dashed" | "dotted"; directed: boolean; look: "plain" | "near" | "faint"; label: string | undefined; lx: number; ly: number; arrow: string }) {
  const w = label === undefined ? 0 : labelWidth(label);
  return (
    <g data-link={says} className={cn(look === "faint" && "opacity-20")}>
      <path d={d} fill="none" style={{ stroke: `var(--ghw-${tone})`, strokeWidth: look === "near" ? 2.5 : 1.5, strokeDasharray: DASH[line] }} {...(directed ? { markerEnd: `url(#${arrow}-${tone})` } : {})}>
        <title>{says}</title>
      </path>
      {label !== undefined && (
        <>
          <rect x={lx - w / 2} y={ly - LABEL_HEIGHT / 2} width={w} height={LABEL_HEIGHT} rx={3} className="fill-raised" />
          <text x={lx} y={ly + 4} textAnchor="middle" fontSize={LABEL_SIZE} className="fill-ink">
            {label}
          </text>
        </>
      )}
    </g>
  );
});

/** What a pointer is doing: moving a name, drawing a line from one, or moving the picture about. */
type Doing = { kind: "move" | "draw" | "pan"; id: string; x: number; y: number; left: number; top: number; started: boolean };

/**
 * Every linked entry as its name, and its links as lines between them (#543). Names are always the
 * one size: a picture larger than its frame scrolls. It's one stop for Tab: the arrow keys go from a
 * name to the nearest that way, Enter chooses it, Escape lets it go, and Shift with an arrow moves it.
 */
export function GraphCanvas({ nodes, edges, label, labelled = false, onNodesMoved, selected, onSelect, onConnect }: GraphCanvasProps) {
  const id = useId();
  const arrow = `arrow${id.replace(/[^a-z0-9]/gi, "")}`;
  const narrow = useNarrow();
  const spread = narrow ? PHONE.spread : 1;
  const size = narrow ? PHONE.size : NAME_SIZE;
  // A larger name needs a wider box: the spread leaves room for it.
  const wide = useCallback((label: string) => Math.ceil((nameWidth(label) * size) / NAME_SIZE), [size]);
  const frame = useRef<HTMLDivElement>(null);
  // Names just moved, shown where they were put until the book says so too.
  const [moved, setMoved] = useState<Record<string, Point>>({});
  const [drawing, setDrawing] = useState<{ from: Point; to: Point }>();
  const [focused, setFocused] = useState<string>();
  useEffect(() => setMoved({}), [nodes]);

  const placed = useMemo(() => nodes.map((n) => ({ ...n, ...(moved[n.id] ?? {}) })), [nodes, moved]);
  // The picture's corner stays where it was while a name moves: only the book's places set it.
  const origin = useMemo(() => ({ x: Math.min(...nodes.map((n) => n.x)) * spread - PAD, y: Math.min(...nodes.map((n) => n.y)) * spread - PAD }), [nodes, spread]);
  const at = useCallback((n: Point) => ({ x: Math.max(4, n.x * spread - origin.x), y: Math.max(4, n.y * spread - origin.y) }), [origin, spread]);
  const width = Math.max(...placed.map((n) => at(n).x + wide(n.label))) + PAD;
  const height = Math.max(...placed.map((n) => at(n).y)) + NAME_HEIGHT + PAD;
  const lines = useMemo(() => {
    const centres = new Map(placed.map((n) => [n.id, { x: at(n).x + wide(n.label) / 2, y: at(n).y + NAME_HEIGHT / 2, w: wide(n.label) }]));
    return new Map<string, GraphLine>(graphLines(centres, edges, labelled).map((l) => [l.id, l]));
  }, [placed, edges, labelled, at, wide]);

  const { near, counts } = useMemo(() => {
    const near = new Set<string>();
    const counts = new Map<string, number>();
    for (const e of edges) {
      if (e.source === selected || e.target === selected) near.add(e.source).add(e.target);
      for (const end of [e.source, e.target]) counts.set(end, (counts.get(end) ?? 0) + 1);
    }
    return { near, counts };
  }, [edges, selected]);

  // One name is the picture's place for Tab: the one last in focus, else the one chosen, else the most linked.
  const has = (x: string | undefined) => x !== undefined && nodes.some((n) => n.id === x);
  const stop = has(focused) ? focused : has(selected) ? selected : [...nodes].sort((a, b) => (counts.get(b.id) ?? 0) - (counts.get(a.id) ?? 0))[0]?.id;
  const button = (x: string) => frame.current?.querySelector<HTMLElement>(`[data-name="${CSS.escape(x)}"]`);

  // Opened on the name chosen, or on the middle of a picture larger than its frame.
  useLayoutEffect(() => {
    const el = frame.current;
    if (!el) return;
    const chosen = selected && nodes.find((n) => n.id === selected);
    const c = chosen ? { x: at(chosen).x + wide(chosen.label) / 2, y: at(chosen).y } : { x: width / 2, y: height / 2 };
    el.scrollTo(c.x - el.clientWidth / 2, c.y - el.clientHeight / 2);
  }, [narrow]); // eslint-disable-line react-hooks/exhaustive-deps
  // A name moved past the picture's edge gives it a new corner: what's in sight stays put.
  const corner = useRef(origin);
  useLayoutEffect(() => {
    frame.current?.scrollBy(corner.current.x - origin.x, corner.current.y - origin.y);
    corner.current = origin;
  }, [origin]);

  // Moves are reported once they settle: a drag as it ends, steps by the arrow keys after a pause.
  const pending = useRef<Record<string, Point>>({});
  const timer = useRef<ReturnType<typeof setTimeout>>(undefined);
  const report = useRef(onNodesMoved);
  report.current = onNodesMoved;
  const settle = () => {
    clearTimeout(timer.current);
    const positions = pending.current;
    pending.current = {};
    if (Object.keys(positions).length) report.current?.(positions);
  };
  // One not yet reported is, if the page is left first.
  useEffect(() => settle, []); // eslint-disable-line react-hooks/exhaustive-deps
  const move = (name: string, to: Point) => {
    pending.current[name] = { x: Math.round(to.x), y: Math.round(to.y) };
    setMoved((now) => ({ ...now, [name]: to }));
  };

  const doing = useRef<Doing>(undefined);
  const dragged = useRef(false);
  const inPicture = (e: PointerEvent): Point => {
    const box = frame.current!.firstElementChild!.getBoundingClientRect();
    return { x: e.clientX - box.left, y: e.clientY - box.top };
  };
  const down = (e: PointerEvent<HTMLDivElement>) => {
    dragged.current = false;
    if (e.button !== 0) return;
    const target = e.target as Element;
    const name = target.closest<HTMLElement>("[data-name]")?.dataset["name"];
    const kind = !name ? "pan" : target.closest("[data-draw]") ? "draw" : "move";
    // By touch the picture scrolls, but for the name chosen, which moves.
    if (e.pointerType !== "mouse" && (kind === "pan" || (kind === "move" && name !== selected))) return;
    const node = placed.find((n) => n.id === name);
    if (kind === "pan") doing.current = { kind, id: "", x: e.clientX, y: e.clientY, left: frame.current!.scrollLeft, top: frame.current!.scrollTop, started: false };
    else if (node) doing.current = { kind, id: node.id, x: e.clientX, y: e.clientY, left: node.x, top: node.y, started: false };
  };
  const drag = (e: PointerEvent<HTMLDivElement>) => {
    const d = doing.current;
    if (!d) return;
    const [dx, dy] = [e.clientX - d.x, e.clientY - d.y];
    if (!d.started) {
      if (Math.abs(dx) + Math.abs(dy) < 4) return;
      d.started = true;
      frame.current!.setPointerCapture(e.pointerId);
    }
    if (d.kind === "pan") frame.current!.scrollTo(d.left - dx, d.top - dy);
    else if (d.kind === "move") move(d.id, { x: Math.max(d.left + dx / spread, (origin.x + 4) / spread), y: Math.max(d.top + dy / spread, (origin.y + 4) / spread) });
    else {
      const n = placed.find((x) => x.id === d.id)!;
      setDrawing({ from: { x: at(n).x + wide(n.label), y: at(n).y + NAME_HEIGHT / 2 }, to: inPicture(e) });
    }
  };
  const up = (e: PointerEvent<HTMLDivElement>) => {
    const d = doing.current;
    doing.current = undefined;
    setDrawing(undefined);
    if (!d?.started) return;
    dragged.current = true;
    if (d.kind === "move") settle();
    if (d.kind === "draw" && e.type === "pointerup") {
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest<HTMLElement>("[data-name]")?.dataset["name"];
      if (over && over !== d.id) onConnect?.(d.id, over);
    }
  };

  const keys = (e: KeyboardEvent<HTMLDivElement>) => {
    const node = placed.find((n) => n.id === (e.target as HTMLElement).dataset["name"]);
    if (e.key === "Escape" && selected) {
      e.preventDefault();
      return onSelect?.(undefined);
    }
    const way = ARROWS[e.key];
    if (!way || !node || e.altKey || e.ctrlKey || e.metaKey) return;
    e.preventDefault();
    if (e.shiftKey) {
      if (!onNodesMoved) return;
      move(node.id, { x: node.x + way.x * 10, y: node.y + way.y * 10 });
      clearTimeout(timer.current);
      timer.current = setTimeout(settle, 400);
      return;
    }
    const next = nearest(node, placed, way);
    if (next) button(next.id)?.focus();
  };

  const look = (x: string): Look => (!selected ? "plain" : x === selected ? "chosen" : near.has(x) ? "near" : "faint");
  const tones = [...new Set(edges.filter((e) => e.directed).map((e) => e.tone ?? "series-1"))];
  return (
    <div
      ref={frame}
      role="group"
      aria-label={label}
      aria-describedby={`${id}-how`}
      className="relative flex h-full w-full cursor-grab overflow-auto overscroll-x-contain active:cursor-grabbing"
      onPointerDown={down}
      onPointerMove={drag}
      onPointerUp={up}
      onPointerCancel={up}
      onClick={(e) => {
        // The click that ends a drag isn't a choice.
        if (dragged.current) return void (dragged.current = false);
        const name = (e.target as Element).closest<HTMLElement>("[data-name]")?.dataset["name"];
        // WebKit doesn't focus a button that's clicked.
        if (name) button(name)?.focus();
        if (name !== selected) onSelect?.(name);
      }}
      onKeyDown={keys}
      onFocus={(e) => {
        const name = (e.target as HTMLElement).dataset["name"];
        if (name) setFocused(name);
      }}
    >
      <div className="relative m-auto shrink-0" style={{ width, height }}>
        <svg aria-hidden width={width} height={height} className="absolute inset-0">
          <defs>
            {tones.map((t) => (
              <marker key={t} id={`${arrow}-${t}`} viewBox="0 0 10 10" refX="9" refY="5" markerWidth="10" markerHeight="10" markerUnits="userSpaceOnUse" orient="auto-start-reverse">
                <path d="M0,0 L10,5 L0,10 z" style={{ fill: `var(--ghw-${t})` }} />
              </marker>
            ))}
          </defs>
          {edges.map((e) => {
            const l = lines.get(e.id);
            if (!l) return null;
            const on = !selected ? "plain" : e.source === selected || e.target === selected ? "near" : "faint";
            return <Line key={e.id} d={l.d} says={e.ariaLabel ?? e.label} tone={e.tone ?? "series-1"} line={e.line ?? "solid"} directed={!!e.directed} look={on} label={labelled ? e.label : undefined} lx={l.label.x} ly={l.label.y} arrow={arrow} />;
          })}
          {drawing && <path d={`M${drawing.from.x},${drawing.from.y} L${drawing.to.x},${drawing.to.y}`} className="stroke-accent" strokeWidth={2} strokeDasharray="4 3" />}
        </svg>
        {placed.map((n) => (
          <Name key={n.id} id={n.id} label={n.label} {...at(n)} width={wide(n.label)} links={counts.get(n.id) ?? 0} look={look(n.id)} tabIndex={n.id === stop ? 0 : -1} size={size} line={!!onConnect} />
        ))}
      </div>
      <p id={`${id}-how`} className="sr-only">
        The arrow keys go to the nearest name. Enter chooses one and says its links, and Escape lets it go. Shift with an arrow key moves it.
      </p>
    </div>
  );
}
