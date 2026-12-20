import { facetId, facetValues, fieldFiltersText, filterFacets, filterValueText, typePlural, vocabulary, word, type Book, type Entity, type EntryFieldFilter } from "@writer/core";
import { Plus, X } from "lucide-react";
import { Popover } from "radix-ui";
import { useId, useState, type KeyboardEvent } from "react";
import { useCommands } from "../commands.ts";
import { Button } from "../ui/button.tsx";

/*
 * The map's Filter (#363): its rows or lanes cut to the entries whose fields hold chosen values, such
 * as a journal's people whose home is the Spit, or a campaign's NPCs of one faction. It offers the
 * shown type's choice, text, entry and list fields, with the values its entries have; each filter set
 * is a chip that removes it, and all must hold. A link's details are offered too (a faction's members'
 * role), and links from their other end (the people who are Member of it, D28). They're kept in the
 * address as `field.<key>=<value>` (`field.members.role`, `field.faction~members`),
 * beside the tab's other choices, so a filtered map can be bookmarked and survives a reload. The
 * filtering itself is core's, the index's too.
 */

const PREFIX = "field.";

/** A filter from its facet's ID in the address: a declared field's key, so no "." or "~" of its own. */
function filterFrom(id: string, value: string): EntryFieldFilter {
  const [, from, key, detail] = /^(?:([^~.]+)~)?([^~.]+)(?:\.([^~.]+))?$/.exec(id) ?? [];
  return key ? { key, value, ...(detail ? { detail } : {}), ...(from ? { from } : {}) } : { key: id, value };
}

/** The field filters an address holds, in its order. */
export function fieldFiltersOf(params: URLSearchParams): EntryFieldFilter[] {
  return [...params].flatMap(([k, value]) => (k.startsWith(PREFIX) && k.length > PREFIX.length && value ? [filterFrom(k.slice(PREFIX.length), value)] : []));
}

/** The address's changes that set (or, with no value, take off) a filter, by its facet's ID. */
export const fieldFilterChange = (key: string, value?: string): Record<string, string | undefined> => ({ [`${PREFIX}${key}`]: value });

/** An export's file name with its filters in it: "presence-people-home-the-spit". */
export function filteredName(name: string, book: Book, filters: readonly EntryFieldFilter[]): string {
  const slug = (s: string) =>
    s
      .normalize("NFD")
      .replace(/\p{M}+/gu, "")
      .toLowerCase()
      .replace(/[^\p{L}\p{N}]+/gu, "-")
      .replace(/^-|-$/g, "");
  return [name, ...filters.map((f) => slug(filterValueText(book, f)))].filter(Boolean).join("-");
}

/**
 * Filter, the chips of the filters set, Clear, and how many of the type's entries are shown. `entries`
 * are all the type's (the values offered are theirs); `shown` how many pass `filters`. Nothing is drawn
 * for a type with no field to filter by. Its fields are in the palette too, as "<Map>: filter by <field>…".
 */
