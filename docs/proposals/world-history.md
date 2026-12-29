# The world's history: what the spike found

Status: accepted by the owner, 2026-12-27: both decisions as recommended here, scene-to-scene facts following story order too. What follows is as it was written for that choice. It's the spike that phase 4 of [the world-model proposal](world-model.md) starts with: requirement [#407](https://github.com/heffrey78/writer/issues/407), decisions [#410](https://github.com/heffrey78/writer/issues/410) (D31) and [#411](https://github.com/heffrey78/writer/issues/411) (D32).

## In short

- **D31: accept, with three additions.** An event is an entry with a time. It has no prose of its own (a summary, and notes that mention it). A date may be only a year. Writers see the word *event*, never *happening*.
- **D32: accept, with a rule for scenes without a date.** Facts follow one *story order*: scenes and events by when they happen. A scene without a date happens at the furthest point the story had reached before it.
- **One choice is the owner's:** whether facts that run from scene to scene follow story order too. The recommendation is yes. It changes what a flashback shows in books already written, with no edit to them.
- **Speed isn't an obstacle.** The timeline's width with hundreds of events is: that needs designing.

## How it was tried

Copies of the sample campaign and novel were read by the app's own code, with throwaway scripts around it. Nothing in the app or the format was changed.

- **The campaign** was given an invented history: the drowning of Old Saltmere (1390), Voss taking the Choir (1471), and Voss offering Marta a place between sessions 1 and 2. It was written once as entries of a type the book declares, and once as the Novel's off-page events, with that module turned on for the campaign.
- **The novel** already has a flashback: *The Flood* (2009) is read sixth, after *The Betrayal* (2024). Seven facts were read at each of its eight scenes, in reading order and in story order.

## D31: what an event is

| | As entries | As the module's records |
|---|---|---|
| Links to people, places and factions | 10, each shown from both ends ("Was there", "Happened here") | None: a record's lists aren't links |
| Filters ("events at the Belfry", "who was there") | Work | Don't |
| Named in prose | Yes | Yes |
| The campaign's own lists | Whatever fields the type declares | `npcs` and `factions` are refused: the module knows only `characters`, `locations` and `plotlines` |
| On the timeline | **No**: the timeline reads pieces and records only | Yes |
| Starting or ending a fact | Refused today | Refused today |

Entries get almost everything from the index as it is, and need work in one place, the timeline. Records are the other way round: the timeline works, and links, filters, the graph and fields would all have to be built again for them. The third option, pieces outside the order, wasn't modelled: an event would then need a place among the scenes, which it doesn't have.

**What to add to D31**

1. **Time is `when` and `duration` on the entry**, written as a scene's are, so the same editor and checks serve both. A field holding a time (`holds: time`) won't do: it's plain text and can't be placed.
2. **No prose of its own.** This settles the open question in D20's favour. Of the sample novel's three events, two have a note, each a sentence or two: a summary. When the Novel's events are moved, a one-line note becomes the summary and anything longer becomes a note that mentions the event. *Write as a scene* takes its synopsis from the summary.
3. **A date may be a year, or a year and a month.** The format refuses `1390` today and wants a full date, but history is rarely known to the day. The code that places a date already reads both. A year alone sorts at its start.

The Novel's events can keep their IDs, so every mention of them still works. The Journal's `event` type gains a time, and entries already in it are unchanged. An event that a scene dramatizes needs a field holding a piece (`holds: piece`), as D31 says.

**Not covered:** invented calendars ("the Third Age") and years before 0. Neither can be written as a date today. A numbered day can go below zero (Day -36500 works), which places an event but reads badly.

## D32: when a fact holds

Each row is a fact; each column a scene in reading order. ● means it holds there. *The Flood* is the flashback.

| Fact | Read by | Station | Span | Workshop | Ledger | Betrayal | **Flood** | Offer | Rivet |
|---|---|---|---|---|---|---|---|---|---|
| Ada and Ben are rivals, from *The Betrayal* to *The Last Rivet* | reading order | | | | | ● | **●** | ● | |
| | story order | | | | | ● | | ● | |
| Mirela holds the plans, from *The Betrayal* | reading order | | | | | ● | **●** | ● | ● |
| | story order | | | | | ● | | ● | ● |
| The bridge has flooded once, from *The Flood* | reading order | | | | | | ● | ● | ● |
| | story order | ● | ● | ● | ● | ● | ● | ● | ● |
| Ada is an engineer, from an event in 2012 | today (the event is ignored) | ● | ● | ● | ● | ● | **●** | ● | ● |
| | story order | ● | ● | ● | ● | ● | | ● | ● |

Today, 10 of the 56 readings (seven facts at eight scenes) are wrong by the scenes' own dates. In story order none are, which is what story order means; the real test is a scene without a date.

### A scene without a date

Three rules were tried by hiding dates and counting wrong readings:

- **Pair by pair:** compare dates where both have one, else reading order.
- **The scene before:** an undated scene happens when the scene before it does.
- **The furthest point:** it happens at the latest moment the story had reached before it.

