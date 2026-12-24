import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, inPiece, openView, palette, test, type App, unmoved } from "./fixtures.ts";

/**
 * The Campaign kind on screen (#41, D23): the sample campaign's arc and sessions with their scenes, its codex of NPCs,
 * player characters, locations, factions, items and quests, its outline, story map and graph, in a
 * game master's words, with nothing of the Novel's story-only modules.
 */

const sample = unmoved("sample-campaign");
/** No novel's words anywhere on the page: a campaign's sessions have scenes of their own (D23). */
const novelWords = /\b(chapters?|manuscript|story bible|novel|off the page|plotlines?|point of view|drafting board)\b/i;

async function open(page: Page, app: App) {
  await app.restart(app.bookRepo(sample, "campaign"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
}

test("opens in its first session, its arc, sessions and scenes in the tree, in a game master's words", async ({ page, app }) => {
  await open(page, app);
  await expect(page.getByRole("heading", { level: 1, name: "Session 1" })).toBeVisible();
  const tree = page.getByRole("tree");
  for (const name of ["The Drowned Bell", "Session 1", "Prep", "Session 2"]) await expect(tree.getByRole("treeitem", { name, exact: false }).first()).toBeVisible();
  await expect(page.locator("body")).not.toContainText(novelWords);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
});

test("its codex, outline and story map say its words too", async ({ page, app }) => {
  await open(page, app);
  await palette(page, "codex");
  await expect(page.getByRole("heading", { level: 1, name: "Codex" })).toBeVisible();
  for (const type of ["NPCs", "Player characters", "Locations", "Factions", "Items", "Quests"]) await expect(page.getByRole("heading", { level: 2, name: new RegExp(`^${type}`) })).toBeVisible();
  await expect(page.locator("main")).not.toContainText(novelWords);

  await page.getByRole("navigation", { name: "Views" }).getByRole("link", { name: "Outline" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Outline" })).toBeVisible();
  // Table and Cards: no drafting board for a campaign.
  await expect(page.getByRole("radiogroup", { name: "Show the outline as" }).getByRole("radio")).toHaveCount(2);
  await expect(page.locator("main")).not.toContainText(novelWords);

  await palette(page, "story map: timeline");
  await expect(page.getByRole("tabpanel", { name: "Timeline" }).getByRole("link", { name: "Prep" }).last()).toBeVisible();
  await expect(page.locator("main")).not.toContainText(novelWords);
});

test("the graph shows an NPC change sides at a session", async ({ page, app }) => {
  await open(page, app);
  await openView(page, "Relationships");
  await expect(page.getByRole("heading", { level: 1, name: "Relationships" })).toBeVisible();
  const slider = page.getByRole("slider", { name: "Position in the campaign" });
  await expect(slider).toHaveAttribute("aria-valuetext", "Scene 1 of 2: Prep, in Session 1");
  const edge = (name: string) => page.locator(`.react-flow__edge[aria-label="${name}"]`);
  await expect(edge("Marta Hollin, Member of, The Watch")).toHaveCount(1);
  await slider.focus();
  await page.keyboard.press("ArrowRight");
  await expect(edge("Marta Hollin, Member of, The Tide Choir")).toHaveCount(1);
  await expect(edge("Marta Hollin, Member of, The Watch")).toHaveCount(0);
  await expect(page.locator("main")).not.toContainText(novelWords);
  await axe(page);
});

test("its outline adds a scene and a session in place, in a game master's words (#117)", async ({ page, app }) => {
  await open(page, app);
  await openView(page, "Outline");
  await page.getByRole("button", { name: "New scene in Session 1" }).click();
  await page.getByRole("textbox", { name: "Title: New scene in Session 1" }).fill("The ambush");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("link", { name: "The ambush" })).toBeVisible();
  // A new session starts with its Prep (D23).
  await page.getByRole("button", { name: "New session", exact: true }).click();
  await page.getByRole("textbox", { name: /^Title: New session/ }).fill("The next session");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("row", { name: /The next session/ }).first()).toBeVisible();
  await expect(page.getByRole("button", { name: "New scene in The next session" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New arc" })).toBeVisible();
});

test("an NPC's fields are ready; a faction picked from its list is written by its ID, a new location made from the picker, and the faction lists the NPC (#138)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  const read = (path: string) => readFileSync(join(dir, path), "utf8");
  // The new NPC's file is read late (as on a busy machine), until the faction is picked: the pick waits
  // for it, where it was refused as "changed since it was read".
  let answer!: () => void;
  const late = new Promise<void>((resolve) => (answer = resolve));
  await page.route(/\/files\/codex\/npcs\/orrin\.md(\?|$)/, async (route) => {
    const made = await route.fetch();
    await late;
    await route.fulfill({ response: made });
  });

  await palette(page, "new npc");
  await page.getByRole("dialog").getByRole("textbox", { name: "Name" }).fill("Orrin");
  await page.keyboard.press("Enter");
  const profile = page.getByRole("region", { name: "Orrin" });
  await expect(profile.getByRole("heading", { level: 2, name: "Orrin" })).toBeVisible();
  await expect(profile.locator('dl[aria-label="Fields"]').first().locator("dt")).toHaveText(["Status", "Faction", "Disposition", "Location", "Voice"]);
  // Nothing written until a field is filled.
  const file = "codex/npcs/orrin.md";
  expect(read(file)).not.toContain("fields:");

  // Faction from its picker: chosen by typing, saved at once, its ID and nothing else written.
  await page.getByRole("button", { name: "Add faction" }).click();
  await expect(page.getByRole("button", { name: /^Faction/ })).toBeFocused();
  await page.keyboard.press("Enter");
  // The list's search takes the focus a moment after it opens: in WebKit on a busy machine, keys typed
  // before then are lost ("The Lighthouse" below became "Lighthouse", and on CI the test waited out its minute).
  await expect(page.getByRole("dialog", { name: "Faction" }).getByRole("combobox")).toBeFocused();
  await page.keyboard.type("tide");
  await page.keyboard.press("Enter");
  answer();
  await expect(profile.getByRole("link", { name: "The Tide Choir" })).toBeVisible();
  await expect.poll(() => read(file)).toMatch(/^---\nid: npc_[0-9a-z]{6}\nname: Orrin\nfields:\n {2}faction: fac_t1de00\n---\n$/);
  await expect(page.getByRole("button", { name: "Edit faction" })).toBeFocused();

  // Status, one of its options; a location that isn't in the codex yet, made from the picker.
  await page.getByRole("button", { name: "Add status" }).click();
  await page.getByRole("combobox", { name: "Status" }).selectOption("missing");
  await page.keyboard.press("Enter");
  await expect.poll(() => read(file)).toContain("  status: missing\n");
  // Saved and the book read back (the focus returns once it is), so the location is written beside the status, not over it.
  await expect(page.getByRole("button", { name: "Edit status" })).toBeFocused();
  await page.getByRole("button", { name: "Add location" }).click();
  await expect(page.getByRole("button", { name: /^Location/ })).toBeFocused();
  await page.keyboard.press("Enter");
  const search = page.getByRole("dialog", { name: "Location" }).getByRole("combobox");
  await expect(search).toBeFocused();
  await page.keyboard.type("The Lighthouse");
  // Said here if a key went astray, rather than the click below waiting out the test for an option that never comes.
  await expect(search).toHaveValue("The Lighthouse");
  await page.getByRole("option", { name: "New location “The Lighthouse”" }).click();
  await expect(profile.getByRole("link", { name: "The Lighthouse" })).toBeVisible();
  await expect.poll(() => read(file)).toMatch(/ {2}location: loc_[0-9a-z]{6}\n/);
  const location = /location: (loc_[0-9a-z]{6})/.exec(read(file))![1]!;
  expect(read("codex/locations/the-lighthouse.md")).toContain(`id: ${location}\nname: The Lighthouse\n`);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // The faction names Orrin among its NPCs, as a link to him.
  await profile.getByRole("link", { name: "The Tide Choir" }).click();
  const named = page.getByRole("region", { name: "Links" });
  await expect(named.locator("dt")).toHaveText(["NPCs · Faction"]);
  await expect(named.getByRole("link", { name: "Orrin" })).toBeVisible();
});

test("the Fields dialog: a field added and moved by keyboard, one renamed with its values in every NPC, saved in one commit (#164)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  const voss = join(dir, "codex/npcs/voss.md");
  writeFileSync(voss, readFileSync(voss, "utf8").replace("summary: Choirmaster of the Tide Choir.\n", "summary: Choirmaster of the Tide Choir.\nfields:\n  voice: low and slow\n"));
  app.git(dir, "commit", "-qam", "Voss's voice");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "codex");
  await page.getByRole("button", { name: "Fields of NPCs" }).click();
  const dialog = page.getByRole("dialog", { name: "Fields of NPCs" });
  const fields = dialog.getByRole("list", { name: "Fields of NPCs" }).getByRole("listitem");
  const names = () => fields.evaluateAll((items) => items.map((i) => i.getAttribute("aria-label")));
  expect(await names()).toEqual(["Status", "Faction", "Disposition", "Location", "Voice"]);

  // Added, its key following its label; moved up a place from the keyboard, said as it moves.
  await dialog.getByRole("button", { name: "Add a field" }).click();
  await expect(fields.last().getByRole("textbox", { name: "Label" })).toBeFocused();
  await page.keyboard.type("Oath");
  await expect(fields.last().getByRole("textbox", { name: "Key" })).toHaveValue("oath");
  await page.keyboard.press("Alt+ArrowUp");
  await expect(dialog.getByRole("status")).toHaveText("Oath moved to 5 of 6.");
  expect(await names()).toEqual(["Status", "Faction", "Disposition", "Location", "Oath", "Voice"]);

  // Voice renamed: offered to take Voss's value with it.
  const voice = dialog.getByRole("listitem", { name: "Voice" });
  await voice.getByRole("textbox", { name: "Key" }).fill("accent");
  await voice.getByRole("textbox", { name: "Label" }).fill("Accent");
  await expect(dialog.getByRole("checkbox", { name: "Rename “voice” to “accent” in 1 NPC" })).toBeChecked();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Save the fields" }).click();
  await expect(dialog).toHaveCount(0);
  expect(app.git(dir, "log", "-1", "--format=%s").trim()).toBe("Codex: the fields of NPCs, renaming “voice” in its entries");
  const manifest = readFileSync(join(dir, "book.yaml"), "utf8");
  expect([...manifest.slice(manifest.indexOf("entity_fields:")).matchAll(/- key: (\w+)/g)].map((m) => m[1])).toEqual(["status", "faction", "disposition", "location", "oath", "accent"]);
  expect(readFileSync(voss, "utf8")).toContain("fields:\n  accent: low and slow\n");

  // The profile reads the new list.
  await palette(page, "npc: voss");
  const profile = page.getByRole("region", { name: "Voss" });
  await expect(profile.locator('dl[aria-label="Fields"]').first().locator("dt")).toHaveText(["Status", "Faction", "Disposition", "Location", "Oath", "Accent"]);
  await expect(profile.getByRole("definition").filter({ hasText: "low and slow" })).toBeVisible();
});

test("the Fields dialog declares lists: Several values, an entries field's details and its name from the other side; a list taken back asks first, naming who holds several (D28, #390)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  const voss = join(dir, "codex/npcs/voss.md");
  writeFileSync(voss, readFileSync(voss, "utf8").replace("summary: Choirmaster of the Tide Choir.\n", "summary: Choirmaster of the Tide Choir.\nfields:\n  titles: [Choirmaster, the Bell's Voice]\n"));
  app.git(dir, "commit", "-qam", "Voss's titles");
  const vossBefore = readFileSync(voss, "utf8");
  const manifest = join(dir, "book.yaml");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "codex");
  await page.getByRole("button", { name: "Fields of NPCs" }).click();
  const dialog = page.getByRole("dialog", { name: "Fields of NPCs" });

  // Titles, a text that holds several.
  await dialog.getByRole("button", { name: "Add a field" }).click();
  await page.keyboard.type("Titles");
  const titles = dialog.getByRole("listitem", { name: "Titles" });
  await titles.getByRole("checkbox", { name: "Several values" }).check();
  // A long text holds one: the box isn't offered.
  await titles.getByRole("combobox", { name: "Holds" }).selectOption({ label: "Long text" });
  await expect(titles.getByRole("checkbox", { name: "Several values" })).toHaveCount(0);
  await titles.getByRole("combobox", { name: "Holds" }).selectOption({ label: "Text" });
  await expect(titles.getByRole("checkbox", { name: "Several values" })).toBeChecked();

  // Allies, entries of NPCs, called "Ally of" from the other side, each with how far it's trusted and since when.
  await dialog.getByRole("button", { name: "Add a field" }).click();
  await page.keyboard.type("Allies");
  const allies = dialog.getByRole("listitem", { name: "Allies" });
  await allies.getByRole("combobox", { name: "Holds" }).selectOption({ label: "Entries" });
  await expect(allies.getByRole("checkbox", { name: "Several values" })).toHaveCount(0);
  await allies.getByRole("combobox", { name: "Of the type" }).selectOption({ label: "NPC" });
  await allies.getByRole("textbox", { name: "Called from the other side" }).fill("Ally of");
  const details = allies.getByRole("group", { name: "Details on each of Allies" });
  await details.getByRole("button", { name: "Add a detail" }).click();
  await expect(details.getByRole("textbox", { name: "Detail" })).toBeFocused();
  await page.keyboard.type("Trust");
  const trust = details.getByRole("group", { name: "Trust" });
  await trust.getByRole("textbox", { name: "Words, separated by commas" }).fill("full, wary, none");
  await trust.getByRole("combobox", { name: "When none is given" }).selectOption("wary");
  await details.getByRole("button", { name: "Add a detail" }).click();
  await page.keyboard.type("Since");
  const since = details.getByRole("group", { name: "Since" });
  await since.getByRole("combobox", { name: "What it is" }).selectOption({ label: "A time" });
  await since.getByRole("checkbox", { name: "Shown with the name" }).uncheck();
  await since.getByRole("button", { name: "Move Since up" }).click();
  await expect(dialog.getByRole("status")).toHaveText("Since moved to 1 of 2.");
  await since.getByRole("button", { name: "Move Since down" }).click();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Save the fields" }).click();
  await expect(dialog).toHaveCount(0);
  // Only the manifest: no entry's file is written.
  expect(readFileSync(voss, "utf8")).toBe(vossBefore);
  expect(app.git(dir, "show", "--name-only", "--format=", "HEAD").trim()).toBe("book.yaml");
  const saved = readFileSync(manifest, "utf8");
  expect(saved).toContain(
    [
      "    - key: titles",
      "      holds: text",
      "      list: true",
      "    - key: allies",
      "      holds: entries",
      "      type: npc",
      "      reverse: Ally of",
      "      item:",
      "        - key: trust",
      "          kind: choice",
      "          values:",
      "            - full",
      "            - wary",
      "            - none",
      "          default: wary",
      "        - key: since",
      "          kind: time",
      "          card: false",
      "",
    ].join("\n"),
  );

  // Titles taken back to one value: asked first, naming Voss, who holds two; saved anyway, Voss's file as it was.
  await page.getByRole("button", { name: "Fields of NPCs" }).click();
  await dialog.getByRole("listitem", { name: "Titles" }).getByRole("checkbox", { name: "Several values" }).uncheck();
  await dialog.getByRole("button", { name: "Save the fields" }).click();
  const asked = dialog.getByRole("alert");
  await expect(asked).toContainText("Titles will hold one value");
  await expect(asked).toContainText("This holds several now: Voss.");
  await expect(asked.getByRole("link", { name: "Voss" })).toBeVisible();
  await expect(dialog).toBeVisible();
  expect(readFileSync(manifest, "utf8")).toBe(saved);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Save anyway" }).click();
  await expect(dialog).toHaveCount(0);
  expect(readFileSync(manifest, "utf8")).toContain("    - key: titles\n      holds: text\n    - key: allies\n");
  expect(readFileSync(voss, "utf8")).toBe(vossBefore);
});

