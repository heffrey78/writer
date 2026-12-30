import { useEffect, useState } from "react";
import { Link, useNavigate } from "react-router";
import { useCommands } from "@writer/web/commands.ts";
import { useKeepAwake } from "@writer/web/keep-awake.ts";
import type { BookView } from "@writer/web/modules.tsx";
import { asNotice } from "@writer/web/novel/notice.tsx";
import { Button } from "@writer/web/ui/button.tsx";
import { cn } from "@writer/web/ui/cn.ts";
import { clockText, endedAgo, inOrder, oneMore, secondsLeft, type Timer } from "../core/index.ts";
import { phoneRings, usePhone, usePhoneTimers } from "./phone.ts";
import { ring } from "./ring.ts";
import { changeTimers, stepName, useTimers } from "./timers.ts";

/*
 * The timers running (#496), over every page of the book: what's left of each, and at its end a ring
 * until it's stopped or given one more minute. The screen is kept on while there's one, as a device
 * asleep can't ring it, except a phone whose alarms do (#497).
 */

export function TimersStrip(view: BookView) {
  const timers = useTimers(view.novelId);
  usePhoneTimers(view.novelId, view.novel);
  return timers.length ? <Strip {...view} timers={timers} /> : null;
}

function Strip({ novelId, novel, timers }: BookView & { timers: Timer[] }) {
  const navigate = useNavigate();
  const [now, setNow] = useState(() => Date.now());
  // Where the phone rings them, it can sleep, and with Writer behind they're the phone's to ring (#497).
  const phone = usePhone(phoneRings);
  const behind = usePhone((p) => p.behind);
  useKeepAwake(!phone);
  useEffect(() => {
    const look = () => setNow(Date.now());
    look();
    const every = setInterval(look, 500);
    document.addEventListener("visibilitychange", look);
    return () => {
      clearInterval(every);
      document.removeEventListener("visibilitychange", look);
    };
  }, [timers]);
  // A hidden page's own clock is held back, so a worker says when the next one ends.
  const next = Math.min(...timers.map((t) => t.ends).filter((ends) => ends > now));
  useEffect(() => {
    if (!Number.isFinite(next) || typeof Worker === "undefined") return;
    const worker = new Worker(new URL("./wake.worker.ts", import.meta.url), { type: "module" });
    worker.onmessage = () => setNow(Date.now());
    worker.postMessage(Math.max(0, next - Date.now()));
    return () => worker.terminate();
  }, [next]);

  const ended = timers.filter((t) => t.ends <= now);
  const ringing = ended.length > 0;
  const here = ringing && !(phone && behind);
  useEffect(() => (here ? ring() : undefined), [here]);

  const titleOf = (t: Timer) => novel.allPieces.find((p) => p.id === t.recipe)?.title;
  const over = (t: Timer) => ["Time’s up", endedAgo(t, now)].filter(Boolean).join(", ");
  const stop = (t: Timer) => changeTimers(novelId, (all) => all.filter((x) => x.id !== t.id));
  const more = (t: Timer) => changeTimers(novelId, (all) => all.map((x) => (x.id === t.id ? oneMore(x, Date.now()) : x)));
  const listed = inOrder(timers);

  const group = "Cooking";
  useCommands(
    () =>
      listed.flatMap((t) => [
        { id: `cooking.timer.stop.${t.id}`, title: `Stop the timer: ${stepName(t)}`, group, keywords: ["ring", "alarm"], run: () => stop(t) },
        ...(ended.includes(t) ? [{ id: `cooking.timer.more.${t.id}`, title: `One more minute: ${stepName(t)}`, group, keywords: ["timer", "ring", "alarm"], run: () => more(t) }] : []),
        ...(titleOf(t) ? [{ id: `cooking.timer.go.${t.id}`, title: `Go to the timer’s step: ${stepName(t)}`, group, keywords: ["timer", "cook"], run: () => void navigate(`/novels/${novelId}/cook/${t.recipe}`) }] : []),
      ]),
    [timers, ended.length, novel],
  );

  return (
    <section
      aria-label="Timers"
      // Live, so a dialog that's open doesn't hide it, but off: a clock isn't read out each second.
      aria-live="off"
      onPointerDownCapture={asNotice}
      className={cn("pointer-events-auto sticky top-0 max-h-[40dvh] shrink-0 overflow-y-auto border-b border-rule bg-panel", ringing ? "z-[65]" : "z-30")}
    >
      <p role="alert" className="sr-only">
        {ended.map((t) => `${over(t)}. ${stepName(t)}`).join(" ")}
      </p>
      <ul className="grid divide-y divide-rule">
        {listed.map((t) => {
          const up = ended.includes(t);
          const name = stepName(t);
          return (
            <li key={t.id} className={cn("flex flex-wrap items-center gap-x-3 px-4 py-1.5", up && "bg-warn-soft")}>
              <strong role="timer" className={cn("shrink-0 text-xl tabular-nums", up && "text-base")}>
                {up ? over(t) : clockText(secondsLeft(t, now))}
              </strong>
              <Link to={`/novels/${novelId}/cook/${t.recipe}`} title={titleOf(t)} className="flex min-w-0 flex-[1_1_9rem] items-center text-sm underline-offset-[3px] hover:underline max-md:min-h-11">
                <span className="truncate">{name}</span>
              </Link>
              <span className="ml-auto flex shrink-0 gap-2">
                {up && (
                  <Button aria-label={`One more minute: ${name}`} onClick={() => more(t)} className="max-md:h-11">
                    +1 minute
                  </Button>
                )}
                <Button variant={up ? "primary" : undefined} aria-label={`Stop the timer: ${name}`} onClick={() => stop(t)} className="max-md:h-11">
                  Stop
                </Button>
              </span>
            </li>
          );
        })}
      </ul>
    </section>
  );
}
