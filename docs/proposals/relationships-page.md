# The Relationships page: a review and a redesign

Status: a proposal for the owner, 2026-12-31, built as proposed: the page opens on One at a time, and Play is gone. The mock-ups are from before it was built. In the tracker: requirement [#536](https://github.com/heffrey78/writer/issues/536). No accepted decision changes, so there is no ADR: links stay written as D29 ([#408](https://github.com/heffrey78/writer/issues/408)) says, and a book's files stay as they are.

## In short

The page draws every entry and every link at once, so it stops working at about 30 entries. The proposal shows **one entry at a time** with its links around it, and keeps the whole picture as a second view, **All**, drawn so that names stay legible.

## What a writer comes for

1. How one character stands to the others. This is the common question.
2. What changes between them, and where in the book.
3. To add a link, or put one right.
4. To look over everyone: who is central, who is linked to nobody.
5. A picture to export.

Today's page is built around the fourth.

## What fails today

Measured on novels generated for this, in a 1440 × 900 window and at 390 × 844.

| | 4 characters | 30 | 64 | 100 |
|---|---|---|---|---|
| Links | 4 | 35 | 98 | 168 |
| Height of a name on the desktop | 13 px | 4 px | 2.8 px | 2.8 px |
| Tab stops in the picture | 8 | 65 | 162 | 268 |

![Today, with 64 characters](relationships-page/today-64.png)

- **Size.** Entries never placed by hand go on a ring in alphabetical order, so every line crosses the middle. Each line repeats its label. At 64 the graph doesn't fit even at its smallest zoom.
- **Keyboard and screen reader.** Every name and every line is a tab stop, all before the list. The list is one flat run of sentences, each followed by "Change" or "Edit".
- **Changing a link.** For a link in an entry's field, which is every link in a book at the current format, "Change" leaves the page.
- **Phone.** The picture starts halfway down the screen, under seven controls. With 64 characters the page is about 4,400 px long.
- **Time.** The slider and Play step through every scene, though links change at only a few, and nothing says what changed.
- **Words.** In a recipe book, "Show everyone" is said of ingredients.
- **Adding.** Add a relationship listed no kinds of link. That was a bug, fixed on its own in [#534](https://github.com/heffrey78/writer/issues/534).

## The proposal

The mock-ups use the same generated novel of 64 characters.

### One at a time

![Ada Varn and the links around](relationships-page/one.png)

The page opens here, on the entry last looked at, or the one with the most links. Links are grouped by kind, so each kind is named once and has one line, however many names it holds. Choosing a name puts it in the middle, and Back returns. Each link's ⋯ ends, edits or removes it here. These are headings, lists and links, so a screen reader needs no other version.

The entry with the most links, 15, still reads:

![Anselm Holm and fifteen links](relationships-page/one-busy.png)

### All

![All 64 characters](relationships-page/all.png)

Names only, linked ones near each other, at 13 px. The kinds of link are the key to the lines and turn them on and off. Entries with no links are named underneath. Past about 60 names, depending on the window, the picture is larger than the window and pans; it isn't shrunk.

Choosing a name brings out its links, and says them in words underneath, so nothing rests on color:

![All, with Anselm Holm chosen](relationships-page/all-selected.png)

### Where in the book

One line replaces the slider, the picker, Play and Speed. Marks show where links change, **Earlier change** and **Later change** go from one to the next, and what changed is said in words. New entry, Export and the other filters move into the page's ⋯ menu.

### On a phone

| One at a time | All |
|---|---|
| ![One at a time on a phone](relationships-page/phone-one.png) | ![All on a phone](relationships-page/phone-all.png) |

## For the owner to settle

1. **Which view the page opens on.** One at a time is proposed, as it reads at any size. Opening on All keeps today's first impression, and is harder to read in a large book.
2. **Play goes.** Earlier and Later change do its job in fewer steps. It could stay in the ⋯ menu.

## What it costs

- The layout is shared with the diagrams kept in the book. In a book with entries never placed by hand, `diagrams/relationships.svg` is redrawn once, and the vendored tools are rebuilt. Places set by hand are kept.
- The work falls into four tasks: One at a time; the layout and All, with its keyboard use; the line for where in the book; the phone, with every kind's words checked.
