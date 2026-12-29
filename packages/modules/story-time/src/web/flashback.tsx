import { storyDate, vocabulary, type Book, type Piece, type StoryTime, type YamlEdit } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useMemo, useRef, useState } from "react";
import { Link } from "react-router";
import { api, keys } from "@writer/web/api.ts";
import { useCommands } from "@writer/web/commands.ts";
import type { BookView } from "@writer/web/modules.tsx";
import { useNotice } from "@writer/web/novel/notice.tsx";
import type { Workspace } from "@writer/web/novel/workspace.ts";
import { Button } from "@writer/web/ui/button.tsx";
import { flashbackQuestions, timeOf, WHEN, type FlashbackQuestion } from "../core/index.ts";

/*
 * Whether an undated scene is part of the dated flashback right before it (#475): asked on the scene's
 * card and on the timeline, each answer a change of its front matter, with Undo, and a command too. Yes
 * gives it the flashback's time; no is kept there, and it isn't asked again.
 */

const readTime = (when: StoryTime) => ("at" in when ? storyDate(when.at) : `Day ${when.day}${when.time ? `, ${when.time}` : ""}`);

/** Answering: the scene's front matter changed and saved, the book reloaded, and what was done said with an Undo. */
function useAnswer(novelId: string, workspace: Workspace) {
  const queryClient = useQueryClient();
  const show = useNotice((s) => s.show);
  const write = async (piece: Piece, edits: YamlEdit[]) => {
    await workspace.editFrontMatter(piece.file, edits);
    await workspace.autosave.flush();
    await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
  };
  const failed = (e: unknown) => show({ message: `Couldn't save the answer: ${e instanceof Error ? e.message : String(e)}` });
  return async ({ piece, flashback, when }: FlashbackQuestion, yes: boolean) => {
    const was = piece.fields[WHEN.apartKey];
    const apart = (value: unknown): YamlEdit[] => (value === undefined ? [{ path: [WHEN.apartKey], remove: true }] : [{ path: [WHEN.apartKey], value }]);
    const edits: YamlEdit[] = yes ? [{ path: [WHEN.key], value: when }, ...(was === undefined ? [] : apart(undefined))] : apart(flashback.id);
    const back: YamlEdit[] = yes ? [{ path: [WHEN.key], remove: true }, ...(was === undefined ? [] : apart(was))] : apart(was);
    try {
      await write(piece, edits);
    } catch (e) {
      return failed(e);
    }
    // The book's own tools from before the answer was kept would report it: brought up to date with it.
    if (!yes) void api.bible.updateTools(novelId).catch(() => {});
    show({
      message: yes ? `“${piece.title}” is part of the flashback: ${readTime(when)}.` : `“${piece.title}” isn't part of the flashback.`,
      action: { label: "Undo", run: () => void write(piece, back).catch(failed) },
    });
  };
}

function Question({ novelId, novel, workspace, question, linked }: { novelId: string; novel: Book; workspace: Workspace; question: FlashbackQuestion; linked?: boolean }) {
  const { piece, flashback, when } = question;
  const w = vocabulary(novel.kind);
  const answer = useAnswer(novelId, workspace);
  const [busy, setBusy] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  // Where the focus was when it was answered from here, to be kept near once the question has gone.
  const from = useRef<{ section: HTMLElement | null }>(undefined);
  const run = async (yes: boolean) => {
    from.current = box.current?.contains(document.activeElement) ? { section: box.current.closest("section") } : undefined;
    setBusy(true);
    await answer(question, yes);
    setBusy(false);
    // Still here: it couldn't be saved.
    if (box.current?.isConnected && from.current) requestAnimationFrame(() => box.current?.querySelector("button")?.focus());
  };
  useEffect(
    () => () => {
      const was = from.current;
      if (!was) return;
      // To the next question, or what it was asked in, once the page is drawn without this one.
      requestAnimationFrame(() => {
        const section = was.section?.isConnected ? was.section : undefined;
        const next = section?.querySelector<HTMLElement>("[data-flashback] button");
        const to = next ?? section ?? document.querySelector<HTMLElement>("main");
        if (to && !next) to.tabIndex = -1;
        to?.focus();
      });
    },
    [],
  );
  useCommands(
    () => [
      { id: `flashback.yes.${piece.id}`, title: `“${piece.title}” is part of the flashback`, group: w.time.One, keywords: ["date", "yes", flashback.title], run: () => void run(true) },
      { id: `flashback.no.${piece.id}`, title: `“${piece.title}” isn't part of the flashback`, group: w.time.One, keywords: ["date", "no", flashback.title], run: () => void run(false) },
    ],
    [question],
  );
  return (
    <div ref={box} role="group" data-flashback aria-label={`Is “${piece.title}” part of the flashback?`} className="grid gap-2 rounded-md border border-rule bg-raised p-3 text-sm">
      <p>
        {linked ? (
          <Link to={`/novels/${novelId}/scene/${piece.id}`} className="font-medium text-accent underline-offset-2 hover:underline">
            {piece.title}
          </Link>
        ) : (
          `This ${w.piece.one}`
        )}{" "}
        has no time, and comes right after a flashback, “{flashback.title}” ({readTime(timeOf(flashback, novel).when ?? when)}). Is it part of it?
      </p>
      <div className="flex flex-wrap gap-2">
        <Button size="sm" className="max-md:h-11" disabled={busy} onClick={() => void run(true)}>
          Yes, it's {readTime(when)}
        </Button>
        <Button size="sm" className="max-md:h-11" disabled={busy} onClick={() => void run(false)}>
          No, the {w.subject} is back where it was
        </Button>
      </div>
    </div>
  );
}

/** On a scene's card: the question about it, if there is one, until it's given a time. */
export function PieceFlashback({ novelId, novel, workspace, piece }: BookView & { piece: Piece }) {
  const question = useMemo(() => flashbackQuestions(novel).find((q) => q.piece.id === piece.id), [novel, piece.id]);
  if (!question || piece.fields[WHEN.key] !== undefined) return null;
  return <Question key={piece.id} novelId={novelId} novel={novel} workspace={workspace} question={question} />;
}

/** On the timeline: every scene there's a question about. */
export function FlashbackQuestions({ novelId, novel, workspace }: { novelId: string; novel: Book; workspace: Workspace }) {
  const questions = useMemo(() => flashbackQuestions(novel), [novel]);
  if (!questions.length) return null;
  return (
    <section aria-labelledby="flashbacks-heading" className="grid gap-2 text-sm">
      <h2 id="flashbacks-heading" className="font-semibold">
        Part of a flashback?
      </h2>
      <p className="text-muted">Until you say, each is taken to be where the {vocabulary(novel.kind).subject} was before the flashback.</p>
      <ul className="grid max-w-2xl gap-2">
        {questions.map((q) => (
          <li key={q.piece.id}>
            <Question novelId={novelId} novel={novel} workspace={workspace} question={q} linked />
          </li>
        ))}
      </ul>
    </section>
  );
}
