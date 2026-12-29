import { boundName, spanAside, storyOrder, bookLinks, borrowedBy, changesOverBook, fieldKindKey, namesType, idsIn, isEntryItem, isListField, itemDetails, itemId, listOf, fieldsDifferingAt, fieldGroups, lendersTo, pieceName, readFrontMatter, reverseFields, fieldLabel, fieldsAt, fieldsOfType, fieldText, typePlural, uniqueId, vocabulary, type Book, type Entity, type EntryFieldDef, type FieldChange, type FieldGroup, type FieldValue, type ListItem } from "@writer/core";
import { X } from "lucide-react";
import { ApiError } from "@writer/client";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from "react";
import { Link } from "react-router";
import { api } from "../api.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Picker, type PickerItem } from "../ui/picker.tsx";
import { LinkSays, useLinkMenus } from "./add-link.tsx";
import { linkRowsOf, type LinkRow } from "./link-rows.ts";
import { ListEditor } from "./list-editor.tsx";
import { rebased, relinked } from "./reverse-links.ts";
import { fieldEdit } from "./table-columns.ts";
import { saidByPath } from "./within.tsx";
import { boundEvents, boundNoun, sceneItems } from "./pickers.ts";
import { listRows, listValue, type ListRow } from "./list-items.ts";
import { AddButton, EditorButtons, EditorFrame, FieldRows, PencilButton, readField, type InPlace } from "./profile.tsx";

/*
 * An entry's fields on its profile (#138, #163): those its type declares, in order, each edited with a
 * control for what it holds (an entry from a picker of that type's, with New … there), and empty ones
 * offered as Add…, written to the file only once filled. Fields the entry has of its own follow under
 * Other, named and edited as before.
 */

type Fields = Record<string, FieldValue>;

/** A heading's row of numbers (the six abilities) reads as tiles, side by side (D22: the app's layout, not the format's). */
const isTiles = (g: FieldGroup): boolean => g.heading !== undefined && g.fields.length >= 3 && g.fields.every((f) => f.holds === "number");

interface Props {
  novelId: string;
  novel: Book;
  entity: Entity;
  place: InPlace;
  /** Save the entry's fields, or its changes at pieces, as they are to be: resolves once saved, throws to say why it couldn't be. */
  save: (changes: { fields?: Fields; changes?: FieldChange[] | null }) => Promise<unknown>;
  compact?: boolean;
  /** The piece the profile is read at (#140), or none: the whole book, each field's latest value. */
  at: string | undefined;
  onAt: (at: string | undefined) => void;
  /** The level of its "Other" heading: under the entry's name, h2 where that's the page's h1. */
  heading?: "h2" | "h3";
  /** What follows the fields: the Links section, given how to draw the rows of the entry's own lists of links (#458). */
  children?: (fieldRow: FieldRow) => ReactNode;
}

/** A declared field's row: with `shown`, that in place of its value. */
type FieldRow = (f: EntryFieldDef, tile: boolean, shown?: ReactNode) => ReactNode;

/** A field shown in the Links section, not among the entry's fields: a list of entries (#458). One entry (a home) is a field like others. */
const isLinkList = (f: EntryFieldDef) => f.holds === "entries";

