import { bookLinks, linkKinds, linkStyle, nextSeriesSlot, typePlural, vocabulary, type Book, type EntryFieldDef, type LinkKind, type RelationshipLine, type SeriesSlot } from "@writer/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Dialog } from "radix-ui";
import { useId, useRef, useState, type ReactNode } from "react";
import { api, keys } from "../api.ts";
import { useCommands } from "../commands.ts";
import { useNotice } from "../novel/notice.tsx";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { Confirm } from "../ui/confirm.tsx";
import { Field } from "../ui/field.tsx";
import { keyOf } from "./field-rows.ts";
import { LineSample, LookFields } from "./relationship-types.tsx";

/*
 * Kinds of link in one place (D29, #439): each a field on the type that holds it, made by naming the
 * link, its ends and its reverse, never by picking a type's fields; renamed, restyled, kept off the
 * graph, shown on the other end's cards, and removed while no link of it is written. A book's
 * relationship types are listed beside them, as they are until the book is moved (#443).
 */

function Frame({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  return (
    <Dialog.Root open onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-40 bg-black/40" />
        <Dialog.Content
          aria-describedby={undefined}
          className="fixed top-1/2 left-1/2 z-50 grid max-h-[calc(100dvh-2rem)] w-[min(32rem,calc(100vw-2rem))] -translate-x-1/2 -translate-y-1/2 gap-4 overflow-y-auto rounded-lg border border-rule bg-raised p-5 text-ink shadow-xl"
        >
          <Dialog.Title className="text-lg font-semibold">{title}</Dialog.Title>
          {children}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

const control = "h-9 rounded-md border border-rule bg-raised px-2 text-sm";
const check = "flex items-center gap-2 text-sm";

/** The field a kind of link is declared as: on its first holding type (any one of a two-way kind's). */
function fieldOf(novel: Book, kind: LinkKind): EntryFieldDef | undefined {
  return kind.field ? novel.entityTypes.find((t) => t.key === kind.field!.type)?.fields?.find((f) => f.key === kind.field!.key) : undefined;
}

const typeName = (novel: Book, key: string) => {
  const t = novel.entityTypes.find((x) => x.key === key);
  return t ? typePlural(t) : key;
};

/** Why a kind of link with links written isn't removed: the server's words. */
const inUse = (label: string, n: number) => `${n === 1 ? "One link" : `${n} links`} of “${label}” ${n === 1 ? "is" : "are"} written: remove ${n === 1 ? "it" : "them"} first.`;

/** The book's kinds of link that are fields, each with how many links of it are written. */
export function KindsOfLink({ novelId, novel }: { novelId: string; novel: Book }) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const headingId = useId();
  const kinds = linkKinds(novel).filter((k) => k.field);
  const counts = new Map<string, number>();
  for (const l of bookLinks(novel)) counts.set(l.kind, (counts.get(l.kind) ?? 0) + 1);
  const [dialog, setDialog] = useState<{ kind: "new" } | { kind: "edit" | "remove"; link: LinkKind }>();
  const opener = useRef<HTMLElement | null>(null);
  const newButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    setDialog(undefined);
    requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : newButton.current)?.focus());
  };
  const open = (d: NonNullable<typeof dialog>, from: HTMLElement | null) => {
    opener.current = from;
    setDialog(d);
  };
  useCommands(() => [{ id: "links.newKind", title: "New kind of link…", group: "Links", keywords: ["relationship", "field", "connection"], run: () => open({ kind: "new" }, newButton.current) }], []);
  const remove = useMutation({
    mutationFn: (k: LinkKind) => api.bible.removeLinkKind(novelId, k.key),
    onSuccess: async (_, k) => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Removed the kind of link “${k.label}”.` });
      close();
    },
    onError: (e) => show({ message: `Couldn't remove it: ${e.message}` }),
  });
  return (
    <section aria-labelledby={headingId} className="grid gap-2">
      <div className="flex items-center justify-between gap-2">
        <h2 id={headingId} className="font-semibold">
          Kinds of link
        </h2>
        <Button ref={newButton} size="sm" variant="ghost" onClick={(e) => open({ kind: "new" }, e.currentTarget)}>
          New kind of link…
        </Button>
      </div>
      {kinds.length === 0 ? (
        <p className="text-sm text-muted">None yet: a kind of link says how two {vocabulary(novel.kind).entity.many} are linked, as a person is a member of a faction.</p>
      ) : (
        <ul aria-label="Kinds of link" className="grid gap-1 text-sm">
          {kinds.map((k) => {
            const f = fieldOf(novel, k);
            const style = linkStyle(novel, k.key);
            const n = counts.get(k.key) ?? 0;
            return (
              <li key={k.key} className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-rule px-3 py-1.5">
                <span className="flex min-w-0 items-center gap-2">
                  <LineSample color={style.slot} line={style.line} />
                  <span className="min-w-0">
                    {k.label}
                    {k.symmetric ? <span className="text-muted"> (both ways)</span> : k.reverse !== k.label && <span className="text-muted"> / {k.reverse}</span>}
                    <span className="text-muted">
                      {" "}
                      · {k.symmetric ? "" : `on ${typeName(novel, k.field!.type)}, `}
                      {n === 1 ? "1 link" : `${n} links`}
                      {f?.graph === false ? ", not on the graph" : ""}
                    </span>
                  </span>
                </span>
                <span className="flex gap-1">
                  <Button size="sm" variant="ghost" aria-label={`Edit “${k.label}”`} onClick={(e) => open({ kind: "edit", link: k }, e.currentTarget)}>
                    Edit
                  </Button>
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={`Remove “${k.label}”`}
                    // One with links written isn't removed: said at once, as the server would refuse it.
                    onClick={(e) => (n ? show({ message: inUse(k.label, n) }) : open({ kind: "remove", link: k }, e.currentTarget))}
                  >
                    Remove
                  </Button>
                </span>
              </li>
            );
          })}
        </ul>
      )}
      {dialog?.kind === "new" && <NewKindDialog novelId={novelId} novel={novel} onClose={close} />}
      {dialog?.kind === "edit" && <EditKindDialog novelId={novelId} novel={novel} link={dialog.link} onClose={close} />}
      {dialog?.kind === "remove" && (
        <Confirm
          open
          onOpenChange={(o) => !o && close()}
          title={`Remove “${dialog.link.label}”?`}
          description="It's taken off the types that have it. No link of it is written."
          action="Remove"
          danger
          busy={remove.isPending}
          onConfirm={() => remove.mutate(dialog.link)}
        />
      )}
    </section>
  );
}