export function FieldFilter({
  book,
  type,
  entries,
  filters,
  shown,
  onChange,
}: {
  book: Book;
  type: string;
  entries: readonly Entity[];
  filters: readonly EntryFieldFilter[];
  shown: number;
  onChange: (changes: Record<string, string | undefined>) => void;
}) {
  const w = vocabulary(book.kind);
  const def = book.entityTypes.find((t) => t.key === type);
  const many = def ? word({ label: def.label, plural: typePlural(def) }).many : type;
  const fields = filterFacets(book, type)
    .map((f) => ({ key: facetId(f), label: f.label, values: facetValues(book, entries, f), facet: f }))
    .filter((f) => f.values.length > 0);
  const [open, setOpen] = useState(false);
  const [field, setField] = useState("");
  const [value, setValue] = useState("");
  const ids = { field: useId(), value: useId(), heading: useId() };
  const clear = () => onChange(Object.fromEntries(filters.map((f) => [`${PREFIX}${facetId(f)}`, undefined])));
  const choose = (key?: string) => {
    if (key) setField(key);
    setValue("");
    setOpen(true);
  };

  useCommands(
    () => [
      ...fields.map((f) => ({ id: `map.filter.${f.key}`, title: `${w.map.One}: filter by ${f.label.toLowerCase()}…`, group: w.map.One, keywords: ["filter", many, f.label], run: () => choose(f.key) })),
      ...(filters.length ? [{ id: "map.filter.clear", title: `${w.map.One}: clear the filters`, group: w.map.One, keywords: ["filter", "show all", many], run: clear }] : []),
    ],
    [JSON.stringify(fields), JSON.stringify(filters), w.map.One, many],
  );

  if (!fields.length && !filters.length) return null;
  const current = fields.find((f) => f.key === field) ?? fields[0];
  const chosen = current?.values.includes(value) ? value : (current?.values.find((v) => !filters.some((f) => facetId(f) === current.key && f.value === v)) ?? current?.values[0] ?? "");

  const onChipKey = (e: KeyboardEvent<HTMLButtonElement>, key: string) => {
    if (e.key !== "Backspace" && e.key !== "Delete") return;
    e.preventDefault();
    const next = (e.currentTarget.nextElementSibling ?? e.currentTarget.previousElementSibling) as HTMLElement | null;
    onChange(fieldFilterChange(key));
    next?.focus();
  };
  const select = "h-8 w-full rounded-md border border-rule bg-paper px-2 text-sm font-normal max-md:h-11";
  const chip = "flex h-7 items-center gap-1 rounded-full border px-2.5 text-xs focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none max-md:h-11 max-md:px-3.5 max-md:text-sm";

  return (
    <div className="flex flex-wrap items-center gap-1.5 text-sm">
      <div role="group" aria-label="Filters" className="flex flex-wrap items-center gap-1.5">
        {filters.map((f) => {
          const label = fieldFiltersText(book, type, [f]);
          return (
            <button
              key={facetId(f)}
              type="button"
              onClick={() => onChange(fieldFilterChange(facetId(f)))}
              onKeyDown={(e) => onChipKey(e, facetId(f))}
              aria-label={`Remove the filter: ${label}`}
              title="Remove the filter (Backspace)"
              className={`${chip} border-accent bg-accent-soft text-accent hover:bg-accent/20`}
            >
              {label} <X className="size-3" aria-hidden />
            </button>
          );
        })}
        {fields.length > 0 && (
          <Popover.Root open={open} onOpenChange={setOpen}>
            <Popover.Trigger asChild>
              <button type="button" className={`${chip} border-dashed border-rule text-muted hover:border-accent hover:text-ink`}>
                <Plus className="size-3" aria-hidden /> Filter
              </button>
            </Popover.Trigger>
            <Popover.Portal>
              <Popover.Content
                align="start"
                sideOffset={6}
                collisionPadding={8}
                aria-labelledby={ids.heading}
                className="z-40 grid w-72 max-w-[calc(100vw-1rem)] gap-3 rounded-lg border border-rule bg-raised p-3 text-sm text-ink shadow-lg"
              >
                <h2 id={ids.heading} className="font-semibold">
                  Filter the {many}
                </h2>
                <form
                  className="grid gap-2"
                  onSubmit={(e) => {
                    e.preventDefault();
                    if (!current || !chosen) return;
                    onChange(fieldFilterChange(current.key, chosen));
                    setOpen(false);
                  }}
                >
                  <label htmlFor={ids.field} className="grid gap-1 text-xs font-medium">
                    Field
                    <select id={ids.field} value={current?.key} onChange={(e) => choose(e.target.value)} className={select}>
                      {fields.map((f) => (
                        <option key={f.key} value={f.key}>
                          {f.label}
                        </option>
                      ))}
                    </select>
                  </label>
                  <label htmlFor={ids.value} className="grid gap-1 text-xs font-medium">
                    Value
                    <select id={ids.value} value={chosen} onChange={(e) => setValue(e.target.value)} className={select}>
                      {current?.values.map((v) => (
                        <option key={v} value={v}>
                          {filterValueText(book, { ...current.facet, value: v })}
                        </option>
                      ))}
                    </select>
                  </label>
                  <Button type="submit" size="sm" variant="primary" className="justify-self-start max-md:h-11">
                    Show only these
                  </Button>
                </form>
              </Popover.Content>
            </Popover.Portal>
          </Popover.Root>
        )}
        {filters.length > 0 && (
          <button type="button" onClick={clear} className={`${chip} border-transparent text-muted underline-offset-2 hover:text-ink hover:underline`}>
            Clear
          </button>
        )}
      </div>
      <span role="status" className="text-xs text-muted max-md:text-sm">
        {filters.length ? `${shown} of ${word({ label: def?.label ?? type, plural: def ? typePlural(def) : type }).count(entries.length)}` : ""}
      </span>
    </div>
  );
}
