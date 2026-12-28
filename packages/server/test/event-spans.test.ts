import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { dirname, join } from "node:path";
import { fileURLToPath } from "node:url";
import { bookLinks, loadBook, validateBook } from "@writer/core";
import { nodeSource } from "@writer/core/node";
import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import { BibleOperations, hashText, ManuscriptOperations } from "../src/index.ts";
import { bookRepo, gitIn, scratch } from "./fixtures.ts";

/** Links and changes written to start or end at an event (D32, #473), and spans moved in the story's order when a scene goes. */

const NOVEL = fileURLToPath(new URL("../../../examples/sample-novel", import.meta.url));
const ADA = "char_7f3k2q", TOMAS = "char_t0ma5h", QUARREL = "hap_r0wr0w", OATH = "hap_0ath00", FIRE = "hap_f1re00";
const BETRAYAL = "sc_0d9wm4", OFFER = "sc_0ffer5", FLOOD = "sc_f100d0";
const ADA_FILE = "bible/characters/ada.md", KEEPER_FILE = "bible/keepers/keeper.md";
const TYPES = `  - { key: occasion, prefix: hap, folder: occasions, label: Occasion, is: happening }
  - key: keeper
    prefix: kee
    folder: keepers
    label: Keeper
    fields:
      - { key: rank, holds: text, changes: true }
      - { key: knows, holds: entries, type: character }
`;

let fresh: (name: string) => string;
let cleanUp: () => void;
let dir: string;
let bible: BibleOperations;

beforeAll(() => ({ fresh, cleanUp } = scratch("event-spans")));
afterAll(() => cleanUp());

const read = (path: string) => readFileSync(join(dir, path), "utf8");
const write = (path: string, text: string) => {
  mkdirSync(dirname(join(dir, path)), { recursive: true });
  writeFileSync(join(dir, path), text);
};
const book = () => loadBook(nodeSource(dir));
const lastCommit = () => gitIn(dir, "log", "-1", "--format=%s").trim();
const changed = () => gitIn(dir, "show", "--name-only", "--format=", "HEAD").trim().split("\n");
const valid = async () => expect(validateBook(await book()).filter((d) => d.severity === "error" || /^W_(SPAN|LINK|FIELD)/.test(d.code))).toEqual([]);

beforeEach(() => {
  dir = bookRepo(fresh("novel"), NOVEL);
  write("book.yaml", read("book.yaml").replace("entity_types:\n", `entity_types:\n${TYPES}`));
  write("bible/occasions/quarrel.md", `---\nid: ${QUARREL}\nname: The quarrel\nwhen: { day: 2, time: "12:00" }\n---\n`);
  write("bible/occasions/fire.md", `---\nid: ${FIRE}\nname: The fire\nwhen: { at: "1390" }\n---\n`);
  write("bible/occasions/oath.md", `---\nid: ${OATH}\nname: The oath\n---\n`);
  write(KEEPER_FILE, "---\nid: kee_aaaaaa\nname: The keeper\n---\n");
  gitIn(dir, "add", "-A");
  gitIn(dir, "commit", "-qm", "As it was");
  bible = new BibleOperations(dir, (fn) => fn());
});

describe("a link", () => {
  const add = (more: object) => bible.addLink({ kind: "keeper.knows", from: "kee_aaaaaa", to: ADA, ...more });

  it("starts and ends at events, its commit naming them, the book's older tools brought up to date with it", async () => {
    write(".github/writer/validate.mjs", "// an older one\n");
    gitIn(dir, "add", "-A");
    gitIn(dir, "commit", "-qm", "Older tools");
    await add({ since: FIRE, until: QUARREL });
    expect(read(KEEPER_FILE)).toContain(`since: ${FIRE}`);
    expect(changed()).toContain(".github/writer/validate.mjs");
    await valid();
    const [link] = bookLinks(await book()).filter((l) => l.kind === "keeper.knows");
    await bible.changeLink(link!.id, { until: null });
    await bible.endLink(link!.id, QUARREL);
    expect(lastCommit()).toBe("Bible: The keeper Knows Ada Varn ends at “The quarrel”");
    await valid();
  });

  it("is refused at an event with no time, at another entry, and where it would end before it starts", async () => {
    await expect(add({ since: OATH })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "“The oath” has no time yet, so nothing can start or end at it: say when it happened first." });
    await expect(add({ since: TOMAS })).rejects.toMatchObject({ code: "BAD_REQUEST", message: `No scene or event “${TOMAS}”.` });
    await expect(add({ since: QUARREL, until: FIRE })).rejects.toMatchObject({ code: "BAD_REQUEST", message: "A link ends after it begins." });
    await expect(add({ since: BETRAYAL, until: FLOOD })).rejects.toMatchObject({ message: "A link ends after it begins. “The Flood” happens before “The Betrayal”." });
  });

  it("keeps its start when its event loses its time, and its note can still be changed", async () => {
    await add({ since: QUARREL });
    await bible.updateEntity(QUARREL, hashText(read("bible/occasions/quarrel.md")), { when: null });
    const [link] = bookLinks(await book()).filter((l) => l.kind === "keeper.knows");
    await bible.changeLink(link!.id, { note: "Since the shouting." });
    expect(read(KEEPER_FILE)).toMatch(new RegExp(`since: ${QUARREL}[\\s\\S]*Since the shouting`));
    expect(validateBook(await book()).map((d) => d.code)).toContain("W_SPAN_TIME");
  });
});

it("a field's change holds from an event, not from another entry; the event's delete says what starts at it", async () => {
  const save = (since: string) => bible.updateEntity("kee_aaaaaa", hashText(read(KEEPER_FILE)), { changes: [{ field: "rank", value: "Warden", since }] });
  await expect(save(TOMAS)).rejects.toMatchObject({ code: "BAD_REQUEST" });
  await save(QUARREL);
  await valid();
  await expect(bible.deleteEntity(QUARREL, hashText(read("bible/occasions/quarrel.md")))).rejects.toMatchObject({ code: "REFERENCED", details: { references: [{ kind: "entity", id: "kee_aaaaaa", title: "The keeper" }] } });
});

it("a scene deleted hands its spans to the scene after it in the story, not to the flashback after it in the book", async () => {
  expect(read(ADA_FILE)).toContain(`since: ${BETRAYAL}`);
  await new ManuscriptOperations(dir, (fn) => fn()).delete(BETRAYAL, { notes: "keep" });
  expect(read(ADA_FILE)).not.toContain(BETRAYAL);
  expect(read(ADA_FILE)).toContain(`since: ${OFFER}`);
  expect(read(ADA_FILE)).not.toContain(FLOOD);
});
