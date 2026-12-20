# The index as a world model: a review and a proposal

Status: a proposal for the owner, 2026-12-20. Nothing here is decided. In the tracker: requirements [#403](https://github.com/heffrey78/writer/issues/403) (R1, phase 1), [#404](https://github.com/heffrey78/writer/issues/404) (R2), [#405](https://github.com/heffrey78/writer/issues/405) (R3), [#406](https://github.com/heffrey78/writer/issues/406) (R4) and [#407](https://github.com/heffrey78/writer/issues/407) (R5); proposed decisions D-L as [D29](https://github.com/heffrey78/writer/issues/408), D-N as [D30](https://github.com/heffrey78/writer/issues/409), D-H as [D31](https://github.com/heffrey78/writer/issues/410) and D-T as [D32](https://github.com/heffrey78/writer/issues/411).

## In short

The index has grown two complete ways of saying that one entry stands in some relation to another: **an entry's fields** (D18, D22, D28) and **relationships** in `relationships.yaml` (gh-writer's D3, D11). Each has gained features the other lacks, and each shows in places the other doesn't. Every kind's template ships relationship types that repeat its own link fields, so a writer saying "Voss is a member of the Tide Choir" has three buttons to press, and each puts the fact somewhere different and shows it somewhere different.

The proposal is a plain concept model, with one idea for each job:

| The writer's word | What it is for | Today |
|---|---|---|
| **Details** | What an entry is: age, status, voice, a choice, a date | Fields holding text, numbers, choices, yes/no, times |
| **Links** | How two entries stand to each other: member of, sister of, lives in, holds | Split between link fields and relationships |
| **Appearances** | Where an entry is in the writing | A piece's fields and mentions: already one idea ("Appears in") |
| **Happenings** | Things that happen in the world's time, with who and where | Three different things called "event" |
| **Notes** | Words about an entry | Notes that mention it (D20): unchanged |

