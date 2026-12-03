# Tasks spike: work kept in the book, mirrored to GitHub when the writer wants

**D26 (#304) was accepted on 2026-12-03, and #303 approved.**

Requirement #303, for decision D26 (#304, proposed), with tasks #305–#310, #312 and #313. The owner asked for a spike "to make "Issues" into "Tasks" with a local first implementation that optionally syncs to GitHub. It should support current tasks, due dates, and recurring tasks." The questions: where tasks live in a book and in what format; how a repeating task's next occurrence is worked out the same on every device; how the optional GitHub mirror maps, merges and handles conflicts; what happens to today's issues and to gh-writer's novels; and where current tasks show in each kind. The owner's answers (2026-12-03) added times of day, reminders and notifications (*Times, reminders and notifications*).

In short: a task is a Markdown file in `tasks/`, like a note. A repeating task's occurrences are a pure function of its rule and its due day, worked out on whole days with no clock or time zone. Ticking an occurrence appends one line to `tasks/_done.yaml`, which git merges with the union driver, as D19's judgement files are. GitHub Issues become a mirror the writer turns on, merged three ways per field as the drafting board merges status. A task may have a time of day and reminders. These are wall-clock times, and each device makes them instants in its own zone, unless the writer names another place's zone in the file. gh-writer's novels keep today's Issues page unchanged. This amends gh-writer's D1: work moves from GitHub Issues into the book's files, and GitHub becomes optional.

## What was built

All of it is under `spike/tasks/`, outside the app. No production code changed.

| File | What it is |
|---|---|
| `recurrence.ts` | Days as whole numbers (days since 1970-01-01, by calendar arithmetic, without `Date`), the rule (`daily`, `every 3 days`, `weekly`, `on mon, thu`, `every 2 weeks on fri`, `monthly`, `every 3 months`), its reader and writer, whether a series falls on a day, the next and last occurrence, and where a repeating task stands today (now, missed, next). |
| `reminders.ts` | A time of day (`at: "09:00"`) and reminders in words (`30 min before`, `the day before at 18:00`), with their reader and writer. It works out each occurrence's reminder on the wall clock, from the file alone; makes that wall-clock time an instant in an IANA zone, through the clock's jumps, as java.time does; and gives a task's next reminders after now. |
| `task-file.ts` | A task file read and checked, ticked done and opened again through core's `editFrontMatter`, and the log of ticked occurrences: append, remove, read. |
| `recurrence.test.ts` | Property tests (fast-check): the day arithmetic against `Date.UTC` from 1600 to 2600; the next and last occurrence against the rule's plain definition, walked a day at a time; the rule read back from what it writes; the same answers in seven time zones. Examples for month ends, leap days, weekdays and series that end. |
| `reminders.test.ts` | Property tests across eleven zones with daylight saving (north and south, Lord Howe's half hour, Chatham's quarter hours, Samoa's skipped day). They check a wall-clock time made an instant against reading the zone's own clock every quarter hour; every forward jump from 2005 to 2035 in those zones; the next reminder against its definition; that the same file gives the same wall-clock reminders in every zone; that a time with a zone reads back byte for byte; and that a task fixed to a zone reminds at the same instants on a device in any zone. |
| `task-file.test.ts` | Property tests: task files written by hand (comments, quotes, tabs, any key order, CRLF) ticked and unticked byte for byte; the log appended and unticked byte for byte; two devices' logs merged with `git merge-file --union`, keeping every tick. |

To run them: `npx vitest run --config spike/tasks/vitest.config.ts`, and `npx tsc -p spike/tasks/tsconfig.json`.

## Result

**37 of 37 tests pass**, about 13,500 generated cases in all. `npm run check` is unchanged: 1,624 tests pass.

- The day arithmetic agrees with `Date.UTC` on every day tried between 1600 and 2600, and round-trips.
- The fast next and last occurrence agree with the rule's definition on every rule, start, end and day tried, from 1900 to 2199 (1900 and 2100 aren't leap years; 2000 is).
- Seven time zones, from UTC−11 to UTC+14 and including the half and quarter hours (St John's, Kathmandu, Lord Howe), give byte-identical answers for 300 rules and days. The writer's own date is the only thing a time zone changes. At 10:30 UTC on 3 December it's 2 December in American Samoa and 4 December on Kiritimati, so the caller passes in today and it's never written down.
- A task file ticked done and then opened again is the same bytes, whatever its quoting, comments, key order or line endings. Only the `status` and `done` lines change.
- Two devices that tick different occurrences, or the same one, merge without a conflict under the union driver. Every tick is kept, and a duplicate counts once.
- Making a wall-clock time an instant agrees with reading the zone's own clock every quarter hour, on 3,000 tries across eleven zones. Where the time exists, it gives the same instant; where it exists twice, it gives the earlier.
- In each of the 259 forward jumps in those zones from 2005 to 2035, a time the clock skips moves forward by exactly the jump.
- It agrees with java.time on the cases Android's alarms will see:
  - New York's 02:30 on 8 March 2026 is 03:30;
  - its 01:30 on 1 November is the first one, 05:30 UTC;
  - Lord Howe's 02:15 on 4 October is 02:45;
  - Samoa's 09:00 on 30 December 2011, a day it skipped, is 09:00 on the 31st.
- A task's next reminder after now agrees with its definition on 400 tasks, zones and moments. The definition is every reminder of every occurrence, ticked occurrences left out, and the earliest after now.
- The same task file gives the same wall-clock reminders in all eleven zones, wherever none falls in a jump of that zone's clock.
- A task fixed to a zone (`at: "19:00 America/New_York"`) gives the same reminder instants on a device in each of the eleven zones, on 300 tasks and moments. Its time and zone read back byte for byte, an alias (`US/Eastern`) included.

The tests found two decisions the rule has to make. Both are now in the code and the tests:
- **"on mon" from a Thursday.** A series on given weekdays starts at the first of them on or after the due day, not on the due day itself.
- **"every 2 weeks on mon" from a Thursday.** The first version counted weeks from the due day's own week, so the series started eleven days later. It now counts from the week of the first occurrence, so it starts the next Monday.

The reminder tests found one more:
- **A reminder set after the task's time.** "on the day at 20:00" for a task at 09:00 is the writer's choice: a nag later on. The first version held every reminder at the task's time, which moved this one too. Now only a reminder set before the time is held there, and only when a jump of the clock would carry it past (*Daylight saving and zone changes*).

## Where it belongs (D14)

**Tasks are the base's, not a module's.** Every kind wants them. Each kind already has an `issues` page in its sidebar and its own kinds of issue (the format spec's *Kinds* table): plot hole and revision for the Novel, follow up and fact for the Journal, loose end and ruling for the Campaign, fact check and citation needed for Non-fiction. Due dates and repeats are part of what a task is, so they're the base's too:
- the Journal's habits repeat daily;
- a campaign's prep is due before a session;
- a novel has a deadline (`target.date` already exists);
- a non-fiction book has fact checks due before a draft goes out.

D14's base lists "GitHub issues". This replaces them with "tasks, with an optional GitHub mirror". As with issues today, a kind gives its words and its kinds of task.

The daily module is not a home for repeats. Daily writing is "a piece a day" (`packages/modules/daily/src/core/index.ts`), only the Journal uses it, and it needs story time. A repeating task needs neither.

## The file format

### Where tasks live

There is one Markdown file per task, in `tasks/` at the book's root, beside `notes/`. Its name is a slug that may change freely, made as a note's name is: `task_4k8h2c.md` until it has a title. Tasks are work, not story facts, so they stay out of the codex, as notes do (gh-writer D12).

```
tasks/
  check-the-tide-tables.md    # one task
  morning-pages.md            # a repeating one
  _done.yaml                  # occurrences of repeating tasks, ticked: one per line, merge=union
```

**Why a file per task, and not a list:**
- Git merges two devices' edits to different tasks without a conflict. With one list file, every edit touches the same file, and two devices' edits conflict wherever they're near each other.
- A task has prose: what to do and why, with mentions of entries. A list item's YAML string would be a poor place for that.
- It follows notes, events and boards (the `RecordTypeDef` and `FileTypeDef` patterns in `packages/core/src/modules.ts`), and the loader already leaves unknown top-level folders alone. `load.ts` reports `E_UNKNOWN_FOLDER` only under the codex.

**Why ticks go in a log, and not in the task:** a daily task ticked in its own file would rewrite that file every day. That's a commit to the same lines daily, and a conflict whenever two devices tick it between syncs. In the log, a tick is one appended line, and `.gitattributes` marks the log `merge=union`, as D19 does for `not-names.yaml` and `different.yaml`. The task file changes only when the writer changes the task.

### A task

```markdown
---
id: task_4k8h2c
title: Check the tide tables for the flood
status: open
due: 2026-12-05
kind: research
piece: sc_0d9wm4
quote: "the seventh pier"
created: 2026-12-03T09:12:00
---
The flood in [Ada](#char_7f3k2q)'s chapter needs a real spring tide. The almanac in the library has 1909.
```

```markdown
---
id: task_m0rn1n
title: Morning pages
due: 2026-12-01
repeat: daily
---
Three pages, longhand, before anything else.
```

| Field | Required | Notes |
|---|---|---|
| `id` | yes | `task_` ID, immutable. `task` is reserved as a record prefix, as `note` is (`RECORD_PREFIXES`). |
| `title` | no | As a note's: without one, the app shows its first words. |
| `status` | no | `open` (the default), `done` or `dropped`. For a repeating task, `done` ends the series. |
| `due` | no | A day, `YYYY-MM-DD`. For a repeating task, required: the day the series starts (its first occurrence, or the first of its weekdays from then). It never moves as occurrences pass. |
| `repeat` | no | The rule, in words (below). |
| `until` | no | The last day a series may fall on. |
| `done` | no | The day a one-off task was done. A repeating task's occurrences are in the log instead. |
| `kind` | no | One of the book's kinds of task, by key (`research`, `follow-up`, `loose-end`). These are today's `issueKinds`, renamed. |
| `piece` | no | The piece it's about, by ID. |
| `quote` | no | The passage in that piece, found again as it's edited, as an issue's anchor is today (`anchor-match.ts`). |
| `entries` | no | Entries it's about, by ID. This is for the case where saying so in prose would mean inventing words, as when importing an issue that has an entry's label. An entry the prose mentions counts as well. |
| `at` | no | A time of day, `HH:MM`, written quoted (`"09:00"`), as the app writes clock times. It's on the wall clock wherever the device is. A task fixed to another place names an IANA zone after the time: `"15:00 America/New_York"`. The writer writes the zone, as written, and it's never taken from the device. A zone the validator's zone data doesn't know is `E_SCHEMA`. Needs `due`. |
| `remind` | no | When to remind, in words, one or a list: `at the time`, `30 min before`, `2 hours before`, `on the day at 08:00`, `the day before at 18:00`, `3 days before at 09:00`. The forms without "at" (`at the time`, `… before`) need `at`. |
| `created` | no | As a note's. |

```markdown
---
id: task_m0rn1n
title: Morning pages
due: 2026-12-01
repeat: daily
at: "07:30"
remind: [at the time, the day before at 21:00]
---
```

The rule is written in words, so that a person reads it without the app: `daily`, `every 3 days`, `weekly` (on the due day's weekday), `on mon, thu`, `every 2 weeks`, `every 2 weeks on mon, thu`, `monthly` (on the due day's date, or the month's last day when the month is shorter), `every 3 months`. The reader is lenient about case, spacing and singulars (`Every week on Thu,Mon`). The app writes its own form only when the writer changes the rule, so a hand-written rule keeps its bytes until then. A yearly task is `every 12 months`. A rule the reader can't read is an error (`E_SCHEMA`), never a guess.

### The log of ticked occurrences

```yaml
# Occurrences of repeating tasks, ticked. One per line; kept by Writer.
- { task: task_m0rn1n, on: 2026-12-01 }
- { task: task_m0rn1n, on: 2026-12-02 }
- { task: task_m0rn1n, on: 2026-12-04, skipped: true }
```

`on` is the occurrence's own day, worked out from the rule, and never the day or time it was ticked. That depends on where the writer was, and it would make two devices write different bytes for the same tick. A line that isn't a tick is skipped with a warning, as `W_JUDGEMENT` is. The same tick twice, which happens when both devices ticked it and union kept both lines, counts once. Unticking removes the line.

### How it keeps the rules

- **One home per fact.** A task's fields are in its file. Each tick is in the log, once. Nothing the app works out is stored: not the next occurrence, not "overdue", not the count of missed occurrences. The link to a GitHub issue is not in the file either. Its home is the hidden marker in the issue (*Optional GitHub sync*).
- **Immutable IDs.** `task_` IDs. A task refers to pieces and entries by ID, and the log refers to tasks by ID. Renaming a task's file changes nothing else.
- **Byte-exact YAML.** Changes go through `editFrontMatter`, which changes only the field's bytes. The spike's property test ticks and unticks hand-written files with comments, quotes, tabs, any key order and CRLF, and gets the same bytes back. The log is only ever appended to, or has one line taken out.
- **Readable without the app.** On github.com a task is a Markdown page with a table of its fields, and its rule reads as English. The log names tasks by ID, as `not-names.yaml` names entries.
- **Never lose words.** A task's prose is saved like a note's: atomically, refused when the file changed underneath, kept through a crash.

## The next occurrence, the same everywhere

A series is a pure function of `(repeat, due, until)`. Whether a day is an occurrence, and which occurrence comes next or came last, is arithmetic on whole days. `dayNumber` turns `YYYY-MM-DD` into days since 1970-01-01 by the proleptic Gregorian calendar, and `dayOf` turns a number back into a day. Weekdays are that number modulo 7, and weeks run Monday to Sunday (ISO 8601). Nothing reads a clock, a `Date` or a time zone, so the answer is the same in the app, on the CLI, in a book's GitHub Action and on a phone.

The one input a time zone touches is **today**, which is the writer's own date from their device's clock (`todayOf`, as the daily module's `today()`). It decides what shows as now, and it's never written to a file. A tick writes the occurrence's day, which comes from the rule. So two devices in different zones can disagree about whether something is due yet, for the hours they're on different dates, but never about the bytes of a file.

Where a repeating task stands on a day (`standing`):
- **now**: the latest occurrence on or before today, if it isn't ticked;
- **missed**: unticked occurrences before it, back to the last ticked one, shown as a count up to 30 ("missed 3 times"), not as a pile of overdue copies;
- **next**: the first occurrence after today.

## Optional GitHub sync

It's off until the writer turns it on, and on only for a book whose remote is on GitHub. Without it, tasks work fully offline, and in a book that isn't on GitHub at all. Today such a book has no issues at all (`workspace.ts` makes an `IssueStore` only with a GitHub sign-in, and every change calls `#requireRepo`).

### The mapping

| Task | Issue |
|---|---|
| `title` | title |
| prose | the body above the footer |
| `status` | state: `open`; `done` is closed as completed; `dropped` is closed as not planned (`state_reason`) |
| `due`, `at`, `repeat`, `until` | a visible line in the body ("Due Friday 5 December at 09:00", "Repeats on Monday and Thursday") and the same values in the footer. GitHub's REST issues have no due date. `at` goes as written, with its zone if it has one, as in the file. |
| `remind` | not mapped. Reminders are for the writer's own devices, which get them through the book's files and git, not through GitHub. Snoozes aren't in the book at all. |
| `kind` | the label `kind/<key>`, as today |
| `entries`, and the entries the prose mentions | the entries' labels (`character/ada-varn`), as today, so `label:` on github.com still finds them |
| `piece`, `quote` | today's anchor footer, unchanged: `<!-- gh-writer {"scene":…,"quote":…} -->` (a name kept from gh-writer) |
| `id` | `"task"` in the same footer: `<!-- gh-writer {"task":"task_4k8h2c","scene":…} -->`. `readAnchor` ignores keys it doesn't know, so gh-writer and older copies of Writer still read the anchor. |
| ticks | one comment each ("Done for Monday 7 December"), sent one way. A repeating task's issue stays open while the series runs. |
| comments | stay on GitHub, cached per clone and shown with the task, as today. A task that isn't synced has none: its prose is where its notes go. |
| milestones, assignees | not mapped: left as they are on GitHub |

The footer's task ID is the only link between the two. Any clone finds which issue is which task from GitHub itself. A create whose answer is lost is found again by its ID on the next try, as today's `gh-writer-create` marker works. What each clone last synced (the base for merging) is kept in `.git/gh-writer/tasks.json`, never committed, like `issues.json` and the drafting board's `board.json`. Deleting it, or every issue, loses no task.

### Conflicts

Sync merges three ways, per field, against the values this clone last synced, as the drafting board merges status (gh-writer D8, #11 there):
- A field changed on one side only goes to the other side. A title edited on github.com is written into the task's file.
- A field changed on both sides to the same value isn't a conflict. This is the usual case with two devices: the first syncs the issue's change into the file, the second gets the file by git and the change from GitHub.
- A field changed on both sides to different values is held. The file keeps its value, nothing is sent for that field, and the task shows *Changed here and on GitHub*, with both values and a choice between them. The choice works by keyboard and is announced in a live region, and the Tasks page counts the tasks waiting. **Neither side overwrites the other unasked.** Until the writer chooses, the file is what the app shows and what compiles.
- The prose is merged by paragraph with core's `merge3`, as sync merges a scene. Only a paragraph changed on both sides conflicts, and it's settled in the existing conflict view.
- An issue deleted or moved out of the repository leaves its task as it is, without the link, and says so once. A task deleted in the book closes its issue as not planned.
- An issue made on github.com without a task ID becomes a new task on the next sync, and gets the ID in its footer.

Git sync runs first, then GitHub sync, so the files are as current as they can be before they're compared.

### Offline

Files are the record, so there's nothing to queue. A sync sends whatever differs from the base. Today's `IssueStore` keeps an outbox, negative numbers for issues made offline, renumbering and a create marker (`issues.ts`, 854 lines). For tasks, all of that falls away except a small queue for comments, which aren't in files. While GitHub can't be reached, the Tasks page says when it last synced, as Issues does now.

### Android

Tasks are files, so the engine reads and writes them through the files port, and sync goes through the git port and the engine's GitHub over the host's HTTP channel (`packages/web/src/engine/in-page.ts`). That path already serves issues on the phone. Nothing new crosses the ports (D16). Today is the phone's own date. Reminders on the phone are in *Times, reminders and notifications*.

### Existing issues and gh-writer's novels

- **gh-writer's novels (formats 1 and 2) open unchanged** (#2). Their Issues page, cache and outbox stay as they are, and the app writes no `tasks/` folder into them. Tasks come with format 3, which a novel moves to only when the writer asks (*Move this book to the new format…*). Older tools ignore `tasks/`, as they ignore `notes/` and `boards/`: Writer's loader reads only its own folders. gh-writer's must be checked on a real v2 novel (#310).
- **A format-3 book on GitHub with issues** gets Tasks in Issues' place. Its Tasks page offers *Bring your GitHub issues in as tasks*. That's one commit, writing a task for each open issue:
  - the anchor's `scene` and `quote` become `piece` and `quote`;
  - `kind/` labels become `kind`;
  - entry labels become `entries`;
  - the issue's body becomes the prose, without the footer;
  - each issue gets the task ID in its footer, and sync is turned on.

  Closed issues stay on GitHub. Until the writer chooses, nothing is imported and nothing on GitHub changes; the page links to the issues on GitHub.
- `issues` in a book's `sidebar:` reads as `tasks`, so an arranged sidebar keeps its place.
- Passage markers in the margin, *Raise an issue…* (which becomes *Add a task about this…*) and an entry's issues work on tasks in format 3, and on issues in formats 1 and 2.

## Times, reminders and notifications

The owner said yes to times of day, reminders and notifications (answer 5). A time is in the file as words, as the repeat rule is. A device makes it an instant only when it's about to remind.

### In the file

`at: "07:30"` is the task's time on its due day, or on each occurrence. `remind:` says when to remind, as one or a list:
- `at the time`;
- `30 min before`, `2 hours before`;
- `on the day at 08:00`;
- `the day before at 18:00`, `3 days before at 09:00`.

As with the rule, the reader is lenient about case, spacing and spelling (`30 minutes before`, `The day before at 6:00`). It refuses what it can't read rather than guess. The app writes its own form only when the writer changes the reminder.

### Same bytes everywhere

**A time is a wall-clock time in the device's own zone, unless the writer names one.** "07:30" means 07:30 on the clock of whichever device is reminding. A phone that travels from Stockholm to New York reminds at 07:30 in each. The file never changes because a device moved, so every device and every tool reads the same bytes. Reminders are worked out in two steps (`reminders.ts`):

1. **From the file alone**, with no zone and no clock: each occurrence's reminder as a wall-clock date and time.
   - "30 min before" 07:30 on 5 December is `2026-12-05T07:00`.
   - "the day before at 21:00" is `2026-12-04T21:00`.
   - "Before" counts on the wall clock, so the answer doesn't depend on a zone. This step is the same on every device.
2. **On one device, now:** that wall-clock time is made an instant in the device's zone (`toInstant`), through `Intl`'s zone data in the page and `java.time` on Android. Nothing from this step is written down.

**A task fixed to another place names its zone** (answer 9): `at: "15:00 America/New_York"`, for a campaign session with players in New York, or a call.
- The zone is the writer's, written in the file. It's never taken from the device, so the file is still the same bytes everywhere. It's kept as written: IANA names are case sensitive, and an alias such as `US/Eastern` stays an alias.
- Step 1 is unchanged. Step 2 uses the task's zone, not the device's, so every device gets the same instants.
- Each device shows and fires those instants in its own time. In Stockholm, a 19:00 New York session "2 hours before" reminds at 23:00 Stockholm time, and the task shows "19:00 New York (01:00 here)".
- A device's change of zone moves when a zoned task shows on its own clock, but not the instant it fires.
- The format and the validator accept the zone from the start (#305). The app's zone picker can come later: it's on the task's page, shown only on request (#307). Until then a writer can type the zone into the time field or the file.

### Daylight saving and zone changes

The rules are java.time's (`ZonedDateTime.of`), so the page and Android's alarm receiver agree without sharing code:
- **A time the clock skips** moves forward by the length of the jump. 02:30, when the clock jumps from 02:00 to 03:00, becomes 03:30. On 30 December 2011, which Samoa skipped entirely, a 09:00 reminder came at 09:00 on the 31st.
- **A time the clock shows twice** fires once, the first time. 01:30, when the clock goes back from 02:00 to 01:00, is an example.
- **A reminder set before the task's time is never later than it.** Take "10 min before" a 03:05 task, on the night the clock jumps from 02:00 to 03:00. The reminder is 02:55, which would move to 03:55, so it's held at 03:05 instead. A reminder the writer set after the time stays where they put it.
- **A device that changes zone, or crosses a jump while asleep,** reschedules from step 1. A zoned task's instants don't change, but how they're shown does. Android has broadcasts for both (`TIMEZONE_CHANGED`, `TIME_SET`). The desktop recomputes on wake, every hour, and when the page sees its zone or offset change.
- **What's due today** keeps using the device's date, as before.

### The next reminder, from the repeat series

`upcoming(task, ticked, now, zone, limit)` works it out:
- It walks the series from a few days before today, as many days back as the longest "before" reaches.
- For each occurrence that isn't ticked, it works out each reminder's instant and keeps those after now.
- It returns the earliest `limit` of them.

Occurrences come in order, and no reminder comes more than its lead before its occurrence. So the walk stops as soon as no later occurrence could come sooner. A task that's done or dropped has no reminders, and neither does a ticked occurrence: ticking today's occurrence early cancels its reminders.

### How notifications fire

**Desktop (Tauri)**
- **What fires them:** `tauri-plugin-notification`, from the shell. The engine works out the upcoming reminders across the shelf and hands the shell their instants. The shell keeps one timer, for the earliest.
- **With the app closed:** nothing fires. Closing the last window quits the app (`CloseRequested` in `lib.rs`). On the next launch, one note in the app lists what passed ("While Writer was closed: 3 reminders"), rather than a late burst.
- **In the tray** (answer 10): a setting, *Keep Writer running in the tray*, off by default and kept per device in the config folder, never in a book. With it on, closing the last window hides Writer to the tray instead of quitting. The server and the shell's timer keep running, so reminders fire with no window open. The tray's menu has **Open** and **Quit**. Quit saves and quits, as closing the last window does today.
  - It needs Tauri's `tray-icon` feature (`tauri = { features = ["tray-icon"] }`), which uses the `tray-icon` crate.
  - On Linux the tray is an AppIndicator (StatusNotifierItem), loaded at run time from `libayatana-appindicator3`, or the older `libappindicator3`. Arch has it as `libayatana-appindicator`; the Arch package's `PKGBUILD` would list it in `optdepends`. Ubuntu has it as `libayatana-appindicator3-1`, and the `-dev` package where Writer is built. Without the library, Writer offers no tray option, rather than failing.
  - KDE shows AppIndicators itself. Ubuntu's GNOME shows them through its AppIndicator extension, which it turns on by default. Plain GNOME, as on Arch, needs the *AppIndicator and KStatusNotifierItem Support* extension; without a host, the icon has nowhere to show. The setting says so, and Writer is then still reachable by opening it again, which the single-instance plugin should hand to the running app (to check in #312).
  - On Linux an AppIndicator takes no click of its own, only its menu, so Open is in the menu and not on a click.
  - Starting at login isn't part of this. The owner asked for the tray only.

- **Permission:** none on Linux (D-Bus). macOS and Windows show notifications only from an installed, identified app, which waits on signed apps (#74).
- **Timing:** a timer in the running shell, so on the minute.

**Android**
- **What fires them:** `AlarmManager`, from `WriterPlugin`.
  - The page hands over the next reminders, up to 60 days or 200 reminders, as **wall-clock times**, written to a file in the app's files folder.
  - A receiver arms one alarm for the earliest, and re-arms the next as each fires.
  - It makes each wall time an instant with `ZonedDateTime.of(…, ZoneId.systemDefault())` when it arms it.
- **With the app closed:** reminders fire. The receiver re-arms them without the page after `BOOT_COMPLETED` (with `RECEIVE_BOOT_COMPLETED`), `MY_PACKAGE_REPLACED`, `TIMEZONE_CHANGED` and `TIME_SET`. The page refreshes the file whenever it opens or a task changes.
- **Permission:** `POST_NOTIFICATIONS` on Android 13 and later. It's already declared for #262's dictation notification, and `WriterPlugin.notifications` already asks for it. Writer asks when the writer first sets a reminder, never at launch. If the writer refuses, reminders show in the app only.
- **Timing:** inexact by default, with `setWindow` or `setAndAllowWhileIdle`. These need no special permission, and fire within about ten minutes in Doze.
  - *On the minute* is opt-in. It asks for `SCHEDULE_EXACT_ALARM` through the system's settings screen (`ACTION_REQUEST_SCHEDULE_EXACT_ALARM`); since Android 14 that permission is denied by default to newly installed apps. While `canScheduleExactAlarms()` is true, reminders use `setExactAndAllowWhileIdle`. If the permission is taken away, they fall back to inexact alarms.
  - `USE_EXACT_ALARM` is meant for alarm-clock and calendar apps, so Writer doesn't use it.
  - WorkManager isn't used for reminders: its periodic work is at least 15 minutes apart, and it's deferred in Doze.

**Web build**
- Nothing fires. Due times still show in the lists, and the reminder field says reminders come in the desktop and phone apps.

What Writer has on Android already (#262, `packages/mobile/android-plugin`):
- `DictationService.kt` shows a notification on its own channel ("Dictation", low importance). Pause and Done are `PendingIntent`s to the service, and a tap opens the app.
- The manifest declares `POST_NOTIFICATIONS`.
- `WriterPlugin` has a `notifications` permission command.

Reminders follow the same pattern, on a channel of their own: "Reminders", at default importance. The writer can then silence one without the other. Whether `tauri-plugin-notification`'s own scheduling survives a reboot, a zone change and Doze on Android needs checking (#313). If it does, it can replace the receiver.

### Acting on a notification

- **Done** ticks that occurrence, or a one-off task.
  - On Android it works with the app killed. The receiver keeps the tick on the device in a pending file, as D25 keeps a dictation in the config folder. The page writes it into the book through the engine when it next wakes.
  - The notification says "Done" at once.
  - The receiver doesn't write straight into the book: that would bypass the engine's check for a file changed underneath.
- **Snooze** waits 10 minutes; in the app it can also be 1 hour or tomorrow. It's kept on this device only, in the config folder. It's about one device's interruption, not the task, so it's never in the book.
- **Open** (the tap) opens the task in its book. On the desktop, the plugin's notifications may have no buttons (to check for each OS, #312). There, the tap opens the task with Done and Snooze as its first buttons.

### Accessibility

- A notification stands on its own: the task, the book and the time, in the kind's words ("To do: Morning pages · Journal · 07:30"). Its buttons are plain words, and nothing depends on sound or color.
- The lock screen shows a private version ("Writer: a reminder") unless the writer chooses otherwise. TalkBack reads the full one once the phone is unlocked.
- In the app, a reminder shows as a banner, announced in a polite live region. It never takes focus, and Esc dismisses it. *Reminders…* in the palette lists what's due, with Done and Snooze by keyboard.
- The `at` field is a time field. The `remind` field is a combobox of the forms above that also takes typed words. Both are labelled and checked with axe in light and dark.
- The system's Do Not Disturb and channel settings are respected. Writer adds no sound of its own.

## Current tasks, and where they show

- **Now:** open one-off tasks due today or before (overdue marked), repeating tasks with an occurrence now (with the missed count), and tasks ticked today, struck through until tomorrow.
- **Next:** tasks and occurrences due in the next seven days.
- **Any time:** open tasks without a due day.

| | Novel | Journal | Campaign | Non-fiction |
|---|---|---|---|---|
| What they're called (the kind's `words.tasks`) | Tasks | To do | To do | Tasks |
| Now / Next | Now / Next | Today / Coming up | Before the next session / Later | Now / Next |
| Kinds of task (today's issue kinds) | plot hole, continuity, research, idea, revision | follow up, fact | loose end, ruling, idea | fact check, citation needed, research, idea |
| In the book | the Tasks page in Revise; a piece's tasks in its details; margin markers for tasks about a passage | a *Today* strip on the journal page (the book's home, `read`), above today's entry, with habits ticked there | the Tasks page in Prep; tasks due by the next session's `when` lead | as the Novel |

- **The shelf:** each book's card shows its count for now ("2 to do today"), in its kind's words. When any book has something due, a *Today* row above the books lists those tasks, with boxes to tick. Ticking writes into that book.
- **The phone:** the same shelf. Tasks can go in a book's bottom bar (`sidebar.bar`). A journal's *Today* strip is on its home page, so it's there on opening.
- **Everywhere:** *Add a task…*, *Go to tasks* and *Tick…* are in the palette. A task ticks with Space, and the change is announced.

## What it would take

| Area | Work |
|---|---|
| core | the task reader, schema and checks (`E_SCHEMA`, `E_DANGLING_REF`, and `W_TASK_TICK` for a tick of an unknown task or a day that isn't an occurrence); `recurrence.ts` as written here; `task` reserved; the format spec; the vendored tools rebuilt (`npm run build:template`). |
| engine | a task store over the files port: list, read, create, change, tick and untick; the `.gitattributes` line added as `bible.ts` adds D19's; routes and client. |
| web | the Tasks page, a task's page, ticking, *Add a task about this…*, margin markers, kind words, axe in light and dark. |
| shelf and phone | counts and the *Today* row; the journal's strip; the bottom bar. |
| GitHub | the three-way mirror, conflicts and labels; comments cached; reusing `github.ts`'s calls and errors. |
| moving over | the import, the `issues` → `tasks` sidebar key, v2 novels left alone. |
| reminders, desktop | the notification plugin, the shell's timer, Done and Snooze, what was missed while closed, and the tray option. |
| reminders, Android | the alarm receiver and its file, re-arming, permissions, and actions with the app killed. |

The requirement's tasks follow this split, one each: #305 (core), #306 (engine), #307 (web), #308 (shelf and phone), #309 (GitHub), #310 (moving over), #312 (reminders on the desktop), #313 (reminders on Android). `at` (with its optional zone), `remind` and `upcoming` are core's, in #305; the zone picker is #307's; the tray is #312's.

## Not checked yet

- gh-writer's own tools on a v2 novel with a `tasks/` folder. This only matters if a v2 novel ever gets one, which the design says it won't.
- How big the log gets. A daily habit for ten years is 3,650 short lines, a few hundred kilobytes, and union merges stay line by line. If that's too much, the log can be split by year (`_done-2026.yaml`) without changing its lines.
- An untick on one device next to a tick on another. Union keeps both sides' lines where the changes touch, so the untick can come back. That's harmless, since it's one tick the writer can untick again, but it's not exact.
- A custom entry type whose prefix is `task`. Reserving the prefix makes such a book `E_ENTITY_TYPE`. No sample book has one. A move step would rename it if any does.
- Reminders on a real device. The rule for making a wall-clock time an instant is proved here against the zone data in Node's ICU. Its Kotlin twin, the alarms, the permissions and the notification actions are for #312 and #313.
- Whether devices' zone data agrees. The webview's ICU and Android's java.time are updated on their own schedules, so two devices can disagree about a jump when a country changes its rules at short notice. Both read the same file, and each reminds by its own clock.
- The GitHub mirror itself. The mapping and merge rules here follow the drafting board's working code, but this spike didn't build them.

## Recommendation

Accept the decision this spike proposes (D26, #304), amending gh-writer's D1 and Writer's D14. The owner decides.

1. Work lives in the book's files as tasks, one Markdown file each in `tasks/`, with ticks of repeating tasks in a union-merged log.
2. Repeats are a rule in words on a fixed calendar series from the due day, worked out on whole days without a clock. Today is the device's date and is never stored.
3. A time of day and reminders are words in the file: wall-clock times, made instants by java.time's rules in the device's zone, or in the zone the writer named for a task fixed to another place. Notifications fire from the desktop shell while it runs, in the tray too if the writer turns that on, and from Android's alarms whether or not the app runs.
4. GitHub Issues are an optional mirror. It's merged three ways per field, a field changed on both sides is held for the writer, and the task ID in the existing footer links the two.
5. Tasks are the base's. Each kind gives them its words and its kinds of task.
6. gh-writer's novels keep Issues as they are until the writer moves them to format 3.

## Answers

The owner answered on 2026-12-03: "Go with proposals, repeats are like 4 not 3. 5 yes to time of day, reminders, and notifications".

1. **Turning sync on:** for a whole book, with `tasks: { github: true }` in `book.yaml`, the same on every device. As proposed.
2. **Missed occurrences:** a count, not a pile. As proposed.
3. **Repeating from when it was done:** no. A repeat stays on its fixed calendar series, as in 4.
4. **Monthly on the 31st:** the last day of shorter months. As proposed.
5. **Times of day, reminders and notifications:** yes, in scope now (*Times, reminders and notifications*; #312, #313).
6. **Issues made by others on github.com:** they come in as tasks by themselves when sync is on. As proposed.
7. **Words:** *To do* for the Journal and the Campaign, and *Before the next session* for a campaign's now. As proposed.
8. **gh-writer's novels:** they get Tasks only after moving to format 3. As proposed.

### Answers to the new questions (2026-12-03)

9. **Another place's time:** "Yes" to the recommendation. A time is the device's own wall clock by default, and a task may name an IANA zone for something fixed to another place (`at: "15:00 America/New_York"`). The format and validator accept it now; the zone picker comes later, shown on request (*Same bytes everywhere*).
10. **The desktop with its windows closed:** "The desktop app can have an option to persist in the tray." It's a setting, off by default and kept per device. Closing the last window then hides Writer to the tray, whose menu has Open and Quit (*How notifications fire*).

No questions are open.
