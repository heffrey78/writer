import { facetId, facetValues, filterFacets, filterValueText, itemId, listOf, readFields, roleOf, typePlural, vocabulary, withOuterValues, type Book, type EntryFilters, type FieldFacet } from "@writer/core";
import { Plus, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useId, useState, type KeyboardEvent } from "react";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";

/*
 * The index's filters (#134), as chips under its search: by type, tag, a field's value, a part or
 * chapter, a role a piece gives (a novel's point of view), and entries not in the book yet. They're kept
 * in the address, so a filtered list can be bookmarked and Back brings it back.
 */

/** The address's keys the filters are kept under. */
export const FILTER_KEYS = ["type", "tag", "field", "detail", "from", "rel", "value", "in", "role", "absent"] as const;

/** The filters an address holds. */
export function filtersOf(params: URLSearchParams): EntryFilters {
  const list = (key: string) => params.get(key)?.split(",").filter(Boolean) ?? [];
  const field = params.get("field");
  return {
    ...(list("type").length ? { types: list("type") } : {}),
    ...(list("tag").length ? { tags: list("tag") } : {}),
    ...(field ? { fields: [{ key: field, value: params.get("value") ?? "", ...(params.get("detail") ? { detail: params.get("detail")! } : {}), ...(params.get("from") ? { from: params.get("from")! } : {}), ...(params.get("rel") === "from" || params.get("rel") === "to" ? { relationship: params.get("rel") as "from" | "to" } : {}) }] } : {}),
    ...(params.get("in") ? { in: params.get("in")! } : {}),
    ...(params.get("role") ? { role: params.get("role")! } : {}),
    ...(params.get("absent") ? { absent: true } : {}),
  };
}

export const anyFilter = (f: EntryFilters) => Object.keys(f).length > 0;

type Kind = "type" | "tag" | "field" | "in" | "role" | "absent";

/** The kind's fields that name entries, by the role they give: a novel's point of view, set here, present. */
const roleFields = (novel: Book) => readFields(novel.kind).filter((f) => f.type.kind === "entity" || f.type.kind === "entities" || f.type.kind === "own-entities");
const sentence = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);

/** What links say that entries can be filtered by (D28): their details, who makes them, and relationships (#403), among some types or all; each once. */
function linkFacets(novel: Book, types: readonly string[] | undefined): FieldFacet[] {
  const all = novel.entityTypes.filter((t) => !types?.length || types.includes(t.key)).flatMap((t) => filterFacets(novel, t.key).filter((f) => f.detail !== undefined || f.from !== undefined || f.relationship !== undefined));
  return [...new Map(all.map((f) => [facetId(f), f])).values()];
}

/** The parts and chapters (in the kind's words), outermost first, each with its level's word. */
function sections(novel: Book): { id: string; label: string }[] {
  const w = vocabulary(novel.kind);
  const depth = (id: string | undefined): number => {
    let n = 0;
    for (let at = novel.allSections.find((s) => s.id === id)?.parentId; at; at = novel.allSections.find((s) => s.id === at)?.parentId) n++;
    return n;
  };
  return novel.sections.map((s) => ({ id: s.id, label: `${" ".repeat(depth(s.id))}${w.level(s.level).One}: ${s.title || "Untitled"}` }));
}

/**
 * On a phone (#175): the types as a row of chips of their own, scrolling sideways, each on or off;
 * All shows every type. The other filters stay under Filter.
 */
export function TypeChips({ novel, filters, onChange }: { novel: Book; filters: EntryFilters; onChange: (changes: Record<string, string | undefined>) => void }) {
  const on = filters.types ?? [];
  const chip = (pressed: boolean) =>
    cn("flex h-11 shrink-0 items-center rounded-full border px-4 text-sm whitespace-nowrap focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none", pressed ? "border-accent bg-accent-soft text-accent" : "border-rule bg-raised text-ink");
  return (
    <div role="group" aria-label="Types" className="flex min-w-0 gap-1.5 overflow-x-auto overscroll-x-contain [scrollbar-width:none]">
      <button type="button" aria-pressed={!on.length} onClick={() => onChange({ type: undefined })} className={chip(!on.length)}>
        All
      </button>
      {novel.entityTypes.map((t) => {
        const pressed = on.includes(t.key);
        return (
          <button key={t.key} type="button" aria-pressed={pressed} onClick={() => onChange({ type: (pressed ? on.filter((x) => x !== t.key) : [...on, t.key]).join(",") || undefined })} className={chip(pressed)}>
            {typePlural(t)}
          </button>
        );
      })}
    </div>
  );
}

