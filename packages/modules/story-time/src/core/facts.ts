import { fieldsOfType, itemId, listOf, typesThatAre, vocabulary, type Book, type Piece } from "@writer/core";
import { pieceInstant, itemWords, roughlyApart, storyTimeline, type StoryInstant } from "./time.ts";
import { itemTitle } from "./timeline.ts";

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;

/** A stretch of story time, as read: "40 min", "8 h 10 min", "3 days", "2 years". */
export function readableSpan(ms: number): string {
  if (ms < HOUR) return `${Math.round(ms / MINUTE)} min`;
  if (ms < DAY) {
    const h = Math.floor(ms / HOUR);
    const m = Math.round((ms % HOUR) / MINUTE);
    return m ? `${h} h ${m} min` : `${h} h`;
  }
  if (ms < 365 * DAY) {
    const d = Math.round(ms / DAY);
    return `${d} day${d === 1 ? "" : "s"}`;
  }
  const y = Math.round(ms / (365 * DAY));
  return `${y} year${y === 1 ? "" : "s"}`;
}

/**
 * What story time says about a piece, among its facts (heffrey78/gh-writer#154): how it sits against
 * the piece before, and an event (an entry, or another module's off-page one) right before or after it.
 */
export function timeFacts(novel: Book, scene: Piece): string[] {
  const scenes = novel.pieces;
  const at = scenes.findIndex((s) => s.id === scene.id);
  // An event it was written from, or that says it happens here (its field that holds a piece).
  const facts = novel.entities.flatMap((e) => (typesThatAre(novel, "happening").includes(e.type) && fieldsOfType(novel, e.type).some((f) => f.holds === "piece" && e.fields[f.key] === scene.id) ? [`Shows the event “${e.name}”.`] : []));
  // Against the latest point the story had reached before it (the scene before, or after a
  // flashback the one it went back from), on the same scale.
  const here = pieceInstant(novel, scene);
  if (!here) return facts;
  let latest: (StoryInstant & { title: string }) | undefined;
  for (const before of scenes.slice(0, at)) {
    const then = pieceInstant(novel, before);
    if (then && then.dated === here.dated && (!latest || then.end >= latest.end)) latest = { title: before.title, ...then };
  }
  // One dated only by its year or its month (D31): the years or months between, and nothing within the same one.
  const rough = latest && roughlyApart(latest, here);
  if (latest && rough !== undefined) {
    if (rough) facts.push(here.start < latest.start ? `A flashback: ${rough} before “${latest.title}”.` : `${rough} after “${latest.title}”.`);
  } else if (latest) {
    if (here.start < latest.start) facts.push(`A flashback: ${readableSpan(latest.start - here.start)} before “${latest.title}”.`);
    else if (here.start < latest.end) facts.push(`Overlaps “${latest.title}” ${vocabulary(novel.kind).time.in}.`);
    else if (here.start === latest.end) facts.push(`Follows straight on from “${latest.title}”.`);
    else facts.push(`${readableSpan(here.start - latest.end)} after “${latest.title}”.`);
  }

  // An event right before or after it in story time, with no scene between, unless it's the
  // one this piece dramatizes (heffrey78/gh-writer#165).
  const items = storyTimeline(novel).items;
  const i = items.findIndex((x) => x.kind === "scene" && x.scene.id === scene.id);
  const neighbour = (j: number) => {
    const x = items[j];
    if (!x || x.kind === "scene" || x.at.dated !== here.dated) return undefined;
    if (x.kind === "record" ? Object.values(x.record.fields).includes(scene.id) : Object.values(x.entry.fields).some((v) => listOf(v).some((one) => itemId(one) === scene.id))) return undefined;
    return { title: itemTitle(x), what: itemWords(novel, x), ...x.at };
  };
  const before = neighbour(i - 1);
  const after = neighbour(i + 1);
  const roughly = (x: NonNullable<ReturnType<typeof neighbour>>, side: "after" | "before") => {
    const apart = roughlyApart(x, here);
    if (apart) facts.push(`${apart} ${side} the ${x.what.one} “${x.title}”.`);
    return apart !== undefined;
  };
  if (before && !roughly(before, "after")) {
    if (here.start < before.end) facts.push(`During the ${before.what.one} “${before.title}”.`);
    else if (here.start === before.end) facts.push(`Straight after the ${before.what.one} “${before.title}”.`);
    else facts.push(`${readableSpan(here.start - before.end)} after the ${before.what.one} “${before.title}”.`);
  }
  if (after && !roughly(after, "before")) facts.push(after.start <= here.end ? `The ${after.what.one} “${after.title}” begins during it.` : `${readableSpan(after.start - here.end)} before the ${after.what.one} “${after.title}”.`);
  return facts;
}
