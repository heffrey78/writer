import { DICTATE_KEYS } from "@writer/editor";
import { useQueryClient } from "@tanstack/react-query";
import { Share2, Trash2 } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api } from "../api.ts";
import { dictateAsked } from "../desktop.ts";
import { useCommands } from "../commands.ts";
import { onShared, pendingShares, sharedTitle, type Share } from "../share/shares.ts";
import { Button } from "../ui/button.tsx";
import { Confirm } from "../ui/confirm.tsx";
import { DEVICE, initDictation, useDictation } from "./dictation.ts";
import { dictatedWhen, dictationKeys, useDictations, type DictationListed } from "./dictations.ts";

/*
 * The shelf's half of Dictate, then choose where (#254, #258): Dictate from the shelf's Add, where
 * the host can hear, and what's waiting to be placed, dictations and shares together, newest first.
 */

/**
 * Dictate from the shelf: listening at once, with nothing chosen. Its key (Ctrl Shift D) and its
 * command work on the shelf, where no editor has them; the shelf's Add offers it (#384). Gives what
 * starts it, or nothing where this device can't hear.
 */
export function useDictateOnShelf(): (() => void) | undefined {
  const available = useDictation((s) => s.available);
  const navigate = useNavigate();
  useEffect(() => void initDictation(), []);
  const go = () => void navigate("/dictate");
  useCommands(() => (available ? [{ id: "dictation.fromShelf", title: "Dictate, then choose where", group: "Writing", keys: DICTATE_KEYS, keywords: ["voice", "speak", "microphone"], run: go }] : []), [available]);
  useEffect(() => {
    if (!available) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key.toLowerCase() !== "d" || !e.shiftKey || !(e.ctrlKey || e.metaKey) || e.altKey || e.defaultPrevented) return;
      e.preventDefault();
      go();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  return available ? go : undefined;
}

type Waiting = { kind: "dictation"; at: string; dictation: DictationListed } | { kind: "share"; at: string; share: Share };

/** What's waiting to be placed on this device: dictations and shares, newest first. */
export function WaitingToBePlaced({ onSaid }: { onSaid: (said: string) => void }) {
  const dictations = useDictations();
  const queryClient = useQueryClient();
  const navigate = useNavigate();
  const [shares, setShares] = useState<Share[]>([]);
  const [discarding, setDiscarding] = useState<DictationListed>();
  useEffect(() => {
    const load = () => void pendingShares().then(setShares);
    load();
    return onShared(load);
  }, []);
  const items: Waiting[] = [
    ...(dictations.data ?? []).map((d): Waiting => ({ kind: "dictation", at: d.created, dictation: d })),
    ...shares.map((s): Waiting => ({ kind: "share", at: new Date(s.received).toISOString(), share: s })),
  ].sort((a, b) => b.at.localeCompare(a.at));
  useCommands(
    () => (dictations.data ?? []).map((d) => ({ id: `dictation.place.${d.id}`, title: `Place a dictation: ${d.first || "(no words)"}`, group: "Writing", keywords: ["dictation", "place"], run: () => void navigate(`/dictate/${d.id}/place`) })),
    [dictations.data],
  );
  if (!items.length) return null;
  const discard = async (d: DictationListed) => {
    await api.dictations.remove(d.id).catch(() => {});
    await queryClient.invalidateQueries({ queryKey: dictationKeys.all });
    onSaid("The dictation is discarded.");
  };
  return (
    <section aria-labelledby="waiting-heading" className="mt-6 overflow-hidden rounded-lg border border-rule bg-raised">
      <div className="flex flex-wrap items-baseline justify-between gap-2 border-b border-rule px-4 py-2.5">
        <h2 id="waiting-heading" className="text-sm font-medium tracking-[0.14em] text-muted uppercase">
          Waiting to be placed · {items.length}
        </h2>
        <span className="text-xs text-muted">Kept on this {DEVICE} until you place them</span>
      </div>
      <ul className="divide-y divide-rule">
        {items.map((item) =>
          item.kind === "dictation" ? (
            <li key={`d:${item.dictation.id}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
              <span className="rounded-full bg-accent-soft px-2 py-0.5 text-xs font-medium text-accent">Dictated</span>
              <span className="min-w-0">
                <Link to={`/dictate/${item.dictation.id}`} className="block truncate font-medium hover:underline" aria-label={`Open the dictation “${item.dictation.first}”`}>
                  {item.dictation.first ? `“${item.dictation.first}”` : "No words yet"}
                </Link>
                <span className="text-xs text-muted">
                  {dictatedWhen(item.dictation.created)} · {item.dictation.words} {item.dictation.words === 1 ? "word" : "words"}
                </span>
              </span>
              <span className="flex gap-1">
                <Button size="sm" onClick={() => void navigate(`/dictate/${item.dictation.id}/place`)} aria-label={`Place the dictation “${item.dictation.first}”…`}>
                  Place…
                </Button>
                <Button size="sm" variant="ghost" onClick={() => setDiscarding(item.dictation)} aria-label={`Discard the dictation “${item.dictation.first}”…`}>
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </span>
            </li>
          ) : (
            <li key={`s:${item.share.id}`} className="grid grid-cols-[auto_minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5">
              <span className="inline-flex items-center gap-1 rounded-full bg-panel px-2 py-0.5 text-xs font-medium">
                <Share2 className="size-3" aria-hidden /> Shared
              </span>
              <span className="min-w-0">
                <span className="block truncate font-medium">{sharedTitle(item.share) || (item.share.pictures.length === 1 ? "A picture" : `${item.share.pictures.length} pictures`)}</span>
                <span className="text-xs text-muted">{dictatedWhen(item.at)}</span>
              </span>
              <Link to="/share" aria-label={`Save to Writer: ${sharedTitle(item.share) || "pictures"}…`} className="inline-flex h-8 items-center rounded-md border border-rule bg-raised px-2.5 text-sm hover:bg-panel">
                Save…
              </Link>
            </li>
          ),
        )}
      </ul>
      <Confirm
        open={!!discarding}
        onOpenChange={(o) => !o && setDiscarding(undefined)}
        title="Discard this dictation?"
        description={discarding?.first ? `“${discarding.first}” is deleted from this ${DEVICE}. This can't be undone.` : `It's deleted from this ${DEVICE}.`}
        action="Discard"
        danger
        onConfirm={() => discarding && void discard(discarding)}
      />
    </section>
  );
}

/** Dictate from the launcher's shortcut (#262): on Android, a long press on Writer's icon opens it listening. */
export function DictateFromLauncher() {
  const navigate = useNavigate();
  useEffect(() => {
    const go = () => void dictateAsked().then((asked) => asked && navigate("/dictate"));
    go();
    window.addEventListener("writer-dictate", go);
    return () => window.removeEventListener("writer-dictate", go);
  }, [navigate]);
  return null;
}
