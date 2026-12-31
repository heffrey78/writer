import { BookOpenText, CalendarDays, CalendarPlus } from "lucide-react";
import { api } from "@writer/web/api.ts";
import { entryWords, eventTypes } from "@writer/module-story-time/core";
import type { WebModule } from "@writer/web/modules.tsx";
import { today } from "../core/index.ts";
import { CalendarPage } from "./calendar-page.tsx";
import { JOURNAL_PAGE, ReadPage } from "./read-page.tsx";
import { TodayPage } from "./today.tsx";

/**
 * Daily writing's web half (#38): Today's entry at /today (no place in the sidebar: the palette, the
 * shelf's tile and the desktop menu reach it), the calendar of the entries, events and to-dos, and the journal page
 * (#64), at /read: today's entry at the top and every earlier one below it, newest first, written in
 * where they're read; both under Plan.
 */
export const dailyWeb: WebModule = {
  id: "daily",
  views: [
    { path: "today", label: "Today's entry", icon: CalendarPlus, render: ({ novelId }) => <TodayPage novelId={novelId} /> },
    { path: "calendar", label: "Calendar", icon: CalendarDays, group: "Plan", render: ({ novelId, novel }) => <CalendarPage novelId={novelId} novel={novel} /> },
    { path: "read", label: JOURNAL_PAGE, icon: BookOpenText, group: "Plan", render: (view) => <ReadPage {...view} /> },
  ],
  shelfActions: [{ label: "Today's entry", path: "today", command: "daily.today" }],
  // A dictation placed in today's entry (#259): the day's, made with it where there's none yet.
  placeTargets: [{ key: "today", label: (w) => `Today's ${w.piece.one}`, piece: async (bookId) => (await api.module<{ id: string }>(bookId, "daily", "POST", "today", { day: today() })).id }],
  // Straight to the journal page, not by /today: on the page already, a redirect would make it
  // afresh, and the place's first words, typed as the palette closed, went with the one before.
  commands: ({ novelId, novel, navigate }) => [
    { id: "daily.today", title: "Today's entry", group: "Write", keywords: ["today", "daily", "journal", "new entry"], run: () => navigate(`/novels/${novelId}/today`) },
    // The calendar's own form, on today until another day is chosen in it (#535).
    ...eventTypes(novel)
      .slice(0, 1)
      .map((t) => ({ id: "daily.addEvent", title: `Add ${entryWords(novel, t).a} to the calendar…`, group: "Write", keywords: ["new", "date", "day", "appointment", "plan"], run: () => navigate(`/novels/${novelId}/calendar?add=today`) })),
  ],
};
