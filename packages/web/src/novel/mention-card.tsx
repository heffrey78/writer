import { borrowedBy, cardEntries, CARD_FIELDS, relationshipsAt, vocabulary, word, type Book, type FieldValue, type Piece } from "@writer/core";
import type { MentionTarget } from "@writer/editor";
import type { Editor } from "@tiptap/core";
import { X } from "lucide-react";
import { useEffect, useId, useLayoutEffect, useRef, useState } from "react";
import { create } from "zustand";
import { BorrowedValues } from "../bible/entry-fields.tsx";
import { Picture, usePictureUrl } from "../bible/picture.tsx";
import { pictureAlt, shapeForType } from "../bible/pictures.ts";
import { FieldRows, Lead } from "../bible/profile.tsx";
import { RelationshipLines } from "../bible/relationship-types.tsx";
import { typeOf } from "../bible/types.ts";
import { moduleRecordType, moduleRecordTypes } from "../modules.tsx";
import { Button } from "../ui/button.tsx";
import { useEntryPanel } from "./entry-tab.tsx";

interface Card extends MentionTarget {
  /** The scene the mention is in: relationships are shown as they stand there. */
  scene: Piece | undefined;
  editor: Editor;
}

interface CardState {
  card: Card | null;
  /** The pointer is over the card: it stays when the pointer leaves the mention for it. */
  hovered: boolean;
  show: (card: Card) => void;
  /** Close it; with `refocus`, the text gets focus back with the caret where it was. */
  hide: (refocus?: boolean) => void;
}

export const useMentionCard = create<CardState>((set, get) => ({
  card: null,
  hovered: false,
  show: (card) => set({ card }),
  hide: (refocus) => {
    const editor = get().card?.editor;
    set({ card: null, hovered: false });
    if (refocus && editor && !editor.isDestroyed) editor.commands.focus(null, { scrollIntoView: false });
  },
}));

/** The pointer left a mention: its card goes, unless the pointer went into it. */
export function leaveMention(): void {
  setTimeout(() => {
    const { card, hovered, hide } = useMentionCard.getState();
    if (card?.via === "pointer" && !hovered) hide();
  }, 250);
}

/** Under the mention, or above it when there's no room (#279): see MentionCard. */
function placed(mention: HTMLElement, el: HTMLElement): { left: number; top: number; maxHeight: number } {
  const anchor = mention.getBoundingClientRect();
  const { offsetWidth: width, scrollHeight: height } = el;
  const below = anchor.bottom + 6;
  const roomBelow = window.innerHeight - 8 - below;
  const roomAbove = anchor.top - 6 - 8;
  const under = height <= roomBelow || (height > roomAbove && roomBelow >= roomAbove);
  const maxHeight = Math.max(under ? roomBelow : roomAbove, 96);
  return {
    left: Math.max(8, Math.min(anchor.left, window.innerWidth - width - 8)),
    top: under ? below : anchor.top - 6 - Math.min(height, maxHeight),
    maxHeight,
  };
}

/**
 * What's known about a mentioned entity, by the mention: its picture, small and round, its current name, summary, a few fields,
 * and its relationships as they stand at the scene holding the mention. Shown on hover (it stays
 * while pointed at) or with Alt+Enter beside a mention, which moves focus into it; Escape closes
 * it and returns to the text. "Open entry" shows the whole entry in a side panel.
 */
