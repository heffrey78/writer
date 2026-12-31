import { PICTURE_DESCRIPTIONS_FILE } from "./picture-descriptions.ts";
import { typesThatAre } from "./fields.ts";
import { canNest, nestingCycles, nestingField } from "./nesting.ts";
import { badItems, CARD_FIELDS, duplicateIds, fieldLabel, holdsText, holdsValue, isEntryItem, isListField, itemId, itemSpan, spansOverlap } from "./entry-fields.ts";
import { fieldTypes, idPrefix, isId, RECORD_PREFIXES, type EntryFieldDef } from "./ids.ts";
import type { FieldDef } from "./kinds.ts";
import { loadBook } from "./load.ts";
import { fileTypesOf, moduleDiagnostics, recordTypesOf } from "./modules.ts";
import { occursOn } from "./recurrence.ts";
import { allRecords, levelLabel, mentions, pieceLevel, picturePath, pictures, sectionsAt, type Book, type FieldValue, type Picture, type RecordRef } from "./model.ts";
import { DONE_FILE } from "./tasks.ts";
import { boundTypes, storyOrder } from "./story-order.ts";
import { sidebarOf, sidebarPages, type SidebarFile } from "./sidebar.ts";
import type { FileSource } from "./source.ts";
import type { Diagnostic, Severity } from "./types.ts";
import { vocabulary } from "./vocabulary.ts";

/** Every diagnostic code, with its severity. docs/format/v3.md documents each one. */
export const RULES: Readonly<Record<string, Severity>> = {
  E_MISSING_FILE: "error",
  E_PARSE: "error",
  E_SCHEMA: "error",
  E_SCHEMA_VERSION: "error",
  E_UNKNOWN_KIND: "error",
  E_OLDER_FORMAT: "error",
  E_ENTITY_TYPE: "error",
  E_UNKNOWN_FOLDER: "error",
  E_DUPLICATE_ID: "error",
  E_ID_PREFIX: "error",
  E_DANGLING_REF: "error",
  E_REF_TYPE: "error",
  E_MISPLACED: "error",
  E_ORDER_MISSING: "error",
  E_ORDER_UNKNOWN: "error",
  E_ORDER_DUPLICATE: "error",
  E_UNKNOWN_REL_TYPE: "error",
  E_REL_ENDPOINT_TYPE: "error",
  E_REL_RANGE: "error",
  E_NESTING_CYCLE: "error",
  W_UNKNOWN_KEY: "warning",
  W_FILENAME_ORDER: "warning",
  W_HARD_WRAP: "warning",
  W_REL_SELF: "warning",
  W_LAYOUT_UNKNOWN: "warning",
  W_MISSING_IMAGE: "warning",
  W_IMAGE_OUTSIDE: "warning",
  W_NOTE_PIN: "warning",
  W_NOTE_COLOR: "warning",
  W_SIDEBAR_UNKNOWN: "warning",
  W_FIELD_VALUE: "warning",
  W_FIELD_CHANGE: "warning",
  W_FIELD_DUPLICATE: "warning",
  W_ENTRY_TIME: "warning",
  W_LINK_RANGE: "warning",
  W_SPAN_TIME: "warning",
  W_CARD_FIELDS: "warning",
  W_ENTRY_BODY: "warning",
  W_JUDGEMENT: "warning",
  W_PICTURE_DESCRIPTION: "warning",
  W_TASK_TICK: "warning",
};

export interface ValidationResult {
  novel: Book;
  diagnostics: Diagnostic[];
  errors: number;
  warnings: number;
}

/** Load and fully validate a novel repository. */
export async function validate(source: FileSource): Promise<ValidationResult> {
  const novel = await loadBook(source);
  const diagnostics = sortDiagnostics([...novel.diagnostics, ...validateBook(novel), ...(await missingImages(novel, source))]);
  const errors = diagnostics.filter((d) => d.severity === "error").length;
  return { novel, diagnostics, errors, warnings: diagnostics.length - errors };
}