/** The filters set, each a chip that removes it, and Filter to add one; the types too unless they're chips of their own (`types` false). */
export function FilterBar({ novel, filters, onChange, types = true }: { novel: Book; filters: EntryFilters; onChange: (changes: Record<string, string | undefined>) => void; types?: boolean }) {
  const w = vocabulary(novel.kind);
  const chips: { key: string; label: string; remove: Record<string, string | undefined> }[] = [];
  for (const t of types ? (filters.types ?? []) : []) {
    const type = novel.entityTypes.find((x) => x.key === t);
    const rest = (filters.types ?? []).filter((x) => x !== t).join(",");
    chips.push({ key: `type:${t}`, label: type ? typePlural(type) : t, remove: { type: rest || undefined } });
  }
  for (const t of filters.tags ?? []) {
    const rest = (filters.tags ?? []).filter((x) => x !== t).join(",");
    chips.push({ key: `tag:${t}`, label: `Tag: ${t}`, remove: { tag: rest || undefined } });
  }
  // The index keeps one field's filter (?field=&value=).
  const field = filters.fields?.[0];
  if (field) {
    const label = linkFacets(novel, filters.types).find((f) => facetId(f) === facetId(field))?.label ?? sentence(field.key.replace(/_/g, " "));
    chips.push({ key: "field", label: `${label}: ${filterValueText(novel, field)}`, remove: { field: undefined, detail: undefined, from: undefined, rel: undefined, value: undefined } });
  }
  if (filters.in) {
    const s = novel.allSections.find((x) => x.id === filters.in);
    chips.push({ key: "in", label: `In “${s?.title || filters.in}”`, remove: { in: undefined } });
  }
  if (filters.role) {
    const f = readFields(novel.kind).find((x) => x.key === filters.role);
    chips.push({ key: "role", label: sentence(f ? roleOf(f) : filters.role), remove: { role: undefined } });
  }
  if (filters.absent) chips.push({ key: "absent", label: `Not in the ${w.content.one} yet`, remove: { absent: undefined } });

  const onChipKey = (e: KeyboardEvent<HTMLButtonElement>, remove: Record<string, string | undefined>) => {
    if (e.key !== "Backspace" && e.key !== "Delete") return;
    e.preventDefault();
    const next = (e.currentTarget.nextElementSibling ?? e.currentTarget.previousElementSibling) as HTMLElement | null;
    onChange(remove);
    next?.focus();
  };

  return (
    <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
      {chips.map((c) => (
        <button
          key={c.key}
          type="button"
          onClick={() => onChange(c.remove)}
          onKeyDown={(e) => onChipKey(e, c.remove)}
          aria-label={`Remove the filter: ${c.label}`}
          title="Remove the filter (Backspace)"
          className="flex h-7 items-center gap-1 rounded-full border border-accent bg-accent-soft px-2.5 text-xs text-accent hover:bg-accent/20 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none max-md:h-11 max-md:px-3.5 max-md:text-sm"
        >
          {c.label} <X className="size-3" aria-hidden />
        </button>
      ))}
      <AddFilter novel={novel} filters={filters} onAdd={onChange} types={types} />
    </div>
  );
}

