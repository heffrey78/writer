import { fieldLabel, fieldsOfType, idsWithin, nestingField, nestingOffer, nestingPath, nestingProblem, withNestingOffers, type Book, type Entity } from "@writer/core";
import type { EntityFields } from "@writer/client";
import { useState } from "react";
import { Link } from "react-router";
import { Picker } from "../ui/picker.tsx";
import { AddButton, EditorButtons, EditorFrame, PencilButton, type InPlace } from "./profile.tsx";
import { fieldEdit } from "./table-columns.ts";

/*
 * What an entry is within (D30, #465), as the path over its name: Saltmere ›, then The Belfry, each step a
 * link. It's the one place the page says so; what the entry contains is in its Links. In a book from
 * before entries could be within each other, the kind's field for it is offered the same way, and is
 * declared with the first link written: until then nothing is.
 */

/** The part of the profile the path is, for its pencil and its command. */
export const WITHIN = "within";

/** The field that says what an entry is within: its type's, or the one its kind offers. */
const withinField = (book: Book, type: string) => nestingField(book, type) ?? nestingOffer(book, type);

/** Whether an entry can be put within another: its type nests, or can, and there's another of it. */
export const canBeWithin = (book: Book, entity: Entity) => !!withinField(book, entity.type) && book.entities.some((e) => e.type === entity.type && e.id !== entity.id);

/** Whether the path says all that the entry's nesting field holds, so its row isn't needed too: not where it names itself, or no entry there is. */
export function saidByPath(book: Book, entity: Entity, key: string): boolean {
  if (nestingField(book, entity.type)?.key !== key) return false;
  const value = entity.fields[key];
  return value === undefined || (value !== entity.id && nestingPath(book, entity.id).some((e) => e.id === value));
}

/** The path itself, over the entry's name, which ends it; or its editor. Nothing for an entry within nothing (see PutWithin). */
export function WithinPath({
  novelId,
  novel,
  entity,
  place,
  change,
  addLink,
}: {
  novelId: string;
  novel: Book;
  entity: Entity;
  place: InPlace;
  change: (changes: EntityFields) => Promise<unknown>;
  /** Write the first link of a kind the book hasn't declared yet. */
  addLink: (kind: string, to: string) => Promise<unknown>;
}) {
  if (place.editing === WITHIN && withinField(novel, entity.type)) return <WithinEditor novel={novel} entity={entity} place={place} change={change} addLink={addLink} />;
  const path = nestingPath(novel, entity.id);
  if (path.length < 2) return null;
  return (
    <div className="group flex items-center gap-1 text-sm text-muted">
      <nav aria-label={`What ${entity.name} is within`} className="min-w-0">
        <ol className="flex flex-wrap items-center gap-x-1.5">
          {path.slice(0, -1).map((e) => (
            <li key={e.id} className="flex items-center gap-x-1.5">
              <Link to={`/novels/${novelId}/bible/${e.id}`} className="text-accent underline decoration-accent/35 underline-offset-[3px] hover:decoration-accent max-md:inline-flex max-md:min-h-11 max-md:items-center">
                {e.name}
              </Link>
              <span aria-hidden>›</span>
            </li>
          ))}
        </ol>
      </nav>
      <PencilButton place={place} part={WITHIN} label="what it's within" />
    </div>
  );
}

/** For an entry within nothing that could be: "+ Put it within another location", with the profile's other parts to add. */
export function PutWithin({ novel, entity, place }: { novel: Book; entity: Entity; place: InPlace }) {
  if (place.editing === WITHIN || nestingPath(novel, entity.id).length > 1 || !canBeWithin(novel, entity)) return null;
  return (
    <AddButton place={place} part={WITHIN}>
      Put it within another {novel.entityTypes.find((t) => t.key === entity.type)?.label.toLowerCase() ?? entity.type}
    </AddButton>
  );
}

function WithinEditor({ novel, entity, place, change, addLink }: { novel: Book; entity: Entity; place: InPlace; change: (changes: EntityFields) => Promise<unknown>; addLink: (kind: string, to: string) => Promise<unknown> }) {
  const field = withinField(novel, entity.type)!;
  const now = entity.fields[field.key];
  const was = typeof now === "string" ? now : undefined;
  const [to, setTo] = useState(was);
  const [failed, setFailed] = useState<string>();
  const [saving, setSaving] = useState(false);
  // Those within it are offered too: picking one says why it can't be, and what to change.
  const problem = to === was ? undefined : nestingProblem(withNestingOffers(novel), new Map([[entity.id, to]]));
  const inside = idsWithin(novel, entity.id);
  const items = novel.entities
    .filter((e) => e.type === entity.type && e.id !== entity.id)
    .sort((a, b) => a.name.localeCompare(b.name))
    .map((e) => {
      const over = nestingPath(novel, e.id).slice(0, -1).map((x) => x.name);
      return { value: e.id, label: e.name, keywords: [...e.aliases, ...over], ...(inside.size ? { group: inside.has(e.id) ? `Within ${entity.name}` : "Others" } : {}) };
    })
    .sort((a, b) => Number(inside.has(a.value)) - Number(inside.has(b.value)));
  const save = async () => {
    if (to === was) return (place.done(), true);
    if (problem) return false;
    setSaving(true);
    setFailed(undefined);
    try {
      const declared = fieldsOfType(novel, entity.type).some((f) => f.key === field.key);
      await (declared || to === undefined ? change(fieldEdit(novel, entity, field, to)) : addLink(`${entity.type}.${field.key}`, to));
      place.done();
      return true;
    } catch (e) {
      setFailed(e instanceof Error ? e.message : String(e));
      return false;
    } finally {
      setSaving(false);
    }
  };
  const said = problem ?? failed;
  return (
    <EditorFrame place={place} save={save}>
      <Picker label={fieldLabel(field)} items={items} value={to} onChange={setTo} placeholder="Nothing" allowNone />
      {said && (
        <p role="alert" className="text-xs text-danger">
          {said}
        </p>
      )}
      <EditorButtons onSave={() => void save()} onCancel={() => place.done()} saving={saving} hint="Esc cancels" />
    </EditorFrame>
  );
}
