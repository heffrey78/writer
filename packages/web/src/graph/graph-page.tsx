import { backlinks, graphTypes, pieceSections, readFields, roleOf, typesInSentence, vocabulary, type Book } from "@writer/core";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api.ts";
import { sceneItems } from "../bible/pickers.ts";
import { NewEntryDialog } from "../bible/new-entry.tsx";
import { AddLinkDialog } from "../bible/add-link.tsx";
import { RelationshipAtSceneDialog } from "../bible/relationships.tsx";
import { typePlural } from "@writer/core";
import { chapterTitle } from "../novel/navigation.tsx";
import { useNotice } from "../novel/notice.tsx";
import { useTheme } from "../theme.ts";
import { Button } from "../ui/button.tsx";
import { Picker } from "../ui/picker.tsx";
import { useViewParams } from "../ui/view-params.ts";
import { relationshipMermaid, relationshipSvg } from "@writer/core/snapshots";
import { ExportMenu } from "../diagrams/export-menu.tsx";
import { EdgeDialog } from "./edge-dialog.tsx";
import { GraphCanvas } from "./graph-canvas.tsx";
import { graphAt, graphKinds, RELATIONSHIP_GRAPH, type GraphFilter } from "@writer/core/diagrams";
import { PAGE } from "../ui/page.ts";
import { cn } from "../ui/cn.ts";

const list = (v: string | null) => (v ? v.split(",").filter(Boolean) : undefined);

/** How long each scene shows while playing, by speed. */
const SPEEDS = { slow: 2000, normal: 1000, fast: 400 } as const;
type Speed = keyof typeof SPEEDS;

type Editing = { kind: "add"; from: string; to?: string } | { kind: "edge" | "change" | "end"; id: string } | { kind: "entry" };

/**
 * Who is connected to whom, at a point in the story: entities as nodes (the kind's graphTypes, unless the
 * filters say otherwise), the relationships holding at the chosen scene as edges. The slider (or the
 * scene picker) moves through the book. Filters narrow it to entity types, relationship types, a
 * plotline, or who is present in a range of scenes. Selecting a node brings out its relationships and
 * lists the scenes it's in. The scene, filters and selection are kept in the address. Nodes can be
 * placed by dragging or with the arrow keys, and stay put. Beside the graph, the same relationships
 * as a list.
 */