| Dates hidden | Today | Pair by pair | The scene before | **The furthest point** |
|---|---|---|---|---|
| *Mirela's Offer*, the scene after the flashback | 10 | 0 | 5 | **0** |
| *The Betrayal* | 10 | 4 | 0 | **0** |
| *The Flood* itself | 10 | 10 | 10 | **10** |
| 300 made-up books, half their present-day scenes undated | 22.0% | 10.1% | 8.0% | **0.1%** |
| 300 made-up books, only the later scenes of each flashback undated | 22.8% | 12.1% | 0.0% | **12.1%** |

The first three rows count wrong readings of 56. The made-up books' rows are the share of wrong answers to "is this scene at or before that one?". They assume that the story goes back to the present after a flashback.

*Pair by pair* is out: it can put A before B, B before C and C before A, and did in most of the made-up books, so "the latest change wins" has no answer. The other two each fail in one case, and **the furthest point** is the better one to have: writers date a flashback because it's unusual, and leave the present undated. Its failure is a flashback of several scenes with only the first dated, and the fix is one the app can ask for: "This follows a flashback and has no date. Is it part of it?"

Two edges:

- **Undated scenes that open the book** happen at the first date the book gives.
- **A book with no dates**, or with numbered days and no date for Day 1, can't be compared with a dated event. Its events are read as before the book, which is right for most history. The timeline already asks for Day 1's date.

### The owner's choice: facts that run from scene to scene

Story order can apply to every fact (**A**), or only to those that start or end at an event (**B**).

- **A, recommended.** One rule, and flashbacks come right. It changes readings in books that have a flashback, dates and facts that change. In the samples that's four readings, all at *The Flood*: Ada and Ben are allied, not rivals; Ben still owes Mirela; and she doesn't have the plans yet. No file changes.
- **B.** Books already written read as they do now. The first three rows of the table stay wrong, and a fact from a scene to an event is read by two clocks at once.

Neither can say what the *reader* knows by a scene. Reading order comes closer to that, so a writer who uses changes to track what has been revealed would lose something under A in a flashback.

## Speed

240 scenes, 500 entries with ten changes each (half from events, where there are any). Medians, in Node on the owner's desktop.

| | No events | 500 events | Budget |
|---|---|---|---|
| Working out story order, once per change to the book | 0.2 ms | 0.9 ms | |
| Every entry's fields at one scene (`fieldsAt`), reading order | 3.1 ms | 2.4 ms | 100 ms a step |
| The same, story order | 3.2 ms | 7.6 ms | 100 ms a step |
| Who is in two places at once | 0.6 ms | 2.8 ms | |
| Showing the timeline page in the browser (off-page events today, two lanes) | 82 ms | 190 ms | 1 s to open a page |

`fieldsAt` builds the order again for each entry. Keeping it per book would take most of that time away.

The timeline gives each item a 152-pixel column. With 240 scenes and 500 events it's about 112,000 pixels wide: fast, and no use to anyone. It needs a way to show the history apart from the book, or to fold long stretches. That's design work, not measured here.

## What building it takes

- **Story time moves into the base.** `fieldsAt` and `linksAt` are the base's, and the base can't import the story-time module. Either placing a date moves to core, or the module gives core the order through its existing clock extension point. The second keeps D14 as it is.
- **One order, used everywhere.** In the trial the app's own `fieldsAt` and `linksAt` gave the right answers when only the order they were given changed. About ten other files in core, the server and the web app compare or check a `since` or `until`, and each has to use the same order. The validator has to allow an event there.
- **Gaps.** In story order a fact can stop and start again in reading order (rivals at *The Betrayal*, not at *The Flood*, again at *Mirela's Offer*). Views that draw one bar from start to end have to draw the gap.

A suggested order, each a task that stands alone:

1. The format: `when` and `duration` on an entry whose type is an event, years without a day, `holds: piece`, and `is: happening` on a type.
2. The timeline shows events from entries, with history kept from swamping it.
3. The Novel's off-page events move into entries once; the Journal's and the Campaign's types gain a time.
4. Facts follow story order, and may start or end at an event.
5. The views that draw spans, and the prompt for an undated scene after a flashback.

Steps 1 to 3 are D31 and useful without the rest. Steps 4 and 5 are D32.

## Draft acceptance criteria for #407

- An event has a name, a time (a day, a month or a year), who and where, and shows on the timeline among the scenes.
- An entry's page lists the events it was part of; the index can filter events by who and where.
- A Novel's off-page events become entries in one undoable step, with every mention still working and no words lost.
- A link or a changing value can start or end at an event, before the book begins or between scenes.
- At a dated flashback, entries read as they were then.
- An undated scene reads as at the furthest point the story had reached.
- A book with no dates and no events reads exactly as it does today.
- With 500 events, the timeline opens in under a second and the book's own scenes can still be found on it.

## What the owner decides

1. **D31**, with the three additions: accept?
2. **D32**, with *the furthest point* for undated scenes: accept?
3. **Scene-to-scene facts**: story order for all (A, recommended), or only for facts that name an event (B)?
4. **How far to build**: D31 alone first (steps 1 to 3), or both?