test("As of says what it does: nothing of an entry changes yet and how to set a change, then as of a scene, what differs there marked (#286)", async ({ page, app }) => {
  await open(page, app);
  await palette(page, "npc: voss");
  const profile = page.getByRole("region", { name: "Voss" });
  const said = profile.getByRole("status").filter({ has: page.locator("p") });
  const readAt = profile.getByRole("combobox", { name: "As of" });
  const status = profile.locator('dl[aria-label="Fields"]').first().locator("div").filter({ has: page.getByText("Status", { exact: true }) }).first();

  // Nothing of Voss changes over the campaign: one line, which opens to the picker and says how to set a change.
  await expect(readAt).toHaveCount(0);
  await profile.getByRole("button", { name: "As of the latest…" }).press("Enter");
  await expect(readAt).toBeFocused();
  await expect(said).toHaveText("Nothing of Voss changes over the campaign yet. To set a change, show it as of a scene and edit a field: its new value holds from that scene on.");
  await readAt.selectOption({ label: "Prep, in Session 1" });
  await expect(said).toContainText("As of “Prep, in Session 1”: nothing here differs from the latest.");
  await expect(profile.locator("[data-differs]")).toHaveCount(0);

  // His status set from Session 2's Prep: read at Session 1's, it's marked as not the latest, in words.
  await readAt.selectOption({ label: "Prep, in Session 2" });
  await expect(said).toContainText("As of “Prep, in Session 2”: nothing here differs from the latest.");
  await profile.getByRole("button", { name: "Add status" }).click();
  await profile.getByRole("combobox", { name: "Status" }).selectOption("missing");
  await page.keyboard.press("Enter");
  await expect(status).toContainText("missing · from “Prep, in Session 2”");
  // Something of it changes now: the note's gone.
  await expect(said).toHaveText("As of “Prep, in Session 2”: nothing here differs from the latest.");
  await readAt.selectOption({ label: "Prep, in Session 1" });
  await expect(said).toHaveText("As of “Prep, in Session 1”: Status differs from the latest, marked below.");
  await expect(status).toHaveAttribute("data-differs", "true");
  await expect(status).toContainText("Differs here. Latest: missing");
  await expect(profile.locator("[data-differs]")).toHaveCount(1);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Over the whole campaign, the latest: no "As of", nothing marked.
  await readAt.selectOption({ label: "The latest" });
  await expect(said).toHaveCount(0);
  await expect(profile.locator("[data-differs]")).toHaveCount(0);
});

