import { levelOf, pieceLevel, sectionsAt, vocabulary, type Book, type Piece, type Section } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useState, type ReactNode } from "react";
import { Link, useSearchParams } from "react-router";
import { keys } from "../api.ts";
import { useCommands } from "../commands.ts";
import { Button } from "../ui/button.tsx";
import { cn } from "../ui/cn.ts";
import { useNotice } from "./notice.tsx";
import type { Run } from "./run.tsx";
import { useStructure } from "./structure.ts";
import type { Workspace } from "./workspace.ts";
import { WritingView } from "./writing-view.tsx";

/*
 * At the table (#218): a section of the innermost level run piece by piece, as its level's `play`
 * says: a session played scene by scene. The pieces are listed with what's become of each (played,
 * playing now, skipped, still to come), and the one being played is open, its words large, for
 * notes from the table to go on. Played: next scene (Alt+Down) marks it done and opens the next;
 * Skip it leaves it for later. A skipped piece can move to the next section, be played now, or go
 * back as it was. What's done is said in a live region.
 */

type Props = { novelId: string; novel: Book; workspace: Workspace; section: Section } & Omit<Parameters<typeof WritingView>[0], "view" | "novelId" | "novel" | "workspace">;

/** The section after this one at its level, in reading order: where a skipped piece can go. */
const nextSection = (novel: Book, section: Section) => {
  const all = sectionsAt(novel, section.level);
  return all[all.indexOf(all.find((s) => s.id === section.id)!) + 1];
};

export function TablePage({ novelId, novel, workspace, section, ...rest }: Props) {
  const level = levelOf(novel.kind, section.level);
  const play = level.play;
  const w = vocabulary(novel.kind);
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const structure = useStructure(novelId, novel, workspace);
  const [params, setParams] = useSearchParams();
  const [said, setSaid] = useState("");
  const ids = useId();
  const pieces = section.childIds.map((id) => novel.allPieces.find((p) => p.id === id)).filter((p): p is Piece => !!p);
  const through = (p: Piece) => !!play && (p.status === play.done || p.status === play.skipped);
  // The one being played: the one asked for, else the first not played or skipped yet.
  const asked = pieces.find((p) => p.id === params.get("at"));
  const current = asked && !through(asked) ? asked : pieces.find((p) => !through(p));
  const next = nextSection(novel, section);
  const status = (key: string) => novel.kind.statuses.find((s) => s.key === key)?.label.toLowerCase() ?? key;
  const title = (p: Piece) => p.title || `Untitled ${w.piece.one}`;

  const setStatus = async (p: Piece, to: string) => {
    await workspace.autosave.flush();
    await workspace.editFrontMatter(p.file, [{ path: ["status"], value: to }]);
    await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
  };
  const after = (p: Piece) => pieces.slice(pieces.indexOf(p) + 1).find((x) => !through(x) && x.id !== p.id) ?? pieces.find((x) => !through(x) && x.id !== p.id);
  const advance = async (to: string, verb: string) => {
    if (!current || !play) return;
    try {
      const then = after(current);
      await setStatus(current, to);
      setParams(then ? { at: then.id } : {}, { replace: true });
      setSaid(`${title(current)} ${verb}. ${then ? `${play.now}: ${title(then)}.` : `Every ${w.piece.one} of ${section.title} is through.`}`);
    } catch (e) {
      show({ message: `Couldn't change the status: ${e instanceof Error ? e.message : String(e)}` });
    }
  };
  const played = () => void advance(play!.done, status(play!.done));
  const skip = () => void advance(play!.skipped, status(play!.skipped));

  useCommands(
    () =>
      play && current
        ? [
            { id: "table.next", title: play.next, group: play.label, keys: "Alt-ArrowDown", run: played },
            { id: "table.skip", title: play.skip, group: play.label, run: skip },
          ]
        : [],
    [play, current?.id, current?.status],
  );
  // Alt+Down anywhere on the page, the text too: the table sets the pace.
  useEffect(() => {
    if (!play || !current) return;
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.key !== "ArrowDown" || e.shiftKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      played();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  if (!play || level.key !== pieceLevel(novel)) return null;

  const marker = (p: Piece): string => (p === current ? play.now : p.status === play.done ? status(play.done) : p.status === play.skipped ? status(play.skipped) : "to come");
  const list = (
    <section aria-labelledby={`${ids}-list`} className="grid w-full gap-1.5 text-sm">
      <p role="status" className="sr-only">
        {said}
      </p>
      <h2 id={`${ids}-list`} className="text-xs font-semibold tracking-wide text-muted uppercase">
        {w.piece.Many} of {section.title}
      </h2>
      <ol className="grid gap-1">
        {pieces.map((p, i) => (
          <li key={p.id} aria-label={`${i + 1}. ${title(p)}, ${marker(p)}`} aria-current={p === current ? "step" : undefined} className={cn("flex flex-wrap items-center gap-x-2 gap-y-1 rounded-md border border-rule px-2 py-1.5", p === current ? "border-accent bg-raised" : "bg-paper", p.status === play.done && "text-muted")}>
            <span className="tabular-nums text-muted">{i + 1}.</span>
            <span className={cn("font-medium", p.status === play.done && "line-through decoration-muted")}>{title(p)}</span>
            <span className="text-[13px] text-muted">{marker(p)}</span>
            {p.status === play.skipped && (
              <span className="ml-auto flex flex-wrap gap-1">
                {next && (
                  <Button
                    size="sm"
                    onClick={() =>
                      void structure.move(p.id, 0, next.id).then(() => setSaid(`${title(p)} moved to ${next.title}.`))
                    }
                  >
                    Move to {next.title}
                  </Button>
                )}
                <Button
                  size="sm"
                  onClick={() =>
                    void setStatus(p, play.back).then(() => {
                      setParams({ at: p.id }, { replace: true });
                      setSaid(`${play.now}: ${title(p)}.`);
                    })
                  }
                >
                  Play it now
                </Button>
                <Button size="sm" variant="ghost" onClick={() => void setStatus(p, play.back).then(() => setSaid(`${title(p)} is ${status(play.back)} again.`))}>
                  Back to {status(play.back)}
                </Button>
              </span>
            )}
          </li>
        ))}
      </ol>
      <div className="flex flex-wrap gap-2">
        {current ? (
          <>
            <Button variant="primary" onClick={played} title="Alt+Down">
              {play.next}
            </Button>
            <Button onClick={skip}>{play.skip}</Button>
          </>
        ) : (
          <p className="text-muted">Every {w.piece.one} is through.</p>
        )}
        <Link to={`/novels/${novelId}/chapter/${section.id}`} className="self-center text-accent underline underline-offset-[3px]">
          Back to {section.title}
        </Link>
      </div>
    </section>
  );

  const run: Run = {
    key: `table:${section.id}:${current?.id ?? ""}`,
    heading: `${section.title}: ${play.label.replace(/^Run /, "")}`,
    controls: list,
    pieces: current ? [current] : [],
    header: (p) => <h2 className="text-lg font-semibold">{title(p)}</h2>,
    preview: (_p, body) => <p className="whitespace-pre-wrap">{body}</p>,
    more: `More ${w.piece.many}`,
    empty: <p className="text-muted">Nothing left to play.</p> as ReactNode,
  };
  return (
    // Its words large, to be read at a glance across the table.
    <div className="contents" style={{ ["--ghw-prose-size" as string]: "1.375rem" }}>
      <WritingView novelId={novelId} novel={novel} workspace={workspace} view={{ run }} {...rest} />
    </div>
  );
}
