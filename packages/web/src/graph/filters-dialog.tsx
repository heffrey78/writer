import { readFields, roleOf, typePlural, vocabulary, type Book, type LinkKind } from "@writer/core";
import type { GraphFilter } from "@writer/core/diagrams";
import { useId, useMemo } from "react";
import { sceneItems } from "../bible/pickers.ts";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Picker } from "../ui/picker.tsx";

/** What the page shows, narrowed: by types of entry, kinds of link, a thread, and who's present in a range of pieces. */
export function FiltersDialog({
  novel,
  filter,
  kinds,
  defaultTypes,
  filtered,
  onChange,
  onClear,
  onClose,
}: {
  novel: Book;
  filter: GraphFilter;
  kinds: readonly LinkKind[];
  /** The types shown unless the filters say otherwise. */
  defaultTypes: readonly string[];
  filtered: boolean;
  onChange: (changes: Partial<Record<"types" | "rel" | "thread" | "from" | "to", string | undefined>>) => void;
  onClear: () => void;
  onClose: () => void;
}) {
  const w = vocabulary(novel.kind);
  const id = useId();
  const pieces = useMemo(() => sceneItems(novel), [novel]);
  const kindKeys = kinds.map((k) => k.key);
  const types = filter.types ?? defaultTypes;
  const rel = filter.relationshipTypes ?? kindKeys;
  // A thread to follow (a plotline), for a kind whose pieces have them.
  const threading = readFields(novel.kind).find((f) => f.threads && "entityType" in f.type);
  const threadType = threading && "entityType" in threading.type ? threading.type.entityType : undefined;
  const threads = novel.entities.filter((e) => threadType !== undefined && e.type === threadType).sort((a, b) => a.name.localeCompare(b.name));
  const box = "flex items-center gap-2 max-md:min-h-11";
  return (
    <Modal title="Filters" onClose={onClose} className="w-[min(36rem,calc(100vw-2rem))]">
      <div className="grid gap-x-6 gap-y-4 text-sm sm:grid-cols-2">
        <fieldset className="grid content-start gap-1">
          <legend className="mb-1 text-xs font-semibold text-muted">Show</legend>
          {novel.entityTypes.map((t) => (
            <label key={t.key} className={box}>
              <input type="checkbox" checked={types.includes(t.key)} onChange={() => onChange({ types: toggled(novel.entityTypes.map((x) => x.key), types, t.key, defaultTypes) })} />
              {typePlural(t)}
            </label>
          ))}
        </fieldset>
        {kinds.length > 0 && (
          <fieldset className="grid content-start gap-1">
            <legend className="mb-1 text-xs font-semibold text-muted">Links</legend>
            {kinds.map((k) => (
              <label key={k.key} className={box}>
                <input type="checkbox" checked={rel.includes(k.key)} onChange={() => onChange({ rel: toggled(kindKeys, rel, k.key, kindKeys) })} />
                {k.title}
              </label>
            ))}
          </fieldset>
        )}
        {novel.pieces.length > 0 && (
          <>
            <Picker label="Present from" items={pieces} value={filter.from} onChange={(v) => onChange({ from: v })} placeholder="The start" allowNone />
            <Picker label="to" items={pieces} value={filter.to} onChange={(v) => onChange({ to: v })} placeholder="The end" allowNone />
          </>
        )}
        {threading && (
          <div className="grid gap-1.5">
            <label htmlFor={`${id}-thread`} className="font-medium">
              In {w.piece.many} of the {roleOf(threading)}
            </label>
            <select id={`${id}-thread`} value={filter.thread ?? ""} onChange={(e) => onChange({ thread: e.target.value || undefined })} className="h-9 rounded-md border border-rule bg-raised px-2">
              <option value="">Any</option>
              {threads.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
          </div>
        )}
      </div>
      <div className="flex justify-end gap-2">
        {filtered && <Button onClick={onClear}>Clear filters</Button>}
        <Button variant="primary" onClick={onClose}>
          Done
        </Button>
      </div>
    </Modal>
  );
}

/** A list with one of its values put in or taken out, as the address keeps it: nothing for the default, "none" for none. */
export function toggled(all: readonly string[], current: readonly string[], value: string, defaults: readonly string[]): string | undefined {
  const next = all.filter((v) => (v === value ? !current.includes(v) : current.includes(v)));
  return next.length === defaults.length && next.every((v) => defaults.includes(v)) ? undefined : next.join(",") || "none";
}
