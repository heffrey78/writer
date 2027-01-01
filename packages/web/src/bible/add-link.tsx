import { addLinkEdits, boundName, fieldsOfType, linkChoices, linkItemIndex, linkText, linkThere, linkWhere, vocabulary, withNestingOffers, spanAside, type Book, type Entity, type ItemProp, type Link, type LinkChanges, type LinkRequest } from "@writer/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { MoreHorizontal, X } from "lucide-react";
import { Dialog, DropdownMenu } from "radix-ui";
import { useId, useMemo, useRef, useState, type FormEvent, type ReactNode } from "react";
import { api, keys } from "../api.ts";
import { MENU_ITEM } from "../layout.tsx";
import { useNotice } from "../novel/notice.tsx";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Confirm } from "../ui/confirm.tsx";
import { Field } from "../ui/field.tsx";
import { Picker } from "../ui/picker.tsx";
import type { ShownLink } from "./link-rows.ts";
import { boundItems, boundNoun, entityItems } from "./pickers.ts";

/*
 * Links by their kind and their ends (D29, #438): the writer picks what kind of link and with whom,
 * read from this entry's end, and never where it's written. The server puts it in the file its kind
 * of link lives in, and ends, edits and removes it there.
 */

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[min(30rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border border-rule bg-raised p-5 text-ink shadow-xl"
        >
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

/** A link's details as the dialog edits them: each of its kind's item props, by key, as text. */
type Details = Record<string, string>;

/** The details a kind of link carries: its field's item props, where an entries field holds it. */
function detailProps(where: ReturnType<typeof linkWhere> | undefined): readonly ItemProp[] {
  return where && "field" in where && where.field.holds === "entries" ? (where.field.item ?? []) : [];
}

function DetailInputs({ props, values, onChange }: { props: readonly ItemProp[]; values: Details; onChange: (key: string, value: string) => void }) {
  const id = useId();
  return props.map((p) => {
    const v = values[p.key] ?? "";
    if (p.kind === "choice" || p.kind === "scale") {
      const options: [string, string][] = p.kind === "choice" ? p.values.map((x) => [x, x]) : Object.entries(p.options);
      return (
        <div key={p.key} className="grid gap-1.5">
          <label htmlFor={`${id}-${p.key}`} className="text-sm font-medium">
            {p.label}
          </label>
          <select id={`${id}-${p.key}`} value={v} onChange={(e) => onChange(p.key, e.target.value)} className="h-9 rounded-md border border-rule bg-raised px-2 text-sm">
            <option value="">{p.kind === "choice" && p.default ? `— (${p.default})` : "—"}</option>
            {options.map(([x, l]) => (
              <option key={x} value={x}>
                {l}
              </option>
            ))}
            {v && !options.some(([x]) => x === v) && <option value={v}>{v}</option>}
          </select>
        </div>
      );
    }
    return <Field key={p.key} label={p.label} value={v} onChange={(e) => onChange(p.key, e.target.value)} />;
  });
}

/** The details as the request carries them: a scale's as a number, empty ones left out (or, for a change, taken off). */
function detailValues(props: readonly ItemProp[], values: Details, clear: boolean): Record<string, string | number | null> {
  const out: Record<string, string | number | null> = {};
  for (const p of props) {
    const v = (values[p.key] ?? "").trim();
    if (v) out[p.key] = p.kind === "scale" ? Number(v) : v;
    else if (clear) out[p.key] = null;
  }
  return out;
}

/** "Voss", "Voss and Kith", "Voss, Kith and Marta". */
const inWords = (names: readonly string[]) => (names.length < 2 ? (names[0] ?? "") : `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`);

/**
 * Add a link (#438): its kind, read from this entry's end (Member of, Has member), and who it's with;
 * then its kind's details, the piece it begins at and the one it ends at, and a note. It may be with
 * several (#554), each a link of its own and all added together, unless this entry holds only one of the
 * kind. A link of the kind with one over any of the same pieces is said to be there already, and not
 * added again. With
 * `other` (a line drawn between two entries on the graph), only the kinds that fit the two are offered;
 * `since` fills in the piece it begins at.
 */
export function AddLinkDialog({
  novelId,
  novel: book,
  entity,
  other: initialOther,
  since: initialSince,
  onClose,
  onAdded,
}: {
  novelId: string;
  novel: Book;
  entity: Entity;
  other?: string | undefined;
  since?: string | undefined;
  onClose: () => void;
  onAdded?: () => void;
}) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  // A kind of link the book could have but hasn't declared is offered too; the server declares it with the link (#465).
  const novel = withNestingOffers(book);
  const words = vocabulary(novel.kind);
  const choices = useMemo(
    () => linkChoices(novel, entity.id).filter((c) => !initialOther || !("problem" in linkWhere(novel, { kind: c.kind.key, ...(c.side === "to" ? { from: initialOther, to: entity.id } : { from: entity.id, to: initialOther }) }))),
    [novel, entity.id, initialOther],
  );
  const [choice, setChoice] = useState(0);
  const chosen = choices[choice];
  const [others, setOthers] = useState<readonly string[]>(initialOther ? [initialOther] : []);
  const [said, setSaid] = useState("");
  const chips = useRef<HTMLUListElement>(null);
  const [details, setDetails] = useState<Details>({});
  const [sinceSet, setSince] = useState<string | undefined>(initialSince);
  const [untilSet, setUntil] = useState<string>();
  // A field of one entry that doesn't change over the book holds from beginning to end: it isn't asked.
  const field = chosen?.kind.field && fieldsOfType(novel, chosen.kind.field.type).find((f) => f.key === chosen.kind.field!.key);
  const spans = !field || field.holds === "entries" || !!field.changes;
  const [since, until] = spans ? [sinceSet, untilSet] : [];
  // Nor is a note, which only a list's item (or a relationship) keeps.
  const notes = !field || field.holds === "entries";
  const [noteSet, setNote] = useState("");
  const note = notes ? noteSet : "";
  const kindId = useId();
  const ends = (with_: string) => (chosen?.side === "to" ? { from: with_, to: entity.id } : { from: entity.id, to: with_ });
  // Whom it can be with: the entries this kind of link can name from here.
  // And whether it takes only one: where it's this entry's own field that says it, and the field holds one.
  const { items, single } = useMemo(() => {
    if (!chosen) return { items: [], single: false };
    const fit = entityItems(novel, entity.id).flatMap((item) => {
      const at = linkWhere(novel, { kind: chosen.kind.key, ...ends(item.value) });
      return "problem" in at ? [] : [{ item, at }];
    });
    return { items: fit.map((f) => f.item), single: fit.some(({ at }) => "field" in at && at.field.holds !== "entries" && at.entry.id === entity.id) };
  }, [novel, entity.id, chosen]); // eslint-disable-line react-hooks/exhaustive-deps
  const whereWith = (id: string) => (chosen ? linkWhere(novel, { kind: chosen.kind.key, ...ends(id) }) : undefined);
  const nameOf = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const one = !!initialOther || single;
  const fitting = others.filter((id) => items.some((i) => i.value === id));
  // One chosen before the kind was changed to one that takes only one: the first.
  const picked = one ? fitting.slice(0, 1) : fitting;
  // The details every one of them can carry.
  const [firstProps = [], ...restProps] = picked.map((id) => detailProps(whereWith(id)));
  const props = firstProps.filter((p) => restProps.every((ps) => ps.some((x) => x.key === p.key)));
  const requestWith = (id: string): LinkRequest => {
    const values = detailValues(props, details, false) as Record<string, string | number>;
    return {
      kind: chosen!.kind.key,
      ...ends(id),
      ...(since ? { since } : {}),
      ...(until ? { until } : {}),
      ...(note.trim() ? { note: note.trim() } : {}),
      ...(Object.keys(values).length ? { details: values } : {}),
    };
  };
  // Each with the link that's there already, or why it can't be added (several only: alone, adding it says).
  const wanted = picked.map((id) => {
    const req = requestWith(id);
    const there = linkThere(novel, req);
    const where = whereWith(id)!;
    const edits = picked.length > 1 && "entry" in where ? addLinkEdits(where.entry, where.field, req, where.other) : [];
    return { id, req, there, problem: "problem" in edits ? edits.problem : undefined };
  });
  const adding = wanted.filter((w) => !w.there && !w.problem);
  const skipped = wanted.filter((w) => w.there || w.problem);
  const choose = (id: string | undefined) => {
    if (!id) return setOthers([]);
    if (one) return setOthers([id]);
    const off = picked.includes(id);
    const next = off ? picked.filter((x) => x !== id) : [...picked, id];
    setOthers(next);
    setSaid(`${nameOf(id)} ${off ? "taken off" : "chosen"}: ${next.length} in all.`);
  };
  /** Off the list, by its own button: the focus goes to the next one's. */
  const takeOff = (id: string) => {
    const at = picked.indexOf(id);
    choose(id);
    requestAnimationFrame(() => {
      const buttons = chips.current?.querySelectorAll("button");
      (buttons?.[Math.min(at, buttons.length - 1)] ?? document.getElementById(kindId))?.focus();
    });
  };
  const add = useMutation({
    mutationFn: () => api.bible.addLinks(novelId, adding.map((w) => w.req)),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Added: ${entity.name} ${chosen!.label} ${inWords(adding.map((w) => nameOf(w.id)))}.` });
      onAdded?.();
      onClose();
    },
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (adding.length) add.mutate();
  };
  return (
    <Frame title={`Add a link to ${entity.name}`} onClose={onClose}>
      {choices.length === 0 ? (
        <>
          <p className="text-sm text-muted">
            No kind of link fits {entity.name}
            {initialOther && ` and ${novel.entities.find((e) => e.id === initialOther)?.name ?? initialOther}`} yet: give its type a field that names {words.entity.many}.
          </p>
          <div className="flex justify-end">
            <Button onClick={onClose}>Close</Button>
          </div>
        </>
      ) : (
        <form onSubmit={submit} className="grid gap-3">
          <div className="grid gap-1.5">
            <label htmlFor={kindId} className="text-sm font-medium">
              Kind of link
            </label>
            <select id={kindId} value={choice} onChange={(e) => setChoice(Number(e.target.value))} className="h-9 rounded-md border border-rule bg-raised px-2 text-sm">
              {choices.map((c, i) => (
                <option key={`${c.side}:${c.kind.key}`} value={i}>
                  {c.label}
                  {choices.some((x, j) => j !== i && x.label === c.label) ? ` (${c.kind.title})` : ""}
                </option>
              ))}
            </select>
          </div>
          <Picker
            label="With"
            items={items}
            value={picked.length === 1 ? picked[0] : undefined}
            onChange={choose}
            placeholder={picked.length ? `${picked.length} chosen` : one ? `Choose ${words.entity.a}…` : `Choose one ${words.entity.one} or more…`}
            {...(one ? {} : { chosen: picked, done: true })}
          />
          {picked.length > 1 && (
            <ul ref={chips} aria-label="Chosen" className="flex flex-wrap gap-1.5">
              {wanted.map(({ id, there, problem }) => (
                <li key={id} className={cn("flex items-center rounded-full border border-rule pl-3 text-sm", there || problem ? "text-muted" : "bg-accent-soft")}>
                  <span>
                    {nameOf(id)}
                    {there ? " (there already)" : problem ? " (can’t be added)" : ""}
                  </span>
                  <button type="button" aria-label={`Take off ${nameOf(id)}`} title="Take off" onClick={() => takeOff(id)} className="grid size-8 cursor-pointer place-items-center rounded-full hover:text-danger max-md:size-11">
                    <X className="size-3.5" aria-hidden />
                  </button>
                </li>
              ))}
            </ul>
          )}
          <p aria-live="polite" className="sr-only">
            {said}
          </p>
          <DetailInputs props={props} values={details} onChange={(k, v) => setDetails({ ...details, [k]: v })} />
          {spans && (
            <>
              <Picker label="From" items={boundItems(novel)} value={since} onChange={setSince} placeholder="The beginning" allowNone />
              <Picker label="Until" items={boundItems(novel)} value={until} onChange={setUntil} placeholder="The end" allowNone />
            </>
          )}
          {notes && <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} />}
          <p role="status" className="text-sm text-muted empty:hidden">
            {wanted.length === 1 && wanted[0]!.there
              ? `That's there already: ${linkText(novel, wanted[0]!.there, entity.id)}.`
              : skipped.length
                ? [
                    skipped.some((w) => w.there) && `There already, so not added again: ${inWords(skipped.filter((w) => w.there).map((w) => nameOf(w.id)))}.`,
                    ...skipped.flatMap((w) => (w.problem ? [w.problem] : [])),
                  ]
                    .filter(Boolean)
                    .join(" ")
                : ""}
          </p>
          {add.isError && <ErrorAlert title="Couldn't add it">{add.error.message}</ErrorAlert>}
          <div className="flex justify-end gap-2">
            <Button onClick={onClose}>Cancel</Button>
            <Button type="submit" variant="primary" disabled={!adding.length || add.isPending}>
              {adding.length > 1 ? `Add ${adding.length} links` : "Add link"}
            </Button>
          </div>
        </form>
      )}
    </Frame>
  );
}

