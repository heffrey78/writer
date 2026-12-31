import type { SeriesSlot } from "@writer/core";

export const DASH = { solid: undefined, dashed: "6 4", dotted: "2 4" } as const;

/** A short stretch of a kind of link's line, beside its name. */
export function KeyLine({ slot, line }: { slot: SeriesSlot; line: keyof typeof DASH }) {
  return (
    <svg aria-hidden width={24} height={4} className="shrink-0">
      <path d="M0,2 H24" fill="none" strokeWidth={2.5} style={{ stroke: `var(--ghw-${slot})`, strokeDasharray: DASH[line] }} />
    </svg>
  );
}