export function MentionCard({ novelId, novel }: { novelId: string; novel: Book }) {
  const card = useMentionCard((s) => s.card);
  const hide = useMentionCard((s) => s.hide);
  const openEntry = useEntryPanel((s) => s.open);
  const ref = useRef<HTMLDivElement>(null);
  const headingId = useId();
  const [place, setPlace] = useState<{ left: number; top: number; maxHeight: number }>();

  const entity = card && novel.entities.find((e) => e.id === card.id);
  // A module's record (an off-page event, heffrey78/gh-writer#165): what its module shows of it.
  const record = card && !entity ? novel.moduleRecords.find((r) => r.id === card.id) : undefined;
  const recordType = record && moduleRecordType(novel.kind, record.type);
  const picture = usePictureUrl(novelId, entity?.image);

  // Placed under the mention, or above it when there's no room. Where neither side has room for all
  // of it (a phone, the keyboard up), on the roomier side, as tall as that side, its content scrolling
  // (#279). The height is capped either way: a portrait that loads later scrolls, not overflows.
  useLayoutEffect(() => {
    if (!card || !ref.current) return setPlace(undefined);
    const measure = () => {
      if (ref.current) setPlace(placed(card.element, ref.current));
    };
    measure();
    // Again as the page moves under it: the keyboard coming up for a tap, the text scrolled.
    const onScroll = (e: Event) => !ref.current?.contains(e.target as Node) && measure();
    addEventListener("resize", measure);
    document.addEventListener("scroll", onScroll, true);
    return () => {
      removeEventListener("resize", measure);
      document.removeEventListener("scroll", onScroll, true);
    };
  }, [card]);

  // By keyboard, focus goes into the card. WebKit can hand it back to the text as the key that opened
  // the card finishes, so the card takes it again on the next frame if it has lost it.
  useEffect(() => {
    if (card?.via !== "keyboard" || !place) return;
    ref.current?.focus();
    const frame = requestAnimationFrame(() => {
      if (!ref.current?.contains(document.activeElement)) ref.current?.focus();
    });
    return () => cancelAnimationFrame(frame);
  }, [card, place]);

  // Escape closes; so do typing, scrolling away and clicking elsewhere.
  useEffect(() => {
    if (!card) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopPropagation();
      hide(card.via === "keyboard" || ref.current?.contains(document.activeElement) === true);
    };
    const onDown = (e: PointerEvent) => !ref.current?.contains(e.target as Node) && hide();
    const onType = () => hide();
    document.addEventListener("keydown", onKey, true);
    document.addEventListener("pointerdown", onDown, true);
    card.editor.on("update", onType);
    return () => {
      document.removeEventListener("keydown", onKey, true);
      document.removeEventListener("pointerdown", onDown, true);
      card.editor.off("update", onType);
    };
  }, [card, hide]);

  if (!card) return null;
  const type = entity && typeOf(novel, entity);
  const relationships = entity && card.scene ? relationshipsAt(novel, card.scene.id).filter((r) => r.from === entity.id || r.to === entity.id) : [];
  // As the entry is at the piece the card is in (#140): never a fact from later in the book.
  // The fields its type shows on cards (#396), else its first few as written.
  const shown = entity ? cardEntries(novel, entity, card.scene?.id, CARD_FIELDS) : [];
  const fields = shown.map((c): [string, FieldValue] => [c.label, c.value]);
  // A field on the card whose entry lends its values (#214): the stat block's numbers, not only its name.
  const borrowed = entity ? borrowedBy(novel, entity, card.scene?.id).filter((b) => shown.some((c) => c.key === b.field.key) && b.fields.some((f) => f.value !== undefined)) : [];

  return (
    <div
      ref={ref}
      role="dialog"
      aria-labelledby={headingId}
      tabIndex={-1}
      onPointerEnter={() => useMentionCard.setState({ hovered: true })}
      onPointerLeave={() => {
        useMentionCard.setState({ hovered: false });
        if (card.via === "pointer") leaveMention();
      }}
      style={place ?? { visibility: "hidden", left: 0, top: 0 }}
      className="fixed z-50 grid max-w-[calc(100vw-1rem)] w-80 gap-2 overflow-y-auto overscroll-contain rounded-lg border border-rule bg-raised p-4 text-sm text-ink shadow-lg outline-none focus-visible:ring-2 focus-visible:ring-accent"
    >
      <div className="flex items-start justify-between gap-2">
        {entity && picture && <Picture src={picture} alt={pictureAlt(shapeForType(entity.type), entity.name)} focus={entity.imageFocus} className="size-13 shrink-0 rounded-full" />}
        <div className="flex-1">
          <p className="text-xs text-muted">{recordType ? recordType.def.group : (type?.label ?? `Unknown ${vocabulary(novel.kind).entity.one}`)}</p>
          <h2 id={headingId} className="font-semibold">
            {entity?.name ?? record?.title ?? card.id}
          </h2>
        </div>
        <button type="button" onClick={() => hide(true)} aria-label="Close" className="rounded p-1 text-muted hover:bg-panel">
          <X className="size-4" aria-hidden />
        </button>
      </div>
      {record && recordType ? (
        recordType.card({
          novelId,
          novel,
          record,
          open: () => {
            useMentionCard.setState({ card: null });
            openEntry(record.id);
          },
        })
      ) : !entity ? (
        <p className="text-muted">No {[vocabulary(novel.kind).entity.one, ...moduleRecordTypes(novel.kind).map((t) => word(t.def.noun).short)].join(" or ")} has this ID. It may have been deleted.</p>
      ) : (
        <>
          {entity.summary && <Lead size="card">{entity.summary}</Lead>}
          {fields.length > 0 && <FieldRows fields={fields} compact names={novel} />}
          {borrowed.map((b) => (
            <section key={b.field.key} aria-label={`From its ${b.label.toLowerCase()}: ${b.from.name}`} data-borrowed={b.field.key} className="grid gap-1.5">
              <BorrowedValues novel={novel} borrowed={b} card />
            </section>
          ))}
          {card.scene && (
            <section aria-label={`Relationships at “${card.scene.title}”`} className="grid gap-1 border-t border-rule pt-2">
              <p className="text-xs text-muted">At “{card.scene.title}”</p>
              {relationships.length ? (
                <RelationshipLines novel={novel} entityId={entity.id} relationships={relationships} />
              ) : (
                <p className="text-muted">No relationships here.</p>
              )}
            </section>
          )}
          <div>
            <Button
              size="sm"
              onClick={() => {
                useMentionCard.setState({ card: null });
                openEntry(entity.id);
              }}
            >
              Open {vocabulary(novel.kind).entity.one}
            </Button>
          </div>
        </>
      )}
    </div>
  );
}