/** What a link says beside its name: its details, what it holds from and until, where a flashback makes a gap in that, and its note. */
export function LinkSays({ novel, link }: { novel: Book; link: Link }) {
  const span = [link.since && `from ${boundName(novel, link.since)}`, link.until && `until ${boundName(novel, link.until)}`].filter(Boolean).join(", ");
  const said = `${link.details}${span && ` · ${span}${spanAside(novel, link, (name) => name)}`}${link.note ? ` · ${link.note}` : ""}`;
  return said ? <span className="text-muted">{said}</span> : null;
}

/**
 * Each link's menu (#438), to end it at a piece, edit it or remove it, in whichever file holds it, and
 * the dialogs they open. A two-way link written in both ends' files (#458) is ended, edited or removed
 * as the one link it is: what's left is written once. A link that comes of a field's changes has no
 * menu: it changes at the piece, in its row. `at` is the piece a link is offered to end at, where the
 * view is at one; `shown` keeps the menus' buttons in sight, where a link has a line to itself.
 */
export function useLinkMenus(novelId: string, novel: Book, entity: Entity, { at, shown: inSight = false }: { at?: string | undefined; shown?: boolean } = {}): { menu: (shown: ShownLink) => ReactNode; dialogs: ReactNode } {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const [dialog, setDialog] = useState<{ kind: "end" | "edit" | "remove"; shown: ShownLink }>();
  const opener = useRef<{ button: HTMLElement; section: HTMLElement | null }>(undefined);
  const close = () => {
    setDialog(undefined);
    requestAnimationFrame(() => (opener.current?.button.isConnected ? opener.current.button : opener.current?.section)?.focus());
  };
  const remove = useMutation({
    mutationFn: async ({ link, twins }: ShownLink) => {
      await withoutTwins(novelId, [...twins, link]);
    },
    onSuccess: async (_, { link }) => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Removed: ${linkText(novel, link, entity.id)}.` });
      close();
    },
    onError: (e) => {
      void queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Couldn't remove it: ${e.message}` });
    },
  });
  const menu = (shown: ShownLink) => {
    const { link } = shown;
    const holder = novel.entities.find((e) => e.id === link.from);
    if (!holder || linkItemIndex(holder, link) === undefined) return null;
    const text = linkText(novel, link, entity.id);
    const called = text.slice(text.indexOf(": ") + 2);
    return (
      <DropdownMenu.Root>
        <DropdownMenu.Trigger asChild>
          <button
            type="button"
            aria-label={`Change “${called}”`}
            title="Change"
            onFocus={(e) => (opener.current = { button: e.currentTarget, section: e.currentTarget.closest("section") })}
            // Out of the way until its link is pointed at or in focus, as a part's pencil is.
            className={cn(
              "rounded p-1 align-middle text-muted hover:bg-paper hover:text-ink",
              inSight ? "inline-flex size-8 shrink-0 items-center justify-center max-md:size-11" : "opacity-0 group-focus-within/link:opacity-100 group-hover/link:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100 [@media(hover:none)]:opacity-60",
            )}
          >
            <MoreHorizontal className="size-3.5" aria-hidden />
          </button>
        </DropdownMenu.Trigger>
        <DropdownMenu.Portal>
          <DropdownMenu.Content align="end" className="z-50 min-w-40 rounded-md border border-rule bg-raised p-1 shadow-lg">
            {(["end", "edit", "remove"] as const).map((kind) => (
              <DropdownMenu.Item key={kind} className={MENU_ITEM} onSelect={() => setDialog({ kind, shown })}>
                {{ end: `End it at ${boundNoun(novel)}…`, edit: "Edit…", remove: "Remove" }[kind]}
              </DropdownMenu.Item>
            ))}
          </DropdownMenu.Content>
        </DropdownMenu.Portal>
      </DropdownMenu.Root>
    );
  };
  const dialogs = (
    <>
      {dialog?.kind === "end" && <EndLinkDialog novelId={novelId} novel={novel} entity={entity} shown={dialog.shown} at={at} onClose={close} />}
      {dialog?.kind === "edit" && <EditLinkDialog novelId={novelId} novel={novel} entity={entity} shown={dialog.shown} onClose={close} />}
      {dialog?.kind === "remove" && (
        <Confirm
          open
          onOpenChange={(o) => !o && close()}
          title="Remove this link?"
          description={`${linkText(novel, dialog.shown.link, entity.id)}. ${dialog.shown.twins.length ? "It's written in both their files, and taken out of both." : "It's taken out of the file it's written in."}`}
          action="Remove"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(dialog.shown)}
        />
      )}
    </>
  );
  return { menu, dialogs };
}

