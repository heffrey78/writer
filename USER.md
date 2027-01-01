# Writer for writers

This guide is for the person writing the book. It assumes Writer is installed and running (see [Getting started](README.md#getting-started)). You don't need to know git or GitHub: Writer uses them for you, and this guide says what happens in plain terms.

Most of it uses a novel's words: scene, chapter, story bible. [Kinds of book](#kinds-of-book) says what they're called in yours, and what each kind has of its own. The app always shows your book's own words.

**Contents:** [Your library](#your-library) · [Kinds of book](#kinds-of-book) · [Finding your way](#finding-your-way) · [Writing](#writing) · [Dictation](#dictation) · [On a phone](#on-a-phone) · [Structure](#structure-parts-chapters-and-scenes) · [The story bible](#the-story-bible) · [Story map and relationships](#story-map-and-relationships) · [Progress](#progress) · [Saving and sync](#saving-and-sync) · [Drafts: versions and checkpoints](#drafts-versions-and-checkpoints) · [GitHub](#github) · [Tasks](#tasks) · [Compiling](#compiling) · [Keyboard](#keyboard) · [Your files](#your-files) · [The command line](#the-command-line)

## Your library

Your library is your shelf: the books on this computer or phone, most recently opened first, and under **Today**, what's due now in each of them, to tick there. The apps open on it, and `npx writer serve` opens it in the browser.

**Add**, at the foot of the window, is where everything new on the shelf starts. It opens to **Dictate** (Ctrl+Shift+D works too), a **to-do** (or a task, in your book's word) with its day and the book it goes in, and the three ways to add a book. On a phone it's the **+**, and opens as a sheet. The palette has each of them too.

- **New book** asks what kind of book it is (a novel, a journal, a campaign, a non-fiction book or a recipe book), then starts one from that kind's template, in `~/writer/<title>` unless you choose another folder. The first time, Writer may ask who's writing: the name and email that sign your saved work.
- **Open a folder** adds a book already on this computer. (A phone doesn't have this: see below.)
- **Clone from GitHub** copies a book from GitHub, after you've connected (see [GitHub](#github)), listing your repositories to choose from.
- **Books from gh-writer.** Writer opens books in its own format, with a `book.yaml`. A novel gh-writer kept (with a `novel.yaml`) is in an older format, which Writer no longer opens: it says so and changes nothing. Open it in gh-writer or an earlier copy of Writer, choose *Move this book to the new format…* there, sync, and open it here again.

Each book stands on the shelf in a cover of its own design, or with your cover: its **⋯** menu has *Set a cover…* (and *Change the cover…*, *Remove the cover…*), as does the Compile dialog. A cover is framed like a [picture](#the-story-bible), at 5:8, and saved as `images/cover.jpg`, 1600 × 2560 px.

`npx writer serve path/to/novel` opens one book directly.

### Taking a book off the shelf, or deleting it

A book's **⋯** menu on the shelf has two ways to see the last of it. Both are in the command palette too.

- **Remove from library…** takes it off the shelf and leaves its files alone. You can add it again at any time. A book in Writer's own folder (`~/writer` on a computer, the app's storage on a phone) is listed under **Not on the shelf**, or **On this phone**, to add back or delete.
- **Delete the book…** deletes its folder too. It asks first, and says what would be lost: the changes not yet on GitHub, or the whole book if it isn't on GitHub. There's no undoing it. The copy on GitHub, if there is one, isn't touched, so you can clone it again.

### The desktop app

In the desktop app, the library has a window of its own, and each novel opens in a window of its own. Opening a novel that's already open brings its window forward. The logo at the top left, or *File › Your Books*, brings back the library.

- **Choose…** beside a folder field opens your system's folder dialog, so you needn't type a path.
- **Drop a novel's folder** on the library window to open it, or open one from a terminal with `writer path/to/novel`. If it isn't a novel, the library says why.
- **File › Open Recent** lists the books you've opened most recently.
- **Right-click** (or **Shift+F10**, or the Menu key) anywhere for the app's own menu: **Back** and **Forward** everywhere, with **Cut**, **Copy**, **Paste** and **Select all** above them in text and in fields (and **Copy** elsewhere when text is selected). On a misspelled word the suggestions come first, and on selected text in a novel on GitHub, **Raise an issue…**; the manuscript tree keeps its own menu.
- **File › Use This Computer's git** switches from the git that comes with Writer to the one installed on your computer, if you'd rather use your own setup. Your open windows come back where they were.
- Quitting, or closing a window, saves what you've typed first.

## Kinds of book

A book's kind gives it its structure, its words and some features of its own. The rest of this guide applies to every kind, in its words:

| | Novel | Journal | Campaign | Non-fiction book | Recipe book |
|---|---|---|---|---|---|
| **Sections** | Part (optional), chapter | Year (optional), month | Arc | Part (optional), chapter | Chapter |
| **What you write in** | Scene | Entry | Session | Section | Recipe |
| **The index** | Story bible | Index | Codex | Index | Index |
| **Its entries** | Characters, locations, plotlines, themes | People, places, events, values | NPCs, player characters, locations, factions, items, quests | Sources, people, concepts, claims | Ingredients, sources |
| **Statuses** | Idea, outlined, drafted, revised, final | Draft, kept | Planned, prepped, played | Outline, draft, revised, checked | To try, adjusting, keeper |
| **Kinds of issue** | Plot hole, continuity, research, idea, revision | Follow up, fact | Loose end, ruling, idea | Fact check, citation needed, research, idea | Try again, find out, idea |
| **Sidebar groups** | Plan, Revise | Look back, People and places | Prep, The world, Look back | Plan, Revise | Kitchen, The book |
| **Its map** | Story map: plotlines, presence, timeline | Journal map: presence, timeline | Campaign map: presence, timeline | Book map: presence | Recipe map: presence |
| **Time, on its timeline** | Story time | Dates | Campaign time | | |
| **Only this kind** | Point of view, off-page events, the drafting board, standard manuscript format | The Journal page, Today's entry, the calendar | A session's prep sheet, *Note from the table* | Citations and a bibliography | Cooking from a recipe, its amounts scaled |

Any kind can add entry types of its own, and every kind has notes, relationships, progress, drafts, compare, tasks and compile. A page a kind's sidebar leaves out, such as a journal's Outline and Compare, is still in the command palette under *Go to*.

### A journal

A journal opens on its **Journal** page: today at the top, then every earlier entry, newest first.

- **Today.** Today's place is ready to type in. Your first words make the entry, in its month, with the date as its title. If you leave without typing, nothing is made. **Today's entry** takes you there from the palette, from the book's tile on the shelf and from the desktop app's menu.
- **Earlier entries** are written in where they are, with everything the writing view has: `@` mentions, find, pictures, footnotes, and the right sidebar following the entry the caret is in. **Alt+PageDown** and **Alt+PageUp** go to the next and previous entry, and more come as you scroll. An entry's title opens it alone.
- **Calendar** shows a month's entries, events and to-dos, each on its day. Tick a to-do there, or press an event to open it. *2 more* lists that day's under the calendar; on a phone, tap any day. A repeating to-do shows on the days you ticked it, the one to do now and those to come.
- **Events on the calendar.** An event that lasts several days is on each of them. One dated only to a month is in a line above the days, and one with only a year isn't on the calendar. Press **+** on a day to add one: its name, its day, and if you like its time and how long it lasts. On a phone, tap the day, then **Add an event**. *Add an event to the calendar…* in the palette does it from anywhere in the book. It's an event in your index like any other.
- **Events with no day.** An event is on the calendar by its **When**. If some have none, a line above the days says how many: press it to see them, each with the day it may have been, from a date field of your own or from the first entry that names it. **Put on this day** sets it, or choose another day first. Nothing else about the event changes.

An entry's date is its *when*, so the Timeline shows your days and who was where. A person or place you mention is added to the entry's details.

**A journal kept as a novel.** If you kept your journal as a novel (a chapter a month, a scene a day), *Make this book a journal…* in the palette makes it a Journal in one commit, or `writer convert` from the [command line](#the-command-line). Every ID, mention, relationship and note is kept, and an entry with no date is dated from its title ("Tuesday, 10/20/2026"). It refuses a book that uses what a journal has no place for (a point of view, plotlines, off-page events, untitled chapters) and says why, rather than drop anything.

### A campaign

A new session starts as a prep sheet, with headings for a strong start, scenes, secrets and clues, NPCs, locations and treasure, then **At the table** for what happened. Its card says who's in the party, which NPCs, locations, factions and items are in play, and which quests it advances. Move it from planned to prepped to played.

- **Note from the table** in the palette makes a note on the session you're in, with the caret in it, so you can write something down without leaving your prep.
- **Relationships** change at a session, and the graph shows NPCs, player characters and factions: step through the campaign and see who stands with whom.
- **Quests** run through the sessions like threads, on the Timeline's lanes and on Presence.

Writer plans and remembers. It has no dice, combat trackers or character sheets. The Campaign is still being refined with the game master who'll use it, so it may change.

### A non-fiction book

A section's title is its heading in the compiled book. Keep your research in notes, and the sources, people, concepts and claims in the index.

**Citing a source.** Add a footnote (Ctrl+Alt+F), and in its text type `@` and the source's name. Give a source its details as fields on its entry: `author`, `year`, `publisher`, `place` and `url`. Compiled, a mention that reads as the source's name or another name reads as its short form ("Darwin, Vegetable Mould"), and the book ends with a bibliography of the sources it draws on, by author. A source's page shows both forms, and which details are missing. There's one plain style, not APA or Chicago.

### A recipe book

A new recipe starts with two headings, **Ingredients** and **Method**. List what goes in under the first, one to a line with its amount first ("400 g chickpeas"), and write the steps under the second, as a numbered list or a paragraph each. A smaller heading under either makes a group, such as *For the dressing*. You can paste a recipe in: with those two headings, it's a recipe like any other.

- **Its card** says what it **makes** ("4 servings") and how long it **takes** ("40 minutes"). Both are columns in the Outline too.
- **Its status** is *to try* until you've cooked it, then *adjusting*, then *keeper*.
- **Ingredients and sources** are the index. Type `@` and a name in a recipe to mention one, or make it there and then: it joins the recipe's details, and its own page lists every recipe that uses it. An ingredient can say what to **swap** it for, and its season.

**Cooking from it.** **Cook this**, on a recipe, on its card and in the command palette, opens it to cook from, in words large enough to read from the counter. Tick off the ingredients as you get them out. The step to do now stands out from the rest: **Done: next step** (Alt+Down) ticks it and moves on. Untick anything you ticked too soon.

- **More or fewer servings** (− and +) scale the amounts, from the first number in what the recipe makes. An amount is the number an ingredient starts with: *2-3 cloves garlic*, *1 1/2 tsp cumin*, *800 g / 28 oz chickpeas*. Of *1 tin (400 g) tomatoes*, only the 1 scales. The recipe itself isn't changed, and the steps keep the amounts you wrote in them.
- **The screen stays on** while the recipe is open to cook from, where the device allows it.
- **Timers.** A step that names a time offers a timer for it (*25 minutes*; for *20-25 minutes*, the shorter). Start as many as you need: they're at the top of every page of the book, each named by its step, and ring until you press **Stop** or **+1 minute**. A timer goes on when you finish the recipe or start it again. It rings only while its book is open in Writer and the device is awake, so Writer keeps the screen on for it. **On Android** it can ring with the phone locked, with Writer behind another app or closed: start one, choose **Let it ring with the phone locked…** (also in the palette) and allow Writer's notifications and its alarms in Android's settings. The notification names the step, opens the recipe where you were, and has **Stop** and **+1 minute**. Your reminders' timing stays as you set it. One that ended while Writer was closed says how long ago when you're back. On Linux the sound needs GStreamer's good plugins (`gst-plugins-good`), which the Arch package brings; without them the recipe says it can't ring.
- **Add a note** as you go: what you changed, or what to do differently. It opens at the foot of the page, under the step you're on (Escape closes it), and what you've written is waiting under *How did it go?* when you finish. **Start again** clears the ticks, not the note.
- **Leave** when you like, or close Writer: the recipe offers **Resume cooking**, with everything ticked as it was, or **Start again**. This is kept on the device you're cooking with, not in the book.
- **Finish** when it's done, or before. *How did it go?* takes a few words, which become a note on the recipe, and you can change the recipe's status there. Leave the words empty and only the day is kept. **Save** puts it all in the book, and **Undo** takes it back. **Don't keep this one** ends the cooking and keeps nothing. Words you've typed are kept on the device until you do one or the other, even if Writer closes.
- **When it was cooked** is under the recipe's title and on its card: how often, the last time and what you wrote then, and the earlier times.

**Planning a meal.** **Boards**, in the sidebar, are pages where recipes, notes, pictures and ingredients are cards you place by hand: one for a dinner or a week. Add a recipe from the board with **Add a recipe**, or from the recipe's details or the command palette with **Put on a board…**. Its card shows what it makes, how long it takes and its status as they are now, and opens the recipe or starts cooking it.

Compiled, each recipe is headed by its title, with what it makes and takes on the line under it.

## Finding your way

**The top bar** names the book and the version open (choose it to open [Drafts](#drafts-versions-and-checkpoints)), says whether your work is saved and synced, and keeps everything else in its **⋯** menu: Checkpoints, Compile, the theme (light, dark, or like your system), your GitHub account, and the keyboard shortcuts.

**The sidebar** groups everything by what you're doing, in groups your book's kind names. A novel's are:

- **Write**: the manuscript, as a tree of parts, chapters and scenes.
- **Plan**: the **Outline**, as a table, as cards or as a drafting board; the **Story map** (plotlines, presence and the timeline); the **Relationships** between entries; your **Notes**; your **Progress**; and the **Story bible**, with its entries and off-page events.
- **Revise**: **Compare** two drafts, and your **Tasks**.

Collapse it to a strip of icons with the button at its top, or Ctrl+\\ (⌘\\ on a Mac); it stays that way until you open it again. **Focus mode** hides it, and the top bar, altogether.

**Arrange the sidebar…**, at its foot and in the palette, moves pages up, down and between groups, or hides them. It's kept in the book's `book.yaml`, so it's the same on every device the book syncs to, and a page you hide stays in the palette. *Back to the journal's* (in your kind's word) undoes it.

## Writing

Choose a chapter or scene in the tree on the left. A chapter opens as one continuous text with each scene's title at its boundary; you can move between scenes freely, though typing can't merge or delete them by accident. **Words**, beside the title, is the length of what's open, the chapter or the scene; in a chapter, each scene's is on its card in the right sidebar. The bar under the text has this session's words and **Today**: the words you've added today, against your daily goal if you've set one (it opens [Progress](#progress)).

- **Formatting:** Ctrl+I italic, Ctrl+B bold, Ctrl+Shift+B block quote, Ctrl+Enter section break, Shift+Enter line break. Typing Markdown works too: `*word*` for italic, `> ` for a quote, `***` for a break. (On a Mac, ⌘ for Ctrl throughout.)
- **Headings, lists and tables:** type `## ` at the start of a line for a heading (`#` to `###`), `- ` for a bulleted list, `1. ` for a numbered one; or Ctrl+Alt+1 to 3 for a heading (Ctrl+Alt+0 back to text), Ctrl+Shift+8 and Ctrl+Shift+7 for lists. In a list, Tab nests an item and Shift+Tab lifts it; Enter on an empty item leaves the list. *Insert table* in the command palette adds a table: Tab and Shift+Tab move between its cells, Tab in the last cell adds a row, and the palette's *Table:* commands add and delete rows and columns. A scene's headings sit beneath its chapter's title, so `#` is the largest a scene has. Anything else Markdown can do (code, HTML) is kept as you wrote it, shown as Markdown.
- **Footnotes:** Ctrl+Alt+F (or *Add a footnote* in the palette) adds one where the caret is, numbered for you, with the caret in its text beneath the prose. The same keys go back to where it's referred to, or a click on its number does. Delete the reference and the note goes with it. They compile as real footnotes or notes in Word, EPUB and PDF.
- **Pictures:** drop or paste an image into the text, or choose *Insert a picture…* in the command palette, for a map, a letter's scan or a sketch between paragraphs. *From the novel's pictures…* there shows one the book has already, with its description, and keeps no second copy. Give it a description (read aloud by screen readers in its place) and, if you like, a caption to show under it. It's resized to at most 1600 px on its longest edge and saved in the novel's `images/` folder, named from its description. To change the description or caption, select the picture (↑ or ↓ onto it, or click it) and press Enter, or double-click it; Drag it to move it: a line shows where it will land. Delete or Backspace takes it out of the text, and Undo puts it back; the picture itself stays on the [Pictures page](#pictures-page).
- **Focus mode** (Ctrl+Shift+F) hides everything but the text. **Typewriter scrolling** (Ctrl+Shift+L) keeps the line you're on steady on the screen, once there's text enough above it.
- **Mentions:** type `@` and a few letters to mention someone or something from the story bible; ↑ ↓ and Enter to choose. A mention keeps its words in the text and stays linked if the entry is renamed. Hover over one, or press Alt+Enter beside it, for its card: who or what it is (with its picture, if it has one), and its relationships at this point in the story.
- **Quick entry:** under **New entry** at the bottom of the `@` list, *New character “Mira”*, *New location “Mira”* and so on create an entry named what you typed and mention it, without leaving the text. Fill in the rest later.
- **Spell check** knows the story bible's names. Ctrl+. (or a right-click) on an underlined word offers suggestions, **Add to dictionary** (the novel's own `dictionary.txt`) and **Ignore**.
- **Find** (Ctrl+F) searches the scene, chapter or whole manuscript; **Find and replace** (Ctrl+Shift+H) replaces across all of it, with one Undo.

### The right sidebar

Beside the text, the right sidebar has three tabs: **Scene**, **Notes** and **Entry**. **Ctrl+Shift+\\** (⌘⇧\\ on a Mac) hides and shows it; hidden, it's a strip of icons at the right edge. Drag its left edge to widen it (or focus that edge and use ← →). **F6** moves between the text and the sidebar, and **Escape** returns to the text with the caret where it was. Its tab, width and whether it's showing are remembered. On a narrow window it opens as a sheet over the text when you ask for it.

- **Scene** is a card for the scene the caret is in: its title and place in the chapter, the synopsis, the status (idea, outlined, drafted, revised, final) as five steps, and a row for each detail it has: point of view, where, characters, when (and for how long) in story time, plotlines with their weight and beat, entries of your own types, themes and tags. Details it hasn't got yet are under **Add…**. Each row's pencil edits it in place, with the people and places pickers (and *New character “…”* to make one as you go); Enter saves a single field and Escape or **Done** returns to the row. ◀ ▶ step through the chapter's scenes without moving the caret. **From the story** (*From the journal*, and so on) lists what the rest of the book says about the scene: the first or last scene, how long after the scene before it comes (or how far back a flashback goes), first appearances, someone back after a long absence, plotlines beginning or ending, relationships starting or ending.
- **Pins:** the pin on a row puts that detail under every scene's title in the text, as a quiet line (*Ada Varn · Day 1, 09:10 · 20 min*), sidebar showing or not. It's only shown, never written into your scene files.
- **Notes** are the notes on the scene the caret is in, as sticky-note cards: the one pinned here on top, then newest first, each a few lines until you open it. Open one (click, or Enter on its title) to write in it, change its title and tags, **Pin to the top** (the scene's other pinned note is unpinned), **Take off this scene**, or **Open the note** over the Notes gallery. **+ Note** (or *New note on this scene* in the palette) asks for a title, then puts the caret in the new note. A note can be on several scenes; it lists them, under a pencil, and **Add a note already written** on the tab puts one you've written on this scene too. Deleting a scene takes it off its notes, and asks whether notes on no other scene are kept or deleted.
- **Entry** shows a story bible entry: choose a name on the Scene card, or *Open entry* on a mention's card. It's the entry's profile at the sidebar's size, with its picture beside the name, read first and edited in place just as on its page, with its strip of scenes and its relationships read at the caret's scene, and *Open the full entry*. **Back** and **Forward** walk the entries you've opened, and whatever you open next shows there. The tab is called *Event* while it shows an off-page event. After a quick entry, the notice's **Add details** opens it with the name ready to edit. In a recipe book the tab is there once you've opened an ingredient or a source, and is called that.

## Dictation

**Dictate** (Ctrl+Shift+D, ⌘⇧D on a Mac; the palette, the right-click menu, the desktop app's Edit menu, or the microphone in the bar above a phone's keyboard) and speak. The words show greyed at the caret as they're heard. When you pause, the phrase settles into the text, with its spacing and capitals, and saves like typing. One Undo takes back one phrase. Say "new paragraph" or "new line" on their own to start one. Names are spelled as your index spells them.

It works the same in a note. On a computer, the microphone is among the icons at the top of the note. In the right sidebar's **Notes** tab, on a computer or a phone, it's under the words of the note you have open.

You can type and move the caret while dictating: the phrase goes where the caret is when it settles. **Escape**, **Stop dictating**, or Dictate again stops it, and so does opening another page, hiding the app, or a stretch of silence. Whatever was heard so far is written first, and if something goes wrong, a message says what to do next.

Words dictated from the shelf wait until you say where they go: in the text, in a note, or as a to-do, new or already on your list.

**It stays on your device.** Dictation hears with a speech model on your computer or phone, and works offline once it's there. The first time, Writer offers to download it (about 208 MB). Audio is never saved or sent anywhere, and what you say isn't logged. **Dictation…** in the ⋯ menu shows the model and lets you remove it, chooses the microphone on a computer (a Bluetooth headset's can stall some computers, and it says so), sets how long a silence stops listening, and says whether a screen reader reads out each phrase.

It hears English for now, in the Linux desktop app and the Android app. It isn't offered in a browser tab on `writer serve`, and it isn't checked yet on the Windows and Mac test builds. The system's own voice typing, like the microphone on Android's keyboard, works in the text anywhere, but that's your system's: it may send audio away, depending on its settings.

## On a phone

The Android app opens, edits and syncs the same books as your computer, through GitHub, and doesn't need anything else installed. Writing offline is fine: it syncs later, and shows conflicts rather than overwriting. Unsaved typing survives the app being closed or killed, apart from the last moment's if it's killed while on screen.

- **The bottom bar** holds four of the book's pages and **More**. A journal has Journal, Calendar, Notes and Index; a novel has its manuscript, Outline, Notes and Bible; a recipe book has Recipes, Index, Notes and Boards, with its outline under More. *Arrange the bar…* in More chooses the other three, and the choice is kept with the book.
- **More** is a sheet with what's beside the text on a wide screen (this piece's details, its notes, and the entry at the caret), every page as a large tile, Drafts and checkpoints, *Arrange the bar…* and *Commands…*, the palette.
- **The page's name** fills the top bar, and opens *Go to an entry* or *Go to a scene*: the book's title, a search, then the book's sections folded, a journal's newest first. Each open section ends with **New scene**, in your kind's word, and the list with **New chapter**. A journal has *Today's entry* instead, since its entries come from their dates. There are no Back and Forward buttons at phone width: Android's back does that.
- **While you're writing**, a bar above the keyboard holds Commands, Dictate, Undo, Redo, `@` and the actions for selected text. Its last button hides the keyboard, and the bottom bar comes back.
- **Selected text** keeps Android's own toolbar and the keyboard, with *Raise an issue…* added.
- **Sheets** close when you drag their handle away or tap it. Swipe the right sidebar back toward the edge to close it, or use its button, a tap beside it, or Android's back. Back closes what's open first, then goes back a page.

**Where the books are.** A phone keeps books in the app's own storage, out of reach of a file manager, so a phone has no *Open a folder*. To bring a book to the phone, put it on GitHub from your computer and clone it. A book you remove from the shelf waits under **On this phone**, to add back or delete. Uninstalling the app or clearing its data removes these books, so sync first.

**What's not on the phone.** Compile isn't offered: use a computer or the book's GitHub workflow. The Android app comes from the [Android (latest)](https://github.com/heffrey78/writer/releases/tag/android-latest) pre-release. There's nothing for iPhones or iPads yet.

## Structure: parts, chapters and scenes

The tree on the left holds the book. **New** adds a scene, a chapter or a part after the selection; F2 renames, Alt+↑ / Alt+↓ move, Delete deletes (deleted things wait in **Recently deleted**). You can drag in the tree, too. In the command palette, *Split the scene at the caret*, *Merge scene with the next* and *Move scene to chapter…* reshape scenes.

**New scene** under each chapter in the table and the cards, and **New chapter** at the end, let you outline by typing: give it a title and press Enter, and the field is ready for the next, without leaving the outline. A title is always needed here (an untitled chapter comes from the tree or the palette). Escape stops. Journals don't have these, since their entries come from their dates.

**Outline** shows every scene in reading order, three ways; switch with **Table**, **Cards** and **Board** at its top, and it remembers which you like:

- **Table**: each scene's synopsis, status, point of view, characters, plotlines and word count; edit the synopsis and status in place, and drag to reorder.
- **Cards**: scenes as index cards by chapter, filtered by point of view, character, plotline or status; drag cards to reorder.
- **Board** (a novel's): your drafting progress, a column for each status (Idea, Outlined, Drafted, Revised, Final) with its scenes and words. Drag a card to another column, or press Alt+← / Alt+→ on its handle, to change a scene's status. Filter by point of view, part or chapter. For a novel on GitHub, the board can be on GitHub too (see [The board on GitHub](#the-board-on-github)).

![The outline as cards](docs/screenshots/outline-cards.png)

## The story bible

**Story bible** in the left panel opens a gallery of every entry, grouped by type: characters, locations, plotlines, themes and any types of your own (an "Artifacts" type in the sample novel, say). Each card shows its picture (a portrait beside the name, or the initials while there's none; a place's picture across the top, or *No picture yet*), the summary, a fact or two, a small strip of the scenes the entry is in and how many; an entry no scene uses yet says *Not in the manuscript yet*. Search by name or other name, and sort by first appearance, name or most scenes.

An entry opens over the gallery, like a card picked up off the table, as a profile to read first. Each part has a pencil (or *+ Add…* while it's empty) and edits in place: the name, other names (recognised when you type `@`), tags, the summary, fields of your choice (*+ Add a field*; rename or remove one from its pencil) and the notes, which you write in straight away. Enter saves, and so does moving on: clicking or tabbing elsewhere, opening another part, or closing the entry. Escape leaves a part as it was. Close the entry with ✕, Escape or a click outside it, back to the gallery as you left it; everything is already saved. Wherever you open an entry from (the palette, a mention's card, a link), it opens over the gallery, and **Back** closes it.

**New entry** (or **New** on a type's group, or *New character* and so on in the palette) opens a new one with just its name, and its type when you haven't chosen one: type the name and press Enter or move on, and the rest of its profile appears in place. Closed without a name, nothing is made.

**Pictures.** Beside the name is a slot for a picture: a portrait for a character or an entry of your own types, a wide picture for a place. Drop an image on it, paste one while it has the focus, or click it to choose one; *From the novel's pictures…* under it takes one the book has already, which stays as it is. Then frame it: drag the frame, or move it with the arrow keys (Shift moves it further, + and − make it smaller and larger, as does *Size*), and put the dot where cards and thumbnails should centre the picture, such as a face. The dialog says what it will save: the file in the novel's `images/` folder (named after the entry, like `images/ada-varn.jpg`), its size in pixels and about how large it is. Pictures are resized as they're added (a portrait to 1200 × 1500 px, a place to 1600 × 900), so every copy of the book stays quick to sync; the original isn't kept. Its pencil *Change…*, *Recrop…* or *Remove…* it; each is one change in the history. A picture you remove or change stays on the Pictures page. Images over 100 MB, GitHub's limit, are refused.

<a id="pictures-page"></a>**The Pictures page** shows every picture in the book, wherever it's used, and those not used yet. *Add pictures* (or drop them on the page, or paste one) keeps pictures there before you have a place for them; on a phone it offers the phone's photos. Give each a description if you can: it's how you find it again, and it goes with the picture when you add it to a note or a board. Wherever you add a picture, *From the novel's pictures…* (in a journal, *From the journal's pictures…*) lets you choose one of these. *Not used anywhere* shows only the pictures nothing uses. Taking a picture out of a text, off a board or an entry, or deleting any of those, never deletes the picture: only *Delete…* on this page does, from a picture's menu, with the Delete key, or in its large view. It says where the picture is still used, and asks first.

Below them:

- **Links**: who and what the entry is linked to, each link once, whichever of the two entries it was added from: *Partner of*, *Parent of*, *Member of*. Only the links it has are listed; *+ Add a link…* adds another, choosing the kind of link and who it's with, and, if you like, when it begins and ends, and a note. Choose several under **With** to add them all at once, each as a link of its own, with the same dates, details and note; any that are there already are skipped. Point at a link (on a phone it's always there) for its **⋯** menu: *End it at…*, *Edit…* and *Remove*. The row's pencil edits its whole list. An entry's one home, faction or owner is among its fields instead.
- **In the story** (*In the journal*, and so on): every scene in reading order, under its part and chapter names, marked where the entry carries the scene (a character's point of view, a plotline's major beat, a theme at its strongest), is in it, or is only mentioned. Each mark opens its scene. Beneath it: first and last appearance, how many scenes, the longest absence, and the off-page events it's part of.
- **By type**: a location's visitors and the story time its scenes span; a plotline's beats in reading order, with *+ Write the beat* where a scene hasn't said what happens (written into that scene), the scenes it skips, who's in it and where; a theme's strength scene by scene.
- **Relationships** as arcs over the same scenes: each from the scene it starts to the scene it ends, in its kind's colour and line, with its name on the bar. The marker under them (arrow keys, or a click) reads what holds at one scene. A bar opens *Change at…*, *End at…* and *Remove…*; *+ Add a relationship* makes a new one. Only a book made before links has these: *Move the relationships into their entries…*, in the palette, makes them links. It lists the kinds of relationship you never used, and leaves out those you don't tick.

The kinds of relationship are listed at the end of the gallery. **Edit** one to rename it or choose its colour, from the eight of the app's chart palette (each readable in light and dark, and for colour-blind readers), and its line: solid, dashed or dotted. A new kind takes a colour no other kind uses, so adding one never repaints the rest; the same colours are used in the graph, the arcs, the cards and the diagrams on github.com. Off-page events, like a flood years before the story starts, live on the story map's **Timeline**.

![A character's profile: the strip of scenes and the relationships as arcs](docs/screenshots/bible.png)

![The story bible as a gallery of cards](docs/screenshots/gallery.png)

## Story map and relationships

The **Story map** sets the story's elements against its scenes, in three tabs (←/→ move between them):

- **Plotlines**: a row per plotline, a column per scene, with major and minor beats; stretches where a plotline goes quiet too long are shaded and listed.
- **Presence**: which characters (or themes) are in which scenes.
- **Timeline**: the book in story time, joined by lines to reading order, so flashbacks stand out; and anyone who is in two places at once is listed. A scene or event happens on a day of the story (Day 1, Day -100) or on a date. **Day 1 is…** at the top says which date Day 1 is, so the two share one timeline: type a date, or choose a dated scene to take its date (copied once; moving the scene later leaves Day 1 where it was). Day 0 is the day before Day 1. Until Day 1 has a date, the days can't be placed among the dates and come after them, and the Timeline says how many there are. Moving a scene or event from a day to a date offers to make that date its day, which dates Day 1 for you.

### Off-page events

Off-page events are what happens in the story's world but isn't shown: backstory, things between scenes. They're cards in the **Story bible**, in their own group after the entries, in story-time order. Add one with **New** there, **New off-page event** on the Timeline, or from the palette (*Off the page:* opens one); a mention's card opens one beside the text on the right sidebar. The outline's table and cards have an **Order** switch: in *Story time*, the scenes come in the order things happen, with the events among them, dashed and marked *Off the page* (nothing is dragged there: reading order is what you rearrange). Each opens over the Story bible, read first like an entry's, made from just its title the same way, and saved as you go: when it happens and for how long, who, where and its plotlines, each with a pencil to edit in place, and its note, written as prose with @ mentions. *In story time* says which scenes it falls between. A new title renames its file; **Delete** asks first if the story mentions it. When an event earns its place on the page, **Write it as a scene** makes a new scene at the end of the chapter you choose, with the event's time, people, places and plotlines, and its note as the synopsis. The event is kept, noting the scene that dramatizes it (the scene's card says so too), or removed, unless the story mentions it.

Events show wherever the story's facts do. Type @ in prose to mention one (they're listed under *Off the page*, after the bible's entries); its card shows when it happens, who and where, and opens it beside the text. A scene's card says when an event comes right before or after it in story time ("6 days after the off-page event “The plans are stolen”"), and an entry's profile links to the events it's part of.

Each event is a file of its own, `bible/events/<title>.md`.

### Notes

Notes are your own thinking, kept with the book: ideas, what-ifs, questions to answer later. **New note** (in the palette or on the Notes page) makes one, and *Note:* in the palette opens one. A note opens over the Notes gallery, and a new one starts as just its title: press Enter or move on and the caret goes into its text, ready to write. Close it with ✕, Escape or a click outside it; everything is already saved, and a new note closed without a title isn't made. A note has a title, tags and prose, each edited in place, and the prose takes @ mentions like a scene's. **Notes**, under Plan, shows every note as a card, with its tags and scenes, filtered by a tag or words and sorted newest or by title. The Story bible shows off-page events the same way, as their own group of cards after the entries. An entry or an event lists the notes that mention it, under *In your notes*. Notes are never part of the manuscript, the compile or the Story map. When one earns its place in the story, **Make it an event or a scene** turns it into an off-page event (the note as its note) or a new scene at the end of a chapter (the note as its synopsis), and keeps the note, saying what it became, or removes it. Each note is a file of its own, `notes/<title>.md`.

**Relationships**, under Plan, draws the story bible's relationships as a graph. Drag the *Position in the manuscript* slider, or press **Play**, to see relationships begin and end as the story goes. Arrange entries by dragging; the layout is saved.

Each has an **Export** button for SVG; the relationships and the timeline also export Mermaid.

![Who is in which scene](docs/screenshots/presence.png)

## Progress

**Progress** (under Plan) shows how the book is coming along, worked out from its history, so it's the same on every computer and nothing has to be logged:

- **The book's length** against your target, and where you're heading: the words to go, the day you'd finish at your pace over the last four weeks, and how that stands against your deadline (with the words a day that would meet it).
- **Written today**, against your daily goal; your **streak** of days meeting it, and your best; your **pace**; the projected **finish**.
- **Words per day**: what you added and what you cut, over the last 30 or 90 days or all of it. Revising shows here as cuts; it doesn't count against your daily goal, which is about words added.
- **Length of the book** over time, toward the target.
- **Chapters and their scenes**: each chapter's length divided into its scenes, with the ones unusually long or short named (over half again the median, or under half of it), to spot an unbalanced stretch.

Set the **target length**, the **date** to reach it by and your **words a day** at the bottom of the page; they're kept with the book in its settings file, `book.yaml`. Each chart has *As a table* for the same numbers, and the arrow keys read it day by day (or scene by scene).

![Progress: the book against its target, today's words and streak, and the words per day](docs/screenshots/progress.png)

## Saving and sync

**Saving is automatic.** The top bar says *Saved*, *Saving…* or *Unsaved*; typed words are kept even if the app or the browser closes unexpectedly. If a file you're editing changes somewhere else (another computer, or a text editor), Writer shows both versions side by side so you choose what to keep.

**Sync**: with a novel on GitHub, Writer brings in changes and sends yours every few minutes, and when you choose *Sync now*. The top bar shows whether you're synced. If the same passage was changed in two places, *Resolve sync conflicts* walks you through each one.


### Your name and email

git signs every change it saves to your book's history with a name and an email, and needs both before it can save anything. If you're signed in to GitHub, Writer offers your account's name and its private noreply address. GitHub knows that address is you, and your own email stays out of the history. You can change them any time under *Your name and email…* in the **⋯** menu. They're set for every novel on this computer, as git's own settings (`git config --global`). If saved work is waiting because git doesn't know you yet, the sync button says so and offers to fix it.

## Drafts: versions and checkpoints

**Drafts** (the version's name in the top bar, or *Checkpoints* in the ⋯ menu) holds the book's history:

- A **version** is a separate take on the book that lives alongside the main one: a darker ending, the book without a subplot. It has its own text and story bible; the main version stays exactly as it was.
- A **checkpoint** is a named moment in a version, like "Before the big cut", to come back to.

Drafts lists the version open now first, with *New checkpoint* and its checkpoints; then the other versions, each with its own checkpoints; then any you've discarded.

![Drafts: the open version with its checkpoint, and the main version with its own](docs/screenshots/drafts.png)

**Checkpoints.** Make one in the version you're in. Later, **Restore manuscript** brings the whole manuscript and story bible back as they were then, or **Restore “scene”** just the scene you're in; **Compare with now** shows what has changed since. A restore first takes a checkpoint of its own, so it can always be undone. Restoring a checkpoint from another version brings that version's text into the one open, and Drafts asks first. Writer also takes checkpoints by itself before anything it changes for you (a restore, adopting a version); tick *Show the checkpoints Writer made* to see them.

**Versions.**

- **Start one** under *Start a new version*: name it and choose *Start version*. It begins as a copy of the version you're in, and opens. Everything you write now goes into it.
- **Open** another version from Drafts, or with *Open version: …* in the command palette. What you've typed is saved first. If the chapter you're in doesn't exist in the other version, the book opens at its start.
- **Compare** shows exactly what's different (see below).
- **Adopt into main** when the version is the one you want: the main version opens and takes the version's changes. Anything you changed in the main version since the version began is kept too; where both changed the same passage, you choose, side by side, as with sync conflicts. The main version is kept in a checkpoint first, so *Undo* puts it back.
- **Bring single scenes across** instead, from the compare view: *Use this scene from “…”* copies that scene's text and details into the version you're in.
- **Discard** a version you don't want. It's kept first, under *Discarded versions* in Drafts; *Bring it back* there (or in the notice) restores it.

With a novel on GitHub, versions sync like everything else, so your other computers have them too. Discarding one removes it there at the next sync.

**Compare** (under Revise, in the command palette, and in Drafts) sets any two of *now*, a version and a checkpoint side by side. It lists every chapter and scene that changed, with word counts before and after; open a scene to read its text with deleted words struck through and new words underlined, so a reworded sentence shows just the words that changed. Changes to a scene's details (status, point of view, characters…), the story bible, relationships and off-page events are listed too. Untick *Only what changed* to see the whole book.

![Comparing a version with the main one](docs/screenshots/compare.png)

## GitHub

**Connect GitHub…** in the ⋯ menu signs you in: Writer shows a code to enter on github.com. If you already use GitHub's `gh` command, you can sign in with that instead. Your sign-in stays in your computer's keychain.

A novel that's only on this computer says **Local only** in the top bar; choose it to **put it on GitHub** as a new private or public repository. From then on it syncs, and the GitHub features below appear; for a local-only novel they stay out of the way.

On github.com, the novel's repository shows the book as files, keeps every version, and runs a few automatic workflows: **Validate** checks the files on every push, **Diagrams** redraws the diagram snapshots into `diagrams/`, and **Compile** makes a Release for each named checkpoint (see [Compiling](#compiling)).

### The board on GitHub

On the **Board**, **Put this board on GitHub** makes a GitHub project for the novel, linked to its repository: every scene a card, with its status, point of view, part, chapter, words and place in the book. GitHub shows it as a board, a table or a roadmap, on github.com and in GitHub's phone app; choose the layout there (for a board, *Board* in the view's menu, grouped by Status).

- **Status goes both ways.** Move a card to another column on GitHub and the scene's status changes here at the next sync, as if you'd changed it yourself. Change it here and the card moves there.
- **Everything else comes from your novel.** Change a card's point of view, chapter or words on GitHub and Writer puts it back, and says so above the board. Cards you add yourself on GitHub are left alone.
- **When both changed.** If a scene's status was changed here and on GitHub, to different things, before they synced, neither is overwritten: the board lists the scene with both statuses, and you choose **Keep** yours or **Use GitHub's**. A computer that has never synced the board before treats every difference this way.
- **When.** The board syncs with each sync with GitHub, and with **Sync board now**. It follows the main version: while another version is open, it waits.
- **Nothing to lose.** Your novel's files are what count. Delete the project on GitHub and nothing in the novel changes; the board says so and offers to make a new one.
- If you signed in before the board existed, GitHub may ask you to **reconnect** once, to let Writer use Projects.

## Tasks

Tasks are the work around the book: plot holes, research questions, fact checks, a journal keeper's habits, a game master's preparation. (Story facts belong in the index.) Each kind says it its own way: a novel and a non-fiction book have **Tasks**, a journal and a campaign **To do**. Each task is a file in the book's `tasks/` folder, so it works offline and without GitHub, and syncs to your other devices with the book.

- **Tasks** in the views lists what's due now, the next seven days and what has no day. Type in the line at the top and press Enter to add one. On its page it can have a due day, a time, a repeat (`daily`, `on mon, thu`, `monthly`…) and reminders; its **Details** are for the rest, with the formatting buttons over them for a checklist or a list. Tick one with Space. **Cancel task** takes one you won't do out of the lists without deleting it, and **Reopen** on its page brings it back. Writer doesn't ask what type a task is. One that already has a type, from an older Writer or a label on GitHub, keeps it: the list shows it, and its page can change or clear it.
- **About a passage**: select some text and right-click, *Add a task about this…*. A marker in the margin shows it.
- **On GitHub, if you want it**: *Mirror tasks to GitHub* (in the palette) makes each open task an issue and keeps the two in step at each sync. A change made both here and on GitHub to the same thing waits for you to choose which to keep.

### Your issues on GitHub

A book that was on GitHub before it had tasks still has its issues there. Nothing happens to them until you choose: the Tasks page lists how many are open, with a link to them on github.com, and offers **Bring your GitHub issues in as tasks** (also in the palette). That makes a task of each open issue, in one step you'll see in the book's history:

- its title and text become the task's, without Writer's hidden note at the end;
- its kind label (`kind/research`) becomes the task's type, and the labels of people, places and other entries become the entries it's about;
- an issue about a passage becomes a task about that passage;
- each issue gets the task's ID in its hidden note, and the mirror to GitHub is turned on, so each task and its issue stay in step from then on.

Closed issues stay on GitHub, and the Tasks page links to them there. Bringing them in again, or on another computer, makes no task twice. On the command line, `npx writer tasks import [dir]` does the same.

## Compiling

**Compile…** in the ⋯ menu (or *Compile the manuscript…* in the command palette) makes the book into files to share:

- **Word (DOCX)** in standard manuscript format, for agents and editors: a title page with your contact details and word count, Times New Roman 12 pt double-spaced, a running header, chapters on new pages, "THE END".
- **E-book (EPUB)** for readers and e-readers.
- **PDF**, laid out like the Word file.

That layout is a novel's. Other kinds compile in a plain one, in their own words, and a section of a non-fiction book, or a recipe, is headed by its title (a recipe with what it makes and takes under it).

A scene's headings, lists, tables, pictures and footnotes come out as themselves in all three, set beneath the chapter's heading. Compile the whole book or a range of chapters. Anything you've just typed is saved first. The **Cover** row shows the book's cover, if it has one, with *Change…* and *Remove* (or *Add a cover…*): it's the e-book's cover and the PDF's first page, and Word manuscripts go out without one, as agents expect. Presets in a `compile.yaml` file in the novel set the title page details, chapter headings ("Chapter Four: The Flood", or just the number or title), the scene break marker, and front and back matter such as a dedication; see the [format spec](docs/format/v3.md#compileyaml).

**On GitHub**, every named checkpoint you make becomes a Release of the novel's repository with the three files attached, and *Actions → Compile → Run workflow* compiles on demand. The files are identical to the app's for the same saved version.

> **A novel started before compiling existed** doesn't have the Compile workflow yet. [Upgrading a novel's tools](docs/format/v3.md#upgrading-a-novels-tools) says which files to copy in from the template.

![The Compile dialog](docs/screenshots/compile.png)

## Keyboard

Everything is reachable from the keyboard. **Ctrl+K** opens the command palette, which can do anything in the app: go to a chapter or scene, open a view, make a checkpoint, sync, change the theme. **Back** and **Forward** in the top bar, or **Alt+←** and **Alt+→** (outside text, where those keys move the caret), go back and forward through the pages you've visited, as do the mouse's back and forward buttons. **Ctrl+Shift+D** dictates, **Ctrl+Alt+F** adds a footnote, **Ctrl+/** lists the keyboard shortcuts, **Ctrl+\\** collapses or expands the sidebar, and **Ctrl+Shift+\\** hides or shows the right sidebar; **F6** moves between it and the text.

![The command palette](docs/screenshots/palette.png)

**On a board**, Tab goes from card to card. The arrow keys move the card you're on, **Shift** with an arrow sizes it, **Enter** opens it, **Space** goes to its actions and **Delete** takes it off. **As a list**, at the top of the board, shows its cards one under another, where **Alt+↑** and **Alt+↓** put them in order; boards stay as lists on that device until you turn it off.

## Your files

A book is a folder of plain files you can read and edit anywhere: on github.com, in a text editor, or by hand. A novel's look like this:

```
book.yaml            kind, title, author, word target, kinds of relationship
compile.yaml         compile presets (optional)
dictionary.txt       words the spell checker accepts
manuscript/          parts, chapters (folders) and scenes (Markdown files)
bible/               one file per character, location, plotline, theme…
bible/relationships.yaml
bible/events/        off-page events, one file each
notes/               your notes, one file each (not part of the story)
diagrams/            generated diagram snapshots
```

Other kinds have the same shape under their own folder names: a journal has `entries/` and `index/`, a campaign `sessions/` and `codex/`, a non-fiction book `text/` and `index/`, a recipe book `recipes/` and `index/`, each with `book.yaml`.

Write each paragraph on one line, and don't change the IDs (`char_7f3k2q`). The book's own README explains more, and the [format spec](docs/format/v3.md) says everything.

The format has a version, `schema_version` in `book.yaml`, which also says what kind of book this is. A book in a newer format than your copy of Writer reads, saved by a newer copy on another computer say, isn't shown wrongly or saved over: Writer says to update it. Syncing still works. gh-writer's formats, with a `novel.yaml`, aren't read at all (see [Your library](#your-library) for how to bring such a novel in).

## The command line

From the Writer folder:

| Command | Does |
|---|---|
| `npx writer serve [dir]` | Start the app; with a folder, open that book. `--port`, `--no-open`, `--sync-every <minutes>` |
| `npx writer validate [dir]` | Check a book's files for broken references and other problems |
| `npx writer snapshots [dir]` | Redraw the diagram snapshots in `diagrams/` |
| `npx writer compile [dir]` | Compile to `compiled/` in the book. `--format docx,epub,pdf`, `--preset`, `--from`/`--to` (chapter IDs), `--out` |
| `npx writer migrate [dir]` | Move a book on as one commit (a kind's newest shape, entries' notes into your notes), and update its tools in `.github/writer/` ([format spec](docs/format/v3.md#versioning)) |
| `npx writer tasks import [dir]` | Bring a book's open GitHub issues in as tasks, as one commit, and turn on the mirror to GitHub (see [Your issues on GitHub](#your-issues-on-github)) |
| `npx writer convert [dir] --to journal` | Make a journal kept as a novel a Journal, as one commit (see [A journal](#a-journal)) |
| `npx writer new-id <prefix>` | A new ID, for editing files by hand |

In a book's own folder, without Writer installed, the same tools run as `node .github/writer/validate.mjs`, `snapshots.mjs` and `compile.mjs`.
