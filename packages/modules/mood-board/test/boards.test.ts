import { fileURLToPath } from "node:url";
import { kindByKey, loadBook, memorySource, modulesOf, parseYaml, picturesShown, validate, type Diagnostic } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import fc from "fast-check";
import { describe, expect, it } from "vitest";
import { addCard, addCards, besideAll, BOARD, clearOf, listed, listMove, moveCard, readingOrder, boardFile, boardsOf, cardLine, lockCard, noteCards, NOTE_SIZE, PIECE_SIZE, pictureSize, placeCard, readBoard, readBoardText, reorderCard, takeOffCard, type BoardCard } from "../src/core/index.ts";

/** Mood boards in the format (#206): boards/<slug>.yaml, read, checked, and counted as showing pictures. */

const NOVEL = "schema_version: 3\nkind: novel\nid: nv_4k8h2c\ntitle: Fixture\n";

/** The board's file as the mock-ups drew it, its cards written by hand over several lines. */
const BELFRY = `# A mood board. Kept by Writer.
id: board_be1fry
title: The Belfry
cards:
  # A picture alone: its description lives here.
  - picture: images/the-belfry-at-dusk.jpg
    description: The Belfry at dusk, a light in its window
    at: [36, 30]
    size: [480, 320]
  # A note, as a card.
  - note: note_4k8h2c
    at: [556, 36]
    size: [252, 300]
  # A picture from that note, tethered to it.
  - note: note_4k8h2c
    picture: images/the-bell.jpg
    at: [872, 232]
    size: [210, 230]
  # An index entry.
  - entry: char_aaaaaa
    at: [48, 392]
    size: [196, 230]
  - note: note_7c3h0r
    at: [556, 404]
    size: [252, 170]
    # Words only: no picture shown.
    picture: none
`;

const note = (id: string, title: string, body = "Words.\n") => `---\nid: ${id}\ntitle: ${title}\n---\n${body}`;

/** A small novel with two notes, an entry, the pictures they show, and a board. Override or delete (undefined) files per test. */
function files(overrides: Record<string, string | undefined> = {}) {
  const all: Record<string, string | undefined> = {
    "book.yaml": NOVEL,
    "manuscript/_order.yaml": "chapters: [ch_aaaaaa]\n",
    "manuscript/01-one/_chapter.yaml": "id: ch_aaaaaa\nscenes: [sc_aaaaaa]\n",
    "manuscript/01-one/01-a.md": "---\nid: sc_aaaaaa\ntitle: A\n---\nProse.\n",
    "bible/characters/ada.md": "---\nid: char_aaaaaa\nname: Ada\n---\n",
    "notes/the-bell.md": note("note_4k8h2c", "The bell", "![The bell](/images/the-bell.jpg)\n"),
    "notes/the-tide.md": note("note_7c3h0r", "The tide"),
    "images/the-belfry-at-dusk.jpg": "jpeg",
    "images/the-bell.jpg": "jpeg",
    "boards/the-belfry.yaml": BELFRY,
    ...overrides,
  };
  return memorySource(Object.fromEntries(Object.entries(all).filter((e): e is [string, string] => e[1] !== undefined)));
}

const codes = (ds: Diagnostic[]) => ds.map((d) => d.code);
const sample = (name: string) => fileURLToPath(new URL(`../../../../examples/${name}/`, import.meta.url));