/** The other writings of a two-way link, taken out before the one kept is changed: each said just what it says. */
async function withoutTwins(novelId: string, twins: readonly Link[]): Promise<void> {
  for (const l of twins) await api.bible.removeLink(novelId, l.id);
}

function EndLinkDialog({ novelId, novel, entity, shown: { link, twins }, at: here, onClose }: { novelId: string; novel: Book; entity: Entity; shown: ShownLink; at?: string | undefined; onClose: () => void }) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const [at, setAt] = useState<string | undefined>(link.until ?? (here === link.since ? undefined : here));
  const end = useMutation({
    mutationFn: async () => {
      await withoutTwins(novelId, twins);
      return api.bible.endLink(novelId, link.id, at!);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Ended: ${linkText(novel, link, entity.id)}, at “${boundName(novel, at!)}”.` });
      onClose();
    },
  });
  return (
    <Frame title="End this link" onClose={onClose}>
      <p className="text-sm text-muted">{linkText(novel, link, entity.id)}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (at) end.mutate();
        }}
        className="grid gap-3"
      >
        <Picker label="It no longer holds from" items={boundItems(novel, link.until)} value={at} onChange={setAt} placeholder={`Choose ${boundNoun(novel)}…`} />
        {end.isError && <ErrorAlert title="Couldn't end it">{end.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!at || end.isPending}>
            End it
          </Button>
        </div>
      </form>
    </Frame>
  );
}

function EditLinkDialog({ novelId, novel, entity, shown: { link, twins }, onClose }: { novelId: string; novel: Book; entity: Entity; shown: ShownLink; onClose: () => void }) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const props = link.field?.def.holds === "entries" ? (link.field.def.item ?? []) : [];
  const item = (link.field?.item ?? {}) as Record<string, unknown>;
  const [details, setDetails] = useState<Details>(() => Object.fromEntries(props.map((p) => [p.key, item[p.key] === undefined ? "" : String(item[p.key])])));
  const [since, setSince] = useState<string | undefined>(link.since);
  const [until, setUntil] = useState<string | undefined>(link.until);
  const [note, setNote] = useState(link.note ?? "");
  const save = useMutation({
    mutationFn: async () => {
      await withoutTwins(novelId, twins);
      // Its start and end only where they were changed: one at an event that has lost its time isn't shown, and stays written.
      const changes: LinkChanges = { ...(since !== link.since ? { since: since ?? null } : {}), ...(until !== link.until ? { until: until ?? null } : {}), note: note.trim() || null, details: detailValues(props, details, true) };
      return api.bible.changeLink(novelId, link.id, changes);
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Saved: ${linkText(novel, link, entity.id).replace(/ \(.*\)$/, "")}.` });
      onClose();
    },
  });
  return (
    <Frame title="Edit this link" onClose={onClose}>
      <p className="text-sm text-muted">{linkText(novel, link, entity.id)}</p>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          save.mutate();
        }}
        className="grid gap-3"
      >
        <DetailInputs props={props} values={details} onChange={(k, v) => setDetails({ ...details, [k]: v })} />
        <Picker label="From" items={boundItems(novel, link.since)} value={since} onChange={setSince} placeholder="The beginning" allowNone />
        <Picker label="Until" items={boundItems(novel, link.until)} value={until} onChange={setUntil} placeholder="The end" allowNone />
        <Field label="Note" value={note} onChange={(e) => setNote(e.target.value)} />
        {save.isError && <ErrorAlert title="Couldn't save it">{save.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Frame>
  );
}