/** Cross-reference checks and advisory warnings on a loaded novel. */
export function validateBook(novel: Book): Diagnostic[] {
  if (unreadable(novel)) return [];
  const out: Diagnostic[] = [];
  const push = (severity: Severity, code: string, file: string, message: string, extra: Partial<Diagnostic> = {}) =>
    out.push({ severity, code, file, message, ...extra });

  const records = allRecords(novel);
  const index = new Map<string, RecordRef>();
  for (const r of records) if (!index.has(r.id)) index.set(r.id, r);
  const typeByKey = new Map(novel.entityTypes.map((t) => [t.key, t]));
  // The book's own prefix, its levels' and its pieces' are its kind's; the rest every book shares.
  const { kind } = novel;
  const recordTypes = recordTypesOf(kind);
  const fileTypes = fileTypesOf(kind);
  const recordPrefix = (r: RecordRef) =>
    r.kind === "book" ? kind.prefix : r.kind === "piece" ? kind.piece.prefix : r.kind === "section" ? kind.levels.find((l) => l.key === r.level)?.prefix : (RECORD_PREFIXES[r.kind as keyof typeof RECORD_PREFIXES] ?? [...recordTypes, ...fileTypes].find((t) => t.key === r.kind)?.prefix);
  /** Prefixes a record's ID may still have from before its book was of this kind (a journal kept as a novel's sc_). */
  const formerPrefixes = (r: RecordRef): readonly string[] =>
    (r.kind === "book" ? kind.formerPrefixes : r.kind === "piece" ? kind.piece.formerPrefixes : r.kind === "section" ? kind.levels.find((l) => l.key === r.level)?.formerPrefixes : r.kind === "entity" ? typeByKey.get(r.type!)?.formerPrefixes : undefined) ?? [];
  /** What a mention in prose may name: any entry, or a module's record that may be mentioned (an off-page event). */
  const MENTIONABLE = ["*entity", ...recordTypes.filter((t) => t.mentionable).map((t) => t.key)];
  /** What a record is, in the kind's words: "scene", "chapter", "novel", an entry's type, "event". */
  const describe = (r: RecordRef) =>
    r.kind === "entity" ? r.type! : r.kind === "piece" ? kind.piece.key : r.kind === "section" ? r.level! : r.kind === "book" ? kind.key : r.kind;

  // IDs: duplicates and prefixes.
  for (const r of records) {
    const first = index.get(r.id)!;
    if (first !== r) {
      const where = first.file === r.file ? "earlier in this file" : `in ${first.file}`;
      push("error", "E_DUPLICATE_ID", r.file, `ID ${r.id} is already used ${where}`);
    }
    const expected = r.kind === "entity" ? typeByKey.get(r.type!)?.prefix : recordPrefix(r);
    const actual = idPrefix(r.id);
    if (expected && actual && actual !== expected && !formerPrefixes(r).includes(actual)) {
      push("error", "E_ID_PREFIX", r.file, `${describe(r)} ID ${r.id} should start with "${expected}_"`);
    }
  }

  const builtinTypes = new Set(novel.entityTypes.filter((t) => t.builtin).map((t) => t.key));
  /** Check that `id` names a record of an allowed kind (entity type keys, the kind's piece, "*entity": any entry, "*custom": a custom type's). */
  function ref(id: string | undefined, allowed: string[], file: string, pointer: string, field: string, line?: number) {
    if (id === undefined) return;
    const target = index.get(id);
    const where = line === undefined ? { pointer } : { line };
    if (!target) {
      push("error", "E_DANGLING_REF", file, `${field} refers to ${id}, which does not exist`, where);
      return;
    }
    const what = describe(target);
    const custom = target.kind === "entity" && !builtinTypes.has(what);
    if (!allowed.includes(what) && !(allowed.includes("*entity") && target.kind === "entity") && !(allowed.includes("*custom") && custom)) {
      const wanted = allowed.map((a) => (a === "*entity" ? `an entry of the ${vocabulary(kind).codex.one}` : a === "*custom" ? "an entry of a custom type" : article(a))).join(" or ");
      push("error", "E_REF_TYPE", file, `${field} must be ${wanted}, but ${id} is ${article(describe(target))}`, where);
    }
  }

  // What spans are read by (D32): where each piece and event is in the story, and in the reading order.
  const order = storyOrder(novel);
  const reading = new Map(novel.pieces.map((p, i) => [p.id, i]));
  const bounds = boundTypes(novel);
  /** What a span starts or ends at: a piece, or an event, which nothing can be placed by until it has a time. */
  function bound(id: string | undefined, file: string, pointer: string, field: string) {
    ref(id, bounds, file, pointer, field);
    if (id === undefined || order.has(id)) return;
    const event = novel.entities.find((e) => e.id === id && bounds.includes(e.type));
    if (event) push("warning", "W_SPAN_TIME", file, `${field} names “${event.name}”, which has no time, so it's read as if it weren't there`, { pointer });
  }
  /** Whether a span ends at or before it starts, and whether that's only by when its pieces happen: by reading order it's the right way round. */
  function backwards(since: string | undefined, until: string | undefined): { byTime: boolean } | undefined {
    const place = (o: ReadonlyMap<string, number>, id: string | undefined) => (id === undefined ? undefined : o.get(id));
    const s = place(order, since), u = place(order, until);
    if (s === undefined || u === undefined || u > s) return undefined;
    const from = place(reading, since), to = place(reading, until);
    return { byTime: from !== undefined && to !== undefined && to > from };
  }

  /** A picture in prose must be under /images/, written from the repository root as github.com reads it (D10). */
  function outsideImages(p: Picture, file: string, bodyLine: number) {
    if (picturePath(p.src)) return;
    push("warning", "W_IMAGE_OUTSIDE", file, `The picture “${p.alt || p.src}” isn't in the book's images folder: use /images/<name> (from the repository's root, as github.com reads it)`, { line: bodyLine + p.line - 1 });
  }

  /**
   * Each declared field's entries are of its type, a piece's or a module record's. The own-entities
   * field holds the book's own types only: the kind's have their own fields.
   */
  function fieldRefs(fields: readonly FieldDef[], values: Record<string, unknown>, file: string, at = "") {
    for (const f of fields) {
      const t = f.type;
      const value = values[f.key];
      if (t.kind === "entity") ref(typeof value === "string" ? value : undefined, [t.entityType], file, `${at}/${f.key}`, f.key);
      else if (t.kind === "entities" || t.kind === "own-entities") {
        const allowed = t.kind === "entities" ? [t.entityType] : ["*custom"];
        (Array.isArray(value) ? value : []).forEach((item: unknown, i) => {
          const id = typeof item === "string" ? item : item && typeof item === "object" ? (item as { id?: unknown }).id : undefined;
          if (typeof id === "string") ref(id, allowed, file, `${at}/${f.key}/${i}`, f.key);
        });
      }
    }
  }

  // Sections' values (D23): their level's fields' entries, as a piece's are checked.
  for (const s of novel.allSections) {
    const level = kind.levels.find((l) => l.key === s.level);
    if (level?.fields?.length) fieldRefs(level.fields, s.fields, s.file);
  }

  // Pieces.
  for (const s of novel.allPieces) {
    fieldRefs(novel.kind.fields, s.fields, s.file);
    for (const m of mentions(s.body)) ref(m.id, MENTIONABLE, s.file, "", `Mention "${m.text}"`, s.bodyLine + m.line - 1);
    for (const p of pictures(s.body)) outsideImages(p, s.file, s.bodyLine);
    for (const line of hardWrappedLines(s.body)) {
      push("warning", "W_HARD_WRAP", s.file, "Paragraph continues on the next line; keep each paragraph on one line", { line: s.bodyLine + line - 1 });
    }
  }

  // A type's field declarations (D18): each key once, and an entry field naming a type there is.
  const declared = (t: (typeof novel.entityTypes)[number]): string | undefined => {
    if (!t.builtin) {
      const i = (novel.config?.entity_types ?? []).findIndex((x) => x?.key === t.key);
      return i < 0 ? undefined : `/entity_types/${i}/fields`;
    }
    return novel.config?.entity_fields?.[t.key] !== undefined ? `/entity_fields/${t.key}` : undefined;
  };
  for (const t of novel.entityTypes) {
    const at = declared(t);
    // The kind's own defaults are its data, checked by its tests; only what the book declares is reported here.
    if (at === undefined) continue;
    const seen = new Set<string>();
    (t.fields ?? []).forEach((f, j) => {
      if (seen.has(f.key)) push("error", "E_SCHEMA", novel.manifest, `${t.label} has two fields “${f.key}”`, { pointer: `${at}/${j}` });
      seen.add(f.key);
      (fieldTypes(f) ?? []).forEach((type, k) => {
        if (!typeByKey.has(type)) push("error", "E_ENTITY_TYPE", novel.manifest, `${t.label}'s field “${f.key}” names entries of a type there isn't, “${type}”`, { pointer: `${at}/${j}/type${typeof f.type === "string" ? "" : `/${k}`}` });
      });
    });
    // What its entries are within (D30): one field at most, holding one entry of the type itself. Read from
    // book.yaml as written: a declaration that can't nest is loaded without it.
    const written: unknown = t.builtin ? novel.config?.entity_fields?.[t.key] : novel.config?.entity_types?.find((x) => x?.key === t.key)?.fields;
    const nesting = nestingField(novel, t.key);
    (Array.isArray(written) ? written : []).forEach((d: unknown, j) => {
      const f = d as { key?: unknown; nests?: unknown } | null;
      if (f?.nests !== true || f.key === nesting?.key) return;
      const why = nesting && canNest((t.fields ?? []).find((x) => x.key === f.key) ?? { holds: "text" }, t.key) ? `${t.label} has “${nesting.key}” for that already` : `it must hold one entry, of type “${t.key}”, and not change over the book`;
      push("error", "E_SCHEMA", novel.manifest, `${t.label}'s field “${String(f.key)}” can't say what its entries are within (nests): ${why}`, { pointer: `${at}/${j}/nests` });
    });
    // A card shows four fields at most (#396): those past the fourth ticked aren't on it.
    const onCard = (t.fields ?? []).map((f, j) => [f, j] as const).filter(([f]) => f.card);
    for (const [f, j] of onCard.slice(CARD_FIELDS))
      push("warning", "W_CARD_FIELDS", novel.manifest, `${t.label}'s card shows ${CARD_FIELDS} fields at most, and “${fieldLabel(f)}” comes after them, so it isn't shown`, { pointer: `${at}/${j}/card` });
  }

  /**
   * An entry's fields (D18): an entry its declared fields name exists and is of the field's type; a list
   * of IDs names entries that exist; a value not what its field holds is a warning, so a hand edit never
   * stops a book opening.
   */
  const typeLabel = (key: string) => typeByKey.get(key)?.label;
  /**
   * A value against its field (D18, D28): not what it holds is a warning, item by item for a list, so
   * one stray item doesn't hide the rest; an entries list naming an entry twice is a warning; the
   * entries it names are checked as references.
   */
  function fieldValue(e: (typeof novel.entities)[number], f: EntryFieldDef | undefined, value: FieldValue, at: string, name: string) {
    if (f && !holdsValue(f, value)) {
      if (Array.isArray(value) && isListField(f)) {
        for (const i of badItems(f, value)) push("warning", "W_FIELD_VALUE", e.file, `${name}.${i} is ${JSON.stringify(value[i])}, but ${fieldLabel(f)} holds ${holdsText(f, typeLabel, vocabulary(kind).piece.one)}`, { pointer: `${at}/${i}` });
      } else push("warning", "W_FIELD_VALUE", e.file, `${name} is ${JSON.stringify(value)}, but ${fieldLabel(f)} holds ${holdsText(f, typeLabel, vocabulary(kind).piece.one)}`, { pointer: at });
    }
    if (f?.holds === "entries") for (const id of duplicateIds(value, order, f.item)) push("warning", "W_FIELD_DUPLICATE", e.file, `${name} names ${id} more than once`, { pointer: at });
    // The piece it names (D31: the one that dramatizes an event).
    if (f?.holds === "piece" && typeof value === "string" && isId(value)) return ref(value, [kind.piece.key], e.file, at, name);
    // Only what names an entry is a reference: a text list's words aren't, even ones shaped like IDs.
    if (f && f.holds !== "entry" && f.holds !== "entries") return;
    // A list link's items' own spans (D29): from a piece or an event there is, ending after they start.
    if (f?.holds === "entries" && Array.isArray(value))
      value.forEach((x: unknown, i) => {
        if (!isEntryItem(x)) return;
        const { since, until } = itemSpan(x, f.item);
        bound(since, e.file, `${at}/${i}/since`, `${name}.${i}.since`);
        bound(until, e.file, `${at}/${i}/until`, `${name}.${i}.until`);
        if (backwards(since, until)) push("warning", "W_LINK_RANGE", e.file, `${name}.${i} ends (until ${until}) at or before it starts (since ${since}) in the story`, { pointer: `${at}/${i}` });
      });
    const allowed = f ? [...(fieldTypes(f) ?? ["*entity"])] : ["*entity"];
    if (Array.isArray(value)) value.forEach((x: unknown, i) => { const id = itemId(x); if (id !== undefined && isId(id)) ref(id, allowed, e.file, `${at}/${i}${typeof x === "string" ? "" : "/id"}`, name); });
    else if (f?.holds === "entry" && typeof value === "string" && isId(value)) ref(value, allowed, e.file, at, name);
  }
  function entryFields(e: (typeof novel.entities)[number]) {
    const decls = new Map<string, EntryFieldDef>((typeByKey.get(e.type)?.fields ?? []).map((f) => [f.key, f]));
    for (const [key, value] of Object.entries(e.fields)) fieldValue(e, decls.get(key), value, `/fields/${key}`, `fields.${key}`);
    // Its changes over the book (#140): from a piece or an event there is, of a field that changes, once per piece.
    const at = new Set<string>();
    (e.changes ?? []).forEach((c, i) => {
      const where = `/changes/${i}`;
      bound(c.since, e.file, `${where}/since`, "changes.since");
      const f = decls.get(c.field);
      if (!f?.changes) push("warning", "W_FIELD_CHANGE", e.file, `${f ? fieldLabel(f) : `“${c.field}”`} changes at ${c.since}, but ${f ? "it isn't" : "the type doesn't declare it as"} a field that can change`, { pointer: `${where}/field` });
      if (at.has(`${c.field}\0${c.since}`)) push("warning", "W_FIELD_CHANGE", e.file, `${c.field} changes twice at ${c.since}: the later one is read`, { pointer: where });
      at.add(`${c.field}\0${c.since}`);
      if (c.value === null) return;
      fieldValue(e, f, c.value, `${where}/value`, `changes.${i}.value`);
    });
  }

  // Bible entries: their fields, and mentions in notes.
  for (const e of novel.entities) {
    entryFields(e);
    // A time is an event's (D31): on any other type's entry nothing reads it.
    const type = typeByKey.get(e.type);
    if (type?.is !== "happening")
      for (const key of ["when", "duration"] as const)
        if (e[key] !== undefined) push("warning", "W_ENTRY_TIME", e.file, `${e.name} has a time (${key}), but its type, ${type?.label ?? e.type}, isn't one of events`, { pointer: `/${key}` });
    // An entry has no notes of its own (D20): text left in its file, kept and shown, until it's moved into a note about it.
    if (e.body.trim()) push("warning", "W_ENTRY_BODY", e.file, `${e.name} has notes in its file; ${vocabulary(novel.kind).entity.a}'s notes are the book's notes about it now: run writer migrate to move them`, { line: e.bodyLine });
    for (const m of mentions(e.body)) ref(m.id, MENTIONABLE, e.file, "", `Mention "${m.text}"`, e.bodyLine + m.line - 1);
    for (const p of pictures(e.body)) outsideImages(p, e.file, e.bodyLine);
  }

  // A two-way link (D29) is written in one end's file: the same pair written at both, over a shared span, is said twice.
  const byId = new Map(novel.entities.map((e) => [e.id, e]));
  for (const e of novel.entities)
    for (const f of typeByKey.get(e.type)?.fields ?? []) {
      if (!f.symmetric || f.holds !== "entries" || !Array.isArray(e.fields[f.key])) continue;
      (e.fields[f.key] as readonly unknown[]).forEach((x, i) => {
        const other = byId.get(itemId(x) ?? "");
        if (!other || other.id === e.id || other.id < e.id) return;
        const back = other.fields[f.key];
        const theirs = typeByKey.get(other.type)?.fields?.find((g) => g.key === f.key)?.symmetric && Array.isArray(back) ? back : [];
        if (theirs.some((y) => itemId(y) === e.id && spansOverlap(itemSpan(x, f.item), itemSpan(y, f.item), order)))
          push("warning", "W_FIELD_DUPLICATE", e.file, `${e.name} and ${other.name} each say they're ${fieldLabel(f)} the other: a two-way link is written in one of their files`, { pointer: `/fields/${f.key}/${i}` });
      });
    }

  // Entries within each other (D30): each cycle once, at the first entry in it.
  for (const cycle of nestingCycles(novel)) {
    const [e] = cycle as [(typeof cycle)[number]];
    const f = nestingField(novel, e.type)!;
    const said = cycle.length === 1 ? `${e.name} is within itself` : `${[...cycle, e].map((x) => x.name).join(" is within ")}`;
    push("error", "E_NESTING_CYCLE", e.file, `${said}: change “${fieldLabel(f)}” in one of them`, { pointer: `/fields/${f.key}` });
  }

  // The modules' records: files of their own with prose.
  for (const r of novel.moduleRecords) {
    const type = recordTypes.find((t) => t.key === r.type);
    if (!type) continue;
    fieldRefs(type.fields(kind), r.fields, r.file, "");
    for (const key of type.pieceLinks ?? []) ref(typeof r.fields[key] === "string" ? r.fields[key] : undefined, [kind.piece.key], r.file, `/${key}`, key);
    for (const m of mentions(r.body)) ref(m.id, MENTIONABLE, r.file, "", `Mention "${m.text}"`, r.bodyLine + m.line - 1);
    for (const pic of pictures(r.body)) outsideImages(pic, r.file, r.bodyLine);
  }
  // Notes (D12): their mentions, and what they became: a piece, an event, or a module's record.
  for (const n of novel.notes) {
    ref(n.became, [...recordTypes.map((t) => t.key), ...typesThatAre(novel, "happening"), kind.piece.key], n.file, "/became", "became");
    n.scenes.forEach((id, i) => ref(id, [kind.piece.key], n.file, `/scenes/${i}`, "scenes"));
    n.pinned.forEach((id, i) => {
      ref(id, [kind.piece.key], n.file, `/pinned/${i}`, "pinned");
      if (!n.scenes.includes(id)) push("warning", "W_NOTE_PIN", n.file, `Pinned in ${id}, which isn't one of the note's ${vocabulary(kind).piece.many}`, { pointer: `/pinned/${i}` });
    });
    for (const m of mentions(n.body)) ref(m.id, MENTIONABLE, n.file, "", `Mention "${m.text}"`, n.bodyLine + m.line - 1);
    for (const pic of pictures(n.body)) outsideImages(pic, n.file, n.bodyLine);
  }

  // Tasks (D26): what they're about, and the mentions in their prose.
  for (const t of novel.tasks) {
    ref(t.piece, [kind.piece.key], t.file, "/piece", "piece");
    t.entries.forEach((id, i) => ref(id, ["*entity"], t.file, `/entries/${i}`, "entries"));
    for (const m of mentions(t.body)) ref(m.id, MENTIONABLE, t.file, "", `Mention "${m.text}"`, t.bodyLine + m.line - 1);
    for (const pic of pictures(t.body)) outsideImages(pic, t.file, t.bodyLine);
  }
  // The log's ticks: each of a repeating task there is, on one of its days. One that isn't is harmless, so a warning.
  const taskById = new Map(novel.tasks.map((t) => [t.id, t]));
  for (const ticks of Object.values(novel.ticks)) {
    for (const tick of ticks) {
      const task = taskById.get(tick.task);
      const warn = (message: string) => push("warning", "W_TASK_TICK", DONE_FILE, message, { line: tick.line });
      if (!task) warn(`Ticks ${tick.task}, which isn't one of the book's tasks`);
      else if (!task.repeat || task.due === undefined) warn(`Ticks ${tick.task} on ${tick.on}, but it doesn't repeat: a one-off task is ticked done in its own file`);
      else if (!occursOn(task.repeat, task.due, tick.on, task.until)) warn(`Ticks ${tick.task} on ${tick.on}, which isn't one of its days`);
    }
  }

  // Relationship types.
  const relTypes = new Map<string, (typeof novel.relationshipTypes)[number]>();
  novel.relationshipTypes.forEach((t, i) => {
    if (relTypes.has(t.key)) push("error", "E_SCHEMA", novel.manifest, `Relationship type "${t.key}" is defined twice`, { pointer: `/relationship_types/${i}` });
    else relTypes.set(t.key, t);
    for (const k of [...(t.from_types ?? []), ...(t.to_types ?? [])]) {
      if (!typeByKey.has(k)) push("error", "E_ENTITY_TYPE", novel.manifest, `Relationship type "${t.key}" refers to unknown entity type "${k}"`, { pointer: `/relationship_types/${i}` });
    }
  });

  // The sidebar's arrangement (#63): a group or page this kind doesn't have is harmless, but probably a typo.
  // Only when it has the schema's shape: E_SCHEMA says what's wrong with one that hasn't.
  const sidebar = novel.config?.sidebar;
  const keyList = (v: unknown): v is string[] => Array.isArray(v) && v.every((k) => typeof k === "string");
  const shaped = (s: unknown): s is SidebarFile =>
    typeof s === "object" && s !== null && (!("groups" in s) || (typeof s.groups === "object" && s.groups !== null && Object.values(s.groups).every(keyList))) && (!("hidden" in s) || keyList(s.hidden));
  if (shaped(sidebar)) {
    const groupKeys = new Set(sidebarOf(kind).map((g) => g.key));
    const pages = new Set(sidebarPages(kind));
    const unknown = (key: string, pointer: string, what: string) => push("warning", "W_SIDEBAR_UNKNOWN", novel.manifest, `The sidebar names ${what} “${key}”, which ${vocabulary(kind).book.a} doesn't have`, { pointer });
    for (const [group, list] of Object.entries(sidebar.groups ?? {})) {
      if (!groupKeys.has(group)) unknown(group, `/sidebar/groups/${group}`, "a group");
      list.forEach((p, i) => !pages.has(p) && unknown(p, `/sidebar/groups/${group}/${i}`, "a page"));
    }
    (sidebar.hidden ?? []).forEach((p, i) => !pages.has(p) && unknown(p, `/sidebar/hidden/${i}`, "a page"));
    (keyList(sidebar.bar) ? sidebar.bar : []).forEach((p, i) => !pages.has(p) && unknown(p, `/sidebar/bar/${i}`, "a page"));
  }

  // Diagram layouts: positions for records that no longer exist are harmless, but stale.
  for (const [name, layout] of Object.entries(novel.layouts)) {
    for (const id of Object.keys(layout.nodes ?? {})) {
      if (!index.has(id)) push("warning", "W_LAYOUT_UNKNOWN", "diagrams/layouts.yaml", `Layout "${name}" places ${id}, which isn't in the book`, { pointer: `/layouts/${name}/nodes/${id}` });
    }
  }

  // Relationships.
  for (const r of novel.relationships) {
    const p = `/relationships/${r.index}`;
    ref(r.from, ["*entity"], r.file, `${p}/from`, "from");
    ref(r.to, ["*entity"], r.file, `${p}/to`, "to");
    bound(r.since, r.file, `${p}/since`, "since");
    bound(r.until, r.file, `${p}/until`, "until");
    if (r.from === r.to) push("warning", "W_REL_SELF", r.file, `Relationship ${r.id} connects ${r.from} to itself`, { pointer: p });

    const type = relTypes.get(r.type);
    if (!type) {
      push("error", "E_UNKNOWN_REL_TYPE", r.file, `Relationship type "${r.type}" is not defined in ${novel.manifest}`, { pointer: `${p}/type` });
    } else {
      for (const [end, allowed] of [["from", type.from_types], ["to", type.to_types]] as const) {
        const target = index.get(r[end]);
        if (allowed?.length && target?.kind === "entity" && !allowed.includes(target.type!)) {
          push("error", "E_REL_ENDPOINT_TYPE", r.file,
            `"${r.type}" relationships need ${end} to be ${allowed.join(" or ")}, but ${r[end]} is a ${target.type}`, { pointer: `${p}/${end}` });
        }
      }
    }
    // One that's backwards only by when its pieces happen (D32: it ends at a flashback) was right before
    // spans were read by that, so it's a warning: it holds nowhere, but the book still opens and compiles.
    const range = backwards(r.since, r.until);
    if (range)
      push(range.byTime ? "warning" : "error", range.byTime ? "W_LINK_RANGE" : "E_REL_RANGE", r.file, `Relationship ${r.id} ends (until ${r.until}) at or before it starts (since ${r.since})${range.byTime ? " in the story" : ""}`, { pointer: p });
  }

  // Cosmetic NN- prefixes against reading order.
  const checkPrefixes = (items: { dir?: string; file: string }[], kind: string) =>
    items.forEach((item, i) => {
      const path = item.dir ?? item.file;
      const name = path.slice(path.lastIndexOf("/") + 1);
      const n = /^(\d+)-/.exec(name)?.[1];
      if (n !== undefined && Number(n) !== i + 1) {
        push("warning", "W_FILENAME_ORDER", path, `${kind} "${name}" is number ${i + 1} in reading order`);
      }
    });
  // The top level's folders, then level by level what each section holds, outermost first.
  const [top] = novel.levels;
  if (top) checkPrefixes(sectionsAt(novel, top), `${levelLabel(novel, top)} folder`);
  for (const level of novel.levels) {
    for (const section of sectionsAt(novel, level)) {
      const inner = novel.sections.filter((c) => c.parentId === section.id);
      if (level === pieceLevel(novel)) checkPrefixes(novel.pieces.filter((p) => p.sectionId === section.id), `${kind.piece.label} file`);
      else if (inner.length) checkPrefixes(inner, `${levelLabel(novel, inner[0]!.level)} folder`);
    }
  }

  // The checks of the kind's modules.
  out.push(...moduleDiagnostics(novel));
  return out;
}