/**
 * A new kind of link (#439): its name, read from the entry at its start; the types at each end; the
 * reverse, or the same both ways; one or several; the roles it can have; and its look. It's written as
 * one field on the type that holds it: by default the start, which a link says most about, or the end.
 */
function NewKindDialog({ novelId, novel, onClose }: { novelId: string; novel: Book; onClose: () => void }) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const ids = useId();
  const types = novel.entityTypes;
  const [label, setLabel] = useState("");
  const [from, setFrom] = useState(types[0]?.key ?? "");
  const [to, setTo] = useState<string[]>([]);
  const [twoWay, setTwoWay] = useState(false);
  const [reverse, setReverse] = useState("");
  const [several, setSeveral] = useState(true);
  const [roles, setRoles] = useState("");
  const [heldBy, setHeldBy] = useState<"from" | "to">("from");
  const [graph, setGraph] = useState(true);
  const [look, setLook] = useState<{ color: SeriesSlot; line: RelationshipLine }>({ color: nextSeriesSlot(novel), line: "solid" });
  const atEnd = !twoWay && to.length === 1 && heldBy === "to";
  const values = [...new Set(roles.split(",").map((r) => r.trim()).filter(Boolean))];
  const name = atEnd ? reverse.trim() : label.trim();
  const field: EntryFieldDef = {
    key: keyOf(name),
    label: name,
    holds: several ? "entries" : "entry",
    type: twoWay ? [...new Set([from, ...to])] : atEnd ? from : to.length === 1 ? to[0]! : to,
    ...(twoWay ? { symmetric: true } : reverse.trim() ? { reverse: atEnd ? label.trim() : reverse.trim() } : {}),
    ...(several && values.length ? { item: [{ key: "role", label: "Role", kind: "choice" as const, values }] } : {}),
    ...(graph ? {} : { graph: false }),
    style: look,
  };
  const holders = twoWay ? [...new Set([from, ...to])] : [atEnd ? to[0]! : from];
  const problem = !label.trim() ? undefined : !to.length ? "Choose the types at its other end." : atEnd && !reverse.trim() ? "Name it from the other end too: it's written there." : !field.key ? "Name it with a letter or a word." : undefined;
  const add = useMutation({
    mutationFn: () => api.bible.addLinkKind(novelId, holders, field),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Added the kind of link “${label.trim()}”.` });
      onClose();
    },
  });
  return (
    <Frame title="New kind of link" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (label.trim() && !problem) add.mutate();
        }}
        className="grid gap-3"
      >
        <Field label="Name" placeholder="Member of" value={label} onChange={(e) => setLabel(e.target.value)} required autoFocus />
        <div className="grid gap-1.5">
          <label htmlFor={`${ids}-from`} className="text-sm font-medium">
            From
          </label>
          <select id={`${ids}-from`} value={from} onChange={(e) => setFrom(e.target.value)} className={control}>
            {types.map((t) => (
              <option key={t.key} value={t.key}>
                {typePlural(t)}
              </option>
            ))}
          </select>
        </div>
        <fieldset className="grid gap-1.5">
          <legend className="mb-1 text-sm font-medium">To</legend>
          <div className="grid grid-cols-2 gap-1 sm:grid-cols-3">
            {types.map((t) => (
              <label key={t.key} className={check}>
                <input type="checkbox" checked={to.includes(t.key)} onChange={(e) => setTo(e.target.checked ? [...to, t.key] : to.filter((x) => x !== t.key))} />
                {typePlural(t)}
              </label>
            ))}
          </div>
        </fieldset>
        <label className={check}>
          <input type="checkbox" checked={twoWay} onChange={(e) => setTwoWay(e.target.checked)} />
          The same both ways (like “Allied with”)
        </label>
        {!twoWay && <Field label="From the other end" placeholder="Has member" value={reverse} onChange={(e) => setReverse(e.target.value)} />}
        <label className={check}>
          <input type="checkbox" checked={several} onChange={(e) => setSeveral(e.target.checked)} />
          Can link to several
        </label>
        {several && <Field label="Roles" placeholder="leader, member, agent" value={roles} onChange={(e) => setRoles(e.target.value)} />}
        {!twoWay && to.length === 1 && (
          <fieldset className="grid gap-1.5">
            <legend className="mb-1 text-sm font-medium">Written in</legend>
            <label className={check}>
              <input type="radio" name={`${ids}-held`} checked={heldBy === "from"} onChange={() => setHeldBy("from")} />
              Each of the {typeName(novel, from).toLowerCase()}
            </label>
            <label className={check}>
              <input type="radio" name={`${ids}-held`} checked={heldBy === "to"} onChange={() => setHeldBy("to")} />
              Each of the {typeName(novel, to[0]!).toLowerCase()}
            </label>
          </fieldset>
        )}
        <label className={check}>
          <input type="checkbox" checked={graph} onChange={(e) => setGraph(e.target.checked)} />
          Draw it on the graph
        </label>
        <LookFields color={look.color} line={look.line} onChange={(l) => setLook({ ...look, ...l })} />
        <p role="status" className="text-sm text-muted empty:hidden">
          {problem ?? ""}
        </p>
        {add.isError && <ErrorAlert title="Couldn't add it">{add.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!label.trim() || !!problem || add.isPending}>
            Add kind of link
          </Button>
        </div>
      </form>
    </Frame>
  );
}

/** A kind of link renamed, its reverse changed, restyled, kept off the graph or shown on the other end's cards, on every type that has it. */
function EditKindDialog({ novelId, novel, link, onClose }: { novelId: string; novel: Book; link: LinkKind; onClose: () => void }) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const f = fieldOf(novel, link);
  const was = linkStyle(novel, link.key);
  const [label, setLabel] = useState(link.label);
  const [reverse, setReverse] = useState(f?.reverse ?? "");
  const [graph, setGraph] = useState(f?.graph !== false);
  const [onCard, setOnCard] = useState(Boolean(f?.reverseCard));
  const [look, setLook] = useState<{ color: SeriesSlot; line: RelationshipLine }>({ color: was.slot, line: was.line });
  const save = useMutation({
    mutationFn: () =>
      api.bible.changeLinkKind(novelId, link.key, {
        ...(label.trim() !== link.label ? { label: label.trim() } : {}),
        ...(!link.symmetric && reverse.trim() !== (f?.reverse ?? "") ? { reverse: reverse.trim() || null } : {}),
        ...(look.color !== was.slot || look.line !== was.line ? { style: look } : {}),
        ...(graph !== (f?.graph !== false) ? { graph } : {}),
        ...(!link.symmetric && onCard !== Boolean(f?.reverseCard) ? { reverseCard: onCard } : {}),
      }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
      show({ message: `Saved the kind of link “${label.trim()}”.` });
      onClose();
    },
  });
  return (
    <Frame title={`Edit “${link.label}”`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          if (label.trim()) save.mutate();
        }}
        className="grid gap-3"
      >
        <Field label="Name" value={label} onChange={(e) => setLabel(e.target.value)} required autoFocus />
        {!link.symmetric && (
          <>
            <Field label="From the other end" value={reverse} onChange={(e) => setReverse(e.target.value)} />
            <label className={check}>
              <input type="checkbox" checked={onCard} onChange={(e) => setOnCard(e.target.checked)} />
              Show it on the other end's cards
            </label>
          </>
        )}
        <label className={check}>
          <input type="checkbox" checked={graph} onChange={(e) => setGraph(e.target.checked)} />
          Draw it on the graph
        </label>
        <LookFields color={look.color} line={look.line} onChange={(l) => setLook({ ...look, ...l })} />
        {save.isError && <ErrorAlert title="Couldn't save it">{save.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!label.trim() || save.isPending}>
            Save
          </Button>
        </div>
      </form>
    </Frame>
  );
}
