/*
 * Where the Relationships picture puts each name (#543): linked ones near each other, none over
 * another. Only arithmetic and square roots, on names taken in the order of their IDs, so a book is
 * laid out the same in the app, on the CLI and in its Action, whatever engine runs it.
 */

export interface Point {
  x: number;
  y: number;
}

/** A name to place: its box is as wide as its words, as near as can be told without a font. */
export interface Named {
  id: string;
  label: string;
}

/** A name's size in the picture, and the height of its box. */
export const NAME_SIZE = 13;
export const NAME_HEIGHT = 26;
export const nameWidth = (label: string) => Math.ceil([...label].reduce((w, c) => w + (c >= "\u1100" ? NAME_SIZE + 0.5 : 7.4), 0)) + 18;

/** Links few enough that each says its kind on its line; past this a key says it, and the names sit closer. */
export const FEW_LINKS = 12;

/** Clear space kept around a name: beside it and above it. */
const GAP_X = 10;
const GAP_Y = 11;

interface Box extends Point {
  id: string;
  w: number;
}

const over = (a: Box, b: Box, gx = GAP_X, gy = GAP_Y) => Math.abs(a.x - b.x) < (a.w + b.w) / 2 + gx && Math.abs(a.y - b.y) < NAME_HEIGHT + gy;

/** The nearest free place to a box's own, looked for in growing rings around it. */
function free(box: Box, others: readonly Box[]): void {
  if (!others.some((o) => over(box, o))) return;
  const { x, y } = box;
  for (let ring = 1; ; ring++) {
    let best: { x: number; y: number; far: number } | undefined;
    for (let i = -ring; i <= ring; i++) {
      for (let j = -ring; j <= ring; j++) {
        if (Math.abs(i) !== ring && Math.abs(j) !== ring) continue;
        const at = { ...box, x: x + i * 24, y: y + j * 14 };
        const far = (i * 24) ** 2 + (j * 14) ** 2;
        if ((!best || far < best.far) && !others.some((o) => over(at, o))) best = { x: at.x, y: at.y, far };
      }
    }
    if (best) {
      box.x = best.x;
      box.y = best.y;
      return;
    }
  }
}

/** Linked names pulled together and every name pushed from the rest, around (0, 0). */
function settle(boxes: Box[], pairs: readonly (readonly [number, number])[], roomy: boolean): void {
  const n = boxes.length;
  if (n < 2) return;
  // The room each name has: wide and low, as names are.
  const area = roomy ? 26_000 : 9_600;
  const width = Math.sqrt(n * area * 2.3);
  const height = width / 2;
  // A sunflower's spiral: each a golden angle on from the last (its cosine and sine, written out).
  const [cos, sin] = [-0.7373688780783197, 0.6754902942615238];
  let [ux, uy] = [1, 0];
  boxes.forEach((b, i) => {
    const r = Math.sqrt((i + 0.5) / n) / 2;
    b.x = ux * r * width;
    b.y = uy * r * height;
    [ux, uy] = [ux * cos - uy * sin, ux * sin + uy * cos];
  });
  const k = Math.sqrt(area);
  // Fewer steps the more names there are, so a very large book still opens at once.
  const steps = Math.max(40, Math.min(500, Math.floor(3_000_000 / (n * n))));
  for (let t = 0; t < steps; t++) {
    const most = 60 * (1 - t / steps) + 1;
    const push = boxes.map(() => ({ x: 0, y: 0 }));
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        // Measured with x squeezed, so what's spread wide counts as near as what's stacked.
        const dx = (boxes[i]!.x - boxes[j]!.x) * 0.5;
        const dy = boxes[i]!.y - boxes[j]!.y;
        const f = (k * k * 0.35) / (dx * dx + dy * dy + 1);
        push[i]!.x += dx * f;
        push[i]!.y += dy * f;
        push[j]!.x -= dx * f;
        push[j]!.y -= dy * f;
      }
    }
    for (const [a, b] of pairs) {
      const dx = boxes[a]!.x - boxes[b]!.x;
      const dy = boxes[a]!.y - boxes[b]!.y;
      const f = (Math.sqrt(dx * dx + dy * dy) / k) * 0.5;
      push[a]!.x -= dx * f;
      push[a]!.y -= dy * f;
      push[b]!.x += dx * f;
      push[b]!.y += dy * f;
    }
    boxes.forEach((b, i) => {
      const p = push[i]!;
      // Toward the middle a little, so parts with no link between them stay together.
      p.x -= b.x * 0.06;
      p.y -= b.y * 0.12;
      const by = Math.sqrt(p.x * p.x + p.y * p.y) + 0.1;
      const s = Math.min(by, most) / by;
      b.x += p.x * s;
      b.y += p.y * s;
    });
  }
  // Made to fill its room, whatever shape it settled in, then the names moved off each other.
  const [x0, x1] = [Math.min(...boxes.map((b) => b.x)), Math.max(...boxes.map((b) => b.x))];
  const [y0, y1] = [Math.min(...boxes.map((b) => b.y)), Math.max(...boxes.map((b) => b.y))];
  const [sx, sy] = [x1 - x0 > 1 ? (width * 0.86) / (x1 - x0) : 1, y1 - y0 > 1 ? (height * 0.66) / (y1 - y0) : 1];
  for (const b of boxes) {
    b.x = (b.x - x0) * sx;
    b.y = (b.y - y0) * sy;
  }
  const [gx, gy] = roomy ? [90, 54] : [GAP_X, GAP_Y];
  for (let t = 0; t < steps; t++) {
    let any = false;
    for (let i = 0; i < n; i++) {
      for (let j = i + 1; j < n; j++) {
        const [a, b] = [boxes[i]!, boxes[j]!];
        if (!over(a, b, gx, gy)) continue;
        any = true;
        const ox = (a.w + b.w) / 2 + gx - Math.abs(a.x - b.x);
        const oy = NAME_HEIGHT + gy - Math.abs(a.y - b.y);
        if (ox < oy * 1.5) {
          const s = ((a.x < b.x ? -1 : 1) * (ox + 0.5)) / 2;
          a.x += s;
          b.x -= s;
        } else {
          const s = ((a.y < b.y ? -1 : 1) * (oy + 0.5)) / 2;
          a.y += s;
          b.y -= s;
        }
      }
    }
    if (!any) break;
  }
}