/**
 * Pictures named by the cover and the bible's entries that aren't in the repository. Found by listing
 * their folders rather than reading them: images can be large, and aren't text.
 */
async function missingImages(novel: Book, source: FileSource): Promise<Diagnostic[]> {
  if (unreadable(novel)) return [];
  const listings = new Map<string, Promise<Set<string>>>();
  const exists = (path: string) => {
    const slash = path.lastIndexOf("/");
    const dir = slash < 0 ? "" : path.slice(0, slash);
    if (!listings.has(dir)) listings.set(dir, source.list(dir).then((entries) => new Set(entries.filter((e) => !e.dir).map((e) => e.name))));
    return listings.get(dir)!.then((names) => names.has(path.slice(slash + 1)));
  };
  // Pictures in prose (D10) by the line they're on; a path outside images/ is W_IMAGE_OUTSIDE's.
  const inProse = (body: string, file: string, bodyLine: number) =>
    pictures(body).flatMap((p) => {
      const path = picturePath(p.src);
      return path ? [{ path, file, line: bodyLine + p.line - 1, what: `The picture “${p.alt || path}”` }] : [];
    });
  const wanted: { path: string; file: string; pointer?: string; line?: number; what: string }[] = [
    ...(novel.config?.cover ? [{ path: novel.config.cover, file: novel.manifest, pointer: "/cover", what: "The cover" }] : []),
    ...novel.entities.flatMap((e) => (e.image ? [{ path: e.image, file: e.file, pointer: "/image", what: `${e.name}'s picture` }] : [])),
    ...novel.allPieces.flatMap((s) => inProse(s.body, s.file, s.bodyLine)),
    ...novel.entities.flatMap((e) => inProse(e.body, e.file, e.bodyLine)),
    ...novel.moduleRecords.flatMap((r) => inProse(r.body, r.file, r.bodyLine)),
    ...novel.notes.flatMap((n) => inProse(n.body, n.file, n.bodyLine)),
    ...novel.tasks.flatMap((t) => inProse(t.body, t.file, t.bodyLine)),
    // The pictures modules' files show (a mood board's, #206).
    ...novel.moduleFiles.flatMap((f) => f.pictures.map((path) => ({ path, file: f.file, what: `A picture on “${f.title}”` }))),
    // The pictures described apart (D36).
    ...novel.pictureDescriptions.map((d) => ({ path: d.picture, file: PICTURE_DESCRIPTIONS_FILE, line: d.line, what: `The picture described as “${d.description}”` })),
  ];
  const out: Diagnostic[] = [];
  for (const w of wanted) {
    // A path that isn't a plain repository path is the schema's to report.
    if (/^\/|\\|(^|\/)\.\.?(\/|$)/.test(w.path)) continue;
    if (await exists(w.path)) continue;
    out.push({ severity: "warning", code: "W_MISSING_IMAGE", file: w.file, ...(w.pointer ? { pointer: w.pointer } : {}), ...(w.line ? { line: w.line } : {}), message: `${w.what}, ${w.path}, isn't in the repository` });
  }
  return out;
}