export function GraphPage({ novelId, novel }: { novelId: string; novel: Book }) {
  const w = vocabulary(novel.kind);
  const [params, set] = useViewParams();
  const theme = useTheme((s) => s.theme);
  const show = useNotice((s) => s.show);
  const id = useId();
  const scenes = novel.pieces;
  const index = Math.max(0, scenes.findIndex((s) => s.id === params.get("at")));
  const scene = scenes[index];
  const chapter = scene && pieceSections(novel).find((c) => c.id === scene.sectionId);

  const filter: GraphFilter = {
    ...(list(params.get("types")) ? { types: list(params.get("types"))! } : {}),
    ...(list(params.get("rel")) ? { relationshipTypes: list(params.get("rel"))! } : {}),
    ...(params.get("thread") ? { thread: params.get("thread")! } : {}),
    ...(params.get("from") ? { from: params.get("from")! } : {}),
    ...(params.get("to") ? { to: params.get("to")! } : {}),
  };
  const filterKey = ["types", "rel", "thread", "from", "to"].map((k) => params.get(k) ?? "").join("|");
  const view = useMemo(() => graphAt(novel, scene?.id, filter), [novel, scene?.id, filterKey]); // eslint-disable-line react-hooks/exhaustive-deps
  const filtered = filterKey !== "||||";

  const selectedId = params.get("sel") ?? undefined;
  const selected = selectedId ? novel.entities.find((e) => e.id === selectedId && view.nodes.some((n) => n.id === e.id)) : undefined;

  const go = (sceneId: string | undefined) => sceneId && set({ at: sceneId });

  const shown = graphTypes(novel);
  const types = filter.types ?? shown;
  // Kinds of link: relationship types and the fields that link entries (#403).
  const kinds = useMemo(() => graphKinds(novel), [novel]);
  const kindKeys = kinds.map((k) => k.key);
  const relTypes = filter.relationshipTypes ?? kindKeys;
  const navigate = useNavigate();
  /** A link written in an entry's field is changed on that entry's page; a relationship in its dialog. */
  const openEdge = (edgeId: string) => {
    const holder = view.edges.find((e) => e.id === edgeId)?.holder;
    if (holder) void navigate(`/novels/${novelId}/bible/${holder}`);
    else setEditing({ kind: "edge", id: edgeId });
  };
  const toggle = (key: "types" | "rel", all: string[], current: string[], value: string, defaults: string[]) => {
    const next = current.includes(value) ? current.filter((v) => v !== value) : [...current, value];
    const ordered = all.filter((v) => next.includes(v));
    set({ [key]: ordered.join(",") === defaults.join(",") ? undefined : ordered.join(",") || "none" });
  };

  const save = (positions: Record<string, { x: number; y: number }>) =>
    void api.saveLayout(novelId, RELATIONSHIP_GRAPH, positions).catch((e: unknown) => show({ message: `Couldn't save where you put that: ${e instanceof Error ? e.message : String(e)}` }));

  // A thread to follow (a plotline), for a kind whose pieces have them.
  const threading = readFields(novel.kind).find((f) => f.threads && "entityType" in f.type);
  const threadType = threading && "entityType" in threading.type ? threading.type.entityType : undefined;
  const threads = novel.entities.filter((e) => threadType !== undefined && e.type === threadType).sort((a, b) => a.name.localeCompare(b.name));
  const sceneList = useMemo(() => sceneItems(novel), [novel]);
  const shownList = selected ? view.list.filter((r) => view.edges.some((e) => e.id === r.id && (e.source === selected.id || e.target === selected.id))) : view.list;
  // Play: the slider steps through the book on its own, until the end or until the author does anything.
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>("normal");
  const playButton = useRef<HTMLButtonElement>(null);
  const sliderRef = useRef<HTMLInputElement>(null);
  const play = () => {
    if (!playing && index >= scenes.length - 1) go(scenes[0]?.id);
    setPlaying(!playing);
  };
  useEffect(() => {
    if (!playing) return;
    if (index >= scenes.length - 1) return setPlaying(false);
    const timer = setTimeout(() => go(scenes[index + 1]?.id), SPEEDS[speed]);
    return () => clearTimeout(timer);
  }, [playing, index, speed]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => {
    if (!playing) return;
    const stop = (e: Event) => {
      if (e.target === playButton.current) return; // its own click toggles
      if (e instanceof KeyboardEvent && e.key === " " && e.target === sliderRef.current) return; // the slider's own toggle
      setPlaying(false);
    };
    document.addEventListener("pointerdown", stop, true);
    document.addEventListener("keydown", stop, true);
    return () => {
      document.removeEventListener("pointerdown", stop, true);
      document.removeEventListener("keydown", stop, true);
    };
  }, [playing]);

  const [editing, setEditing] = useState<Editing>();
  // Only what was open when it was asked: a dialog's save can end after it has gone, with another opened since.
  const close = () => setEditing((now) => (now === editing ? undefined : now));
  const addButton = useRef<HTMLButtonElement>(null);
  /** Back to the button that opened it; one a line drawn opened has none. */
  const closeAdd = () => {
    close();
    if (editing?.kind === "add" && !editing.to) requestAnimationFrame(() => addButton.current?.focus());
  };
  const editedRel = editing && "id" in editing ? novel.relationships.find((r) => r.id === editing.id) : undefined;
  const entityOf = (entityId: string) => novel.entities.find((e) => e.id === entityId);
  // A link added on the graph starts at the scene the graph is at (none: the beginning).
  const since = index > 0 ? scene?.id : undefined;

  const appears = useMemo(() => (selected ? backlinks(novel, selected.id).scenes.filter((s) => s.scene.position >= 0) : []), [novel, selected]);

  return (
    <div className={cn(PAGE, "grid h-full grid-rows-[auto_minmax(24rem,1fr)] gap-3")}>
      <div className="grid gap-3">
        <div className="flex flex-wrap items-baseline justify-between gap-3">
          <h1 className="text-xl font-semibold">Relationships</h1>
          <div className="flex gap-2">
            <Button size="sm" onClick={() => setEditing({ kind: "entry" })}>
              New {w.entity.one}
            </Button>
            <ExportMenu
              name={scene ? `relationships-at-${scene.title.toLowerCase().replace(/[^a-z0-9]+/g, "-")}` : "relationships"}
              svg={() => relationshipSvg(novel, scene?.id, scene ? `Relationships at “${scene.title}”` : "Relationships", filter)}
              mermaid={() => relationshipMermaid(novel, scene?.id, filter)}
            />
          </div>
        </div>
        {scene ? (
          <div className="flex flex-wrap items-end gap-4">
            <div className="grid min-w-64 flex-1 gap-1.5">
              <label htmlFor={`${id}-slider`} className="text-sm font-medium">
                Position in the {w.content.one}
              </label>
              <input
                ref={sliderRef}
                id={`${id}-slider`}
                onKeyDown={(e) => {
                  if (e.key !== " ") return;
                  e.preventDefault();
                  play();
                }}
                aria-keyshortcuts="Space"
                type="range"
                min={0}
                max={scenes.length - 1}
                step={1}
                value={index}
                onChange={(e) => go(scenes[Number(e.target.value)]?.id)}
                aria-valuetext={`${w.piece.One} ${index + 1} of ${scenes.length}: ${scene.title}${chapter ? `, in ${chapterTitle(novel, chapter)}` : ""}`}
                className="accent-[var(--ghw-accent)]"
              />
              <p className="text-xs text-muted" aria-hidden>
                {w.piece.One} {index + 1} of {scenes.length}
                {chapter && ` · ${chapterTitle(novel, chapter)}`}
              </p>
            </div>
            <Picker label={w.piece.One} items={sceneList} value={scene.id} onChange={go} className="w-64" />
            <div className="flex items-end gap-2">
              <Button ref={playButton} aria-pressed={playing} onClick={play} title="Space, on the slider">
                {playing ? "Pause" : "Play"}
              </Button>
              <label className="grid gap-1.5 text-sm font-medium">
                Speed
                <select value={speed} onChange={(e) => setSpeed(e.target.value as Speed)} className="h-9 rounded-md border border-rule bg-raised px-2 font-normal">
                  <option value="slow">Slow</option>
                  <option value="normal">Normal</option>
                  <option value="fast">Fast</option>
                </select>
              </label>
            </div>
            <p role="status" className="sr-only">
              {playing ? `At “${scene.title}”` : ""}
            </p>
          </div>
        ) : (
          <p className="text-muted">The {w.content.one} has no {w.piece.many} yet: the graph shows relationships that hold from the start.</p>
        )}
        <details className="rounded-md border border-rule px-3 py-2 text-sm" open={filtered || undefined}>
          <summary className="cursor-pointer font-medium">Filters{filtered ? " (on)" : ""}</summary>
          <div className="mt-3 flex flex-wrap items-start gap-x-6 gap-y-3">
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-xs font-semibold text-muted">Show</legend>
              {novel.entityTypes.map((t) => (
                <label key={t.key} className="flex items-center gap-2">
                  <input type="checkbox" checked={types.includes(t.key)} onChange={() => toggle("types", novel.entityTypes.map((x) => x.key), types, t.key, shown)} />
                  {typePlural(t)}
                </label>
              ))}
            </fieldset>
            <fieldset className="grid gap-1">
              <legend className="mb-1 text-xs font-semibold text-muted">Links</legend>
              {kinds.map((k) => (
                <label key={k.key} className="flex items-center gap-2">
                  <input type="checkbox" checked={relTypes.includes(k.key)} onChange={() => toggle("rel", kindKeys, relTypes, k.key, kindKeys)} />
                  {k.relationship ? k.label : k.title}
                </label>
              ))}
            </fieldset>
            <div className="grid gap-3">
              {threading && (
                <div className="grid gap-1">
                  <label htmlFor={`${id}-thread`} className="text-xs font-semibold text-muted">
                    In {vocabulary(novel.kind).piece.many} of the {roleOf(threading)}
                  </label>
                  <select id={`${id}-thread`} value={filter.thread ?? ""} onChange={(e) => set({ thread: e.target.value || undefined })} className="h-8 rounded-md border border-rule bg-raised px-2">
                    <option value="">Any</option>
                    {threads.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.name}
                      </option>
                    ))}
                  </select>
                </div>
              )}
              <div className="flex flex-wrap gap-2">
                <Picker label="Present from" items={sceneList} value={filter.from} onChange={(v) => set({ from: v })} placeholder="The start" allowNone className="w-56" />
                <Picker label="to" items={sceneList} value={filter.to} onChange={(v) => set({ to: v })} placeholder="The end" allowNone className="w-56" />
              </div>
            </div>
            {filtered && (
              <Button size="sm" onClick={() => set({ types: undefined, rel: undefined, thread: undefined, from: undefined, to: undefined })}>
                Clear filters
              </Button>
            )}
          </div>
        </details>
      </div>
      <div className="grid min-h-0 gap-4 lg:grid-cols-[minmax(0,1fr)_18rem]">
        <div className="ghw-graph min-h-96 overflow-hidden rounded-lg border border-rule bg-raised">
          {view.nodes.length ? (
            <GraphCanvas
              nodes={view.nodes}
              edges={view.edges}
              label="Relationship graph"
              onNodesMoved={save}
              colorMode={theme}
              selected={selected?.id}
              onSelect={(sel) => set({ sel })}
              onConnect={(from, to) => setEditing({ kind: "add", from, to })}
              onEdgeOpen={openEdge}
            />
          ) : (
            <p className="p-6 text-muted">{filtered ? "Nothing matches these filters." : `No ${typesInSentence(novel.entityTypes.filter((t) => shown.includes(t.key)))} yet. Add some in the ${w.codex.one} to see how they relate.`}</p>
          )}
        </div>
        <section aria-labelledby={`${id}-list`} className="grid content-start gap-2 text-sm lg:overflow-y-auto">
          <h2 id={`${id}-list`} className="font-semibold">
            {selected ? selected.name : scene ? `At “${scene.title}”` : "From the start"}
          </h2>
          {selected && (
            <p className="text-xs text-muted">
              {scene ? `At “${scene.title}”.` : ""}{" "}
              <button type="button" onClick={() => set({ sel: undefined })} className="text-accent underline underline-offset-2">
                Show everyone
              </button>
            </p>
          )}
          {shownList.length ? (
            <ul className="grid gap-1.5" aria-label="Relationships">
              {shownList.map((r) => {
                const holder = view.edges.find((e) => e.id === r.id)?.holder;
                return (
                  <li key={r.id} className="flex items-start justify-between gap-2">
                    <span>{r.text}</span>
                    {holder ? (
                      <Link to={`/novels/${novelId}/bible/${holder}`} aria-label={`Change “${r.text}” on ${entityOf(holder)?.name ?? "its entry"}'s page`} className="shrink-0 text-xs text-accent underline underline-offset-2">
                        Change
                      </Link>
                    ) : (
                      <button type="button" onClick={() => setEditing({ kind: "edge", id: r.id })} aria-label={`Edit “${r.text}”`} className="shrink-0 text-xs text-accent underline underline-offset-2">
                        Edit
                      </button>
                    )}
                  </li>
                );
              })}
            </ul>
          ) : (
            <p className="text-muted">No relationships here.</p>
          )}
          {selected && (
            <>
              <h3 className="mt-2 font-semibold">Appears in</h3>
              {appears.length ? (
                <ul className="grid gap-1" aria-label={`${w.piece.Many} with ${selected.name}`}>
                  {appears.map(({ scene: s }) => (
                    <li key={s.id}>
                      <Link to={`/novels/${novelId}/scene/${s.id}`} className="text-accent underline-offset-2 hover:underline">
                        {s.title}
                      </Link>
                    </li>
                  ))}
                </ul>
              ) : (
                <p className="text-muted">No {w.piece.many} yet.</p>
              )}
              <div className="mt-2 flex flex-wrap gap-2">
                <Button ref={addButton} size="sm" onClick={() => setEditing({ kind: "add", from: selected.id })}>
                  Add a relationship
                </Button>
                <Link to={`/novels/${novelId}/bible/${selected.id}`} className="self-center text-accent underline-offset-2 hover:underline">
                  Open the {w.entity.one}
                </Link>
              </div>
            </>
          )}
        </section>
      </div>
      {editing?.kind === "add" && entityOf(editing.from) && (
        <AddLinkDialog novelId={novelId} novel={novel} entity={entityOf(editing.from)!} other={editing.to} since={since} onClose={closeAdd} />
      )}
      {editing?.kind === "edge" && editedRel && (
        <EdgeDialog
          novelId={novelId}
          novel={novel}
          relationship={editedRel}
          sceneTitle={index > 0 ? scene?.title : undefined}
          onChange={() => setEditing({ kind: "change", id: editedRel.id })}
          onEnd={() => setEditing({ kind: "end", id: editedRel.id })}
          onClose={close}
        />
      )}
      {(editing?.kind === "change" || editing?.kind === "end") && editedRel && entityOf(editedRel.from) && (
        <RelationshipAtSceneDialog novelId={novelId} novel={novel} entity={entityOf(editedRel.from)!} kind={editing.kind} relationship={editedRel} at={index > 0 ? scene?.id : undefined} onClose={close} />
      )}
      <NewEntryDialog
        novelId={novelId}
        novel={novel}
        type={undefined}
        open={editing?.kind === "entry"}
        onOpenChange={(o) => !o && close()}
        onCreated={(newId, type) => set({ sel: newId, types: types.includes(type) ? params.get("types") ?? undefined : [...types, type].join(",") })}
      />
    </div>
  );
}