The main change is to make **links** one idea: read the same way everywhere first (phase 1, no format change), then written one way (phase 2, a one-time move of `relationships.yaml` into entries' fields). Two smaller pieces of world-building follow: places within places (phase 3) and happenings in the world's own time (phase 4).

## 1. The model as it is

### Decisions that shaped it

- **D14** (#10): the base has "the index of entries and relationships"; the relationship graph is listed as a module, though it lives in the base today (`packages/web/src/graph`).
- **D15** (#11): types are declared; "built-in entity and relationship types are the kind's defaults". In practice no kind ships relationship types: each template's `book.yaml` writes its own.
- **D18** (#145): a type declares fields; `entry` and `entries` fields are links by ID; a changing value is a `changes:` list in the entry's file with `since` a piece. Its considered options already note that relationships carry `since`/`until` and two ends, and that "a relationship belongs to two [entries] and lives in relationships.yaml", while a field belongs to one.
- **D20** (#179): an entry is front matter only; words about it are notes.
- **D22** (#198): headings group fields; no field is worked out from another.
- **D23** (#199): a section may carry fields that its pieces read through.
- **D28** (#388): lists of any value; an `entries` field's items carry details; `reverse` names a link from its other end, read and never stored. Its option D rejected link details in `relationships.yaml` because "a faction's members would leave the faction's page, and fields and filters wouldn't see them".

D28 has made link fields almost everything a relationship is: two-ended, with details, changing over the book. What's left between them is mostly where things show, and that is the review's main finding.

### Every way one entry points at another

| Way | Stored | Changes over the book | Carries details | Two-ended |
|---|---|---|---|---|
| **Link field** (`holds: entry` / `entries`) | The holding entry's `fields:` | `changes:` in the entry's file, from a piece on; a list's change replaces the whole list (D28 rule 5); no `until` | Item details on `entries` (D28); none on `entry` | Shown from the other end under `reverse`, or "Factions · Members" without it |
| **Relationship** | `relationships.yaml`, one record each, `rel_` ID | `since` and `until` per record, pieces in reading order | `note` only | Yes; `symmetric`, `inverse_label` |
| **Borrowed values** (`borrows`, #214) | A one-entry field (`stat_block`) | As its field | No | "The stat block of" on the lender |
| **A piece's fields** (`pov`, `characters`, `npcs`, `party` on a session) | The piece's front matter (or its section's, D23) | Per piece by nature | `ItemProp`s (a plotline's weight and beat, a theme's strength) | Entry → "Appears in", presence |
| **Mentions** | Links in prose: `[Ada](#char_…)` in pieces, notes, events | Per passage | No | "Appears in", "In your notes" |
| **Module records** (off-page events) | `bible/events/*.md`, with `characters`, `locations`, `plotlines`, `scene` | Placed in story time | No | Entry's backlinks |
| **Tasks and notes** | `entries:` on a task; a note's leading mention (D20) | No | No | Entry's tasks, "In your notes" |

The last four are about the writing, not the world, and they are in good shape: a piece's fields and mentions are one idea, *appearances*, already read together by presence, "Appears in" and the graph's scene filters. The overlap is in the first two (and borrows, a special case of a link field).

### Where each shows

| Where | Link field | Relationship |
|---|---|---|
| Entry page | Fields, and *Links* from the other end (`NamedBy`), editable from both ends | *Relationships* arcs over the book, editable |
| Card over a name, quick look | Yes (`card: true`), own end only; a reverse link never | No |
| Index table | A column, read at a piece, bulk-set; from the other end too (#387) | A column per relationship type, **blind to `since`/`until`** (Marta shows the Watch and the Tide Choir together), bulk-add |
| Index filters and search | Yes, with details and from the other end (D28) | **No** |
| Map's Filter (#363) | Yes | **No** |
| Relationship graph | **No** | Yes, with the scene slider, types, styles |
| Scene facts ("Starts here") | **No**: a field change at a piece isn't said | Yes |
| Diagram snapshots, Mermaid | **No** | Yes (`relationships.svg`, the README) |
| Read at a piece | `fieldsAt` | `relationshipsAt` |
| Delete check, merge, validation | Yes | Yes |
| Compile | Neither (compile is the words) | |

### Where each came from, in the kinds

The kinds declare link fields; the templates declare relationship types; many say the same thing.

| Kind | Link field (kind data) | Relationship type (template) | Same fact? |
|---|---|---|---|
| Campaign | NPC `faction` (one, changes, on card) | `member-of` (NPC, PC → faction) | Yes. The sample campaign uses the relationship (Marta leaves the Watch at session 2) and leaves the field empty |
| Campaign | Faction `leader` (one NPC) | `member-of`; `serves` | The same fact from the other end, and a special case of membership |
| Campaign | Item `held_by` (any entry, changes) | `owns` (→ item) | Yes |
| Campaign | NPC `location`, item `location` | `located-in` (→ location) | Yes |
| Campaign | Quest `given_by` | `gives` (NPC → quest) | Yes |
| Journal | Person `home` (place, changes) | `lives-in` (person → place) | Yes |
| Non-fiction | Source `author` (one person) | `coined`, `argues`, `supports` | Close: who argued a claim is a relationship, who wrote a source a field |
| Novel | Location `region` (**text**) | `located_in` / "Contains" | A place within a place is a relationship in one, plain text in the other, and neither nests |

## 2. Overlaps, gaps and inconsistencies

### Links

1. **One fact, three homes.** "Voss is a member of the Tide Choir" can be Voss's `faction`, the faction's `members` with `reverse: Member of` (a book's own declaration), or a `member-of` relationship. Each is valid, each shows in different places, and nothing says which to use. A writer who uses two gets two facts that can disagree.
2. **Neither shows everywhere.** Link fields are missing from the graph, the scene facts and the snapshots; relationships are missing from filters, search, the map and cards. The table shows relationships without time.
3. **Two time models.** Fields change from a piece on (`changes:`, no end, whole value replaced). Relationships hold between two pieces (`since`, `until`). A list link that loses one member must repeat the rest from that piece; a relationship can just end. A field's `null` change is the only way to end one.
4. **Two kinds of detail.** A link field's items carry declared, typed details (a role, a strength); a relationship carries a free `note`. Neither has the other.
5. **Symmetric links exist only as relationships.** "Friend of", "allied with", "sibling of" need `symmetric`; a field always belongs to one end.
6. **Two declaration places with different shapes.** Fields are declared per type, in order, under headings; relationship types are declared book-wide with `from_types` and `to_types`. Styles (colour, line) exist only for relationship types.
7. **Both ends of a fact as two fields.** The campaign's NPC `faction` and faction `leader` are two stored facts that must be kept in step by the writer: Voss's faction can say the Watch while the Tide Choir's leader says Voss. D28's `reverse` was made to avoid exactly this, but the kind's defaults predate it.
8. **A reverse link is never on a card**, so a link written on the faction (`members`) can't show on the NPC's card, and kinds are pushed to write links on the side whose card shows them.

### Places and hierarchy

9. **No place is within another.** The Novel's location `region` is text; the templates' `located_in` is a relationship that nothing reads as containment. A writer can't ask for "everyone in Saltmere" and get the Belfry's NPCs, nor see "Saltmere › The Belfry" on a page. Factions within factions and concepts within concepts are the same need.

### Happenings and time

10. **Three things called "event".** The Novel's off-page events are a module's records (`evt_`, with `when`, participants and prose). The Journal's `event` is an entry type with no `when` at all. The Campaign has neither, though a world's history (the bell drowned, the Choir founded) is a game master's first prep.
11. **Changes follow reading order, not the world's time.** `since`/`until` name pieces. A flashback scene that changes a field changes it from that point in reading order, which is wrong in story time; and anything before the first piece is only "the start" (`fields:`), so a world's history before the book can't be told.
12. **An entry can't name a piece**, except through `changes`. An off-page event's `scene` (the scene that dramatizes it) is a module's special case.

### Types and kinds

13. **Kinds ship no relationship types** though D15 says they should; the templates do, so a book started before a template change keeps the old ones, and kind data and template data disagree (above).
14. **Roles of a type** are only `is: person | place`. Groups (factions, families, guilds) and things (items, artefacts) have no shared role, so a view that wants "groups" can't find them across kinds.
15. **A book's field list replaces its kind's** (D18's negative consequence). If phase 2 changes the kinds' defaults, books that have edited a type's fields keep the old shape; the move must handle them too.

## 3. The proposed model

### In the writer's words

- **An entry** is someone or something in your world: a person, a place, a faction, an idea.
- **Its details** say what it is.
- **Its links** say how it stands to other entries. A link has a kind (member of, sister of, lives in), may carry details (a role), may begin and end during the book, and reads from both ends: the faction lists its members, each member says *Member of*. Every link shows everywhere: on both pages, on cards if you ask, in the table, in filters and search, on the map, and on the graph.
- **Its appearances** are where it is in the writing.
- **Happenings** are things that happen in your world's time, with who was there and where.
- **Notes** are what you've written about it.

A writer adding a link never chooses a mechanism, only a kind of link. "Add a link…" on any entry lists the kinds of link that fit, from either end; "New kind of link…" makes one.

### Links: three ways to unify

| | L1: one reading, two stores | **L2: links live in fields** (recommended) | L3: links live in `relationships.yaml` |
|---|---|---|---|
| What | Keep both stores; one read model (`links(book, at)`) that every view uses | A relationship type becomes a link field on its holding type; `relationships.yaml` is moved into entries' files once | A link field becomes a view over relationships of a declared type; values move out of `fields:` |
| Stored | As today | The holding entry's file: `factions: [{ id: fac_t1de00, role: leader }]` | One book-wide file |
| One home per fact | Each fact has one home, but the writer still picks between two | Yes | Yes |
| Readable by hand | As today | An entry's file says its links; the other end's are found by search (as D28's reverse already is) | A list of pairs, readable; an entry's file no longer says its faction |
| Builds on | Both | D28: details, reverse, filters, table, bulk edit, the reverse editor | Graph, arcs, edge dialog, history |
| Merges across devices | As today | Spread over files: fewer conflicts | One file every link edit touches |
| Symmetric links | Relationships | A `symmetric` link field: written in one end's file, shown the same from both | Native |
| Migration | None | `relationships.yaml` → fields (sample books have 1–8 records each) | Every entry and entries field in every book, and every kind's defaults |
| Writer's choice left | Yes: the confusion stays | None | None |

**L2 is recommended**, with L1 as its first phase: the read model is needed whichever store wins, it fixes the "shows in different places" half of the problem without a format change, and the owner can stop after it if the move isn't wanted. L3 would undo D28 a week after it shipped and take the faction off Voss's file.

### What a link field gains in L2

Building on D28's `{ key, label?, holds, type?, card?, changes?, heading?, list?, item?, reverse? }` for `entry` and `entries`:

- **`symmetric: true`** (same `type` as the holding type, no `reverse`): sister of, allied with. The link is written in one end's file, the one it was added from, and shows under the same label on both. The same pair at both ends is `W_FIELD_DUPLICATE`.
- **`graph`** and **`style`**: whether the graph draws it (default: yes between the kind's `graphTypes`), with the colour and line relationship types have today.
- **Spans on items**: an item of a list link may carry `since` and `until` (piece IDs, as a relationship's): `- { id: fac_watch0, until: scn_tw0002 }`. One entry twice in a list is then allowed when the spans don't overlap. This replaces D28's rule 5 (a list's change carries the whole list) for links; `changes:` keeps its meaning for details and one-entry links. A `note` is an item detail like any other.
- **`card` on a reverse** (`reverse_card: true`, or a type's `card_links:` list): the NPC's card says *Member of: the Tide Choir* though the link is written on the faction, or the reverse. This removes the pressure to write a link on the side whose card shows it.

Rule of thumb for kinds and the Fields dialog: **write a link in the file of the entry it says most about**, usually the many side: a person's factions, a place's region, an item's holder. The other end reads it through `reverse`.

### Kinds' defaults after L2

| Kind | Link fields (kind data) | Gone |
|---|---|---|
| Campaign | NPC and PC `factions` (entries of faction, item `role`: leader, member, agent; spans; reverse *Members*; on the NPC's card); NPC and item `location` (reverse *Here*); item `held_by` (reverse *Holds*); quest `given_by` (reverse *Gives*); `allied` and `rival` (symmetric, on NPC, PC and faction) | NPC `faction`, faction `leader` (a leader is a member whose role is leader: a filter already finds them, D28), and the template's `member-of`, `owns`, `located-in`, `gives`, `serves` |
| Journal | Person `home` (reverse *Home of*); `family`, `friend`, `works_with` (symmetric) | The template's `lives-in` |
| Novel | Character `family`, `partner`, `friend`, `ally`, `rival` (symmetric), `mentor` (reverse *Mentee of*), `loves`; location `within` (phase 3) | Location `region` text (kept as a detail where written), the template's `located_in` |
| Non-fiction | Source `authors` (entries of person); person `coined`, `argues` (reverse *Coined by*, *Argued by*); claim `supports`, `contradicts`; concept `builds_on` | The template's relationship types |

These lists are a starting point for the owner and, for the Campaign, the game master (#44).

### What existing books need

- **Phase 1** changes no file.
- **Phase 2** is a one-time move, as D20's and D23's were, offered by the app (*Move this book's relationships into its entries…*) and by `writer migrate`, in one commit that Undo takes back:
  - each relationship type becomes a link field on its `from_types` (on every type that has relationships of it in the book, where `from_types` is empty), written into `entity_fields` or `entity_types[].fields`, with `inverse_label` as `reverse`, `symmetric`, and `style`;
  - each relationship becomes an item in its `from` entry's field, with `since`, `until` and `note`;
  - where a kind's default and a relationship type say the same thing (the table above), the move offers to fold them together, showing each entry where they disagree rather than choosing;
  - `relationships.yaml` is removed; `rel_` IDs retire and are never reused. The move first checks that nothing names one (an issue's anchor, a task) and reports any it finds;
  - entry files are otherwise byte-identical; the YAML edits keep comments and layout.
- Until it's moved, a book reads both stores through phase 1's read model, so nothing breaks; adding a link writes it the way the book is.
- After the move, a book read by hand says each link once, in the file of the entry it's written on. The CLI's `validate --links <id>` prints where an entry is linked from, as D28 promised for reverses.
- Older vendored tools refuse the new keys (`E_SCHEMA`) rather than misreading them; the app upgrades a book's tools first, as for D18, D22 and D28.

## 4. Phases

Sizes: S (a day or two), M (about a week), L (two to three weeks), XL (more).

### Phase 1: every link shows everywhere (L, no format change)

One read model of links, from fields, reverses and relationships, at a piece; every view reads it.

- Core: `links(book, at?)` giving `{ from, to, kind (field or relationship type), label, reverse label, details, since, until, where it's written }`.
- The graph draws link fields between its types, labelled and styled; the slider reads field changes and spans.
- The entry page has one *Links* section: today's *Links* (`NamedBy`) and *Relationships* arcs together, by kind of link, each editable where it's written.
- Filters, search, the map's Filter and cards read relationships; the table's relationship columns read at a piece.
- Scene facts say field changes ("Marta: Faction, the Tide Choir, from here"); snapshots draw link fields.
- Validation: `W_LINK_TWICE` when a fact is said both as a link field and a relationship of the same pair (a hint, not an error).

Needs: a small decision on a link field's `graph` and `style` (or that the graph draws every link between its types, with no new keys). Requirement R1 below.

### Phase 2: one way to write a link (L, a one-time move)

- Link fields gain `symmetric`, `graph`, `style`, item spans, and a reverse on the card (the decision D-L below).
- *Add a link…* is one dialog on every entry: the kinds of link that fit, from either end; *New kind of link…* makes a link field on the right type.
- The Fields dialog and the relationship types page become one place to manage kinds of link.
- The move (above) in core, the app and the CLI; the sample books and the templates moved; the kinds' defaults as in the table, after the owner's and the game master's review.
- The relationship store is read only for unmoved books.

Needs: D-L, and the kinds' default lists approved. Requirements R2 and R3.

### Phase 3: places within places (M)

- A link field may say it **nests** (`nests: true`: one entry of the same type, at most): a location `within`, a faction `part_of`, a concept `narrower_than`. Each kind names its own; the base knows only "nests".
- The page shows the path (*Saltmere › The Belfry*) and what's within it; the index can show a type as a tree.
- "In Saltmere" counts what's within: a filter on a nesting field holds for entries within any place under it; the map can roll lanes up to a region.
- A cycle is `E_NESTING_CYCLE`.

Needs: D-N. Requirement R4.

### Phase 4: happenings in the world's own time (L to XL, to explore first)

- **One happening type for every kind that wants one**: an entry type, `is: happening`, with a `when` and `duration` (story time), links to who and where, and an optional `scene` (an entry field holding a piece, `holds: piece`). The timeline (story-time module) shows any type marked `is: happening`. The Journal's `event` type gains a `when`; the Novel's off-page events move into it, their prose to notes about them (D20); the Campaign gains *History*.
- **Spans in the world's time**: a link's or a change's `since`/`until` may name a happening, not only a piece, so a fact can hold from before the book ("Voss has led the Choir since the drowning") or follow story time through a flashback.

This phase changes what "when" means for a fact, so it starts with a spike: model the sample campaign's history and one flashback in the sample novel both ways, and measure the timeline and `fieldsAt` against the benchmarks. Needs: D-H and D-T. Requirement R5.

### Smaller fixes that stand alone

- The campaign's NPC `faction` and faction `leader` can't disagree once `leader` is dropped for a `role`; if phase 2 waits, the owner may want this one now (S, kind data and a small move).
- Kinds should ship their relationship types as data (D15) rather than in templates, or say in the format spec that they don't (S). Phase 2 makes this moot.
- `is:` roles for groups and things (`is: group`, `is: thing`), so views can find them across kinds (S, a decision).

## 5. Candidate decisions

Drafts in the tracker's shape. Each would amend the decisions named.

### D-L: A link is a field of the entry it says most about; relationships become link fields, moved once (amends D18, D28; supersedes gh-writer's relationships.yaml)

- **Context:** sections 1 and 2 of this proposal. One fact can be said three ways, and each shows in different places.
- **Decision:** (1) A link is an `entry` or `entries` field, written in the holding entry's file. (2) A link field may be `symmetric`, may say whether and how the graph draws it (`graph`, `style`), and its items may carry `since`/`until` (piece IDs) and a `note`; one entry may appear twice in a list when its spans don't overlap. (3) A reverse may be shown on the named entry's card. (4) `relationship_types` and `relationships.yaml` are moved once into link fields, in one commit, by the app and `writer migrate`; until moved, a book reads both. (5) `rel_` IDs retire.
- **Drivers:** one home per fact and one way to write it; files readable by hand; builds on D28; fewer merge conflicts than one shared file.
- **Options:** L1 (read only), L2 (chosen), L3 (relationships as the store), and "keep both with a rule of use" (the writer's confusion stays).
- **Negative:** a symmetric link lives in one end's file; an entry's file doesn't show links written elsewhere; a move every book with relationships must make; older tools refuse moved books.
- **Risks:** a move that loses a relationship (checked by comparing `links(book)` before and after, for every piece, in a property test); kinds' defaults that don't fit real books (owner and game master review).
- **Validation:** the sample books, moved, give the same links at every piece; the graph, table and filters show the same before and after.

### D-N: A link field may nest its type (amends D18)

- **Decision:** `nests: true` on a one-entry link field whose `type` is its own type: the entry is within the one it names. Filters, the map and the page read nesting through; a cycle is an error.
- **Options:** nesting as a relationship type flag; a folder hierarchy in `bible/locations/` (rejected: file names are slugs that may change, and order isn't meaning); text regions (today).

### D-H: A happening is an entry with a time; off-page events and the Journal's events become one (amends D14's off-page-events module, D20)

- **Decision:** `is: happening` on an entry type marks it as placed in story time through its `when`; the story-time module shows such entries on the timeline; an entry field may hold a piece (`holds: piece`). The Novel's off-page events move to entries once, their prose to notes about them.
- **Options:** keep events as a module's records with prose (today), give them to every kind as is; make them pieces outside the order.
- **Open:** whether a happening keeps prose of its own, which D20 took from entries.

### D-T: Spans may name a happening (amends D18, D-L)

- **Decision:** a change's or a link's `since`/`until` may name a happening as well as a piece; read at a piece, the happening is placed by story time.
- **Open:** how reading order and story time combine when a piece has no `when`. A spike decides.

## 6. Candidate requirements

### R1: Every link shows everywhere (phase 1)

- **As** a writer building a world, **I want** a link I've made to show on both entries' pages, on the graph, in the table, filters, search and the map, whichever way I made it, **so that** I can trust what the index tells me.
- Acceptance criteria:
  - A link field between two of the graph's types is drawn on the graph, labelled, and changes as the slider moves.
  - A relationship can be filtered and searched by, in the index and on the map, from either end.
  - The table's relationship columns read at the piece chosen; Marta shows only the Watch before session 2.
  - The entry page has one *Links* section listing every link from both stores, each editable where it's written.
  - Scene facts say a field change at that scene; snapshots draw link fields.
  - Works by keyboard and screen reader and at phone width; axe passes in light and dark; benchmarks don't regress.

### R2: One way to make a link (phase 2)

- **As** a writer, **I want** to add a link by choosing what kind it is, never where it's kept, **so that** each fact is said once.
- Acceptance criteria:
  - *Add a link…* on any entry lists the kinds of link that fit, from either end; adding one writes only the holding entry's file.
  - A symmetric link reads the same from both ends; adding it again from the other end says it's already there.
  - A link can begin and end at scenes, and carry a role and a note.
  - *New kind of link…* makes one, with its reverse, in the right type's fields.

### R3: Books move their relationships into their entries (phase 2)

- **As** a writer with books made before, **I want** my relationships moved into my entries once, **so that** nothing is lost and my files read plainly.
- Acceptance criteria:
  - The app and `writer migrate` move a book in one commit that Undo takes back; every link holds at the same pieces before and after.
  - Where a kind's field and a relationship say the same thing, the move shows each disagreement and lets me choose.
  - Entry files are byte-identical apart from the added links; comments and layout are kept.
  - The moved sample books validate the same in the app, the CLI and the book's Action.

### R4: Places within places (phase 3)

- **As** a world builder, **I want** to say the Belfry is in Saltmere, **so that** "in Saltmere" includes it everywhere.
- Acceptance criteria: the page shows the path and what's within; a filter on Saltmere finds entries linked to the Belfry; a cycle is refused with what to do; the index can show places as a tree.

### R5: The world's history (phase 4)

- **As** a game master or novelist, **I want** to set down what happened before and between the scenes, with who and where, **so that** my world has a history the timeline shows and facts can hold from it.
- Acceptance criteria: to be written after the spike.

## 7. What the owner decides

1. **Unify links, and how far.** Stop at phase 1 (every link shows everywhere, two ways to write), or go on to phase 2 (one way, a move)? The proposal recommends both, and L2 (links in fields) over L3.
2. **Which side holds a link** in each kind's defaults: the rule of thumb (the entry it says most about), and the kinds' lists in section 3, with the game master for the Campaign.
3. **Symmetric links in one end's file.** Acceptable, or should a symmetric link be written at both ends (two homes, kept in step by the app)?
4. **Spans on items** (`since`/`until` per link) in place of whole-list changes for links: a small amendment to D28 rule 5, made a week after it shipped.
5. **Whether phase 3 (nesting) and phase 4 (happenings and the world's time) are wanted**, and in which order. Phase 3 is small and stands alone; phase 4 needs a spike first.
6. **The campaign's `faction`/`leader` overlap now**, or with phase 2.