test("a value that changes at a scene: set from the profile read there, read at each scene on the profile, the mention card and the Scene tab, drawn across the campaign (#140)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  const file = join(dir, "codex/npcs/marta.md");
  writeFileSync(file, readFileSync(file, "utf8").replace("in her sleep.\n", "in her sleep.\nfields:\n  status: alive\n"));
  app.git(dir, "commit", "-qam", "Marta is alive");
  const before = readFileSync(file, "utf8");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();

  // As of Session 2's Prep, her status set: from there on.
  await palette(page, "npc: marta");
  const profile = page.getByRole("region", { name: "Marta Hollin" });
  const status = profile.locator('dl[aria-label="Fields"]').first().getByRole("definition").first();
  const readAt = profile.getByRole("combobox", { name: "As of" });
  await readAt.selectOption({ label: "Prep, in Session 2" });
  await profile.getByRole("button", { name: "Edit status" }).click();
  await expect(profile.getByText("From “Prep, in Session 2” on")).toBeVisible();
  await profile.getByRole("combobox", { name: "Status" }).selectOption("missing");
  await page.keyboard.press("Enter");
  await expect(status).toHaveText(/^missing · from “Prep, in Session 2”/);
  await expect.poll(() => readFileSync(file, "utf8")).toBe(before.replace("---\n", "").replace(/\n---\n/, "\nchanges:\n  - field: status\n    value: missing\n    since: scn_tw0002\n---\n").replace(/^/, "---\n"));

  // As of Session 1, the start's; over the whole campaign, the latest, with its change listed and drawn.
  await readAt.selectOption({ label: "Prep, in Session 1" });
  await expect(status).toHaveText(/^alive/);
  await readAt.selectOption({ label: "The latest" });
  await expect(status).toHaveText(/^missing · from “Prep, in Session 2”/);
  await expect(profile.getByRole("list", { name: "Changes of status" })).toHaveText(/From “Prep, in Session 2”: missing/);
  await expect(profile.getByRole("list", { name: "How its fields change" })).toHaveText("Status: alive from the start, missing from “Prep, in Session 2”");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Beside each scene's text, as she is there: on the Scene tab's card and the mention card.
  const tree = page.getByRole("tree");
  const sidebar = page.getByRole("complementary", { name: "Right sidebar" });
  const mention = page.locator('.ghw-mention[data-mention="npc_ma7ra1"]').first();
  for (const [i, said] of [[0, "alive"], [1, "missing"]] as const) {
    await tree.getByRole("treeitem", { name: /^Prep/ }).nth(i).click();
    await expect(page.getByRole("heading", { level: 1, name: "Prep" })).toBeVisible();
    await expect(inPiece(sidebar, "Marta Hollin")).toContainText(said);
    await mention.hover();
    const card = page.getByRole("dialog", { name: "Marta Hollin" });
    await expect(card).toContainText(`Status${said}`);
    await page.mouse.move(5, 5);
    await expect(card).toHaveCount(0);
  }
});

