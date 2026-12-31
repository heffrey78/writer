import { graphTypes, linkKinds, typesInSentence, vocabulary, type Book, type LinksAt } from "@writer/core";
import { graphAt, graphKinds, linkChanges, RELATIONSHIP_GRAPH, type GraphFilter, type Point } from "@writer/core/diagrams";
import { relationshipMermaid, relationshipSvg } from "@writer/core/snapshots";
import { MoreHorizontal } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useMemo, useRef, useState } from "react";
import { api } from "../api.ts";
import { AddLinkDialog } from "../bible/add-link.tsx";
import { NewEntryDialog } from "../bible/new-entry.tsx";
import { RelationshipAtSceneDialog } from "../bible/relationships.tsx";
import { ExportItems } from "../diagrams/export-menu.tsx";
import { MENU_ITEM } from "../layout.tsx";
import { useNotice } from "../novel/notice.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { PAGE } from "../ui/page.ts";
import { useViewParams } from "../ui/view-params.ts";
import { AllView } from "./all-view.tsx";
import { EdgeDialog } from "./edge-dialog.tsx";
import { FiltersDialog, toggled } from "./filters-dialog.tsx";
import { lookAt, lookedAt, mostLinked } from "./looked-at.ts";
import { OneView } from "./one-view.tsx";
import { ViewSwitch } from "./view-switch.tsx";
import { WhereLine } from "./where-line.tsx";

const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : undefined);
const FILTERS = ["types", "rel", "thread", "from", "to"] as const;

type Editing = { kind: "add"; from: string; to?: string } | { kind: "edge" | "change" | "end"; id: string } | { kind: "entry" | "filters" };

/**
 * Who is connected to whom, at a point in the book (#536): one entry at a time with its links around
 * it, or all of them as a picture. The line at the top moves through the book, from one change to the
 * next. Filters narrow either to types of entry, kinds of link, a thread, or who is present in a range
 * of pieces. The view, the place, the entry and the filters are kept in the address.
 */