/**
 * 1-based body lines that continue a prose paragraph from the previous line
 * without an intentional break (trailing backslash or two spaces).
 */
export function hardWrappedLines(body: string): number[] {
  const lines = body.split("\n");
  const out: number[] = [];
  let fenced = false;
  let reported = false;
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]!;
    if (/^\s{0,3}(```|~~~)/.test(line)) {
      fenced = !fenced;
      continue;
    }
    if (fenced || line.trim() === "") {
      reported = false;
      continue;
    }
    const prev = lines[i - 1];
    if (!reported && prev !== undefined && isProse(prev) && isProse(line) && !/(\\| {2,})$/.test(prev)) {
      out.push(i + 1);
      reported = true;
    }
  }
  return out;
}

function isProse(line: string): boolean {
  if (line.trim() === "") return false;
  return !/^\s{0,3}([#>|<]|[-*+]\s|\d+[.)]\s|(=+|-+|\*{3,}|_{3,})\s*$)/.test(line);
}


function article(word: string): string {
  return /^[aeiou]/.test(word) ? `an ${word}` : `a ${word}`;
}

/** Sort diagnostics by file, then line/pointer, keeping errors before warnings within a file. */
export function sortDiagnostics(ds: Diagnostic[]): Diagnostic[] {
  return [...ds].sort((a, b) =>
    (a.file ?? "").localeCompare(b.file ?? "") ||
    (a.severity === b.severity ? 0 : a.severity === "error" ? -1 : 1) ||
    (a.line ?? 0) - (b.line ?? 0) ||
    (a.pointer ?? "").localeCompare(b.pointer ?? ""));
}

/** Whether a book couldn't be read at all: a format older (1 or 2) or newer than this build's, or a kind it doesn't ship. */
export function unreadable(book: Book): boolean {
  return book.diagnostics.some((d) => d.code === "E_OLDER_FORMAT" || d.code === "E_SCHEMA_VERSION" || d.code === "E_UNKNOWN_KIND");
}