test("Quick look: any NPC over the scene with one key, its card at a glance, and Escape back to the caret; Enter pins it beside the text (#141, #174)", async ({ page, app }) => {
  await open(page, app);
  await page.goto(`${app.url}${new URL(app.launchUrl).pathname.replace(/\/chapter.*$/, "")}/scene/scn_tw0002`);
  const text = page.getByRole("textbox", { name: "Scene text" });
  await expect(text).toBeFocused();
  // The caret somewhere in the middle of the scene, as a game master's would be.
  await text.locator("p").first().click();
  await page.keyboard.press("End");
  await page.keyboard.type(" Rolls for");
  const caret = () => page.evaluate(() => {
    const s = getSelection()!;
    return { node: s.focusNode?.textContent?.slice(-20), at: s.focusOffset };
  });
  const before = await caret();

  await page.keyboard.press("Control+;");
  const look = page.getByRole("dialog", { name: "Quick look" });
  await expect(look.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("vos");
  await expect(look.getByRole("option").first()).toHaveText(/^Voss/);
  const glance = look.getByRole("article", { name: "Voss" });
  await expect(glance).toContainText("Choirmaster of the Tide Choir.");
  await expect(glance).toContainText("NPC");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Escape: back to the caret, as it was, and typing goes on there.
  await page.keyboard.press("Escape");
  await expect(look).toBeHidden();
  await expect(text).toBeFocused();
  expect(await caret()).toEqual(before);
  await page.keyboard.type(" initiative.");
  await expect(text.locator("p").first()).toContainText("Rolls for initiative.");

  // Enter pins the one found beside the text; from the palette too.
  await palette(page, "quick look");
  await expect(look.getByRole("combobox")).toBeFocused();
  await page.keyboard.type("choir");
  await expect(look.getByRole("option").first()).toHaveText(/^The Tide Choir/);
  await page.keyboard.press("Enter");
  await expect(look).toBeHidden();
  await expect(text).toBeFocused();
  const sidebar = page.getByRole("complementary", { name: "Right sidebar" });
  await expect(sidebar.getByRole("list", { name: "Pinned" })).toContainText("The Tide Choir");

  // Ctrl+Enter opens it in the codex.
  await page.keyboard.press("Control+;");
  await page.keyboard.type("voss");
  await page.keyboard.press("Control+Enter");
  await expect(page).toHaveURL(/\/bible\/npc_v0ss01$/);
});

test("fields under headings: those under none first, then each heading's, a row of numbers as tiles; a heading set in the Fields dialog is written in book.yaml (D22, #211)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  const manifest = join(dir, "book.yaml");
  writeFileSync(
    manifest,
    `${readFileSync(manifest, "utf8")}entity_fields:\n  pc:\n    - key: str\n      label: STR\n      holds: number\n      heading: Abilities\n    - key: player\n      holds: text\n    - key: dex\n      label: DEX\n      holds: number\n      heading: Abilities\n    - key: hp\n      label: Hit points\n      holds: number\n      heading: At the table\n    - key: con\n      label: CON\n      holds: number\n      heading: Abilities\n    - key: class\n      holds: text\n`,
  );
  const aya = join(dir, "codex/player-characters/aya.md");
  writeFileSync(aya, readFileSync(aya, "utf8").replace("(played by Jo).\n", "(played by Jo).\nfields:\n  player: Jo\n  str: 10\n  dex: 17\n  con: 12\n  hp: 24\n"));
  app.git(dir, "commit", "-qam", "Aya's abilities");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "player character: aya");
  const profile = page.getByRole("region", { name: "Aya" });
  await expect(profile.locator("dl[aria-label]")).toHaveCount(3);
  expect(await profile.locator("dl[aria-label]").evaluateAll((dls) => dls.map((d) => d.getAttribute("aria-label")))).toEqual(["Fields", "Abilities", "At the table"]);
  await expect(profile.locator('dl[aria-label="Fields"] dt')).toHaveText(["Player", "Class"]);
  const abilities = profile.getByRole("region", { name: "Abilities" });
  await expect(abilities.getByRole("heading", { name: "Abilities" })).toBeVisible();
  await expect(abilities.locator("[data-tile]")).toHaveText([/STR\s*10/, /DEX\s*17/, /CON\s*12/]);
  // One number alone under its heading is a row, not a tile.
  await expect(profile.getByRole("region", { name: "At the table" }).locator("[data-tile]")).toHaveCount(0);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // In the Fields dialog, in the same groups; Class given a heading moves under it once written.
  await palette(page, "codex");
  await page.getByRole("button", { name: "Fields of player characters" }).click();
  const dialog = page.getByRole("dialog", { name: "Fields of player characters" });
  const fields = dialog.getByRole("list", { name: "Fields of player characters" }).getByRole("listitem");
  const names = () => fields.evaluateAll((items) => items.map((i) => i.getAttribute("aria-label")));
  expect(await names()).toEqual(["Player", "Class", "STR", "DEX", "CON", "Hit points"]);
  // Moved by keyboard, within its heading; at its edge, the whole group.
  await dialog.getByRole("listitem", { name: "DEX" }).getByRole("textbox", { name: "Label" }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(dialog.getByRole("status")).toHaveText("DEX moved to 1 of 3 under Abilities.");
  await page.keyboard.press("Alt+ArrowUp");
  await expect.poll(names).toEqual(["Player", "Class", "DEX", "STR", "CON", "Hit points"]);
  await dialog.getByRole("listitem", { name: "Hit points" }).getByRole("textbox", { name: "Label" }).focus();
  await page.keyboard.press("Alt+ArrowUp");
  await expect(dialog.getByRole("status")).toHaveText("At the table moved before Abilities.");
  await expect.poll(names).toEqual(["Player", "Class", "Hit points", "DEX", "STR", "CON"]);
  await dialog.getByRole("listitem", { name: "Class" }).getByRole("combobox", { name: "Heading" }).fill("Character");
  await dialog.getByRole("listitem", { name: "Player" }).getByRole("combobox", { name: "Heading" }).focus();
  // Its group is where its first field is: Class stays second, now under Character.
  await expect(dialog.getByRole("listitem", { name: "Class" }).getByRole("button", { name: "Move Class up" })).toBeDisabled();
  expect(await names()).toEqual(["Player", "Class", "Hit points", "DEX", "STR", "CON"]);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Save the fields" }).click();
  await expect(dialog).toHaveCount(0);
  const saved = readFileSync(manifest, "utf8");
  expect(saved).toContain("    - key: class\n      holds: text\n      heading: Character\n");
  expect([...saved.slice(saved.indexOf("entity_fields:")).matchAll(/- key: (\w+)/g)].map((m) => m[1])).toEqual(["player", "class", "hp", "dex", "str", "con"]);
});

