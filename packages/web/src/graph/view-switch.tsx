import { cn } from "../ui/cn.ts";

export type GraphLook = "one" | "all";

const LOOKS: { key: GraphLook; label: string }[] = [
  { key: "one", label: "One at a time" },
  { key: "all", label: "All" },
];

/** Whether the page shows one entry and its links, or all of them. */
export function ViewSwitch({ value, onChange }: { value: GraphLook; onChange: (look: GraphLook) => void }) {
  return (
    <div role="radiogroup" aria-label="Show relationships" className="inline-flex rounded-md border border-rule bg-raised p-0.5 text-sm max-md:flex max-md:w-full">
      {LOOKS.map((l) => (
        <label
          key={l.key}
          className={cn(
            "cursor-pointer rounded px-3 py-1 has-[:focus-visible]:outline-2 has-[:focus-visible]:outline-accent max-md:flex max-md:h-11 max-md:flex-1 max-md:items-center max-md:justify-center",
            value === l.key ? "bg-accent-soft font-medium" : "text-muted hover:text-ink",
          )}
        >
          <input type="radio" name="relationships-view" value={l.key} checked={value === l.key} onChange={() => onChange(l.key)} className="sr-only" />
          {l.label}
        </label>
      ))}
    </div>
  );
}
