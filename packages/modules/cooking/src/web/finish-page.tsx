import type { Piece } from "@writer/core";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useId, useRef, useState } from "react";
import { Link, useNavigate } from "react-router";
import { api, keys } from "@writer/web/api.ts";
import { useCommands } from "@writer/web/commands.ts";
import type { BookView } from "@writer/web/modules.tsx";
import { useNotice } from "@writer/web/novel/notice.tsx";
import { localToday } from "@writer/web/novel/progress-page.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { Confirm } from "@writer/web/ui/confirm.tsx";
import { madeText, makesOf, newSession, servingsOf, type Session } from "../core/index.ts";
import { cooked } from "./client.ts";
import { longDay } from "./days.ts";
import { keepSession, sessionOf, useSession } from "./sessions.ts";

/*
 * Finishing a cooking (#495): how it went, on from any note written while cooking (#518), in words kept as a note on the recipe, and the recipe's
 * status. Save keeps the day in the book, with the note where something was written, in one change
 * Undo takes back. Until then what's typed is kept on the device, as the ticks are.
 */

export function FinishPage({ novelId, novel, workspace, recipe }: BookView & { recipe: Piece }) {
  const navigate = useNavigate();
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const ids = useId();
  const [fresh] = useState(() => newSession(new Date()));
  const session = useSession(novelId, recipe.id) ?? fresh;
  const change = (to: Partial<Session>) => keepSession(novelId, recipe.id, { ...(sessionOf(novelId, recipe.id) ?? fresh), ...to });
  const makes = makesOf(recipe);
  const count = session.count ?? servingsOf(makes).count;
  // Nothing to say where the recipe doesn't say what it makes and was cooked as written.
  const made = makes === undefined && session.count === undefined ? undefined : madeText(makes, count);
  const today = localToday();
  const words = session.words ?? "";
  const status = session.status ?? recipe.status;

  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string>();
  const [letting, setLetting] = useState(false);
  const cook = `/novels/${novelId}/cook/${recipe.id}`;
  const page = `/novels/${novelId}/scene/${recipe.id}`;

  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);

  /** The server wrote these: the recipe's open text and the book follow. */
  const follow = async (files: string[]) => {
    for (const path of files) await workspace.fileChanged({ type: "change", path, hash: null });
    await queryClient.invalidateQueries({ queryKey: keys.novel(novelId) });
  };
  const save = async () => {
    if (saving) return;
    setSaving(true);
    setError(undefined);
    try {
      // The recipe's own unsaved words first, so its status is written into what's there now.
      await workspace.flush();
      const { commit, files } = await cooked(novelId, { recipe: recipe.id, on: today, ...(made ? { made } : {}), words, ...(status !== recipe.status ? { status } : {}) });
      keepSession(novelId, recipe.id, undefined);
      await follow(files);
      void navigate(page);
      const undo = async () => {
        try {
          await api.bible.undo(novelId, commit!, files);
        } catch {
          show({ message: "Something has changed since, so it wasn't undone." });
          return;
        }
        keepSession(novelId, recipe.id, session);
        await follow(files);
        void navigate(`${cook}/finish`);
      };
      show({ message: `Kept: ${recipe.title}, cooked today.`, ...(commit ? { action: { label: "Undo", run: () => void undo() } } : {}) });
    } catch (e) {
      setError(`It wasn't saved: ${e instanceof Error ? e.message : String(e)} What you typed is still here.`);
      setSaving(false);
    }
  };
  const letGo = () => {
    keepSession(novelId, recipe.id, undefined);
    void navigate(page);
    show({
      message: `Finished cooking ${recipe.title}. Nothing was kept.`,
      action: {
        label: "Undo",
        run: () => {
          keepSession(novelId, recipe.id, session);
          void navigate(`${cook}/finish`);
        },
      },
    });
  };
  const dontKeep = () => (words.trim() ? setLetting(true) : letGo());

  const group = "Cooking";
  useCommands(
    () => [
      { id: "cooking.save", title: "Save this cooking", group, keywords: ["finish", "cooked", "keep"], run: () => void save() },
      { id: "cooking.drop", title: "Don't keep this cooking", group, keywords: ["finish", "discard"], run: dontKeep },
      { id: "cooking.back", title: "Keep cooking", group, keywords: ["back", "steps"], run: () => void navigate(cook) },
    ],
    [session, recipe, saving],
  );

  return (
    <div className="mx-auto grid w-full max-w-xl content-start gap-5 px-6 py-6 max-md:px-4 max-md:py-3">
      <div className="flex items-start justify-between gap-3">
        <h1 ref={heading} tabIndex={-1} className="text-xl font-semibold outline-none max-md:py-2">
          Finish cooking
        </h1>
        <Link to={cook} className="-mr-2 flex shrink-0 items-center px-2 text-accent underline underline-offset-[3px] max-md:min-h-11">
          Keep cooking
        </Link>
      </div>
      <p className="grid gap-0.5">
        <span className="font-prose text-xl">{recipe.title}</span>
        <span className="text-sm text-muted">
          Today, {longDay(today)}
          {made && ` · ${made}`}
        </span>
      </p>
      <div className="grid gap-1.5">
        <label htmlFor={`${ids}-words`} className="text-sm font-medium">
          How did it go?
        </label>
        <textarea
          id={`${ids}-words`}
          rows={6}
          value={words}
          readOnly={saving}
          onChange={(e) => change({ words: e.target.value })}
          aria-describedby={`${ids}-hint`}
          className="w-full min-w-0 rounded-md border border-rule bg-raised px-3 py-2 font-prose text-lg text-ink"
        />
        <p id={`${ids}-hint`} className="text-[13px] text-muted">
          Kept as a note on this recipe. Leave it empty and only the day is kept.
        </p>
      </div>
      <div className="grid justify-items-start gap-1.5">
        <label htmlFor={`${ids}-status`} className="text-sm font-medium">
          This recipe is
        </label>
        <select id={`${ids}-status`} value={status} disabled={saving} onChange={(e) => change({ status: e.target.value })} className="h-11 rounded-md border border-rule bg-raised px-3">
          {novel.kind.statuses.map((s) => (
            <option key={s.key} value={s.key}>
              {s.label}
            </option>
          ))}
        </select>
      </div>
      {error && (
        <p role="alert" className="text-sm text-danger">
          {error}
        </p>
      )}
      <div className="flex flex-wrap gap-2">
        <Button variant="primary" onClick={() => void save()} aria-disabled={saving} className="h-12 min-w-32 text-base">
          {saving ? "Saving…" : "Save"}
        </Button>
        <Button onClick={dontKeep} disabled={saving} className="h-12">
          Don’t keep this one
        </Button>
      </div>
      <Confirm
        open={letting}
        onOpenChange={setLetting}
        title="Don’t keep this one?"
        description="What you wrote about how it went goes with it, and so do the ticks. Nothing is added to the book."
        action="Don’t keep it"
        danger
        onConfirm={letGo}
      />
    </div>
  );
}