test("the D&D 5.5e set added to a campaign under way: what it adds, what of yours it keeps, the set's class taken; undone as one; Other… adds a choice (#213)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  const aya = join(dir, "codex/player-characters/aya.md");
  writeFileSync(aya, readFileSync(aya, "utf8").replace("(played by Jo).\n", "(played by Jo).\nfields:\n  player: Jo\n  class: Rogue\n"));
  app.git(dir, "commit", "-qam", "Aya's class");
  const manifest = readFileSync(join(dir, "book.yaml"), "utf8");
  const ayaBefore = readFileSync(aya, "utf8");
  const start = app.git(dir, "rev-parse", "HEAD").trim();
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "import codex types");
  const dialog = page.getByRole("dialog", { name: "Import codex types" });
  const pcs = dialog.getByRole("region", { name: "Player characters" });
  await expect(pcs).toContainText("Keeps yours Player, Class, Level");
  await expect(pcs).toContainText("Adds Species, Subclass, Background");
  await expect(dialog.getByRole("region", { name: "Monsters · a new type" })).toContainText("Adds Size, Creature type");
  const useClass = pcs.getByRole("checkbox", { name: /Use the set's class \(yours is text, the set's one of 12 choices\)/ });
  await expect(useClass).not.toBeChecked();
  await useClass.check();
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await dialog.getByRole("button", { name: "Add the D&D 5.5e set" }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText("Added the D&D 5.5e set.")).toBeVisible();
  expect(app.git(dir, "log", "-1", "--format=%s").trim()).toBe("Codex: add the D&D 5.5e set");
  expect(readFileSync(aya, "utf8")).toBe(ayaBefore);
  const added = readFileSync(join(dir, "book.yaml"), "utf8");
  expect(added.startsWith(manifest)).toBe(true);
  expect(added).toContain("    - key: class\n      holds: choice\n      options:\n        - Barbarian\n");

  // Aya's profile: her class is one of the set's, and Other… adds one to the book's list.
  await palette(page, "player character: aya");
  const profile = page.getByRole("region", { name: "Aya" });
  await expect(profile.getByRole("region", { name: "Character" }).getByRole("definition").filter({ hasText: "Rogue" })).toBeVisible();
  await profile.getByRole("button", { name: "Add species" }).click();
  await profile.getByRole("combobox", { name: "Species" }).selectOption("Other…");
  await expect(profile.getByRole("textbox", { name: "Another species" })).toBeFocused();
  await page.keyboard.type("Kobold");
  await page.keyboard.press("Enter");
  await expect(profile.getByRole("region", { name: "Character" }).getByRole("definition").filter({ hasText: "Kobold" })).toBeVisible();
  await expect.poll(() => readFileSync(join(dir, "book.yaml"), "utf8")).toContain("        - Tiefling\n        - Kobold\n");
  // The choice is added to book.yaml first, then Aya's file is saved with it: hers can land a moment later.
  await expect.poll(() => readFileSync(aya, "utf8")).toContain("  species: Kobold\n");

  // Undone as one, from a fresh start: book.yaml and the README as they were.
  app.git(dir, "reset", "-q", "--hard", start);
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "import codex types");
  await page.getByRole("dialog", { name: "Import codex types" }).getByRole("button", { name: "Add the D&D 5.5e set" }).click();
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => readFileSync(join(dir, "book.yaml"), "utf8")).toBe(manifest);
  // The change's files are put back one after another: the README may come a moment after.
  await expect.poll(() => readFileSync(join(dir, "README.md"), "utf8")).not.toContain("System Reference Document");
});