function AddFilter({ novel, filters, onAdd, types }: { novel: Book; filters: EntryFilters; onAdd: (changes: Record<string, string | undefined>) => void; types: boolean }) {
  const w = vocabulary(novel.kind);
  const [open, setOpen] = useState(false);
  const [kind, setKind] = useState<Kind>("type");
  const [value, setValue] = useState("");
  const [fieldValue, setFieldValue] = useState("");
  const ids = { kind: useId(), value: useId(), fieldValue: useId(), heading: useId() };
  const tags = [...new Set(novel.entities.flatMap((e) => e.tags))].sort((a, b) => a.localeCompare(b));
  const fieldKeys = [...new Set(novel.entities.flatMap((e) => Object.keys(e.fields)))].sort((a, b) => a.localeCompare(b));
  // Each entry a list names is a value of its own, and so is what it's within (D30); an entry's ID reads as its name.
  const fieldValues = (key: string) =>
    withOuterValues(novel, { key }, [...new Set(novel.entities.flatMap((e) => { const v = e.fields[key]; return typeof v === "boolean" ? [String(v)] : listOf(v).map((x) => itemId(x) ?? String(x)); }))]).sort((a, b) => filterValueText(novel, { key, value: a }).localeCompare(filterValueText(novel, { key, value: b }), undefined, { numeric: true }));
  // A link's details, and links from their other end, where some entry has one.
  const among = filters.types?.length ? novel.entities.filter((e) => filters.types!.includes(e.type)) : novel.entities;
  const facets = open ? linkFacets(novel, filters.types).map((f) => ({ id: facetId(f), facet: f, values: facetValues(novel, among, f) })).filter((f) => f.values.length > 0 && !fieldKeys.includes(f.id)) : [];
  const roles = roleFields(novel);

  const kinds: { key: Kind; label: string; options: { value: string; label: string }[] }[] = [
    { key: "type" as const, label: "Type", options: novel.entityTypes.filter((t) => !filters.types?.includes(t.key)).map((t) => ({ value: t.key, label: typePlural(t) })) },
    { key: "tag" as const, label: "Tag", options: tags.filter((t) => !filters.tags?.includes(t)).map((t) => ({ value: t, label: t })) },
    { key: "field" as const, label: "A field's value", options: [...fieldKeys.map((k) => ({ value: k, label: sentence(k.replace(/_/g, " ")) })), ...facets.map((f) => ({ value: f.id, label: f.facet.label }))] },
    { key: "in" as const, label: `In a ${novel.kind.levels.map((l) => l.label.toLowerCase()).join(" or ")}`, options: sections(novel).map((s) => ({ value: s.id, label: s.label })) },
    { key: "role" as const, label: "Role", options: roles.map((f) => ({ value: f.key, label: sentence(roleOf(f)) })) },
    { key: "absent" as const, label: `Not in the ${w.content.one} yet`, options: [] },
  ].filter((k) => (k.key === "type" ? types && k.options.length > 0 : k.key === "absent" ? !filters.absent : k.options.length > 0));

  const current = kinds.find((k) => k.key === kind) ?? kinds[0];
  const chosen = current && current.options.some((o) => o.value === value) ? value : (current?.options[0]?.value ?? "");
  const facet = facets.find((f) => f.id === chosen);
  const values = current?.key !== "field" ? [] : (facet?.values ?? fieldValues(chosen));
  const chosenValue = values.includes(fieldValue) ? fieldValue : (values[0] ?? "");

  const add = () => {
    if (!current) return;
    const join = (list: readonly string[] | undefined, v: string) => [...(list ?? []), v].join(",");
    if (current.key === "type") onAdd({ type: join(filters.types, chosen) });
    else if (current.key === "tag") onAdd({ tag: join(filters.tags, chosen) });
    else if (current.key === "field") onAdd({ field: facet?.facet.key ?? chosen, detail: facet?.facet.detail, from: facet?.facet.from, rel: facet?.facet.relationship, value: chosenValue });
    else if (current.key === "in") onAdd({ in: chosen });
    else if (current.key === "role") onAdd({ role: chosen });
    else onAdd({ absent: "1" });
    setOpen(false);
  };

  if (!kinds.length) return null;
  const select = "h-8 w-full rounded-md border border-rule bg-paper px-2 text-sm";
  return (
    <Popover.Root open={open} onOpenChange={setOpen}>
      <Popover.Trigger asChild>
        <button type="button" className="flex h-7 items-center gap-1 rounded-full border border-dashed border-rule px-2.5 text-xs text-muted hover:border-accent hover:text-ink max-md:h-11 max-md:px-3.5 max-md:text-sm">
          <Plus className="size-3" aria-hidden /> Filter
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="start" sideOffset={6} aria-labelledby={ids.heading} className="z-40 grid w-72 gap-3 rounded-lg border border-rule bg-raised p-3 text-sm text-ink shadow-lg">
          <h2 id={ids.heading} className="font-semibold">
            Filter the {w.codex.short ?? w.codex.one}
          </h2>
          <form
            className="grid gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              add();
            }}
          >
            <label htmlFor={ids.kind} className="grid gap-1 text-xs font-medium">
              By
              <select id={ids.kind} value={current?.key} onChange={(e) => setKind(e.target.value as Kind)} className={select}>
                {kinds.map((k) => (
                  <option key={k.key} value={k.key}>
                    {k.label}
                  </option>
                ))}
              </select>
            </label>
            {current && current.key !== "absent" && (
              <label htmlFor={ids.value} className="grid gap-1 text-xs font-medium">
                {current.key === "field" ? "Field" : current.label}
                <select id={ids.value} value={chosen} onChange={(e) => setValue(e.target.value)} className={select}>
                  {current.options.map((o) => (
                    <option key={o.value} value={o.value}>
                      {o.label}
                    </option>
                  ))}
                </select>
              </label>
            )}
            {current?.key === "field" && (
              <label htmlFor={ids.fieldValue} className="grid gap-1 text-xs font-medium">
                Value
                <select id={ids.fieldValue} value={chosenValue} onChange={(e) => setFieldValue(e.target.value)} className={select}>
                  {values.map((v) => (
                    <option key={v} value={v}>
                      {filterValueText(novel, { ...(facet?.facet ?? { key: chosen }), value: v })}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <Button type="submit" size="sm" variant="primary" className="justify-self-start">
              Add the filter
            </Button>
          </form>
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}
