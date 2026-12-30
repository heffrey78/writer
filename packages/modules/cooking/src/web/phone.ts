import { useEffect } from "react";
import { create } from "zustand";
import type { Book } from "@writer/core";
import { onAndroid } from "@writer/web/platform.ts";
import { allowTimers, handTimers, leaveTimers, type PhoneTimer, type TimerAnswer } from "@writer/web/reminders/phone-timers.ts";
import type { Timer } from "../core/index.ts";
import { changeTimers, stepName, timersOf, useTimers } from "./timers.ts";

/*
 * The timers rung by the phone (#497). In the Android app each change to a book's timers is handed to
 * its alarms, and what was answered in a notification taken back. In front the page rings; behind it,
 * the phone does, where Android allows it.
 */

interface Phone {
  /** What Android allows, once it has said. */
  allows?: { exact: boolean; notifications: boolean };
  /** The app is behind another, or the phone locked: its page doesn't hear of it any other way. */
  behind: boolean;
}

export const usePhone = create<Phone>(() => ({ behind: false }));

/** Whether timers ring without the page: undefined off Android, or until it has said. */
export const phoneRings = ({ allows }: Phone): boolean | undefined => allows && allows.exact && allows.notifications;

export const letPhoneRing = (): void => {
  const { allows } = usePhone.getState();
  if (allows) void allowTimers(allows).then(ask, () => {});
};

/** Asked again: what's allowed may have changed. */
const ask = () => window.dispatchEvent(new Event("writer-timers"));

/** The timers with the notifications' answers made to them. */
export const answered = (timers: Timer[], answers: readonly TimerAnswer[]): Timer[] =>
  timers.flatMap((t) => {
    const answer = answers.find((a) => a.id === t.id);
    if (!answer) return [t];
    if (answer.ends === undefined) return [];
    return [answer.ends > t.ends ? { ...t, ends: answer.ends } : t];
  });

/** As the phone's notification says them. */
export const phoneTimers = (novelId: string, book: Pick<Book, "allPieces" | "config">, timers: readonly Timer[]): PhoneTimer[] =>
  timers.map((t) => ({
    id: t.id,
    ends: t.ends,
    title: stepName(t),
    text: [book.allPieces.find((p) => p.id === t.recipe)?.title, book.config?.title].filter(Boolean).join(" · "),
    path: `/novels/${novelId}/cook/${t.recipe}`,
  }));

/** Keep the phone's alarms in step with the book's timers, while a page of the book is open. */
export function usePhoneTimers(novelId: string, novel: Book): void {
  const timers = useTimers(novelId);
  useEffect(() => {
    if (!onAndroid) return;
    let gone = false;
    const hand = async () => {
      const handed = await handTimers(novelId, phoneTimers(novelId, novel, timersOf(novelId))).catch(() => undefined);
      if (!handed || gone) return;
      const { answers, exact, notifications } = handed;
      usePhone.setState({ allows: { exact, notifications } });
      // Taken, which hands the timers over again, and lets the phone forget the answers. One that
      // changes nothing is left alone, or it would be handed back and forth without end.
      const now = timersOf(novelId);
      const taken = answered(now, answers);
      if (taken.length !== now.length || taken.some((t, i) => t !== now[i])) changeTimers(novelId, (latest) => answered(latest, answers));
    };
    void hand();
    window.addEventListener("writer-timers", hand);
    window.addEventListener("writer-foreground", hand);
    return () => {
      gone = true;
      window.removeEventListener("writer-timers", hand);
      window.removeEventListener("writer-foreground", hand);
    };
  }, [novelId, novel, timers]);
  useEffect(() => {
    if (!onAndroid) return;
    const behind = () => usePhone.setState({ behind: true });
    const front = () => usePhone.setState({ behind: false });
    window.addEventListener("writer-background", behind);
    window.addEventListener("writer-foreground", front);
    return () => {
      window.removeEventListener("writer-background", behind);
      window.removeEventListener("writer-foreground", front);
      leaveTimers(novelId);
    };
  }, [novelId]);
}