/**
 * Each name's place, its box's top left corner, in whole pixels. Those placed by hand are where they
 * were put; with any of those, the rest go beside the names they're linked to. With none, linked
 * names settle together from (0, 0), and those with no link stand in rows beneath.
 */
export function layout(names: readonly Named[], saved: Readonly<Record<string, Point>>, links: readonly (readonly [string, string])[] = []): Map<string, Point> {
  const boxes = names
    .map((n): Box => ({ id: n.id, w: nameWidth(n.label), x: 0, y: 0 }))
    .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
  const index = new Map(boxes.map((b, i) => [b.id, i]));
  const seen = new Set<string>();
  const pairs: [string, string][] = [];
  for (const [a, b] of links) {
    const pair: [string, string] = a < b ? [a, b] : [b, a];
    if (a === b || !index.has(a) || !index.has(b) || seen.has(pair.join(" "))) continue;
    seen.add(pair.join(" "));
    pairs.push(pair);
  }
  pairs.sort((a, b) => (a.join(" ") < b.join(" ") ? -1 : 1));
  const linked = new Set(pairs.flat());
  const put: Box[] = [];
  const round = (b: Box) => {
    b.x = Math.round(b.x - b.w / 2) + b.w / 2;
    b.y = Math.round(b.y - NAME_HEIGHT / 2) + NAME_HEIGHT / 2;
  };
  const place = (b: Box) => {
    round(b);
    free(b, put);
    put.push(b);
  };
  const byHand = boxes.filter((b) => saved[b.id]);
  let rest: Box[];
  if (byHand.length) {
    for (const b of byHand) {
      b.x = saved[b.id]!.x + b.w / 2;
      b.y = saved[b.id]!.y + NAME_HEIGHT / 2;
      put.push(b);
    }
    // One at a time, each beside those it's linked to that have a place already.
    const waiting = boxes.filter((b) => !saved[b.id] && linked.has(b.id));
    const placed = new Set(byHand.map((b) => b.id));
    while (waiting.length) {
      const near = (b: Box) => pairs.flatMap(([a, c]) => (a === b.id && placed.has(c) ? [c] : c === b.id && placed.has(a) ? [a] : []));
      const next = Math.max(0, waiting.findIndex((b) => near(b).length));
      const [b] = waiting.splice(next, 1) as [Box];
      const by = near(b).map((id) => boxes[index.get(id)!]!);
      const around = by.length ? by : put;
      b.x = around.reduce((s, o) => s + o.x, 0) / around.length;
      b.y = around.reduce((s, o) => s + o.y, 0) / around.length + 60;
      place(b);
      placed.add(b.id);
    }
    rest = boxes.filter((b) => !saved[b.id] && !linked.has(b.id));
  } else {
    const together = boxes.filter((b) => linked.has(b.id));
    const at = new Map(together.map((b, i) => [b.id, i]));
    settle(together, pairs.map(([a, b]) => [at.get(a)!, at.get(b)!] as const), pairs.length <= FEW_LINKS);
    for (const b of together) place(b);
    rest = boxes.filter((b) => !linked.has(b.id));
  }
  // Rows beneath, as wide as the picture.
  const left = put.length ? Math.min(...put.map((b) => b.x - b.w / 2)) : 0;
  const right = put.length ? Math.max(...put.map((b) => b.x + b.w / 2)) : 0;
  const wide = Math.max(right - left, 640);
  let y = put.length ? Math.max(...put.map((b) => b.y)) + NAME_HEIGHT + 34 : NAME_HEIGHT / 2;
  let x = left;
  for (const b of rest) {
    if (x > left && x + b.w > left + wide) {
      x = left;
      y += NAME_HEIGHT + GAP_Y + 1;
    }
    b.x = x + b.w / 2;
    b.y = y;
    round(b);
    put.push(b);
    x += b.w + GAP_X + 1;
  }
  const corner = (b: Box) => (saved[b.id] ? { x: saved[b.id]!.x, y: saved[b.id]!.y } : { x: Math.round(b.x - b.w / 2), y: Math.round(b.y - NAME_HEIGHT / 2) });
  const out = new Map(boxes.map((b) => [b.id, corner(b)]));
  // Begun at (0, 0), where nothing was placed by hand to say otherwise.
  if (!byHand.length && out.size) {
    const x0 = Math.min(...[...out.values()].map((p) => p.x));
    const y0 = Math.min(...[...out.values()].map((p) => p.y));
    for (const p of out.values()) {
      p.x -= x0;
      p.y -= y0;
    }
  }
  return out;
}