test("an NPC on a stat block shows the monster's numbers, marked as its; the monster lists the NPCs it's the stat block of (#214)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "import codex types");
  await page.getByRole("dialog", { name: "Import codex types" }).getByRole("button", { name: "Add the D&D 5.5e set" }).click();
  await expect(page.getByText("Added the D&D 5.5e set.")).toBeVisible();
  mkdirSync(join(dir, "codex/monsters"), { recursive: true });
  writeFileSync(join(dir, "codex/monsters/bandit-captain.md"), "---\nid: mon_bc0001\nname: Bandit Captain\nfields:\n  strength: 15\n  dexterity: 16\n  constitution: 14\n  armor_class: 15\n  hit_points: 52\n  speed: 30 ft.\n---\n");
  const voss = join(dir, "codex/npcs/voss.md");
  writeFileSync(voss, readFileSync(voss, "utf8").replace("summary: Choirmaster of the Tide Choir.\n", "summary: Choirmaster of the Tide Choir.\nfields:\n  stat_block: mon_bc0001\n"));
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Voss on a Bandit Captain");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();

  await palette(page, "npc: voss");
  const profile = page.getByRole("region", { name: "Voss" });
  const block = profile.getByRole("region", { name: "From its stat block: Bandit Captain" });
  await expect(block.locator('dl[aria-label="Abilities, from Bandit Captain"] [data-tile]')).toHaveText([/STR\s*15/, /DEX\s*16/, /CON\s*14/]);
  await expect(block.locator('dl[aria-label="At the table, from Bandit Captain"] dt')).toHaveText(["Armor class", "Hit points", "Speed"]);
  await expect(block).toContainText("The monster's, written on Bandit Captain.");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // The monster lists Voss, not as a plain link.
  await block.getByRole("link", { name: "Bandit Captain" }).click();
  const monster = page.getByRole("region", { name: "Bandit Captain" });
  const lent = monster.getByRole("region", { name: "The stat block of" });
  await expect(lent.getByRole("link")).toHaveText(["Voss"]);
  // Its Links has no row for Voss: only its relationships (#403).
  await expect(monster.getByRole("region", { name: "Links" }).getByRole("term")).toHaveCount(0);
  await axe(page);
});

