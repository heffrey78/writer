import { pieceSections, vocabulary, type Book } from "@writer/core";
import { linkChangeText, type LinkChange } from "@writer/core/diagrams";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { useMemo } from "react";
import { sceneItems } from "../bible/pickers.ts";
import { chapterTitle } from "../novel/navigation.tsx";
import { useNarrow } from "../narrow.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { Picker } from "../ui/picker.tsx";

/** As many changes as are said before the rest are counted. */
const SAID = 3;

/**
 * Where in the book the page is: the piece, a slider through them marked where links change, and
 * buttons from one change to the next, with what changed said in words (#544). On a phone, the piece
 * between the two buttons.
 */
export function WhereLine({ novel, index, changes, onGo }: { novel: Book; index: number; changes: readonly LinkChange[]; onGo: (pieceId: string) => void }) {
  const w = vocabulary(novel.kind);
  const narrow = useNarrow();
  const pieces = novel.pieces;
  const piece = pieces[index]!;
  const chapter = pieceSections(novel).find((c) => c.id === piece.sectionId);
  const items = useMemo(() => sceneItems(novel), [novel]);
  const places = useMemo(() => {
    const at = new Map(pieces.map((p, i) => [p.id, i]));
    return changes.map((c) => at.get(c.at)!);
  }, [pieces, changes]);
  // From before the first change, the start of the book; so what holds there can be gone back to.
  const earlier = places.findLast((i) => i < index) ?? (places.length && index > 0 ? 0 : undefined);
  const later = places.find((i) => i > index);
  const here = changes.find((c) => c.at === piece.id);
  const said = here ? linkChangeText(novel, here) : [];
  const more = said.length - SAID;

  const step = (label: string, to: number | undefined, before: boolean) => (
    // Not `disabled`, which would drop the focus of whoever has just stepped to the last one.
    <Button aria-label={label} aria-disabled={to === undefined} onClick={() => to !== undefined && onGo(pieces[to]!.id)} className={cn("max-md:size-11 max-md:px-0", to === undefined && "cursor-default text-muted opacity-60 hover:bg-raised")}>
      {before && <ChevronLeft className="size-4" aria-hidden />}
      {!narrow && label}
      {!before && <ChevronRight className="size-4" aria-hidden />}
    </Button>
  );
  const picker = (
    <Picker label={w.piece.One} hideLabel items={items} value={piece.id} onChange={(v) => v && onGo(v)} className={narrow ? "min-w-0 flex-1 [&_button]:h-11" : "w-56"} />
  );
  return (
    <div className="grid gap-1.5">
      {narrow ? (
        <div className="flex items-center gap-2">
          {step("Earlier change", earlier, true)}
          {picker}
          {step("Later change", later, false)}
        </div>
      ) : (
        <div className="flex items-center gap-3">
          {picker}
          <div className="relative min-w-0 flex-1">
            <input
              type="range"
              aria-label={`Position in the ${w.content.one}`}
              min={0}
              max={pieces.length - 1}
              step={1}
              value={index}
              onChange={(e) => onGo(pieces[Number(e.target.value)]!.id)}
              aria-valuetext={`${w.piece.One} ${index + 1} of ${pieces.length}: ${piece.title}${chapter ? `, in ${chapterTitle(novel, chapter)}` : ""}`}
              className="block w-full accent-[var(--ghw-accent)]"
            />
            {/* Where links change; a range's thumb is 16 px wide, and stops half of that from either end. */}
            {places.map((i) => (
              <span key={i} data-change aria-hidden className="pointer-events-none absolute top-full h-1.5 w-0.5 -translate-x-1/2 rounded bg-muted" style={{ left: `calc(8px + (100% - 16px) * ${pieces.length > 1 ? i / (pieces.length - 1) : 0})` }} />
            ))}
          </div>
          {step("Earlier change", earlier, true)}
          {step("Later change", later, false)}
        </div>
      )}
      <p role="status" className="min-h-5 text-sm text-muted">
        <span className="sr-only">At “{piece.title}”. </span>
        {said.length > 0 && `Changed here: ${said.slice(0, SAID).join(". ")}${more > 0 ? `, and ${more} more` : ""}.`}
      </p>
    </div>
  );
}