/** A line of the picture, ready to draw: a curve between two names' boxes, and where its label goes. */
export interface GraphLine {
  id: string;
  d: string;
  label: Point;
}

/** A label's size on a line, and its box's height. */
export const LABEL_SIZE = 11;
export const LABEL_HEIGHT = 18;
export const labelWidth = (label: string) => Math.ceil(label.length * LABEL_SIZE * 0.56) + 10;

const round = (n: number) => Math.round(n * 10) / 10;

/** Where the line from a name's centre toward (x, y) leaves its box. */
function leaves(c: Point & { w: number }, x: number, y: number): [number, number] {
  const dx = x - c.x;
  const dy = y - c.y;
  if (!dx && !dy) return [c.x, c.y];
  const s = Math.min(Math.abs((c.w / 2 + 3) / (dx || 1e-9)), Math.abs((NAME_HEIGHT / 2 + 3) / (dy || 1e-9)));
  return [c.x + dx * s, c.y + dy * s];
}

/**
 * The lines between names, by the names' centres: several between the same two are fanned out, each
 * clear of the others whichever way it points. A label sits at its line's middle, or as near it as
 * keeps clear of the names and the labels before it.
 */
export function graphLines(centres: ReadonlyMap<string, Point & { w: number }>, edges: readonly { id: string; source: string; target: string; label: string }[], labelled: boolean): GraphLine[] {
  const pairs = new Map<string, string[]>();
  const pair = (e: { source: string; target: string }) => (e.source < e.target ? `${e.source} ${e.target}` : `${e.target} ${e.source}`);
  for (const e of edges) {
    const list = pairs.get(pair(e));
    if (list) list.push(e.id);
    else pairs.set(pair(e), [e.id]);
  }
  const taken = labelled ? [...centres.values()].map((c) => ({ x: c.x, y: c.y, w: c.w, h: NAME_HEIGHT })) : [];
  return edges.flatMap((e): GraphLine[] => {
    const a = centres.get(e.source);
    const b = centres.get(e.target);
    if (!a || !b) return [];
    const ids = pairs.get(pair(e))!;
    const offset = (ids.indexOf(e.id) - (ids.length - 1) / 2) * (labelled ? 28 : 10) * (e.source < e.target ? 1 : -1);
    const dx = b.x - a.x;
    const dy = b.y - a.y;
    const len = Math.sqrt(dx * dx + dy * dy) || 1;
    // The curve's peak is half its control point's distance from the straight line.
    const cx = (a.x + b.x) / 2 + (-dy / len) * offset * 2;
    const cy = (a.y + b.y) / 2 + (dx / len) * offset * 2;
    const [sx, sy] = leaves(a, cx, cy);
    const [tx, ty] = leaves(b, cx, cy);
    const on = (t: number): Point => ({ x: (1 - t) * (1 - t) * sx + 2 * t * (1 - t) * cx + t * t * tx, y: (1 - t) * (1 - t) * sy + 2 * t * (1 - t) * cy + t * t * ty });
    let label = on(0.5);
    if (labelled) {
      const w = labelWidth(e.label);
      label = [0.5, 0.42, 0.58, 0.34, 0.66, 0.26, 0.74].map(on).find((p) => !taken.some((o) => Math.abs(o.x - p.x) < (o.w + w) / 2 && Math.abs(o.y - p.y) < (o.h + LABEL_HEIGHT) / 2)) ?? label;
      taken.push({ ...label, w, h: LABEL_HEIGHT });
    }
    return [{ id: e.id, d: `M${round(sx)},${round(sy)} Q${round(cx)},${round(cy)} ${round(tx)},${round(ty)}`, label: { x: round(label.x), y: round(label.y) } }];
  });
}