test("a stat block ticked Show on card shows the monster's numbers on the card over the NPC's name, not only the monster's name (#214, #396)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await palette(page, "import codex types");
  await page.getByRole("dialog", { name: "Import codex types" }).getByRole("button", { name: "Add the D&D 5.5e set" }).click();
  await expect(page.getByText("Added the D&D 5.5e set.")).toBeVisible();
  const manifest = join(dir, "book.yaml");
  writeFileSync(manifest, readFileSync(manifest, "utf8").replace(/(key: stat_block[\s\S]*?\n( *)type: monster\n)/, "$1$2card: true\n"));
  mkdirSync(join(dir, "codex/monsters"), { recursive: true });
  writeFileSync(join(dir, "codex/monsters/bandit-captain.md"), "---\nid: mon_bc0001\nname: Bandit Captain\nfields:\n  strength: 15\n  dexterity: 16\n  constitution: 14\n  intelligence: 14\n  wisdom: 11\n  charisma: 14\n  armor_class: 15\n  hit_points: 52\n  speed: 30 ft.\n---\n");
  const voss = join(dir, "codex/npcs/voss.md");
  writeFileSync(voss, readFileSync(voss, "utf8").replace("summary: Choirmaster of the Tide Choir.\n", "summary: Choirmaster of the Tide Choir.\nfields:\n  stat_block: mon_bc0001\n"));
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Voss on a Bandit Captain, shown on his card");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  // Session 2's Prep, where Voss waits in the belfry.
  await page.getByRole("tree").getByRole("treeitem", { name: /^Prep/ }).nth(1).click();
  await expect(page.getByRole("heading", { level: 1, name: "Prep" })).toBeVisible();

  await page.locator('.ghw-mention[data-mention="npc_v0ss01"]').first().hover();
  const card = page.getByRole("dialog", { name: "Voss" });
  await expect(card.locator('dl[aria-label="Fields"] dt')).toContainText(["Stat block"]);
  await expect(card.locator('dl[aria-label="Fields"]')).toContainText("Bandit Captain");
  const block = card.getByRole("region", { name: "From its stat block: Bandit Captain" });
  await expect(block.locator('dl[aria-label="Abilities, from Bandit Captain"] [data-tile]')).toHaveText([/STR\s*15/, /DEX\s*16/, /CON\s*14/, /INT\s*14/, /WIS\s*11/, /CHA\s*14/]);
  // The six share a row on the card.
  const tops = await block.locator("[data-tile]").evaluateAll((tiles) => new Set(tiles.map((t) => Math.round(t.getBoundingClientRect().top))).size);
  expect(tops).toBe(1);
  await expect(block.locator('dl[aria-label="At the table, from Bandit Captain"]')).toHaveText(/Armor class\s*15\s*Hit points\s*52\s*Speed\s*30 ft\./);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
});

