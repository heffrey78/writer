import { entryPresence, relationshipsAt, relationshipStyle, vocabulary, type Entity, type Book, type Relationship } from "@writer/core";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { DropdownMenu } from "radix-ui";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { api, keys } from "../api.ts";
import { MENU_ITEM } from "../layout.tsx";
import { useCurrentScene } from "../novel/current.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Confirm } from "../ui/confirm.tsx";
import { describeRelationship as describe } from "@writer/core/diagrams";
import { ProfileSection } from "./profile.tsx";
import { RelationshipLines } from "./relationship-types.tsx";
import { AddRelationshipDialog, RelationshipAtSceneDialog } from "./relationships.tsx";
import { StripHeader } from "./strip.tsx";

/*
 * Relationships as arcs (heffrey78/gh-writer#160): each of an entry's relationships a bar over the same scenes as its
 * strip, those it holds in, in its type's colour and line, named on the
 * bar. Bars are grouped by who the relationship is with, stacked where they overlap. A marker under
 * them (arrow keys, or a click) reads what holds at one scene. A bar opens its changes.
 */

type Lane = { r: Relationship; start: number; end: number }[];

const BORDER = { solid: "solid", dashed: "dashed", dotted: "dotted" } as const;

export function RelationshipArcs({
  novelId,
  novel,
  entity,
  compact,
  id,
  readAt,
  onReadAt,
  within,
}: {
  novelId: string;
  novel: Book;
  entity: Entity;
  compact?: boolean;
  id?: string;
  /** Drawn inside the page's Links section (#403), under a heading of its own level below it, rather than as a section of the profile. */
  within?: boolean;
  /** The piece the whole profile is read at (#140): the marker follows it, and moving the marker reads the profile there. */
  readAt?: string | undefined;
  onReadAt?: (piece: string) => void;
}) {
  /** The name column: narrower in the sidebar. */
  const cols = compact ? "grid-cols-[4.5rem_minmax(0,1fr)]" : "grid-cols-[6.5rem_minmax(0,1fr)]";
  const queryClient = useQueryClient();
  const presence = useMemo(() => entryPresence(novel, entity.id), [novel, entity.id]);
  const n = presence?.scenes.length ?? 0;
  const current = useCurrentScene((s) => s.scene);
  const [at, setAt] = useState(() => Math.max(0, novel.pieces.findIndex((s) => s.id === current?.id)));
  // Beside the text, the marker follows the scene the author is in.
  useEffect(() => {
    const i = novel.pieces.findIndex((s) => s.id === current?.id);
    if (i >= 0) setAt(i);
  }, [current?.id, novel]);
  useEffect(() => {
    const i = novel.pieces.findIndex((s) => s.id === readAt);
    if (i >= 0) setAt(i);
  }, [readAt, novel]);
  const [dialog, setDialog] = useState<{ kind: "add" } | { kind: "change" | "end" | "remove"; relationship: Relationship }>();
  // Focus goes back where the dialog was opened from: the relationship's bar, or Add a relationship when
  // the bar is gone (removed, or redrawn as a change split it). The dialogs have no trigger to go back to.
  const opener = useRef<HTMLElement | null>(null);
  const addButton = useRef<HTMLButtonElement>(null);
  const close = () => {
    setDialog(undefined);
    requestAnimationFrame(() => (opener.current?.isConnected ? opener.current : addButton.current)?.focus());
  };
  const markerName = useId();
  const headingId = useId();
  const refresh = () => queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
  const remove = useMutation({ mutationFn: (id: string) => api.bible.deleteRelationship(novelId, id), onSuccess: refresh });

  // By who it's with (in the order they first appear), each in lanes where they overlap.
  const groups = useMemo(() => {
    const index = new Map(novel.pieces.map((s, i) => [s.id, i]));
    const holds = novel.pieces.map((p) => new Set(relationshipsAt(novel, p.id)));
    /** The runs of scenes it holds in: more than one where a flashback is from before or after it (D32). One that holds in none is drawn where it starts, to be opened. */
    const runs = (r: Relationship): { start: number; end: number }[] => {
      const out: { start: number; end: number }[] = [];
      holds.forEach((there, i) => {
        if (!there.has(r)) return;
        const last = out.at(-1);
        if (last?.end === i) last.end++;
        else out.push({ start: i, end: i + 1 });
      });
      const at = Math.min(r.since ? (index.get(r.since) ?? 0) : 0, Math.max(0, n - 1));
      return out.length ? out : [{ start: at, end: at + 1 }];
    };
    const mine = novel.relationships
      .filter((r) => r.from === entity.id || r.to === entity.id)
      .flatMap((r) => runs(r).map((run) => ({ r, ...run })))
      // The longest first where they start together, so a lasting one heads its row.
      .sort((a, b) => a.start - b.start || b.end - a.end);
    const byOther = new Map<string, Lane[]>();
    for (const bar of mine) {
      const other = bar.r.from === entity.id ? bar.r.to : bar.r.from;
      const lanes = byOther.get(other) ?? [];
      const lane = lanes.find((l) => l.every((b) => b.end <= bar.start || b.start >= bar.end));
      if (lane) lane.push(bar);
      else lanes.push([bar]);
      byOther.set(other, lanes);
    }
    return [...byOther];
  }, [novel, entity.id, n]);

  const scene = novel.pieces[Math.min(at, n - 1)];
  const holding = scene ? relationshipsAt(novel, scene.id).filter((r) => r.from === entity.id || r.to === entity.id) : [];
  const name = (id: string) => novel.entities.find((e) => e.id === id)?.name ?? id;
  const typeLabel = (r: Relationship) => {
    const type = novel.relationshipTypes.find((t) => t.key === r.type);
    return (r.from === entity.id || type?.symmetric ? type?.label : (type?.inverse_label ?? type?.label)) ?? r.type;
  };

  const add = (
        <Button
          ref={addButton}
          size="sm"
          variant="ghost"
          onClick={() => {
            opener.current = addButton.current;
            setDialog({ kind: "add" });
          }}
        >
          <Plus className="size-4" aria-hidden /> Add a relationship
        </Button>
  );
  const body = (
    <>
      {groups.length === 0 ? (
        <p className="text-sm text-muted">No relationships yet.</p>
      ) : (
        presence &&
        n > 0 && (
          <>
            <div className={cn("grid items-center gap-x-3 gap-y-1.5", cols)}>
              <StripHeader presence={presence} />
            </div>
            <ul aria-label="All relationships" className="grid gap-2">
              {groups.map(([other, lanes]) => (
                <li key={other} className={cn("grid items-start gap-x-3", cols)}>
                  <Link to={`/novels/${novelId}/bible/${other}`} className="truncate pt-0.5 text-sm text-accent underline decoration-accent/35 underline-offset-[3px] hover:decoration-accent">
                    {name(other)}
                  </Link>
                  <div className="grid gap-1">
                    {lanes.map((lane, i) => (
                      <div key={i} className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                        {lane.map(({ r, start, end }) => {
                          const { slot, line } = relationshipStyle(novel, r.type);
                          const said = describe(novel, entity.id, r);
                          return (
                            <DropdownMenu.Root key={`${r.id}:${start}`} modal={false}>
                              <DropdownMenu.Trigger asChild>
                                <button
                                  type="button"
                                  title={said}
                                  onFocus={(e) => (opener.current = e.currentTarget)}
                                  style={{
                                    gridColumn: `${start + 1} / ${end + 1}`,
                                    borderColor: `var(--ghw-${slot})`,
                                    borderStyle: BORDER[line],
                                    background: `color-mix(in srgb, var(--ghw-${slot}) 16%, transparent)`,
                                  }}
                                  // Relative: its words for a screen reader are placed in it, clipped with the rest, not after the line's end (which widened a phone's page).
                                  className="relative min-w-0 truncate rounded-[4px] border-2 px-1.5 py-0.5 text-left text-xs text-ink hover:brightness-95 focus-visible:ring-2 focus-visible:ring-accent focus-visible:outline-none"
                                >
                                  <span aria-hidden>
                                    {typeLabel(r)}
                                    {r.note ? ` · ${r.note}` : ""}
                                  </span>
                                  <span className="sr-only">{said}</span>
                                </button>
                              </DropdownMenu.Trigger>
                              <DropdownMenu.Portal>
                                <DropdownMenu.Content align="start" sideOffset={4} className="z-50 min-w-44 rounded-md border border-rule bg-raised p-1 shadow-lg">
                                  <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setDialog({ kind: "change", relationship: r })}>
                                    Change at…
                                  </DropdownMenu.Item>
                                  <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setDialog({ kind: "end", relationship: r })}>
                                    End at…
                                  </DropdownMenu.Item>
                                  <DropdownMenu.Item className={MENU_ITEM} onSelect={() => setDialog({ kind: "remove", relationship: r })}>
                                    Remove…
                                  </DropdownMenu.Item>
                                </DropdownMenu.Content>
                              </DropdownMenu.Portal>
                            </DropdownMenu.Root>
                          );
                        })}
                      </div>
                    ))}
                  </div>
                </li>
              ))}
            </ul>

            {/* The marker: one scene at a time, by arrow keys or a click, read below. */}
            <div className={cn("grid items-center gap-x-3", cols)}>
              <span className="text-[13px] text-muted">As of</span>
              <div role="radiogroup" aria-label={`The relationships as of ${vocabulary(novel.kind).piece.a}`} className="grid gap-[3px]" style={{ gridTemplateColumns: `repeat(${n}, minmax(0, 1fr))` }}>
                  {presence.scenes.map(({ scene: s }, i) => (
                    <label key={s.id} title={s.title} className={cn("flex cursor-pointer justify-center rounded-sm text-[11px] leading-4 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-accent", i === at ? "text-ink" : "text-rule hover:text-muted")}>
                      <input type="radio" name={markerName} checked={i === at} onChange={() => {
                        setAt(i);
                        onReadAt?.(s.id);
                      }} className="sr-only" />
                      <span aria-hidden>▲</span>
                      <span className="sr-only">{s.title}</span>
                    </label>
                  ))}
              </div>
            </div>
            {scene && (
              <section aria-label={`At “${scene.title}”`} aria-live="polite" className={cn("grid gap-1 rounded-lg border border-rule bg-raised px-3 py-2 text-sm", compact ? "ml-[calc(4.5rem+0.75rem)]" : "ml-[calc(6.5rem+0.75rem)]")}>
                <p className="text-xs text-muted">At “{scene.title}”</p>
                {holding.length ? (
                  <RelationshipLines novel={novel} entityId={entity.id} relationships={holding} />
                ) : (
                  <p className="text-muted">None hold here.</p>
                )}
              </section>
            )}
          </>
        )
      )}
      {remove.isError && <ErrorAlert title="Couldn't remove it">{remove.error.message}</ErrorAlert>}
      {dialog?.kind === "add" && <AddRelationshipDialog novelId={novelId} novel={novel} entity={entity} onClose={close} />}
      {(dialog?.kind === "change" || dialog?.kind === "end") && (
        <RelationshipAtSceneDialog novelId={novelId} novel={novel} entity={entity} kind={dialog.kind} relationship={dialog.relationship} onClose={close} />
      )}
      <Confirm
        open={dialog?.kind === "remove"}
        onOpenChange={(o) => !o && close()}
        title="Remove this relationship?"
        description={dialog?.kind === "remove" ? `“${describe(novel, entity.id, dialog.relationship)}” will no longer be in the ${vocabulary(novel.kind).codex.short}.` : ""}
        action="Remove"
        danger
        onConfirm={() => dialog?.kind === "remove" && remove.mutate(dialog.relationship.id)}
      />
    </>
  );
  return within ? (
    <section aria-labelledby={headingId} {...(id ? { id } : {})} className="grid gap-2 pt-2">
      <div className="flex items-center gap-2">
        <h3 id={headingId} className="flex-1 text-[13px] text-muted">
          Relationships
        </h3>
        {add}
      </div>
      {body}
    </section>
  ) : (
    <ProfileSection title="Relationships" {...(id ? { id } : {})} action={add}>
      {body}
    </ProfileSection>
  );
}