export function GraphPage({ novelId, novel }: { novelId: string; novel: Book }) {
  const w = vocabulary(novel.kind);
  const [params, set] = useViewParams();
  const show = useNotice((s) => s.show);
  const root = useRef<HTMLDivElement>(null);
  const menu = useRef<HTMLButtonElement>(null);
  const pieces = novel.pieces;
  const index = Math.max(0, pieces.findIndex((s) => s.id === params.get("at")));
  const piece = pieces[index];
  const at: LinksAt = useMemo(() => piece?.id ?? { start: true }, [piece?.id]);
  // A link added here starts at the piece the page is at, and is offered to end there (at the first: the beginning).
  const here = index > 0 ? piece?.id : undefined;
  const look = params.get("view") === "all" ? "all" : "one";

  const filterKey = FILTERS.map((k) => params.get(k) ?? "").join("|");
  const filtered = filterKey !== "||||";
  const filter: GraphFilter = useMemo(
    () => ({
      ...(list(params.get("types")) ? { types: list(params.get("types"))! } : {}),
      ...(list(params.get("rel")) ? { relationshipTypes: list(params.get("rel"))! } : {}),
      ...(params.get("thread") ? { thread: params.get("thread")! } : {}),
      ...(params.get("from") ? { from: params.get("from")! } : {}),
      ...(params.get("to") ? { to: params.get("to")! } : {}),
    }),
    [filterKey], // eslint-disable-line react-hooks/exhaustive-deps
  );
  const kinds = useMemo(() => graphKinds(novel), [novel]);
  const kindKeys = kinds.map((k) => k.key);
  const on = filter.relationshipTypes ?? kindKeys;
  const allTypes = novel.entityTypes.map((t) => t.key);
  // All keeps to the types the kind's picture is of; one entry's links go to any.
  const defaultTypes = look === "all" ? graphTypes(novel) : allTypes;

  const sel = params.get("sel");
  const has = (id: string | null | undefined) => (id ? novel.entities.find((e) => e.id === id) : undefined);
  const first = useMemo(() => mostLinked(novel), [novel]);
  // As the page was opened: Back to its first address is back to the entry it had then.
  const opened = useMemo(() => lookedAt(novelId), [novelId]);
  const entity = look === "one" ? (has(sel) ?? has(opened) ?? has(first)) : undefined;
  useEffect(() => {
    if (entity) lookAt(novelId, entity.id);
  }, [novelId, entity?.id]); // eslint-disable-line react-hooks/exhaustive-deps

  const view = useMemo(() => (look === "all" ? graphAt(novel, piece?.id, filter) : undefined), [look, novel, piece?.id, filter]);
  /** Whose links the filters by type and by who's present let show; every entry's, without them. */
  const present = useMemo(
    () => (filter.types || filter.thread || filter.from || filter.to ? new Set(graphAt(novel, undefined, { ...filter, types: filter.types ?? novel.entityTypes.map((t) => t.key) }).nodes.map((n) => n.id)) : undefined),
    [novel, filter],
  );
  const shows = (kind: string, other: string) => on.includes(kind) && (!present || present.has(other));

  // Where what's shown changes: one entry's own links, or those of the picture.
  const changes = useMemo(() => {
    const drawn = new Set(linkKinds(novel).filter((k) => k.graph && (!filter.relationshipTypes || filter.relationshipTypes.includes(k.key))).map((k) => k.key));
    const names = view && new Set(view.nodes.map((n) => n.id));
    return linkChanges(novel, (l) => {
      if (!drawn.has(l.kind) || l.from === l.to) return false;
      if (names) return names.has(l.from) && names.has(l.to);
      if (l.from !== entity?.id && l.to !== entity?.id) return false;
      return !present || present.has(l.from === entity.id ? l.to : l.from);
    });
  }, [novel, filter, view, entity?.id, present]); // eslint-disable-line react-hooks/exhaustive-deps

  const [editing, setEditing] = useState<Editing>();
  // Only what was open when it was asked: a dialog's save can end after it has gone, with another opened since.
  const close = () => setEditing((now) => (now === editing ? undefined : now));
  /** Closed, with the focus back at what opened it, which a menu or a line drawn doesn't leave it on. */
  const closeTo = (opener: () => HTMLElement | null | undefined) => {
    close();
    setTimeout(() => {
      if (!document.activeElement || document.activeElement === document.body || document.activeElement.id === "main") opener()?.focus();
    }, 50);
  };
  const closeAdd = () => {
    const from = editing?.kind === "add" ? editing.from : "";
    closeTo(() => root.current?.querySelector<HTMLElement>(`[data-add-link], [data-name="${CSS.escape(from)}"]`));
  };
  const edited = editing && "id" in editing ? novel.relationships.find((r) => r.id === editing.id) : undefined;

  // The first name moved by hand keeps the rest where they are too: laid out again around it, they would jump.
  const save = (positions: Record<string, Point>) => {
    const kept = novel.layouts[RELATIONSHIP_GRAPH]?.nodes ?? {};
    const rest = Object.fromEntries((view?.nodes ?? []).filter((n) => n.linked && !kept[n.id] && !positions[n.id]).map((n) => [n.id, { x: Math.round(n.x), y: Math.round(n.y) }]));
    void api.saveLayout(novelId, RELATIONSHIP_GRAPH, { ...rest, ...positions }).catch((e: unknown) => show({ message: `Couldn't save where you put that: ${e instanceof Error ? e.message : String(e)}` }));
  };
  const alone = (id: string) => set({ view: undefined, sel: id }, { push: true });
  const clear = () => set({ types: undefined, rel: undefined, thread: undefined, from: undefined, to: undefined });
  // In the picture, a kind turned off shows in its key.
  const saysFiltered = filtered && (look === "one" || FILTERS.some((k) => k !== "rel" && params.get(k)));

  return (
    <div ref={root} className={cn(PAGE, "flex flex-col gap-4 md:min-h-full", look === "all" && "md:h-full")}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-xl font-semibold">Relationships</h1>
        <div className="flex items-center gap-2 max-md:contents">
          <div className="max-md:order-1 max-md:w-full">
            <ViewSwitch value={look} onChange={(v) => set(v === "all" ? { view: "all", sel: undefined } : { view: undefined, sel: sel ?? lookedAt(novelId) }, { push: true })} />
          </div>
          <DropdownMenu.Root modal={false}>
            <DropdownMenu.Trigger asChild>
              <Button ref={menu} variant="ghost" aria-label="More" title="More" className="px-2 max-md:size-11">
                <MoreHorizontal className="size-4" aria-hidden />
              </Button>
            </DropdownMenu.Trigger>
            <DropdownMenu.Portal container={document.getElementById("main")}>
              <DropdownMenu.Content align="end" className="z-50 min-w-48 rounded-md border border-rule bg-raised p-1 text-ink shadow-lg max-md:[&_[role=menuitem]]:min-h-11">
                <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setEditing({ kind: "entry" })}>
                  New {w.entity.one}…
                </DropdownMenu.Item>
                <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setEditing({ kind: "filters" })}>
                  Filters{filtered && " (on)"}…
                </DropdownMenu.Item>
                <DropdownMenu.Separator className="my-1 h-px bg-rule" />
                <ExportItems
                  name={piece ? `relationships-at-${piece.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : "relationships"}
                  svg={() => relationshipSvg(novel, piece?.id, piece ? `Relationships at “${piece.title}”` : "Relationships", filter)}
                  mermaid={() => relationshipMermaid(novel, piece?.id, filter)}
                />
              </DropdownMenu.Content>
            </DropdownMenu.Portal>
          </DropdownMenu.Root>
        </div>
      </div>
      {piece ? (
        <WhereLine novel={novel} index={index} changes={changes} onGo={(id) => set({ at: id })} />
      ) : (
        <p className="text-muted">
          The {w.content.one} has no {w.piece.many} yet: these are the relationships that hold from the start.
        </p>
      )}
      {saysFiltered && (
        <p className="flex flex-wrap items-center gap-2 text-sm">
          Filters are on.
          <Button size="sm" className="max-md:h-11" onClick={clear}>
            Clear filters
          </Button>
        </p>
      )}
      {look === "one" ? (
        entity ? (
          <OneView
            novelId={novelId}
            novel={novel}
            entity={entity}
            at={at}
            here={here}
            show={shows}
            hrefOf={(id) => {
              const next = new URLSearchParams(params);
              next.set("sel", id);
              return `?${next}`;
            }}
            onChoose={alone}
            onAdd={() => setEditing({ kind: "add", from: entity.id })}
            onRelationship={(id) => setEditing({ kind: "edge", id })}
          />
        ) : (
          <Empty novel={novel} />
        )
      ) : view!.nodes.length ? (
        <AllView
          novel={novel}
          view={view!}
          at={at}
          kinds={kinds}
          on={on}
          selected={sel ?? undefined}
          onToggle={(k) => set({ rel: toggled(kindKeys, on, k, kindKeys) })}
          onSelect={(id) => set({ sel: id })}
          onAlone={alone}
          onConnect={(from, to) => setEditing({ kind: "add", from, to })}
          onMoved={save}
        />
      ) : filtered ? (
        <p className="p-6 text-muted">Nothing matches these filters.</p>
      ) : (
        <Empty novel={novel} />
      )}

      {editing?.kind === "add" && has(editing.from) && <AddLinkDialog novelId={novelId} novel={novel} entity={has(editing.from)!} other={editing.to} since={here} onClose={closeAdd} />}
      {editing?.kind === "edge" && edited && (
        <EdgeDialog
          novelId={novelId}
          novel={novel}
          relationship={edited}
          sceneTitle={here ? piece?.title : undefined}
          onChange={() => setEditing({ kind: "change", id: edited.id })}
          onEnd={() => setEditing({ kind: "end", id: edited.id })}
          onClose={() => closeTo(() => root.current?.querySelector<HTMLElement>("[data-add-link]"))}
        />
      )}
      {(editing?.kind === "change" || editing?.kind === "end") && edited && has(edited.from) && (
        <RelationshipAtSceneDialog novelId={novelId} novel={novel} entity={has(edited.from)!} kind={editing.kind} relationship={edited} at={here} onClose={() => closeTo(() => root.current?.querySelector<HTMLElement>("[data-add-link]"))} />
      )}
      {editing?.kind === "filters" && (
        <FiltersDialog novel={novel} filter={filter} kinds={kinds} defaultTypes={defaultTypes} filtered={filtered} onChange={set} onClear={clear} onClose={() => closeTo(() => menu.current)} />
      )}
      <NewEntryDialog novelId={novelId} novel={novel} type={undefined} open={editing?.kind === "entry"} onOpenChange={(o) => !o && closeTo(() => root.current?.querySelector<HTMLElement>("[data-add-link]") ?? menu.current)} onCreated={alone} />
    </div>
  );
}

function Empty({ novel }: { novel: Book }) {
  const w = vocabulary(novel.kind);
  const types = graphTypes(novel);
  return (
    <p className="p-6 text-muted">
      No {typesInSentence(novel.entityTypes.filter((t) => types.includes(t.key)))} yet. Add some in the {w.codex.one} to see how they relate.
    </p>
  );
}