test("a campaign written before scenes opens as it was, and moves to sessions with scenes in one change, undone as one; adding a scene asks first (D23, #216)", async ({ page, app }) => {
  const dir = app.bookRepo(fileURLToPath(new URL("../../kinds/test/fixtures/campaign-before-scenes", import.meta.url)), "campaign");
  const files = () => app.git(dir, "ls-files", "sessions").trim().split("\n").sort();
  const before = files();
  await app.restart(dir);
  await page.goto(app.launchUrl);
  // As it always opened: the arc, its sessions the pieces.
  await expect(page.getByRole("textbox", { name: "Arc text" })).toBeFocused();
  await expect(page.getByRole("tree").getByRole("treeitem", { name: /^Prep/ })).toHaveCount(0);

  // Adding a scene asks to move it first: from the page, where scenes are added, as well as the palette.
  const adding = page.getByRole("button", { name: "Add a scene…" });
  await page.getByRole("tree").getByRole("treeitem", { name: /^Session 2/ }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Session 2" })).toBeVisible();
  await adding.click();
  const asking = page.getByRole("alertdialog", { name: "Move this campaign to sessions with scenes?" });
  await expect(asking).toContainText("To add a scene, the campaign moves first.");
  await expect(asking).toContainText("Every ID is kept.");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await asking.getByRole("button", { name: "Move it" }).click();
  await expect(page.getByText("Moved: sessions with scenes.")).toBeVisible();
  expect(app.git(dir, "log", "-1", "--format=%s").trim()).toBe("Campaign: sessions with scenes, each session's words in its first scene, Prep");
  expect(files()).toEqual([
    "sessions/01-the-drowned-bell/01-session-1/01-prep.md",
    "sessions/01-the-drowned-bell/01-session-1/_session.yaml",
    "sessions/01-the-drowned-bell/02-session-2/01-prep.md",
    "sessions/01-the-drowned-bell/02-session-2/_session.yaml",
    "sessions/01-the-drowned-bell/_arc.yaml",
    "sessions/_order.yaml",
  ]);
  const tree = page.getByRole("tree");
  await expect(tree.getByRole("treeitem", { name: /^Prep/ })).toHaveCount(2);
  await expect(adding).toHaveCount(0);
  // What changed at Session 2 changes at its Prep now.
  expect(readFileSync(join(dir, "codex/relationships.yaml"), "utf8")).toMatch(/since: scn_\w{6}\}/);

  // Undone as one.
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(files).toEqual(before);
  await expect(page.getByRole("tree").getByRole("treeitem", { name: /^Prep/ })).toHaveCount(0);
  expect(readFileSync(join(dir, "codex/relationships.yaml"), "utf8")).toContain("since: ses_tw0002");

  // The palette asks the same.
  await palette(page, "add a scene");
  await expect(asking).toContainText("To add a scene, the campaign moves first.");
});

test("the outline shows sessions with their scenes; a scene moves between sessions by keyboard, drag and Move to…, saying where it came from (#219)", async ({ page, app }) => {
  const dir = app.bookRepo(sample, "campaign");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Session text" })).toBeFocused();
  await openView(page, "Outline");
  const table = page.getByRole("table");
  // Each session a row of its own, with its status and who's in its scenes, and its scenes under it.
  const session2 = table.getByRole("row").filter({ has: page.getByRole("link", { name: "Session 2", exact: true }) });
  await expect(session2).toContainText("Prepped");
  await expect(session2).toContainText("Marta Hollin, Voss");
  await page.getByRole("button", { name: "New scene in Session 1" }).click();
  await page.getByRole("textbox", { name: "Title: New scene in Session 1" }).fill("The ambush");
  await page.keyboard.press("Enter");
  await page.keyboard.press("Escape");
  const rows = () => table.getByRole("row").evaluateAll((rs) => rs.map((r) => r.querySelector("th a, td a")?.textContent ?? "").filter(Boolean));
  await expect.poll(rows).toEqual(["Session 1", "Prep", "The ambush", "Session 2", "Prep"]);
  const yaml = (n: number) => readFileSync(join(dir, `sessions/01-the-drowned-bell/0${n}-session-${n}/_session.yaml`), "utf8");

  // By keyboard: down past the end of Session 1, into Session 2.
  const handle = page.getByRole("button", { name: "Move “The ambush”" });
  await handle.focus();
  await page.keyboard.press("Alt+ArrowDown");
  await expect.poll(rows).toEqual(["Session 1", "Prep", "Session 2", "The ambush", "Prep"]);
  await expect(table.getByRole("row").filter({ has: page.getByRole("link", { name: "The ambush", exact: true }) })).toContainText("Moved from Session 1");
  await expect(handle).toBeFocused();
  expect(yaml(2)).toMatch(/scenes: \[scn_\w{6}, scn_tw0002\]/);

  // By dragging it back, onto Session 1's Prep. Tried again until it lands, as in the outline: a drag
  // as the table settles can miss in WebKit (CI). Dropped there again, the scene stays where it is.
  await expect(async () => {
    await handle.dragTo(table.getByRole("row").filter({ has: page.getByRole("link", { name: "Prep", exact: true }) }).first(), { targetPosition: { x: 20, y: 4 } });
    await expect.poll(rows, { timeout: 3_000 }).toEqual(["Session 1", "The ambush", "Prep", "Session 2", "Prep"]);
  }).toPass({ timeout: 20_000 });

  // And by Move to…, to the end of Session 2.
  await table.getByRole("combobox", { name: "Move “The ambush” to…" }).selectOption({ label: "Session 2" });
  await expect.poll(rows).toEqual(["Session 1", "Prep", "Session 2", "Prep", "The ambush"]);
  await expect(table.getByRole("row").filter({ has: page.getByRole("link", { name: "The ambush", exact: true }) })).toContainText("Moved from Session 1");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });

  // Sessions only: the scenes folded away.
  await page.getByRole("radio", { name: "Sessions only" }).check();
  await expect.poll(rows).toEqual(["Session 1", "Session 2"]);
  await page.getByRole("radio", { name: "With scenes" }).check();
  await expect.poll(rows).toEqual(["Session 1", "Prep", "Session 2", "Prep", "The ambush"]);
});
