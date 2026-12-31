import type { Piece } from "@writer/core";
import { Minus, Plus, Timer as TimerIcon } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState } from "react";
import { Link, useNavigate, useParams } from "react-router";
import { useStore } from "zustand";
import { useCommands } from "@writer/web/commands.ts";
import { useKeepAwake } from "@writer/web/keep-awake.ts";
import type { BookView } from "@writer/web/modules.tsx";
import { useNarrow } from "@writer/web/narrow.ts";
import { useBookBar } from "@writer/web/novel/bottom-bar.tsx";
import { useNoticeAbove } from "@writer/web/novel/notice.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { cn } from "@writer/web/ui/cn.ts";
import { PAGE } from "@writer/web/ui/page.ts";
import { begun, currentStep, madeText, makesOf, newSession, nextCount, readRecipe, scaleLine, servingsOf, tick, ticked, timesIn, timeText, underWay, type Line, type Session } from "../core/index.ts";
import { FinishPage } from "./finish-page.tsx";
import { letPhoneRing, phoneRings, usePhone } from "./phone.ts";
import { readySound, useSound } from "./ring.ts";
import { keepSession, sessionOf, startAgain, useSession } from "./sessions.ts";
import { startTimer, useTimers } from "./timers.ts";

/*
 * Cooking from a recipe (#494): its ingredients and steps in words large enough to read from the
 * counter, ticked off as they're done. The step to do now stands out; Done: next step (Alt+Down)
 * ticks it and moves to the next. More or fewer servings show the amounts scaled, and never write
 * them. A step that names a time offers a timer (#496). A note can be written as it's cooked (#518):
 * the words the finish page asks for. The screen stays on. All of it is kept on the device until the
 * cooking is finished (finish-page.tsx).
 */

type List = "ingredients" | "steps";

export function CookRoute(view: BookView) {
  const [id, page] = (useParams()["*"] ?? "").split("/");
  const recipe = view.novel.allPieces.find((p) => p.id === id);
  const Page = page === "finish" ? FinishPage : CookPage;
  return recipe ? <Page key={recipe.id} {...view} recipe={recipe} /> : <p className={PAGE}>There’s no such recipe in this book. It may have been deleted.</p>;
}

