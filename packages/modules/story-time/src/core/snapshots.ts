import { fieldFiltersText, vocabulary, type Book, type EntryFieldFilter } from "@writer/core";
import { draw } from "@writer/core/snapshots";
import { columnEnds, eventCount, timelineLayout } from "./folds.ts";
import { eventNouns, itemWords } from "./time.ts";
import { defaultLanes, filteredTimeline, itemTitle, jump, lanesOf, laneType, timeline, when, type LaneMode } from "./timeline.ts";

/* The timeline's snapshots (D14, #30): in Mermaid, which github.com draws, and as SVG, drawn as the app draws it. */

const { colours: C, font: FONT, esc, cut, width, svg, ordinal, round: r } = draw;

/** Mermaid's timeline uses ":" between a period and its events, so a colon in a label is written as "∶". */
const tl = (s: string) => s.replace(/:/g, "∶").replace(/#/g, "No.");

/** An export's title with its filter (#365) named: "Dates (Faction: The Watch)". Unfiltered, as it was. */
const named = (book: Book, title: string, mode: LaneMode, fields: readonly EntryFieldFilter[]) => {
  const type = fields.length ? laneType(book, mode) : undefined;
  return type ? `${title} (${fieldFiltersText(book, type, fields)})` : title;
};

/**
 * The timeline in Mermaid: each moment in story time with what happens then, the book's position and
 * flashbacks noted, and a stretch of events as how many there are, unless it's in `open`. Exported
 * filtered, only what's in the lanes of `mode` that pass `fields`.
 */
export function timelineMermaid(novel: Book, mode: LaneMode = defaultLanes(novel.kind), fields: readonly EntryFieldFilter[] = [], open: ReadonlySet<string> = new Set()): string {
  const t = filteredTimeline(novel, timeline(novel, mode), mode, fields);
  const lines = ["timeline", `  title ${named(novel, vocabulary(novel.kind).time.One, mode, fields)}`];
  let period = "";
  let events: string[] = [];
  const flush = () => period && lines.push(`  ${tl(period)} : ${events.map(tl).join(" : ")}`);
  for (const { fold, item } of timelineLayout(novel, t, mode, open).columns) {
    if (fold) {
      flush();
      period = "";
      events = [];
      lines.push(`  ${tl(fold.label)} : ${tl(eventCount(novel, fold.items))}`);
      continue;
    }
    const what =
      item.kind === "scene"
        ? `${item.scene.title} (${ordinal(novel.pieces.indexOf(item.scene) + 1)} in the book${t.flashbacks.has(item.scene.id) ? ", a flashback" : ""})`
        : `${itemTitle(item)} (${itemWords(novel, item).aside})`;
    const at = when(item);
    if (at === period) events.push(what);
    else {
      flush();
      period = at;
      events = [what];
    }
  }
  flush();
  if (!t.items.length) lines.push(`  No times yet : Give ${vocabulary(novel.kind).piece.many} a time in their details`);
  return lines.join("\n") + "\n";
}

const SLOT = 136;
const LANE_H = 54;

/** The timeline as drawn in the app: story time in lanes (by point of view, for a novel), long stretches of events folded unless they're in `open`, joined to reading order below. */
export function timelineSvg(novel: Book, mode: LaneMode = defaultLanes(novel.kind), fields: readonly EntryFieldFilter[] = [], open: ReadonlySet<string> = new Set()): string {
  const t = filteredTimeline(novel, timeline(novel, mode), mode, fields);
  const title = named(novel, `The book ${vocabulary(novel.kind).time.in}, and in reading order`, mode, fields);
  if (!t.items.length) return svg(novel, 420, 60, title, `<text x="20" y="36" ${FONT} font-size="13" fill="${C.muted}">${esc(nothingTimed(novel))}</text>\n`);
  const head = 150;
  const top = 44;
  const axisH = 50;
  const lanesY = top + axisH;
  const { columns, lanes, columnOf } = timelineLayout(novel, t, mode, open);
  const linksY = lanesY + lanes.length * LANE_H;
  const linksH = 70;
  const readY = linksY + linksH;
  const reading = novel.pieces.filter((s) => t.storyRank.has(s.id));
  const w = head + columns.length * SLOT + 20;
  const readSlot = (columns.length * SLOT) / Math.max(1, reading.length);
  const h = readY + 34 + 16;
  let b = `<text x="20" y="26" ${FONT} font-size="14" font-weight="600" fill="${C.ink}">${esc(title)}</text>\n`;
  b += `<text x="20" y="${top + 26}" ${FONT} font-size="11" fill="${C.muted}">${esc(vocabulary(novel.kind).time.One)}</text>\n`;
  columns.forEach((c, i) => {
    const x = head + i * SLOT;
    if (c.fold) b += `<rect x="${x}" y="${top}" width="${SLOT}" height="${linksY - top}" fill="${C.accentSoft}" fill-opacity="0.5"/>\n`;
    b += `<line x1="${x}" y1="${top}" x2="${x}" y2="${linksY}" stroke="${C.rule}"/>\n`;
    // "Day 3, 18:30 (3 Mar 2024)": the day on one line, the date under it.
    const [first, second] = c.fold ? [c.fold.label, eventCount(novel, c.fold.items)] : when(c.item).split(" (");
    b += `<text x="${x + 6}" y="${top + (second ? 27 : 32)}" ${FONT} font-size="10.5" fill="${C.muted}">${esc(cut(first!, 22))}${second ? `<tspan x="${x + 6}" dy="12">${esc(cut(second.replace(/\)$/, ""), 22))}</tspan>` : ""}</text>\n`;
    const prev = columns[i - 1];
    if (prev) {
      const gap = jump(columnEnds(prev).last.at, columnEnds(c).first.at);
      if (gap && gap !== "same time") b += `<rect x="${x - width(gap, 10) / 2 - 4}" y="${top + 2}" width="${width(gap, 10) + 8}" height="15" rx="3" fill="${C.accentSoft}"/><text x="${x}" y="${top + 13}" text-anchor="middle" ${FONT} font-size="10" fill="${C.ink}">${esc(gap)}</text>\n`;
    }
  });
  lanes.forEach((lane, k) => {
    const y = lanesY + k * LANE_H;
    b += `<line x1="20" y1="${y}" x2="${w - 20}" y2="${y}" stroke="${C.rule}"/>\n<text x="20" y="${y + 30}" ${FONT} font-size="12.5" font-weight="600" fill="${C.ink}">${esc(cut(lane.name, 18))}</text>\n`;
    columns.forEach(({ fold, item }, i) => {
      if (fold) {
        const here = fold.items.filter((x) => lanesOf(novel, x, mode).includes(lane.id));
        if (here.length) b += `<text x="${head + i * SLOT + SLOT / 2}" y="${y + 31}" text-anchor="middle" ${FONT} font-size="11" fill="${C.muted}">${esc(cut(eventCount(novel, here), 22))}</text>\n`;
        return;
      }
      if (!lanesOf(novel, item, mode).includes(lane.id)) return;
      const x = head + i * SLOT + 6;
      const flashback = item.kind === "scene" && t.flashbacks.has(item.scene.id);
      const event = item.kind !== "scene";
      b += `<rect x="${x}" y="${y + 7}" width="${SLOT - 12}" height="40" rx="6" fill="${event ? C.paper : C.paper}" stroke="${flashback ? C.warn : event ? C.muted : C.rule}" stroke-width="${flashback ? 2 : 1}"${event ? ` stroke-dasharray="4 3"` : ""}/>\n`;
      b += `<text x="${x + 8}" y="${y + 24}" ${FONT} font-size="11.5" font-weight="600"${event ? ` font-style="italic"` : ""} fill="${C.ink}">${esc(cut(itemTitle(item), 19))}</text>\n`;
      const sub = item.kind === "scene" ? (flashback ? `${ordinal(novel.pieces.indexOf(item.scene) + 1)} · flashback` : `${ordinal(novel.pieces.indexOf(item.scene) + 1)} in the book`) : itemWords(novel, item).aside;
      b += `<text x="${x + 8}" y="${y + 39}" ${FONT} font-size="10" fill="${flashback ? C.warn : C.muted}">${esc(sub)}</text>\n`;
    });
  });
  b += `<line x1="20" y1="${linksY}" x2="${w - 20}" y2="${linksY}" stroke="${C.rule}"/>\n`;
  reading.forEach((scene, rIdx) => {
    const k = columnOf.get(scene.id)!;
    const flashback = t.flashbacks.has(scene.id);
    b += `<line x1="${head + k * SLOT + SLOT / 2}" y1="${linksY}" x2="${r(head + rIdx * readSlot + readSlot / 2)}" y2="${readY}" stroke="${flashback ? C.warn : C.rule}" stroke-width="${flashback ? 2.5 : 1.5}"/>\n`;
    b += `<text x="${r(head + rIdx * readSlot + 4)}" y="${readY + 20}" ${FONT} font-size="10.5" fill="${flashback ? C.warn : C.ink}">${esc(cut(`${rIdx + 1}. ${scene.title}`, Math.floor(readSlot / 6.2)))}</text>\n`;
  });
  b += `<line x1="20" y1="${readY}" x2="${w - 20}" y2="${readY}" stroke="${C.rule}"/>\n<text x="20" y="${readY + 20}" ${FONT} font-size="11" fill="${C.muted}">Reading order</text>\n`;
  return svg(novel, w, h, title, b);
}

const fence = (s: string) => "```mermaid\n" + s + "```\n";

/** "No scene or event has a time yet.": the pieces, and what else the book places in story time. */
export function nothingTimed(book: Book): string {
  const others = eventNouns(book).map((w) => w.one);
  return `No ${[vocabulary(book.kind).piece.one, ...others].join(" or ")} has a time yet.`;
}

/** The timeline's diagram for the book's diagrams/ folder, and its section of their README. */
export function timelineSnapshots(book: Book) {
  const hasTimes = timeline(book, defaultLanes(book.kind)).items.length > 0;
  return {
    files: hasTimes ? ([["diagrams/timeline.svg", timelineSvg(book)]] as const) : [],
    readme: [
      "## Timeline",
      "",
      ...(hasTimes
        ? [`When things happen in the ${vocabulary(book.kind).subject}, next to where they come in the book.`, "", fence(timelineMermaid(book)), `![The book ${vocabulary(book.kind).time.in}, and in reading order](timeline.svg)`]
        : [nothingTimed(book)]),
      "",
    ],
  };
}