describe("mood boards", () => {
  it("are the Novel's, the Campaign's, the Journal's and the Recipe book's, and not a non-fiction book's", () => {
    const using = (key: string) => modulesOf(kindByKey(key)).some((m) => m.id === "mood-board");
    expect(["novel", "campaign", "journal", "nonfiction", "recipes"].map(using)).toEqual([true, true, true, false, true]);
  });

  it("read from boards/: each kind of card, in the file's order, comments and all", async () => {
    const { novel, diagnostics } = await validate(files());
    expect(diagnostics).toEqual([]);
    const [board] = boardsOf(novel);
    expect(board).toMatchObject({ id: "board_be1fry", title: "The Belfry", file: "boards/the-belfry.yaml" });
    expect(board!.cards).toEqual<BoardCard[]>([
      { kind: "picture", picture: "images/the-belfry-at-dusk.jpg", description: "The Belfry at dusk, a light in its window", at: [36, 30], size: [480, 320] },
      { kind: "note", note: "note_4k8h2c", wordsOnly: false, at: [556, 36], size: [252, 300] },
      { kind: "note-picture", note: "note_4k8h2c", picture: "images/the-bell.jpg", at: [872, 232], size: [210, 230] },
      { kind: "entry", entry: "char_aaaaaa", at: [48, 392], size: [196, 230] },
      { kind: "note", note: "note_7c3h0r", wordsOnly: true, at: [556, 404], size: [252, 170] },
    ]);
  });

  it("are in file-name order, and a board with no cards is one", async () => {
    const book = await loadBook(files({ "boards/a-harbour.yaml": "id: board_aaaaaa\ntitle: A harbour\n", "boards/notes.txt": "not a board" }));
    expect(boardsOf(book).map((b) => [b.title, b.cards.length])).toEqual([["A harbour", 0], ["The Belfry", 5]]);
  });

  it("aren't read in a kind without the module: a journal's boards/ is just a folder", async () => {
    const journal = await loadBook(nodeSource(sample("sample-journal")));
    expect(journal.kind.key).toBe("journal");
    expect(journal.moduleFiles).toEqual([]);
  });

  it("leave the shipped samples as they were: none has a board", async () => {
    for (const name of ["sample-novel", "sample-campaign"]) {
      const { novel, errors } = await validate(nodeSource(sample(name)));
      expect(errors).toBe(0);
      expect(boardsOf(novel)).toEqual([]);
    }
  });

  it("keep the pictures they show: a picture alone's, and a note's picture even once the note no longer shows it", async () => {
    const book = await loadBook(files({ "notes/the-bell.md": note("note_4k8h2c", "The bell") }));
    expect([...picturesShown(book)].sort()).toEqual(["images/the-belfry-at-dusk.jpg", "images/the-bell.jpg"]);
  });

  it("report a picture whose file isn't there (W_MISSING_IMAGE)", async () => {
    const { diagnostics } = await validate(files({ "images/the-belfry-at-dusk.jpg": undefined }));
    expect(diagnostics).toEqual([
      expect.objectContaining({ code: "W_MISSING_IMAGE", file: "boards/the-belfry.yaml", message: "A picture on “The Belfry”, images/the-belfry-at-dusk.jpg, isn't in the repository" }),
    ]);
  });

  it("report a card naming a note or an entry the book doesn't have (W_BOARD_UNKNOWN)", async () => {
    const { diagnostics, errors } = await validate(files({ "notes/the-bell.md": undefined, "bible/characters/ada.md": undefined, "images/the-bell.jpg": "jpeg" }));
    expect(errors).toBe(0);
    expect(diagnostics.map((d) => [d.code, d.pointer, d.message])).toEqual([
      ["W_BOARD_UNKNOWN", "/cards/1/note", "The board “The Belfry” shows the note note_4k8h2c, which isn't in the book"],
      ["W_BOARD_UNKNOWN", "/cards/2/note", "The board “The Belfry” shows the note note_4k8h2c, which isn't in the book"],
      ["W_BOARD_UNKNOWN", "/cards/3/entry", "The board “The Belfry” shows char_aaaaaa, which isn't in the book"],
    ]);
  });

  it("report a malformed board (E_SCHEMA): no title, a bad position, a card that's two things or nothing", async () => {
    const check = async (yaml: string) => (await validate(files({ "boards/the-belfry.yaml": yaml }))).diagnostics.map((d) => [d.code, d.pointer ?? "", d.message]);
    expect(await check("id: board_be1fry\ncards: []\n")).toEqual([["E_SCHEMA", "", 'Missing required field "title"']]);
    expect(await check("id: board_be1fry\ntitle: B\ncards:\n  - { entry: char_aaaaaa, at: [1], size: [2, 3] }\n")).toEqual([["E_SCHEMA", "/cards/0/at", "Value at /cards/0/at must NOT have fewer than 2 items"]]);
    expect(await check("id: board_be1fry\ntitle: B\ncards:\n  - { entry: char_aaaaaa, at: [1, 2], size: [0, 3] }\n")).toEqual([["E_SCHEMA", "/cards/0/size/0", "Value at /cards/0/size/0 must be > 0"]]);
    expect(await check("id: board_be1fry\ntitle: B\ncards:\n  - { picture: ../outside.jpg, at: [1, 2], size: [2, 3] }\n")).toEqual([["E_SCHEMA", "/cards/0/picture", expect.stringContaining("must match pattern")]]);
    expect(await check("id: board_be1fry\ntitle: B\ncards:\n  - { note: note_4k8h2c, entry: char_aaaaaa, at: [1, 2], size: [2, 3] }\n  - { picture: none, at: [1, 2], size: [2, 3] }\n  - { entry: char_aaaaaa, picture: images/the-bell.jpg, at: [1, 2], size: [2, 3] }\n  - { note: note_4k8h2c, description: Words, at: [1, 2], size: [2, 3] }\n")).toEqual([
      ["E_SCHEMA", "/cards/0", "Card 1 names a note and an entry: a card is one or the other"],
      ["E_SCHEMA", "/cards/1", "Card 2 names nothing to show: a picture (`picture: images/…`), a note, an entry or a piece"],
      ["E_SCHEMA", "/cards/2", "Card 3 is an entry's, which shows the entry's own picture: it has no `picture` or `description`"],
      ["E_SCHEMA", "/cards/3", "Card 4 is a note's, whose pictures are described in the note: it has no `description`"],
    ]);
    expect(await check("id: board_be1fry\ntitle: B\ncards:\n  - { piece: sc_aaaaaa, entry: char_aaaaaa, at: [1, 2], size: [2, 3] }\n  - { piece: sc_aaaaaa, picture: images/the-bell.jpg, at: [1, 2], size: [2, 3] }\n  - { piece: 7, at: [1, 2], size: [2, 3] }\n")).toEqual([
      ["E_SCHEMA", "/cards/0", "Card 1 names an entry and a piece: a card is one or the other"],
      ["E_SCHEMA", "/cards/1", "Card 2 is a piece's, which shows the piece's own picture: it has no `picture` or `description`"],
      ["E_SCHEMA", "/cards/2", "Card 3 names nothing to show: a picture (`picture: images/…`), a note, an entry or a piece"],
      ["E_SCHEMA", "/cards/2/piece", expect.stringContaining("must be string")],
    ]);
    expect(await check("id: board_be1fry\ntitle: B\ncards:\n  - { entry: char_aaaaaa, at: [1, 2], size: [2, 3], colour: red }\n")).toEqual([["W_UNKNOWN_KEY", "/cards/0/colour", 'Unknown field "colour" at /cards/0']]);
  });

  it("have a piece of the book as a card, by its ID (D35): written a line, moved, locked and taken off as the rest are", async () => {
    const card: BoardCard = { kind: "piece", piece: "sc_aaaaaa", at: [900, 30], size: PIECE_SIZE };
    const text = addCard(BELFRY, card);
    expect(text).toBe(`${BELFRY}  - { piece: sc_aaaaaa, at: [ 900, 30 ], size: [ 252, 300 ] }\n`);
    const { novel, diagnostics } = await validate(files({ "boards/the-belfry.yaml": text }));
    expect(diagnostics).toEqual([]);
    expect(boardsOf(novel)[0]!.cards.at(-1)).toEqual(card);
    expect(placeCard(text, 5, { at: [1, 2] })).toBe(text.replace("[ 900, 30 ]", "[ 1, 2 ]"));
    expect(lockCard(lockCard(text, 5, true), 5, false)).toBe(text);
    expect(readBoardText(lockCard(text, 5, true))!.cards[5]).toEqual({ ...card, locked: true });
    expect(takeOffCard(text, 5)).toBe(BELFRY);
    // One the book doesn't have is kept, and said.
    const gone = await validate(files({ "boards/the-belfry.yaml": text.replace("sc_aaaaaa", "sc_zzzzzz") }));
    expect(gone.diagnostics.map((d) => [d.code, d.severity, d.pointer, d.message])).toEqual([["W_BOARD_UNKNOWN", "warning", "/cards/5/piece", "The board “The Belfry” shows sc_zzzzzz, which isn't in the book"]]);
  });

  it("have IDs of their own: board_, and none another record has", async () => {
    expect(codes((await validate(files({ "boards/the-belfry.yaml": BELFRY.replace("board_be1fry", "note_be1fry") }))).diagnostics)).toEqual(["E_ID_PREFIX"]);
    expect(codes((await validate(files({ "boards/the-belfry.yaml": BELFRY.replace("board_be1fry", "note_7c3h0r") }))).diagnostics)).toEqual(["E_DUPLICATE_ID", "E_ID_PREFIX"]);
  });

  it("are written a card a line, and read back as they were written", async () => {
    const cards: BoardCard[] = [
      { kind: "picture", picture: "images/the-belfry-at-dusk.jpg", description: "The Belfry: at dusk, “a light”", at: [36, 30], size: [480, 320] },
      { kind: "note", note: "note_4k8h2c", wordsOnly: false, at: [556, 36], size: [252, 300] },
      { kind: "note-picture", note: "note_4k8h2c", picture: "images/the-bell.jpg", at: [872.5, -40], size: [210, 230] },
      { kind: "entry", entry: "char_aaaaaa", at: [48, 392], size: [196, 230] },
      { kind: "note", note: "note_7c3h0r", wordsOnly: true, at: [556, 404], size: [252, 170] },
    ];
    const text = boardFile({ id: "board_be1fry", title: "The Belfry", cards });
    expect(text).toBe(`# A mood board. Kept by Writer.
id: board_be1fry
title: The Belfry
cards:
  - { picture: images/the-belfry-at-dusk.jpg, description: "The Belfry: at dusk, “a light”", at: [ 36, 30 ], size: [ 480, 320 ] }
  - { note: note_4k8h2c, at: [ 556, 36 ], size: [ 252, 300 ] }
  - { note: note_4k8h2c, picture: images/the-bell.jpg, at: [ 872.5, -40 ], size: [ 210, 230 ] }
  - { entry: char_aaaaaa, at: [ 48, 392 ], size: [ 196, 230 ] }
  - { note: note_7c3h0r, picture: none, at: [ 556, 404 ], size: [ 252, 170 ] }
`);
    const { novel, diagnostics } = await validate(files({ "boards/the-belfry.yaml": text }));
    expect(diagnostics).toEqual([]);
    expect(boardsOf(novel)[0]!.cards).toEqual(cards);
    expect(boardFile({ id: "board_aaaaaa", title: "Empty", cards: [] })).toBe("# A mood board. Kept by Writer.\nid: board_aaaaaa\ntitle: Empty\ncards: []\n");
  });

  it("lock a card where it is and unlock it, changing its line alone; read back locked, and checked", async () => {
    const text = boardFile({ id: "board_m4pm4p", title: "The Map", cards: [
      { kind: "picture", picture: "images/map.jpg", at: [0, 0], size: [1200, 800] },
      { kind: "entry", entry: "char_aaaaaa", at: [48, 392], size: [196, 230] },
    ] });
    const locked = lockCard(text, 0, true);
    const was = text.split("\n"), now = locked.split("\n");
    expect(now.filter((line, i) => line !== was[i])).toEqual(["  - { picture: images/map.jpg, at: [ 0, 0 ], size: [ 1200, 800 ], locked: true }"]);
    expect(readBoardText(locked)!.cards[0]).toEqual({ kind: "picture", picture: "images/map.jpg", at: [0, 0], size: [1200, 800], locked: true });
    expect(cardLine(readBoardText(locked)!.cards[0]!)).toBe("  - { picture: images/map.jpg, at: [ 0, 0 ], size: [ 1200, 800 ], locked: true }\n");
    const { diagnostics } = await validate(files({ "boards/the-map.yaml": locked, "images/map.jpg": "" }));
    expect(diagnostics).toEqual([]);
    expect(lockCard(locked, 0, false)).toBe(text);
    // Anything but true isn't a lock: the check says so.
    const { diagnostics: wrong } = await validate(files({ "boards/the-map.yaml": locked.replace("locked: true", "locked: false"), "images/map.jpg": "" }));
    expect(wrong.map((d) => d.code)).toEqual(["E_SCHEMA"]);
  });

  it("move a card by changing its line alone, and keep the author's comments and layout", () => {
    const moved = placeCard(BELFRY, 3, { at: [60, 400], size: [200, 240] });
    expect(moved).toBe(BELFRY.replace("  - entry: char_aaaaaa\n    at: [48, 392]\n    size: [196, 230]\n", "  - entry: char_aaaaaa\n    at: [60, 400]\n    size: [200, 240]\n"));
    expect(placeCard(BELFRY, 3, { at: [48, 392] })).toBe(BELFRY);
  });

  it("change only the moved cards' lines, however many are moved (property)", () => {
    const point = fc.tuple(fc.integer({ min: -5000, max: 5000 }), fc.integer({ min: -5000, max: 5000 }));
    const size = fc.tuple(fc.integer({ min: 1, max: 2000 }), fc.integer({ min: 1, max: 2000 }));
    const card = fc.oneof(
      fc.record({ kind: fc.constant("entry" as const), entry: fc.constant("char_aaaaaa"), at: point, size }),
      fc.record({ kind: fc.constant("note" as const), note: fc.constant("note_4k8h2c"), wordsOnly: fc.boolean(), at: point, size }),
      fc.record({ kind: fc.constant("piece" as const), piece: fc.constant("sc_aaaaaa"), at: point, size }),
      fc.record({ kind: fc.constant("picture" as const), picture: fc.constant("images/the-bell.jpg"), description: fc.string(), at: point, size }),
    );
    fc.assert(
      fc.property(fc.array(card, { minLength: 1, maxLength: 12 }), fc.array(fc.tuple(fc.nat(), point, size), { maxLength: 6 }), (cards, moves) => {
        const before = boardFile({ id: "board_be1fry", title: "The Belfry", cards });
        let after = before;
        const placed = cards.map((c) => ({ ...c }));
        for (const [n, at, sz] of moves) {
          const i = n % cards.length;
          after = placeCard(after, i, { at, size: sz });
          placed[i] = { ...placed[i]!, at, size: sz };
        }
        const was = before.split("\n"), now = after.split("\n");
        expect(now.length).toBe(was.length);
        const changed = new Set(now.flatMap((line, i) => (line === was[i] ? [] : [i])));
        const movedLines = new Set(moves.map(([n]) => 4 + (n % cards.length)));
        for (const i of changed) expect(movedLines.has(i)).toBe(true);
        expect(readBoard({ type: BOARD.key, id: "board_be1fry", title: "The Belfry", data: parseYaml(after, "b.yaml").data as Record<string, unknown>, pictures: [], file: "b.yaml" }).cards).toEqual(placed);
      }),
    );
  });

  it("write a card's line the way the board's file has it", () => {
    expect(cardLine({ kind: "entry", entry: "char_aaaaaa", at: [1, 2], size: [3, 4] })).toBe("  - { entry: char_aaaaaa, at: [ 1, 2 ], size: [ 3, 4 ] }\n");
  });
  it("take a card off by its lines alone, comments and the rest kept; the last leaves an empty list (#207)", () => {
    expect(takeOffCard(BELFRY, 3)).toBe(BELFRY.replace("  - entry: char_aaaaaa\n    at: [48, 392]\n    size: [196, 230]\n", ""));
    const one = "id: board_be1fry\ntitle: B\ncards:\n  - { entry: char_aaaaaa, at: [ 1, 2 ], size: [ 3, 4 ] }\n";
    expect(takeOffCard(one, 0)).toBe("id: board_be1fry\ntitle: B\ncards: []\n");
    // A list written as flow, as nobody but a hand would: written again, still a list.
    expect(readBoardText(takeOffCard("id: board_be1fry\ntitle: B\ncards: [{ entry: char_aaaaaa, at: [1, 2], size: [3, 4] }, { note: note_4k8h2c, at: [5, 6], size: [7, 8] }]\n", 0))!.cards).toEqual([{ kind: "note", note: "note_4k8h2c", wordsOnly: false, at: [5, 6], size: [7, 8] }]);
  });

  it("bring a card to the front or send it to the back by moving its lines, unchanged (#207)", () => {
    const lines = ["  - { entry: char_aaaaaa, at: [ 1, 2 ], size: [ 3, 4 ] }", "  - { note: note_4k8h2c, at: [ 5, 6 ], size: [ 7, 8 ] }", "  - { picture: images/a.jpg, at: [ 9, 10 ], size: [ 11, 12 ] }"];
    const text = (order: number[]) => `# Mine.\nid: board_be1fry\ntitle: B\ncards:\n${order.map((i) => `${lines[i]}\n`).join("")}# The end.\n`;
    expect(reorderCard(text([0, 1, 2]), 0, "front")).toBe(text([1, 2, 0]));
    expect(reorderCard(text([0, 1, 2]), 2, "back")).toBe(text([2, 0, 1]));
    expect(reorderCard(text([0, 1, 2]), 1, "front")).toBe(text([0, 2, 1]));
    expect(reorderCard(text([0, 1, 2]), 2, "front")).toBe(text([0, 1, 2]));
    // The mock-ups' cards, over several lines, move whole.
    expect(readBoardText(reorderCard(BELFRY, 0, "front"))!.cards.map((c) => c?.kind)).toEqual(["note", "note-picture", "entry", "note", "picture"]);
    expect(reorderCard(BELFRY, 0, "front")).toContain("  # Words only: no picture shown.\n    picture: none\n  - picture: images/the-belfry-at-dusk.jpg\n");
  });

  it("add a card on top, on a line of its own, to a board with cards or none (#207)", () => {
    const card: BoardCard = { kind: "entry", entry: "char_aaaaaa", at: [1, 2], size: [3, 4] };
    expect(addCard("id: board_be1fry\ntitle: B\ncards: []\n", card)).toBe("id: board_be1fry\ntitle: B\ncards:\n  - { entry: char_aaaaaa, at: [ 1, 2 ], size: [ 3, 4 ] }\n");
    expect(addCard("id: board_be1fry\ntitle: B\n", card)).toBe("id: board_be1fry\ntitle: B\ncards:\n  - { entry: char_aaaaaa, at: [ 1, 2 ], size: [ 3, 4 ] }\n");
    expect(addCard(BELFRY, card)).toBe(`${BELFRY}  - { entry: char_aaaaaa, at: [ 1, 2 ], size: [ 3, 4 ] }\n`);
  });

  it("give the picture menu its edits (#372): a picture's card added beside the rest, every card showing it taken off, its address changed", () => {
    const lines = ["  - { picture: images/a.jpg, description: The ford, at: [ 0, 0 ], size: [ 100, 50 ] }", "  - { note: note_4k8h2c, picture: images/a.jpg, at: [ 200, 0 ], size: [ 80, 40 ] }", "  - { picture: images/b.jpg, at: [ 400, 10 ], size: [ 40, 40 ] }"];
    const text = (keep: number[]) => `# Mine.\nid: board_be1fry\ntitle: B\ncards:\n${keep.map((i) => `${lines[i]}\n`).join("")}`;
    expect(BOARD.descriptions!({ cards: [{ picture: "images/a.jpg", description: "The ford", at: [0, 0], size: [1, 1] }] })).toEqual({ "images/a.jpg": "The ford" });
    expect(BOARD.removePicture!(text([0, 1, 2]), "images/a.jpg")).toBe(text([2]));
    expect(BOARD.removePicture!(text([2]), "images/a.jpg")).toBe(text([2]));
    expect(BOARD.replacePicture!(text([0, 1, 2]), "images/a.jpg", "images/c.png")).toBe(text([0, 1, 2]).replaceAll("images/a.jpg", "images/c.png"));
    expect(BOARD.addPicture!(text([0, 1, 2]), { path: "images/d.jpg", alt: "The bell", width: 1600, height: 900 })).toBe(`${text([0, 1, 2])}  - { picture: images/d.jpg, description: The bell, at: [ 480, 0 ], size: [ 280, 158 ] }\n`);
  });

  it("read a board's text with each card in its place, a broken one a gap (#207)", () => {
    expect(readBoardText("id: board_be1fry\ntitle: B\ncards:\n  - { picture: none, at: [1, 2], size: [3, 4] }\n  - { entry: char_aaaaaa, at: [1, 2], size: [3, 4] }\n")).toEqual({ title: "B", cards: [undefined, { kind: "entry", entry: "char_aaaaaa", at: [1, 2], size: [3, 4] }] });
    expect(readBoardText("cards: [\n")).toBeUndefined();
  });

  it("size a new picture's card by its shape, its longest side 280, and one that can't be read as a plain card (#208)", () => {
    expect(pictureSize(1600, 900)).toEqual([280, 158]);
    expect(pictureSize(600, 1200)).toEqual([140, 280]);
    expect(pictureSize(4000, 20)).toEqual([280, 36]);
    expect(pictureSize(0, 0)).toEqual([240, 180]);
  });

  it("put cards from elsewhere to the right of everything on the board, level with its top; an empty board's at the origin (#208)", () => {
    expect(besideAll([])).toEqual([0, 0]);
    expect(besideAll([undefined, { kind: "entry", entry: "char_aaaaaa", at: [10, 50], size: [200, 100] }, { kind: "picture", picture: "images/a.jpg", at: [300, -20], size: [100, 100] }])).toEqual([440, -20]);
  });

  it("are read in the file's order, a note's pictures under it, and moved in that order a line at a time (#209)", () => {
    const at = { at: [0, 0] as [number, number], size: [100, 100] as [number, number] };
    const pic = (note: string, picture: string): BoardCard => ({ kind: "note-picture", note, picture, ...at });
    const entry = (e: string): BoardCard => ({ kind: "entry", entry: e, ...at });
    const cards = [pic("note_a", "images/1.png"), entry("npc_1"), { kind: "note", note: "note_a", wordsOnly: false, ...at } as BoardCard, undefined, pic("note_a", "images/2.png"), pic("note_b", "images/3.png"), entry("npc_2")];
    expect(listed(cards)).toEqual([{ index: 1, under: [] }, { index: 2, under: [0, 4] }, { index: 5, under: [] }, { index: 6, under: [] }]);
    expect(readingOrder(cards)).toEqual([1, 2, 0, 4, 5, 6]);
    // Among the note's pictures, or the cards; not past either end.
    expect([listMove(cards, 0, 1), listMove(cards, 4, 1), listMove(cards, 2, 1), listMove(cards, 1, -1)]).toEqual([4, undefined, 5, undefined]);

    const text = "id: board_1\ntitle: T\ncards:\n  - a # one\n  - b\n  - c\n  - d";
    expect(moveCard(text, 0, 2)).toBe("id: board_1\ntitle: T\ncards:\n  - b\n  - c\n  - a # one\n  - d");
    expect(moveCard(text, 3, 1)).toBe("id: board_1\ntitle: T\ncards:\n  - a # one\n  - d\n  - b\n  - c\n");
    expect([moveCard(text, 1, 1), moveCard(text, 1, 4), moveCard(text, -1, 0)]).toEqual([text, text, text]);
    expect(moveCard("cards: [ a, b, c ]\n", 0, 1)).toMatch(/^cards: \[ ?b, a, c ?\]\n$/);
  });

  it("put a new card beside one it would hide, not on it; over a map, or one locked in place, it stays (#524)", () => {
    const at = (x: number, size: [number, number] = [252, 300]): BoardCard => ({ kind: "piece", piece: "sc_aaaaaa", at: [x, 0], size });
    expect(clearOf([], [5, 0], PIECE_SIZE)).toEqual([5, 0]);
    expect(clearOf([at(0), undefined, at(292)], [0, 0], PIECE_SIZE)).toEqual([584, 0]);
    expect(clearOf([at(200)], [0, 0], PIECE_SIZE)).toEqual([0, 0]);
    expect(clearOf([at(-500, [1200, 900])], [0, 0], PIECE_SIZE)).toEqual([0, 0]);
    expect(clearOf([{ ...at(0), locked: true }], [0, 0], PIECE_SIZE)).toEqual([0, 0]);
  });

  it("lay out a note and two of its pictures: the note, its pictures in a column to its right, added in that order (#208)", () => {
    const cards = noteCards("note_4k8h2c", [100, 40], true, [
      { path: "images/harbour.jpg", size: [280, 158] },
      { path: "images/the-bell.jpg", size: [140, 280] },
    ]);
    expect(cards).toEqual<BoardCard[]>([
      { kind: "note", note: "note_4k8h2c", wordsOnly: false, at: [100, 40], size: NOTE_SIZE },
      { kind: "note-picture", note: "note_4k8h2c", picture: "images/harbour.jpg", at: [412, 40], size: [280, 158] },
      { kind: "note-picture", note: "note_4k8h2c", picture: "images/the-bell.jpg", at: [412, 218], size: [140, 280] },
    ]);
    expect(noteCards("note_4k8h2c", [0, 0], false, [{ path: "images/a.jpg", size: [10, 10] }])).toEqual([{ kind: "note-picture", note: "note_4k8h2c", picture: "images/a.jpg", at: [0, 0], size: [10, 10] }]);
    const text = addCards("id: board_be1fry\ntitle: B\ncards: []\n", cards);
    expect(readBoardText(text)?.cards).toEqual(cards);
    expect(text.split("\n").filter((l) => l.startsWith("  - "))).toHaveLength(3);
  });
});