function CookPage({ novelId, workspace, recipe }: BookView & { recipe: Piece }) {
  const navigate = useNavigate();
  const narrow = useNarrow();
  const aboveBar = useBookBar();
  const ids = useId();
  // The text as it's written now, saved or not.
  useEffect(() => void workspace.open([recipe.file]), [workspace, recipe.file]);
  const body = useStore(workspace.store, (s) => s.files[recipe.file]?.body) ?? recipe.body;
  const { ingredients, steps, has } = useMemo(() => readRecipe(body), [body]);
  const makes = makesOf(recipe);
  const base = servingsOf(makes);

  const kept = useSession(novelId, recipe.id);
  const [fresh] = useState(() => newSession(new Date()));
  const session = kept ?? fresh;
  const started = underWay(kept);
  const change = (to: (now: Session) => Session) => keepSession(novelId, recipe.id, to(sessionOf(novelId, recipe.id) ?? fresh));
  const count = session.count ?? base.count;
  const factor = count / base.count;
  const current = currentStep(steps, session.steps);

  const [said, setSaid] = useState("");
  // On a phone, one list at a time: the ingredients first, until a step is done.
  const [list, setList] = useState<List>(() => (kept?.steps.length || !ingredients.length ? "steps" : "ingredients"));
  const shows = (l: List) => !narrow || list === l;
  const page = `/novels/${novelId}/scene/${recipe.id}`;

  useKeepAwake();
  const foot = useRef<HTMLDivElement>(null);
  useNoticeAbove(foot);
  const heading = useRef<HTMLHeadingElement>(null);
  useEffect(() => heading.current?.focus({ preventScroll: true }), []);
  // The step to do now, brought into view as it changes, not as the page opens on the first.
  const now = useRef<HTMLLIElement>(null);
  const moved = useRef(false);
  useEffect(() => {
    if (!moved.current && !session.steps.length) return;
    moved.current = false;
    now.current?.scrollIntoView({ block: "center" });
  }, [current?.key, list]); // eslint-disable-line react-hooks/exhaustive-deps

  const next = () => {
    if (!current) return;
    const then = currentStep(steps, [...session.steps, current.key]);
    moved.current = true;
    setList("steps");
    change((s) => tick(s, "steps", current.key, true));
    setSaid(`Step ${steps.indexOf(current) + 1} done. ${then ? `Step ${steps.indexOf(then) + 1}: ${then.text}` : "Every step is done."}`);
  };
  const toggle = (l: List, line: Line, on: boolean) => {
    const lines = l === "steps" ? steps : ingredients;
    const keys = tick(session, l, line.key, on)[l];
    change((s) => tick(s, l, line.key, on));
    setSaid(`${ticked(lines, keys)} of ${lines.length} ${l === "steps" ? "steps done" : "ingredients ticked"}.`);
  };
  const timers = useTimers(novelId);
  // A timer rings from the page, so the cook is told what stops it; on a phone, its alarms can ring it.
  const phone = usePhone(phoneRings);
  const silent = useSound((s) => s.refused);
  const rings = phone ? "It rings with the phone locked, too." : silent ? "This device can’t play its sound, so watch for it at the top of the page." : "It rings only while this book is open and the device is awake.";
  useEffect(() => {
    if (silent && timers.length) setSaid(`Timer started. ${rings}`);
  }, [silent]); // eslint-disable-line react-hooks/exhaustive-deps
  const time = (line: Line, seconds: number) => {
    readySound();
    startTimer(novelId, { recipe: recipe.id, step: steps.indexOf(line) + 1, text: line.text, seconds });
    setSaid(`Timer started for ${timeText(seconds)}, step ${steps.indexOf(line) + 1}. ${rings}`);
  };
  const serve = (by: 1 | -1) => {
    const to = nextCount(count, by, base.count);
    if (to === count) return;
    change((s) => {
      const { count: _, ...rest } = s;
      return to === base.count ? rest : { ...rest, count: to };
    });
    setSaid(`Makes ${madeText(makes, to)}.${to === base.count ? " As written." : " The steps keep their written amounts."}`);
  };
  const again = () => {
    startAgain(novelId, recipe);
    setList(ingredients.length ? "ingredients" : "steps");
  };
  // Written over the foot of the page, so the step to do now can still be read above it.
  const [noting, setNoting] = useState(false);
  // A phone's keyboard leaves little of the screen: the foot is the note, Done and Close, no more.
  const writing = noting && narrow;
  const note = useRef<HTMLTextAreaElement>(null);
  const noteButton = useRef<HTMLButtonElement>(null);
  const openNote = () => (note.current ? note.current.focus() : setNoting(true));
  useEffect(() => {
    if (!noting) return;
    // On from what's there.
    note.current?.focus({ preventScroll: true });
    note.current?.setSelectionRange(note.current.value.length, note.current.value.length);
  }, [noting]);
  const closeNote = () => {
    setNoting(false);
    noteButton.current?.focus();
  };
  // How it went is asked on a page of its own; the session goes on until it's saved there, or let go.
  const finish = () => void navigate(`/novels/${novelId}/cook/${recipe.id}/finish`);

  const servings = /serv/i.test(makes ?? "");
  const [more, fewer] = servings ? ["More servings", "Fewer servings"] : ["Make more", "Make less"];
  const group = "Cooking";
  useCommands(
    () => [
      ...(current ? [{ id: "cooking.next", title: "Done: next step", group, keys: "Alt-ArrowDown", keywords: ["tick", "cook"], run: next }] : []),
      ...(current ? timesIn(current.text) : []).map((seconds) => ({ id: `cooking.time.${seconds}`, title: `Start a timer for ${timeText(seconds)}`, group, keywords: ["clock", "alarm", "minutes"], run: () => time(current!, seconds) })),
      ...(phone === false ? [{ id: "cooking.phone", title: "Let timers ring with the phone locked…", group, keywords: ["alarm", "notification", "settings"], run: letPhoneRing }] : []),
      ...(narrow ? [{ id: "cooking.list", title: list === "steps" ? "Show the ingredients" : "Show the steps", group, run: () => setList(list === "steps" ? "ingredients" : "steps") }] : []),
      ...(ingredients.length
        ? [
            { id: "cooking.more", title: more, group, keywords: ["scale", "servings", "double"], run: () => serve(1) },
            { id: "cooking.fewer", title: fewer, group, keywords: ["scale", "servings", "halve"], run: () => serve(-1) },
          ]
        : []),
      { id: "cooking.note", title: session.words ? "Add to your note on this cooking" : "Write a note as you cook", group, keywords: ["how it went", "changed", "write"], run: openNote },
      ...(begun(kept) ? [{ id: "cooking.again", title: "Start this recipe again", group, keywords: ["clear", "ticks", "cook"], run: again }] : []),
      { id: "cooking.finish", title: "Finish cooking", group, keywords: ["cooked", "how it went", "note"], run: finish },
      { id: "cooking.leave", title: "Leave cooking, and keep its place", group, keywords: ["recipe", "back"], run: () => void navigate(page) },
    ],
    [session, body, makes, list, narrow, phone],
  );
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (!e.altKey || e.key !== "ArrowDown" || e.shiftKey || e.ctrlKey || e.metaKey) return;
      e.preventDefault();
      // Held down, it's one step still.
      if (!e.repeat) next();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  });

  const counts = { ingredients: `${ticked(ingredients, session.ingredients)} of ${ingredients.length}`, steps: `${ticked(steps, session.steps)} of ${steps.length}` };
  const names = { ingredients: "Ingredients", steps: "Steps" };
  const missing = {
    ingredients: has.ingredients ? "Nothing is listed under Ingredients yet. Put them in a list there, one to a line." : "This recipe has no Ingredients heading. Add one, with what goes in as a list under it.",
    steps: has.steps ? "There are no steps under Method yet. Write them there, as a list or a paragraph each." : "This recipe has no Method heading. Add one, with the steps under it.",
  };

  const lines = (l: List) => {
    const all = l === "steps" ? steps : ingredients;
    return (
      <section aria-labelledby={`${ids}-${l}`} className="min-w-0">
        <h2 id={`${ids}-${l}`} className={cn("mb-1 text-sm font-semibold", narrow && "sr-only")}>
          {names[l]} <span className="font-normal text-muted">{counts[l]}</span>
        </h2>
        {all.length ? (
          <ul className="grid">
            {all.map((line, i) => {
              const on = session[l].includes(line.key);
              const at = l === "steps" && line === current;
              const times = l === "steps" && !on ? timesIn(line.text) : [];
              const running = l === "steps" && timers.some((t) => t.recipe === recipe.id && t.text === line.text);
              const { amount, rest } = l === "ingredients" ? scaleLine(line.text, factor) : { amount: "", rest: line.text };
              return (
                <li key={line.key} ref={at ? now : undefined} aria-current={at ? "step" : undefined} className="scroll-my-40">
                  {line.group && line.group !== all[i - 1]?.group && <h3 className="pt-4 pb-1 text-base font-semibold">{line.group}</h3>}
                  <label
                    className={cn(
                      "flex min-h-13 cursor-pointer items-start gap-3.5 rounded-lg border border-transparent px-2 py-3 font-prose text-xl leading-snug",
                      l === "ingredients" && "rounded-none border-b-rule",
                      at && "border-accent bg-raised px-3 py-4 text-2xl",
                      on && "text-muted line-through",
                    )}
                  >
                    <input type="checkbox" checked={on} onChange={(e) => toggle(l, line, e.target.checked)} className="mt-0.5 size-6 shrink-0 accent-accent-fill" />
                    <span className="min-w-0 [overflow-wrap:anywhere]">
                      {amount && <strong>{amount}</strong>}
                      {rest}
                    </span>
                  </label>
                  {times.length > 0 && (
                    <div className="flex flex-wrap items-center gap-2 pt-2 pb-2 pl-12">
                      {times.map((seconds) => (
                        <Button key={seconds} aria-label={`Start a timer for ${timeText(seconds)}, step ${i + 1}`} onClick={() => time(line, seconds)} className="h-11">
                          <TimerIcon className="size-4" aria-hidden /> {timeText(seconds)}
                        </Button>
                      ))}
                      {running && <p className="basis-full text-[13px] text-muted">Timer started. {rings}</p>}
                      {running && phone === false && (
                        <Button onClick={letPhoneRing} className="h-11">
                          Let it ring with the phone locked…
                        </Button>
                      )}
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        ) : (
          <p className="py-2 text-muted">
            {missing[l]}{" "}
            <Link to={page} className="text-accent underline underline-offset-[3px]">
              Open the recipe
            </Link>
          </p>
        )}
      </section>
    );
  };

  return (
    <div className="flex min-h-full flex-col max-md:flex-1">
      <div className="mx-auto grid w-full max-w-5xl flex-1 content-start gap-4 px-6 py-6 max-md:px-4 max-md:py-3">
        <p role="status" className="sr-only">
          {said}
        </p>
        <div className="flex items-start justify-between gap-3">
          <h1 ref={heading} tabIndex={-1} className="min-w-0 text-xl font-semibold outline-none max-md:py-2">
            {recipe.title}
          </h1>
          <Link to={page} title="Its place is kept" className="-mr-2 flex shrink-0 items-center px-2 text-accent underline underline-offset-[3px] max-md:min-h-11">
            Leave
          </Link>
        </div>
        {ingredients.length > 0 && (
          <div className="flex items-center justify-between gap-3 md:justify-start md:gap-5">
            <p className="grid">
              <span className="font-semibold">Makes {madeText(makes, count)}</span>
              <span className="text-[13px] text-muted">{factor === 1 ? "As written" : `Written for ${makes ?? "one"}. The steps keep their written amounts.`}</span>
            </p>
            <div className="flex shrink-0 gap-2">
              <Button aria-label={fewer} title={fewer} onClick={() => serve(-1)} className="size-11 px-0">
                <Minus className="size-5" aria-hidden />
              </Button>
              <Button aria-label={more} title={more} onClick={() => serve(1)} className="size-11 px-0">
                <Plus className="size-5" aria-hidden />
              </Button>
            </div>
          </div>
        )}
        {narrow && (
          <div role="group" aria-label="Show" className="grid grid-cols-2 border-b border-rule">
            {(["ingredients", "steps"] as const).map((l) => (
              <button key={l} type="button" aria-pressed={list === l} onClick={() => setList(l)} className={cn("min-h-12 border-b-[3px] text-[15px] font-semibold", list === l ? "border-accent" : "border-transparent text-muted")}>
                {names[l]} {counts[l]}
              </button>
            ))}
          </div>
        )}
        <div className="grid gap-x-10 gap-y-6 md:grid-cols-[minmax(0,2fr)_minmax(0,3fr)]">
          {shows("ingredients") && lines("ingredients")}
          {shows("steps") && lines("steps")}
        </div>
      </div>
      <div ref={foot} data-covers-text className={cn("sticky z-10 border-t border-rule bg-paper", aboveBar ? "bottom-[4.75rem]" : "bottom-0")}>
        {noting && (
          <div id={`${ids}-note`} className="mx-auto grid w-full max-w-5xl gap-1.5 px-6 pt-3 max-md:px-4">
            <label htmlFor={`${ids}-words`} className="text-sm font-medium">
              How is it going?
            </label>
            <textarea
              ref={note}
              id={`${ids}-words`}
              rows={3}
              value={session.words ?? ""}
              onChange={(e) => {
                const words = e.target.value;
                change((s) => ({ ...s, words }));
              }}
              onKeyDown={(e) => {
                if (e.key !== "Escape" || e.nativeEvent.isComposing) return;
                e.stopPropagation();
                closeNote();
              }}
              aria-describedby={`${ids}-hint`}
              className="w-full min-w-0 resize-none rounded-md border border-rule bg-raised px-3 py-2 font-prose text-lg text-ink"
            />
            <p id={`${ids}-hint`} className="text-[13px] text-muted">
              Kept as you type. It’s there to finish with, and goes on the recipe when you save.
            </p>
          </div>
        )}
        <div className="mx-auto flex w-full max-w-5xl flex-wrap items-center gap-2 px-6 py-3 max-md:px-4">
          {steps.length > 0 && (
            // One button that changes, so the focus stays on it as the last step is done.
            <Button variant="primary" onClick={current ? next : finish} title={current ? "Alt+Down" : undefined} className="h-12 flex-1 text-base md:max-w-80">
              {current ? "Done: next step" : "Finish cooking"}
            </Button>
          )}
          <Button ref={noteButton} aria-expanded={noting} aria-controls={noting ? `${ids}-note` : undefined} onClick={noting ? closeNote : openNote} className="h-12">
            {noting ? "Close note" : session.words ? "Your note" : "Add a note"}
          </Button>
          {started && !writing && (current || !steps.length) && (
            <Button onClick={finish} className="h-12">
              Finish…
            </Button>
          )}
          {begun(kept) && !writing && (
            <Button onClick={again} className="h-12">
              Start again
            </Button>
          )}
        </div>
      </div>
    </div>
  );
}
