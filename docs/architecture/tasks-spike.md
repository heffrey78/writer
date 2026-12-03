# Tasks spike: work kept in the book, mirrored to GitHub when the writer wants

Requirement #303, for decision D26 (#304, proposed), with tasks #305–#310. The owner asked for a spike "to make "Issues" into "Tasks" with a local first implementation that optionally syncs to GitHub. It should support current tasks, due dates, and recurring tasks." The questions: where tasks live in a book and in what format; how a repeating task's next occurrence is worked out the same on every device; how the optional GitHub mirror maps, merges and handles conflicts; what happens to today's issues and to gh-writer's novels; and where current tasks show in each kind.

In short: a task is a Markdown file in `tasks/`, like a note. A repeating task's occurrences are a pure function of its rule and its due day, worked out on whole days with no clock or time zone. Ticking an occurrence appends one line to `tasks/_done.yaml`, which git merges with the union driver, as D19's judgement files are. GitHub Issues become a mirror the writer turns on, merged three ways per field as the drafting board merges status. gh-writer's novels keep today's Issues page unchanged. This amends gh-writer's D1: work moves from GitHub Issues into the book's files, and GitHub becomes optional.

## What was built

All of it is under `spike/tasks/`, outside the app. No production code changed.

| File | What it is |
|---|---|
| `recurrence.ts` | Days as whole numbers (days since 1970-01-01, by calendar arithmetic, without `Date`), the rule (`daily`, `every 3 days`, `weekly`, `on mon, thu`, `every 2 weeks on fri`, `monthly`, `every 3 months`), its reader and writer, whether a series falls on a day, the next and last occurrence, and where a repeating task stands today (now, missed, next). |
| `task-file.ts` | A task file read and checked, ticked done and opened again through core's `editFrontMatter`, and the log of ticked occurrences: append, remove, read. |
| `recurrence.test.ts` | Property tests (fast-check): the day arithmetic against `Date.UTC` from 1600 to 2600; the next and last occurrence against the rule's plain definition, walked a day at a time; the rule read back from what it writes; the same answers in seven time zones. Examples for month ends, leap days, weekdays and series that end. |
| `task-file.test.ts` | Property tests: task files written by hand (comments, quotes, tabs, any key order, CRLF) ticked and unticked byte for byte; the log appended and unticked byte for byte; two devices' logs merged with `git merge-file --union`, keeping every tick. |

To run them: `npx vitest run --config spike/tasks/vitest.config.ts`, and `npx tsc -p spike/tasks/tsconfig.json`.

## Result

**24 of 24 tests pass**, about 9,000 generated cases in all. `npm run check` is unchanged: 1,624 tests pass.

- The day arithmetic agrees with `Date.UTC` on every day tried between 1600 and 2600, and round-trips.
- The fast next and last occurrence agree with the rule's definition on every rule, start, end and day tried, from 1900 to 2199 (1900 and 2100 aren't leap years; 2000 is).
- Seven time zones, from UTC−11 to UTC+14 and including the half and quarter hours (St John's, Kathmandu, Lord Howe), give byte-identical answers for 300 rules and days. The writer's own date is the only thing a time zone changes. At 10:30 UTC on 3 December it's 2 December in American Samoa and 4 December on Kiritimati, so the caller passes in today and it's never written down.
- A task file ticked done and then opened again is the same bytes, whatever its quoting, comments, key order or line endings. Only the `status` and `done` lines change.
- Two devices that tick different occurrences, or the same one, merge without a conflict under the union driver. Every tick is kept, and a duplicate counts once.

The tests found two decisions the rule has to make. Both are now in the code and the tests:
- **"on mon" from a Thursday.** A series on given weekdays starts at the first of them on or after the due day, not on the due day itself.
- **"every 2 weeks on mon" from a Thursday.** The first version counted weeks from the due day's own week, so the series started eleven days later. It now counts from the week of the first occurrence, so it starts the next Monday.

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
| `created` | no | As a note's. |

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
| `due`, `repeat`, `until` | a visible line in the body ("Due Friday 5 December", "Repeats on Monday and Thursday") and the same values in the footer. GitHub's REST issues have no due date. |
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

Tasks are files, so the engine reads and writes them through the files port, and sync goes through the git port and the engine's GitHub over the host's HTTP channel (`packages/web/src/engine/in-page.ts`). That path already serves issues on the phone. Nothing new crosses the ports (D16). Today is the phone's own date. Reminders and notifications are out of this spike (*Open questions*).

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

The requirement's tasks follow this split, one each: #305 (core), #306 (engine), #307 (web), #308 (shelf and phone), #309 (GitHub), #310 (moving over).

## Not checked yet

- gh-writer's own tools on a v2 novel with a `tasks/` folder. This only matters if a v2 novel ever gets one, which the design says it won't.
- How big the log gets. A daily habit for ten years is 3,650 short lines, a few hundred kilobytes, and union merges stay line by line. If that's too much, the log can be split by year (`_done-2026.yaml`) without changing its lines.
- An untick on one device next to a tick on another. Union keeps both sides' lines where the changes touch, so the untick can come back. That's harmless, since it's one tick the writer can untick again, but it's not exact.
- A custom entry type whose prefix is `task`. Reserving the prefix makes such a book `E_ENTITY_TYPE`. No sample book has one. A move step would rename it if any does.
- The GitHub mirror itself. The mapping and merge rules here follow the drafting board's working code, but this spike didn't build them.

## Recommendation

Accept the decision this spike proposes (D26, #304), amending gh-writer's D1 and Writer's D14. The owner decides.

1. Work lives in the book's files as tasks, one Markdown file each in `tasks/`, with ticks of repeating tasks in a union-merged log.
2. Repeats are a rule in words on a fixed series from the due day, worked out on whole days without a clock. Today is the device's date and is never stored.
3. GitHub Issues are an optional mirror. It's merged three ways per field, a field changed on both sides is held for the writer, and the task ID in the existing footer links the two.
4. Tasks are the base's. Each kind gives them its words and its kinds of task.
5. gh-writer's novels keep Issues as they are until the writer moves them to format 3.

## Open questions for the owner

1. **Turning sync on:** for a whole book (`tasks: { github: true }` in `book.yaml`, the same on every device, as proposed), or task by task?
2. **Missed occurrences:** a count, as proposed, or each one listed until ticked or skipped? Or should the writer choose for each task (a habit vs a weekly report)?
3. **Repeating from when it was done** ("every 3 days after I last did it"), as well as on a fixed series: is it wanted? It can be added later as a word in the rule (`every 3 days after`) without changing the rest.
4. **Monthly on the 31st:** the last day of shorter months, as proposed, or skip those months?
5. **Times of day and reminders:** due days only, as proposed, or also times, with notifications on the desktop and Android?
6. **Issues made by others on github.com:** should they come in as tasks by themselves when sync is on, as proposed, or only those with one of Writer's labels?
7. **Words:** *To do* for the Journal and the Campaign, and *Before the next session* for a campaign's now?
8. **gh-writer's novels:** Tasks only after moving to format 3, as proposed, or in v2 novels too, beside Issues?