export function EntryFields({ novelId, novel, entity, place, save, compact, at, onAt, heading: Sub = "h3", children }: Props) {
  const change = (fields: Fields) => save({ fields });
  const w = vocabulary(novel.kind);
  const readAtId = useId();
  const declared = fieldsOfType(novel, entity.type);
  const reading = fieldsAt(novel, entity, at);
  const changes = entity.changes ?? [];
  const order = storyOrder(novel);
  const title = (id: string) => boundName(novel, id);
  /** A field's changes in story order (D32; those from what isn't in it last). */
  const changesOf = (key: string) => changes.filter((c) => c.field === key).sort((a, b) => (order.get(a.since) ?? Infinity) - (order.get(b.since) ?? Infinity));
  /**
   * A changing field's new value, as the profile is read: at a piece, from that piece on; over the whole
   * book, its latest (its last change's, or the start's when it has none). Other fields, the start's.
   */
  const setValue = (f: EntryFieldDef, v: FieldValue | undefined) => {
    if (!f.changes) return change(withValue(f.key, v));
    if (at !== undefined) return save({ changes: [...changes.filter((c) => !(c.field === f.key && c.since === at)), { field: f.key, value: v ?? null, since: at }] });
    const last = changesOf(f.key).at(-1);
    if (!last) return change(withValue(f.key, v));
    return save({ changes: changes.map((c) => (c === last ? { ...c, value: v ?? null } : c)) });
  };
  const changing = declared.some((f) => f.changes) || changes.length > 0;
  // What reading it at a piece does (#286): nothing, until something of it changes; at a piece, the
  // values there that aren't the latest, marked on their rows and named in the "As of" line.
  const changesAnything = changesOverBook(novel, entity);
  const [asked, setAsked] = useState(false);
  const quiet = changing && !changesAnything && !asked;
  const events = useMemo(() => (changing ? boundEvents(novel) : []), [novel, changing]);
  const picker = useRef<HTMLSelectElement>(null);
  useEffect(() => {
    if (asked) picker.current?.focus();
  }, [asked]);
  const differing = at === undefined ? [] : fieldsDifferingAt(novel, entity, at);
  const latestOf = new Map(differing.map((d) => [d.key, d.latest]));
  const labelOf = (key: string) => {
    const f = declared.find((x) => x.key === key);
    return f ? fieldLabel(f) : key.replace(/_/g, " ");
  };
  const own = Object.entries(entity.fields).filter(([k]) => !declared.some((f) => f.key === k));
  const keys = [...declared.map((f) => f.key), ...own.map(([k]) => k)];
  /** The fields with `key` set to `value`, or taken off (undefined); a new key goes last, as in the file. */
  const withValue = (key: string, value: FieldValue | undefined): Fields => {
    const next = { ...entity.fields };
    if (value === undefined) delete next[key];
    else next[key] = value;
    return next;
  };
  /** The fields with the entry's own field at `at` changed, renamed or removed, in their order. */
  const withOwn = (name: string, to: [string, FieldValue] | undefined): Fields => {
    const entries = Object.entries(entity.fields);
    const at = entries.findIndex(([k]) => k === name);
    if (at < 0) return to ? { ...entity.fields, [to[0]]: to[1] } : entity.fields;
    if (to) entries.splice(at, 1, to);
    else entries.splice(at, 1);
    return Object.fromEntries(entries);
  };

  const groups = fieldGroups(declared.filter((f) => !isLinkList(f) && !saidByPath(novel, entity, f.key)));
  /** A declared field's row: its label, its value or Add…, its changes; as a tile, its label over its value. */
  const fieldRow: FieldRow = (f, tile, instead) => {
    const value = reading.fields[f.key];
    const from = reading.from[f.key];
    const part = `field:${f.key}`;
    const label = fieldLabel(f);
    const history = at === undefined ? changesOf(f.key) : [];
    const differs = latestOf.has(f.key);
    const latest = latestOf.get(f.key);
    const hint = !f.changes ? undefined : at !== undefined ? `From “${title(at)}” on` : history.length ? `Its latest value, from “${title(history.at(-1)!.since)}”` : `From the start of the ${w.book.one}`;
    return (
      <div
        key={f.key}
        data-tile={tile || undefined}
        data-differs={differs || undefined}
        className={cn(
          // Marked by a bar as well as by its words below, never by colour alone.
          differs && cn("border-l-4 border-accent", !tile && "pl-0.5"),
          tile
            ? cn("group grid content-start justify-items-center gap-0.5 rounded-md border border-rule bg-paper px-1 py-1.5 text-center", place.editing === part && "col-span-full justify-items-stretch text-left")
            : cn("group -mx-1.5 flex items-baseline gap-2.5 rounded-md px-1.5", compact ? "py-0.5" : "py-1"),
        )}
      >
        <dt className={cn("text-[13px] text-muted", tile ? "max-w-full truncate text-xs" : cn("shrink-0", compact ? "w-24" : "w-32"))}>{label}</dt>
        <dd className={cn("grid min-w-0 gap-0.5", tile ? "max-w-full" : "flex-1")}>
          <div className={cn("flex min-w-0 items-baseline gap-1", tile && place.editing !== part && "justify-center text-base font-medium tabular-nums")}>
            {place.editing === part ? (
              <ValueEditor novelId={novelId} novel={novel} self={entity.id} place={place} field={f} value={value} hint={hint} onSave={(v) => setValue(f, v)} />
            ) : instead !== undefined ? (
              <>
                {instead}
                {value !== undefined && <PencilButton place={place} part={part} label={label.toLowerCase()} />}
              </>
            ) : value === undefined ? (
              <button ref={place.trigger(part)} type="button" onClick={() => place.start(part)} aria-label={`Add ${label.toLowerCase()}`} className="rounded px-1 text-[13px] text-muted hover:bg-paper hover:text-ink">
                Add…
              </button>
            ) : (
              <>
                <span className={cn("min-w-0 break-words whitespace-pre-line", !tile && "flex-1")}>
                  {shown(novelId, novel, f, value)}
                  {from && <span className="text-[13px] text-muted"> · from “{title(from)}”</span>}
                </span>
                <PencilButton place={place} part={part} label={label.toLowerCase()} />
              </>
            )}
          </div>
          {differs && place.editing !== part && (
            <p className="text-[13px] text-muted">
              <span className="font-medium text-ink">Differs here.</span> Latest: {latest === undefined ? "nothing" : readField(latest, novel, f)}
            </p>
          )}
          {history.length > 0 && place.editing !== part && (
            <ul aria-label={`Changes of ${label.toLowerCase()}`} className="grid gap-0.5 text-[13px] text-muted">
              {history.map((c, i) => (
                <li key={`${c.since}:${String(c.value)}`} className="flex items-center gap-1">
                  <span className="min-w-0 flex-1">
                    From “{title(c.since)}”{spanAside(novel, { since: c.since, until: history[i + 1]?.since })}: {c.value === null ? "nothing" : readField(c.value, novel, f)}
                  </span>
                  <button
                    type="button"
                    onClick={() => void save({ changes: changes.filter((x) => x !== c) })}
                    aria-label={`Remove the change of ${label.toLowerCase()} at “${title(c.since)}”`}
                    className="rounded p-0.5 hover:bg-paper hover:text-ink"
                  >
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </dd>
      </div>
    );
  };

  return (
    <>
    <div className="grid gap-1">
      {quiet && (
        // One line until something of it changes (#458); it opens to the picker, the focus in it.
        <button type="button" data-read-at onClick={() => setAsked(true)} className="justify-self-start rounded py-1 text-left text-[13px] text-muted hover:text-ink">
          As of {at === undefined ? "the latest" : `“${title(at)}”`}…
        </button>
      )}
      {changing && !quiet && (
        <div className="flex flex-wrap items-center gap-2 pb-1">
          <label htmlFor={readAtId} className="text-[13px] text-muted">
            As of
          </label>
          <select ref={picker} id={readAtId} data-read-at value={at ?? ""} onChange={(e) => onAt(e.target.value || undefined)} className="h-7 max-w-full min-w-0 rounded-md border border-rule bg-raised px-1.5 text-[13px]">
            <option value="">The latest</option>
            {novel.pieces.map((p) => (
              <option key={p.id} value={p.id}>
                {p.title ? pieceName(novel, p) : `Untitled ${w.piece.one}`}
              </option>
            ))}
            {/* A change may start at an event as well (D32): the entry as it was once that had happened. */}
            {events.length > 0 && (
              <optgroup label="Events">
                {events.map((x) => (
                  <option key={x.id} value={x.id}>
                    {x.name}
                  </option>
                ))}
              </optgroup>
            )}
          </select>
        </div>
      )}
      {changing && !quiet && (
        // Always in the page, so a screen reader hears the line change as another piece is picked.
        <div role="status" aria-live="polite" data-as-of className="text-[13px] empty:hidden">
          {at !== undefined ? (
            <p>
              <span className="font-medium">As of “{title(at)}”</span>
              {": "}
              {differing.length
                ? `${differing.map((d) => labelOf(d.key)).join(", ")} ${differing.length === 1 ? "differs" : "differ"} from the latest, marked below.`
                : "nothing here differs from the latest."}
            </p>
          ) : null}
          {!changesAnything && (
            <p className="text-muted">
              Nothing of {entity.name} changes over the {w.book.one} yet. To set a change, show it as of {boundNoun(novel)} and edit a field: its new value holds from then on.
            </p>
          )}
        </div>
      )}
      {groups.map((g) => {
        const tiles = isTiles(g);
        return (
          <section key={g.heading ?? ""} aria-label={g.heading} className={cn(g.heading && "grid gap-1 pt-2")}>
            {g.heading && <Sub className="text-xs font-semibold tracking-wide text-muted uppercase">{g.heading}</Sub>}
            <dl aria-label={g.heading ?? "Fields"} className={tiles ? "grid grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))] gap-1.5" : "grid gap-0.5"}>
              {g.fields.map((f) => fieldRow(f, tiles))}
            </dl>
          </section>
        );
      })}
      {borrowedBy(novel, entity, at).map((b) => (
        <BorrowedFrom key={b.field.key} novelId={novelId} novel={novel} borrowed={b} compact={compact} Sub={Sub} />
      ))}
      {own.length > 0 && (
        <>
          {declared.length > 0 && <Sub className="pt-2 text-xs font-semibold tracking-wide text-muted uppercase">Other</Sub>}
          <FieldRows
            fields={own}
            compact={compact}
            names={novel}
            value={(key, value) =>
              place.editing === `field:${key}` ? (
                <FieldEditor place={place} name={key} value={value} others={keys.filter((k) => k !== key)} onSave={(to) => change(withOwn(key, to))} />
              ) : (
                <>
                  <span className="flex-1">{readField(value, novel)}</span>
                  {/* A list of entries its type doesn't declare is edited in the file, not as a line of text. */}
                  {!Array.isArray(value) && <PencilButton place={place} part={`field:${key}`} label={key.replace(/_/g, " ")} />}
                </>
              )
            }
          />
        </>
      )}
      {place.editing === "field:" ? (
        <FieldEditor place={place} name="" value="" others={keys} onSave={(to) => change(withOwn("", to))} />
      ) : (
        <AddButton place={place} part="field:">
          Add a field
        </AddButton>
      )}
    </div>
    {children?.(fieldRow)}
    </>
  );
}

/** The choice's Other…, in its list: not a value anyone writes. */
const OTHER = "\u0000other";

/**
 * The values borrowed from the entry a field names (#214), those it has, in its type's groups: the
 * abilities as tiles. On a card (`card`), the tiles are small enough for the six to share a row.
 */
export function BorrowedValues({ novel, borrowed: b, compact, card }: { novel: Book; borrowed: ReturnType<typeof borrowedBy>[number]; compact?: boolean | undefined; card?: boolean }) {
  const filled = b.fields.filter((f) => f.value !== undefined);
  return fieldGroups(filled.map((f) => f.def)).map((g) => {
    const tiles = isTiles(g);
    return (
      <dl
        key={g.heading ?? ""}
        aria-label={g.heading ? `${g.heading}, from ${b.from.name}` : `From ${b.from.name}`}
        className={tiles ? cn("grid gap-1.5", card ? "grid-cols-[repeat(auto-fill,minmax(2.5rem,1fr))]" : "grid-cols-[repeat(auto-fill,minmax(4.5rem,1fr))]") : "grid gap-0.5"}
      >
        {g.fields.map((def) => {
          const value = filled.find((f) => f.def === def)!.value!;
          return tiles ? (
            <div key={def.key} data-tile className={cn("grid justify-items-center gap-0.5 rounded-md border border-dashed border-rule px-1 text-center", card ? "py-1" : "py-1.5")}>
              <dt className="max-w-full truncate text-xs text-muted">{fieldLabel(def)}</dt>
              <dd className={cn("font-medium tabular-nums", card ? "text-sm" : "text-base")}>{readField(value, novel)}</dd>
            </div>
          ) : (
            <div key={def.key} className={cn("-mx-1.5 flex items-baseline gap-2.5 px-1.5", compact || card ? "py-0.5" : "py-1")}>
              <dt className={cn("shrink-0 text-[13px] text-muted", compact || card ? "w-24" : "w-32")}>{fieldLabel(def)}</dt>
              <dd className="min-w-0 flex-1 break-words">{readField(value, novel)}</dd>
            </div>
          );
        })}
      </dl>
    );
  });
}

/**
 * The values an entry borrows from the entry a field names (#214): an NPC's abilities, armor class, hit
 * points and speed from its stat block, read only, marked as the monster's, edited on the monster.
 */
function BorrowedFrom({ novelId, novel, borrowed: b, compact, Sub }: { novelId: string; novel: Book; borrowed: ReturnType<typeof borrowedBy>[number]; compact: boolean | undefined; Sub: "h2" | "h3" }) {
  const heading = useId();
  const type = novel.entityTypes.find((t) => t.key === b.from.type);
  const filled = b.fields.filter((f) => f.value !== undefined);
  return (
    <section aria-labelledby={heading} data-borrowed={b.field.key} className="grid gap-1 pt-2">
      <Sub id={heading} className="text-xs font-semibold tracking-wide text-muted uppercase">
        From its {b.label.toLowerCase()}: {b.from.name}
      </Sub>
      {filled.length ? (
        <BorrowedValues novel={novel} borrowed={b} compact={compact} />
      ) : (
        <p className="text-[13px] text-muted">Nothing written on it yet.</p>
      )}
      <p className="text-[13px] text-muted">
        The {type ? type.label.toLowerCase() : "entry"}'s, written on{" "}
        <Link to={`/novels/${novelId}/bible/${b.from.id}`} className="text-accent underline decoration-accent/35 underline-offset-[3px] hover:decoration-accent">
          {b.from.name}
        </Link>
        .
      </p>
    </section>
  );
}

/** A piece a field names (D31), as a link to it; as written where there's none of that ID. */
function PieceLink({ novelId, novel, id }: { novelId: string; novel: Book; id: string }) {
  const piece = novel.allPieces.find((p) => p.id === id);
  if (!piece) return <>{id}</>;
  return (
    <Link to={`/novels/${novelId}/scene/${id}`} className="text-accent underline decoration-accent/35 underline-offset-[3px] hover:decoration-accent">
      “{piece.title}”
    </Link>
  );
}

/** A value as the profile reads it: an entry it names as a link to it, a list as links, each with its details (“ (leader)”). */
function shown(novelId: string, novel: Book, f: EntryFieldDef, value: FieldValue): ReactNode {
  if (f.holds === "piece" && typeof value === "string") return <PieceLink novelId={novelId} novel={novel} id={value} />;
  if ((f.holds !== "entry" && f.holds !== "entries") || typeof value === "number" || typeof value === "boolean") return readField(value, novel, f);
  return listOf(value).map((item, i) => {
    const id = itemId(item) ?? String(item);
    const details = f.holds === "entries" ? itemDetails(f.item, item) : "";
    return (
      <span key={`${id}-${i}`}>
        {i > 0 && ", "}
        <EntryLink novelId={novelId} novel={novel} id={id} />
        {details && <span className="text-muted">{details}</span>}
      </span>
    );
  });
}

function EntryLink({ novelId, novel, id }: { novelId: string; novel: Book; id: string }) {
  const named = novel.entities.find((e) => e.id === id);
  // Text where an ID was meant, or an entry since deleted: as written (the validator says which).
  if (!named) return <>{id}</>;
  return (
    <Link to={`/novels/${novelId}/bible/${id}`} className="text-accent underline decoration-accent/35 underline-offset-[3px] hover:decoration-accent">
      {named.name}
    </Link>
  );
}

/** The entries a field may name: those of its type, or (several types, or none: every entry) grouped by type. */
function entryItems(novel: Book, f: EntryFieldDef, except: string): PickerItem[] {
  const one = typeof f.type === "string";
  return novel.entities
    .filter((e) => e.id !== except && namesType(f, e.type))
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => ({ value: e.id, label: e.name, keywords: e.aliases, ...(one ? {} : { group: typePlural(novel.entityTypes.find((t) => t.key === e.type) ?? { label: e.type }) }) }));
}

/**
 * A declared field's value edited in place, with a control for what it holds: a line or lines of text,
 * a number, yes or no, one of its options, an entry or entries from a picker. Emptied, the field comes
 * off the entry. Enter (or Save) saves, Escape leaves it as it was.
 */
function ValueEditor({
  novelId,
  novel,
  self,
  place,
  field: f,
  value,
  hint,
  onSave,
}: {
  novelId: string;
  novel: Book;
  /** The entry whose field it is: not offered as its own faction or home. */
  self: string;
  place: InPlace;
  field: EntryFieldDef;
  value: FieldValue | undefined;
  /** Where the value holds from, for a field that changes: "From “The Betrayal” on". */
  hint?: string | undefined;
  onSave: (value: FieldValue | undefined) => Promise<unknown>;
}) {
  const id = useId();
  const label = fieldLabel(f);
  const [text, setText] = useState(value === undefined || Array.isArray(value) ? "" : String(value));
  const [ids, setIds] = useState<string[]>(typeof value === "string" && (f.holds === "entry" || f.holds === "piece") ? [value] : []);
  // A list's items (D28, #391): entries with their details, or values, in the author's order.
  const listing = isListField(f);
  const [rows, setRows] = useState<ListRow[]>(() => listRows(listOf(value)));
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  // Entries named here by New …, made when the field is saved.
  const made = useRef(new Map<string, string>());
  // New … makes an entry of the field's type: one it names alone (D29: of several, the writer picks one from the list).
  const type = typeof f.type === "string" ? novel.entityTypes.find((t) => t.key === f.type) : undefined;
  const entity = (id: string) => novel.entities.find((e) => e.id === id);
  // A choice's Other…: a new option, added to the type's list in book.yaml as it's saved (#213).
  const [other, setOther] = useState<string>();

  const draft = (): FieldValue | undefined | Error => {
    const t = text.trim();
    if (listing) return listValue(rows);
    switch (f.holds) {
      case "entry":
      case "piece":
        return ids[0];
      case "number": {
        if (!t) return undefined;
        const n = Number(t.replace(",", "."));
        return Number.isFinite(n) ? n : new Error(`${label} is a number.`);
      }
      case "yes-no":
        return t === "" ? undefined : t === "true";
      case "choice":
        return other !== undefined ? other.trim() || undefined : t || undefined;
      default:
        return t || undefined;
    }
  };
  /** Save what's chosen, or `given` (an entry just picked, saved at once). */
  const save = async (given?: { v: FieldValue | undefined }) => {
    const v = given ? given.v : draft();
    if (v instanceof Error) return (setProblem(v.message), false);
    if (JSON.stringify(v) === JSON.stringify(value)) return (place.done(), true);
    setSaving(true);
    try {
      // An entry named by New … is made first, with the ID the field names it by.
      for (const [newId, name] of made.current) {
        if (type && (v === newId || (Array.isArray(v) && v.some((x) => itemId(x) === newId)))) await api.bible.createEntity(novelId, type.key, { name }, "", newId);
      }
      if (f.holds === "choice" && typeof v === "string" && !(f.options ?? []).includes(v) && other !== undefined) {
        const owner = entity(self)?.type;
        if (owner) await api.bible.setTypeFields(novelId, owner, fieldsOfType(novel, owner).map((g) => (g.key === f.key ? { ...g, options: [...(g.options ?? []), v] } : g)));
      }
      await onSave(v);
      place.done();
      return true;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const enter = (e: KeyboardEvent) => {
    if (e.key === "Enter" && !(f.holds === "long-text" && e.shiftKey)) {
      e.preventDefault();
      void save();
    }
  };
  const input = "h-8 w-full min-w-0 rounded-md border border-rule bg-raised px-2 text-sm aria-invalid:border-danger";
  const common = { id, "aria-invalid": problem ? true : undefined, "aria-describedby": problem ? `${id}-problem` : undefined };
  const create = type && {
    noun: type.label.toLowerCase(),
    create: (name: string) => {
      const n = name.trim();
      if (!n) return undefined;
      const fresh = uniqueId(type.prefix, new Set([...novel.entities.map((e) => e.id), ...made.current.keys()]));
      made.current.set(fresh, n);
      return fresh;
    },
  };
  // A two-way link the other end's file has already isn't offered again (#458): it's one link, written once.
  const theirs = new Set(f.symmetric ? bookLinks(novel).filter((l) => l.symmetric && l.to === self && l.field?.def.key === f.key).map((l) => l.from) : []);
  const items = [...entryItems(novel, f, self).filter((i) => !theirs.has(i.value) || rows.some((r) => itemId(r.item) === i.value)), ...[...made.current].map(([value, label]) => ({ value, label }))];

  let control: ReactNode;
  if (f.holds === "entry") {
    control = <Picker label={label} items={items} value={ids[0]} onChange={(v) => {
          setIds(v ? [v] : []);
          void save({ v });
        }} placeholder={`Choose ${type ? `${/^[aeiou]/i.test(type.label) ? "an" : "a"} ${type.label.toLowerCase()}` : vocabulary(novel.kind).entity.a}…`} allowNone {...(create ? { create } : {})} />;
  } else if (f.holds === "piece") {
    control = <Picker label={label} items={sceneItems(novel)} value={ids[0]} onChange={(v) => {
          setIds(v ? [v] : []);
          void save({ v });
        }} placeholder={`Choose ${vocabulary(novel.kind).piece.a}…`} allowNone />;
  } else if (listing) {
    control = (
      <ListEditor
        field={f}
        label={label}
        rows={rows}
        setRows={setRows}
        nameOf={(item) => {
          const id = itemId(item);
          return id === undefined ? String(item) : (entity(id)?.name ?? made.current.get(id) ?? id);
        }}
        {...(f.holds === "entries" ? { entries: { items, ...(create ? { create } : {}) } } : {})}
        onDone={() => void save()}
      />
    );
  } else if (f.holds === "choice") {
    control = (
      <label htmlFor={id} className="grid gap-1 text-xs font-medium">
        {label}
        <select
          {...common}
          value={other !== undefined ? OTHER : text}
          onChange={(e) => {
            if (e.target.value === OTHER) return setOther("");
            setOther(undefined);
            setText(e.target.value);
          }}
          onKeyDown={enter}
          className={input}
        >
          <option value="">—</option>
          {(f.options ?? []).map((o) => (
            <option key={o} value={o}>
              {o}
            </option>
          ))}
          {/* A value written by hand that isn't one of them, kept until changed. */}
          {text && !(f.options ?? []).includes(text) && <option value={text}>{text}</option>}
          <option value={OTHER}>Other…</option>
        </select>
        {other !== undefined && (
          <input aria-label={`Another ${label.toLowerCase()}`} value={other} onChange={(e) => setOther(e.target.value)} onKeyDown={enter} autoFocus placeholder="Added to the choices" className={cn(input, "font-normal")} />
        )}
      </label>
    );
  } else if (f.holds === "yes-no") {
    control = (
      <label htmlFor={id} className="grid gap-1 text-xs font-medium">
        {label}
        <select {...common} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enter} className={input}>
          <option value="">—</option>
          <option value="true">Yes</option>
          <option value="false">No</option>
        </select>
      </label>
    );
  } else {
    control = (
      <label htmlFor={id} className="grid gap-1 text-xs font-medium">
        {label}
        {f.holds === "long-text" ? (
          <textarea {...common} rows={3} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enter} className={cn(input, "h-auto py-1")} />
        ) : (
          <input {...common} value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enter} inputMode={f.holds === "number" ? "decimal" : undefined} placeholder={f.holds === "time" ? "As the book's calendar writes it" : undefined} className={input} />
        )}
      </label>
    );
  }

  return (
    <EditorFrame place={place} className="flex-1" save={save}>
      {control}
      {hint && <p className="text-xs text-muted">{hint}</p>}
      {problem && (
        <p id={`${id}-problem`} className="text-xs text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <EditorButtons onSave={() => void save()} onCancel={() => place.done()} saving={saving} hint={f.holds === "long-text" ? "Enter saves · Shift+Enter for a new line · Esc cancels" : "Enter saves · Esc cancels"} />
        {value !== undefined && (
          <Button size="sm" variant="ghost" onClick={() => void onSave(undefined).then(() => place.done(), (e: unknown) => setProblem(e instanceof Error ? e.message : String(e)))} disabled={saving}>
            <X className="size-4" aria-hidden /> Clear
          </Button>
        )}
      </div>
    </EditorFrame>
  );
}

/**
 * A field the entry has of its own, edited in place: its name and value (a number stays a number,
 * true/false a checkbox), saved together; Remove takes it off. A name another field has is refused.
 */
export function FieldEditor({
  place,
  name,
  value,
  others,
  onSave,
}: {
  place: InPlace;
  name: string;
  value: FieldValue;
  others: string[];
  onSave: (to: [string, FieldValue] | undefined) => Promise<unknown>;
}) {
  const [key, setKey] = useState(name);
  const [text, setText] = useState(String(value));
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const isNew = name === "";
  const run = async (to: [string, FieldValue] | undefined) => {
    setSaving(true);
    try {
      await onSave(to);
      // Back to the field under its name now, or, removed, to "+ Add a field".
      place.done(to ? `field:${to[0]}` : "field:");
      return true;
    } catch (e) {
      setProblem(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const save = async () => {
    const k = key.trim();
    // A new field left with nothing in it is no field.
    if (isNew && !k && !text.trim()) return (place.done(), true);
    if (!k) return (setProblem("A field needs a name."), false);
    if (others.includes(k)) return (setProblem(`There's already a field “${k}”.`), false);
    const v: FieldValue = typeof value === "boolean" ? text === "true" : typeof value === "number" && text.trim() !== "" && !Number.isNaN(Number(text)) ? Number(text) : text.trim();
    if (k === name && v === value) return (place.done(), true);
    return run([k, v]);
  };
  const enter = (e: KeyboardEvent) => {
    if (e.key === "Enter") {
      e.preventDefault();
      void save();
    }
  };
  return (
    <EditorFrame place={place} className="flex-1" save={save}>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
        <label className="grid gap-1 text-xs font-medium">
          Field name
          <input value={key} onChange={(e) => setKey(e.target.value)} onKeyDown={enter} className="h-8 w-full min-w-0 rounded-md border border-rule bg-raised px-2 text-sm font-normal" />
        </label>
        {typeof value === "boolean" ? (
          <label className="flex items-center gap-2 self-end pb-1.5 text-sm">
            <input type="checkbox" checked={text === "true"} onChange={(e) => setText(String(e.target.checked))} />
            {key || "Value"}
          </label>
        ) : (
          <label className="grid gap-1 text-xs font-medium">
            Value
            <input value={text} onChange={(e) => setText(e.target.value)} onKeyDown={enter} inputMode={typeof value === "number" ? "decimal" : undefined} className="h-8 w-full min-w-0 rounded-md border border-rule bg-raised px-2 text-sm font-normal" />
          </label>
        )}
      </div>
      {problem && <p className="text-xs text-danger">{problem}</p>}
      <div className="flex flex-wrap items-center gap-2">
        <EditorButtons onSave={() => void save()} onCancel={() => place.done()} saving={saving} hint="Enter saves · Esc cancels" />
        {!isNew && (
          <Button size="sm" variant="ghost" onClick={() => void run(undefined)} disabled={saving}>
            <X className="size-4" aria-hidden /> Remove the field
          </Button>
        )}
      </div>
    </EditorFrame>
  );
}

/** An entry of another type that holds the field whose link is edited here, as its file has it, and the file's hash. */
interface Holder {
  entry: Entity;
  hash: string;
}

/** A change to another entry, made from this one's page: checked against its file's hash. */
export interface LinkEdit {
  id: string;
  file: string;
  base: string;
  changes: Parameters<typeof api.bible.updateEntity>[3];
}

type Reverse = ReturnType<typeof reverseFields>[number];

/** The links a field makes to `id` at piece `at`, from this end: each entry holding one, as an item with its details. */
function linksFrom(novel: Book, { type, field: f }: Reverse, id: string, at: string | undefined, entries: readonly Entity[] = novel.entities): ListItem[] {
  return entries
    .filter((e) => e.type === type.key)
    .sort((a, b) => a.name.localeCompare(b.name))
    .flatMap((e): ListItem[] => {
      const item = listOf(fieldsAt(novel, e, at).fields[f.key]).find((x) => itemId(x) === id);
      return item === undefined ? [] : [isEntryItem(item) ? { ...item, id: e.id } : e.id];
    });
}

/**
 * Links (#403, #458): every list of links the entry has, each once and read from its end, whichever
 * file it's written in: those its own fields hold, those of fields that name it (a faction's `members`,
 * "Member of" on a person's page), and two-way ones from either. A kind of link it has none of has no
 * row: Add a link… (`action`) adds one. Each link has its menu; a row's pencil edits its list in place,
 * its own or, from the other end, in the other entries' files.
 */
export function NamedBy({ novelId, novel, entity, place, at, fieldRow, saveLinks, compact, id, children, action }: { novelId: string; novel: Book; entity: Entity; place: InPlace; at: string | undefined; /** An own field's row, as EntryFields draws it. */ fieldRow: FieldRow; saveLinks: (edits: LinkEdit[]) => Promise<unknown>; compact?: boolean; /** For the profile's parts strip to jump to. */ id?: string; /** The entry's relationships, in a book not yet moved, drawn in the same section (#403). */ children?: ReactNode; /** Beside the heading: Add a link… (#438). */ action?: ReactNode }) {
  const heading = useId();
  const menus = useLinkMenus(novelId, novel, entity);
  const rows = linkRowsOf(novel, entity.id, at);
  const lenders = lendersTo(novel, entity);
  const names = (row: LinkRow | undefined) =>
    row?.links.map((x, i) => (
      <span key={x.link.id} className="group/link">
        <EntryLink novelId={novelId} novel={novel} id={x.other} />
        <LinkSays novel={novel} link={x.link} />
        {i < row.links.length - 1 && ","}
        {menus.menu(x)}{" "}
      </span>
    ));
  // Its own lists, in its type's order; one whose whole value changes at pieces keeps its history, as a field does.
  const own = fieldsOfType(novel, entity.type).filter(isLinkList).flatMap((f) => {
    const row = rows.find((r) => r.side !== "back" && r.kind === fieldKindKey(entity.type, f));
    const changing = entity.changes?.some((c) => c.field === f.key) ?? false;
    if (!row && !changing && place.editing !== `field:${f.key}`) return [];
    return [{ key: f.key, row, node: fieldRow(f, false, changing ? undefined : <span className="min-w-0 flex-1 break-words">{names(row)}</span>) }];
  });
  const reverses = reverseFields(novel, entity.type).flatMap((r) => {
    const part = `reverse:${r.type.key}:${r.field.key}`;
    const row = rows.find((x) => x.side === "back" && x.kind === fieldKindKey(r.type.key, r.field));
    return row || place.editing === part ? [{ ...r, part, row }] : [];
  });
  // The rest: a field that has no name for its other end, and a two-way one this entry's type doesn't declare.
  const rest = rows.filter((r) => !own.some((o) => o.row === r) && !reverses.some((x) => x.row === r));
  const some = own.length > 0 || reverses.length > 0 || rest.length > 0;
  if (!some && !lenders.length && !children && !action) return null;
  const line = cn("group flex items-baseline gap-2.5", compact ? "py-0.5" : "py-1");
  const term = cn("shrink-0 text-[13px] text-muted", compact ? "w-24" : "w-32");
  return (
    <>
      {lenders.map((l) => (
        <LentTo key={l.field} novelId={novelId} novel={novel} of={l.of} entries={l.entries} />
      ))}
      {(some || children || action) && (
        <section aria-labelledby={heading} id={id} tabIndex={-1} className="grid scroll-mt-12 gap-1 border-t border-rule pt-4 outline-none">
          <div className="flex items-center justify-between gap-2">
            <h2 id={heading} className="text-xs font-semibold tracking-wide text-muted uppercase">
              Links
            </h2>
            {action}
          </div>
          {some && (
            <dl className="grid gap-0.5">
              {own.map((o) => o.node)}
              {reverses.map((r) => {
                // Two fields may call it the same (a guild's members, a ship's crew): then with whose it is.
                const label = reverses.some((x) => x !== r && x.reverse === r.reverse) ? `${r.reverse} · ${typePlural(r.type)}` : r.reverse;
                return (
                  <div key={r.part} className={line}>
                    <dt className={term}>{label}</dt>
                    <dd className="flex min-w-0 flex-1 items-baseline gap-1">
                      {place.editing === r.part ? (
                        <ReverseEditor novelId={novelId} novel={novel} entity={entity} place={place} link={r} label={label} at={r.field.changes ? at : undefined} saveLinks={saveLinks} />
                      ) : (
                        <>
                          <span className="min-w-0 flex-1 break-words">{names(r.row)}</span>
                          <PencilButton place={place} part={r.part} label={`“${label}”`} />
                        </>
                      )}
                    </dd>
                  </div>
                );
              })}
              {rest.map((r) => (
                <div key={`${r.side}:${r.kind}`} className={line}>
                  <dt className={term}>{r.label}</dt>
                  <dd className="min-w-0 flex-1 break-words">{names(r)}</dd>
                </div>
              ))}
            </dl>
          )}
          {children}
        </section>
      )}
      {menus.dialogs}
    </>
  );
}

/**
 * A link's other end edited (D28, #392): the entries holding it added, taken off, and each given its
 * details, saved together in their own files. Each file is read as it's opened here, and one changed
 * since is refused: its links are then shown as they are now with what was changed here on top, to be
 * looked at and saved again.
 */
function ReverseEditor({ novelId, novel, entity, place, link, label, at, saveLinks }: { novelId: string; novel: Book; entity: Entity; place: InPlace; link: Reverse; label: string; at: string | undefined; saveLinks: (edits: LinkEdit[]) => Promise<unknown> }) {
  const { type, field: f } = link;
  const [was, setWas] = useState(() => linksFrom(novel, link, entity.id, at));
  const [rows, setRows] = useState<ListRow[]>(() => listRows(was));
  const [problem, setProblem] = useState<string>();
  const [saving, setSaving] = useState(false);
  const holders = useRef(new Map<string, Promise<Holder>>());
  const holder = (id: string): Promise<Holder> => {
    const known = holders.current.get(id);
    if (known) return known;
    const entry = novel.entities.find((e) => e.id === id)!;
    const read = api.readFile(novelId, entry.file).then(({ content, hash }): Holder => {
      const data = readFrontMatter(content) ?? {};
      const fields = Object.fromEntries(Object.entries((data["fields"] ?? {}) as Fields).filter(([, v]) => typeof v !== "object" || Array.isArray(v)));
      const { changes: _, ...rest } = entry;
      return { entry: { ...rest, fields, ...(Array.isArray(data["changes"]) ? { changes: data["changes"] as FieldChange[] } : {}) }, hash };
    });
    holders.current.set(id, read);
    // Read again by the save, which says why it couldn't be.
    read.catch(() => holders.current.delete(id));
    return read;
  };
  useEffect(() => {
    for (const x of was) void holder(itemId(x)!).catch(() => undefined);
  }, []); // eslint-disable-line react-hooks/exhaustive-deps

  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const save = async () => {
    const mine = rows.map((r) => r.item);
    const find = (items: readonly ListItem[], id: string) => items.find((x) => itemId(x) === id);
    const touched = [...new Set([...was, ...mine].map((x) => itemId(x)!))].filter((id) => JSON.stringify(find(was, id)) !== JSON.stringify(find(mine, id)));
    if (!touched.length) return (place.done(), true);
    setSaving(true);
    setProblem(undefined);
    try {
      const edits: LinkEdit[] = [];
      for (const id of touched) {
        const { entry, hash } = await holder(id);
        const value = fieldsAt(novel, entry, at).fields[f.key];
        const next = relinked(value, f, entity.id, find(was, id), find(mine, id));
        if (JSON.stringify(next) !== JSON.stringify(value)) edits.push({ id, file: entry.file, base: hash, changes: fieldEdit(novel, entry, f, next, at) });
      }
      if (edits.length) await saveLinks(edits);
      place.done();
      return true;
    } catch (e) {
      if (!(e instanceof ApiError) || e.code !== "STALE") return (setProblem(e instanceof Error ? e.message : String(e)), false);
      try {
        const ids = [...new Set([...holders.current.keys(), ...touched])];
        holders.current.clear();
        const now = await Promise.all(ids.map(async (id) => (await holder(id)).entry));
        const theirs = linksFrom(novel, link, entity.id, at, now);
        setWas(theirs);
        setRows(listRows(rebased(was, mine, theirs)));
        setProblem(`${e.message} It's shown as it is now, with your changes: look it over, then save again.`);
      } catch (again) {
        setProblem(again instanceof Error ? again.message : String(again));
      }
      return false;
    } finally {
      setSaving(false);
    }
  };
  const piece = at === undefined ? undefined : novel.allPieces.find((p) => p.id === at);
  const noun = type.label.toLowerCase();
  return (
    <EditorFrame place={place} className="flex-1" save={save}>
      <ListEditor
        field={{ ...f, holds: "entries" }}
        label={label}
        addLabel={`Add ${/^[aeiou]/i.test(noun) ? "an" : "a"} ${noun}`}
        rows={rows}
        setRows={(next) => {
          for (const r of next) void holder(itemId(r.item)!).catch(() => undefined);
          setRows(next);
        }}
        nameOf={(item) => name(itemId(item)!)}
        ordered={false}
        // A field holding one entry: adding it here takes the one it has.
        noteOf={(item) => {
          if (f.holds !== "entry") return undefined;
          const holding = novel.entities.find((e) => e.id === itemId(item));
          const [other] = holding ? idsIn(fieldsAt(novel, holding, at).fields[f.key]) : [];
          return other && other !== entity.id ? `instead of ${name(other)}` : undefined;
        }}
        entries={{ items: entryItems(novel, { key: f.key, holds: "entry", type: type.key }, entity.id) }}
        onDone={() => void save()}
      />
      <p className="text-xs text-muted">
        Written on each {noun}, under {fieldLabel(f)}
        {piece ? `, from “${pieceName(novel, piece)}” on` : ""}.
      </p>
      {problem && (
        <p role="alert" className="text-xs text-danger">
          {problem}
        </p>
      )}
      <div className="flex flex-wrap items-center gap-2">
        <EditorButtons onSave={() => void save()} onCancel={() => place.done()} saving={saving} hint="Esc cancels" />
      </div>
    </EditorFrame>
  );
}

/** Who borrows an entry's values (#214): a monster's "The stat block of", each NPC a link. */
function LentTo({ novelId, novel, of, entries }: { novelId: string; novel: Book; of: string; entries: Entity[] }) {
  const heading = useId();
  return (
    <section aria-labelledby={heading} className="grid gap-1 border-t border-rule pt-4">
      <h2 id={heading} className="text-xs font-semibold tracking-wide text-muted uppercase">
        {of}
      </h2>
      <ul className="flex flex-wrap gap-x-1 text-sm">
        {[...entries]
          .sort((a, b) => a.name.localeCompare(b.name))
          .map((e, i, all) => (
            <li key={e.id}>
              <EntryLink novelId={novelId} novel={novel} id={e.id} />
              {i < all.length - 1 && ","}
            </li>
          ))}
      </ul>
    </section>
  );
}
