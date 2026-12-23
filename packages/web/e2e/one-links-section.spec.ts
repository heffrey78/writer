import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, type App } from "./fixtures.ts";

/*
 * An entry's links in one place (#458): in a journal, a person's page says each link once, whichever
 * file it's written in, and nothing about the links she hasn't got; and moving a journal leaves out
 * the kinds of relationship it never used, unless the writer keeps them.
 */

const template = fileURLToPath(new URL("../../../templates/journal", import.meta.url));

const PEOPLE = {
  nora: ["per_n0ra00", "Nora"],
  me: ["per_mys3lf", "Me"],
  otis: ["per_0t1s00", "Otis"],
  wren: ["per_wr3n00", "Wren"],
} as const;

/** A journal with four people, each with the front matter given; its book.yaml as `manifest` makes it. */
async function open(page: Page, app: App, front: Partial<Record<keyof typeof PEOPLE, string>>, manifest: (yaml: string) => string, relationships?: string): Promise<string> {
  const dir = app.bookRepo(template, "journal");
  writeFileSync(join(dir, "book.yaml"), manifest(readFileSync(join(dir, "book.yaml"), "utf8")));
  mkdirSync(join(dir, "index/people"), { recursive: true });
  for (const [file, [id, name]] of Object.entries(PEOPLE)) writeFileSync(join(dir, `index/people/${file}.md`), `---\nid: ${id}\nname: ${name}\n${front[file as keyof typeof PEOPLE] ?? ""}---\n`);
  if (relationships) writeFileSync(join(dir, "index/relationships.yaml"), relationships);
  app.git(dir, "add", "-A");
  app.git(dir, "commit", "-qm", "Four people");
  await app.restart(dir);
  await page.goto(app.launchUrl);
  // Read: the sidebar counts its people. Before that, the palette has no entry to go to.
  await expect(page.getByRole("link", { name: /^People\s*4$/ })).toBeVisible();
  return dir;
}

const both = async (page: Page) => {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
};

const KINDS = `    - { key: partner, label: Partner of, holds: entries, type: [person], symmetric: true }
    - { key: parent, label: Parent of, holds: entries, type: [person], reverse: Child of }
    - { key: rival, label: Rival of, holds: entries, type: [person], symmetric: true }
`;
const moved = (yaml: string) => `${yaml.replace("schema_version: 3", "schema_version: 4").trimEnd()}\n${KINDS}`;

test("a person's links each once in one Links section, none she hasn't got, and one written in both files taken out of both (#458)", async ({ page, app }) => {
  const dir = await open(page, app, { nora: "fields:\n  how_we_met: On the ferry\n  partner:\n    - per_mys3lf\n  parent:\n    - per_0t1s00\n    - per_wr3n00\n", me: "fields:\n  partner:\n    - per_n0ra00\n" }, moved);
  await palette(page, "person: nora");
  const profile = page.getByRole("region", { name: "Nora", exact: true });
  const links = profile.getByRole("region", { name: "Links" });
  await expect(links.getByRole("term")).toHaveText(["Partner of", "Parent of"]);
  await expect(links.getByRole("definition")).toHaveText(["Me", "Otis, Wren"]);
  // Her details stay among her fields, empty ones to fill; no kind of link is there, nor Relationships.
  await expect(profile.locator('dl[aria-label="Fields"]').getByRole("term")).toHaveText(["How we met", "Birthday", "Home"]);
  await expect(profile.getByText("Rival of")).toHaveCount(0);
  await expect(profile.getByRole("button", { name: "Add a relationship" })).toHaveCount(0);
  await expect(profile.getByRole("button", { name: "As of the latest…" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: /^Parts of the / }).getByRole("button", { name: "Links · 3" })).toBeVisible();
  await both(page);

  // From the other end: Otis's page says whose child he is.
  await links.getByRole("link", { name: "Otis" }).click();
  const otis = page.getByRole("region", { name: "Otis", exact: true }).getByRole("region", { name: "Links" });
  await expect(otis.getByRole("term")).toHaveText(["Child of"]);
  await expect(otis.getByRole("definition")).toHaveText("Nora");

  // Hers with me, written in both files, is one link: removed, by keyboard, it's gone from both.
  await palette(page, "person: nora");
  await links.getByRole("button", { name: "Change “Partner of Me”" }).press("Enter");
  await page.getByRole("menuitem", { name: "Remove" }).press("Enter");
  await expect(page.getByRole("alertdialog")).toContainText("taken out of both");
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).press("Enter");
  await expect(links.getByRole("term")).toHaveText(["Parent of"]);
  for (const file of ["nora", "me"]) expect(readFileSync(join(dir, `index/people/${file}.md`), "utf8")).not.toMatch(/- per_(mys3lf|n0ra00)/);
});

test("moving a journal leaves out the kinds of relationship it never used, but the one the writer keeps (#458)", async ({ page, app }) => {
  const types = ["partner: Partner of", "rival: Rival of", "mentor: Mentor of", "coworker: Coworker of"].map((t) => t.split(": ")).map(([k, l]) => `  - { key: ${k}, label: ${l}, symmetric: true, from_types: [person], to_types: [person] }\n`);
  const dir = await open(page, app, {}, (yaml) => `${yaml.trimEnd()}\nrelationship_types:\n${types.join("")}`, "relationships:\n  - { id: rel_par001, from: per_n0ra00, to: per_mys3lf, type: partner }\n  - { id: rel_par002, from: per_mys3lf, to: per_n0ra00, type: partner }\n");
  // The command is there once the book is read: waited for, then chosen.
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("move the relationships");
  await page.getByRole("option", { name: /^Move the relationships/ }).click();
  const dialog = page.getByRole("dialog", { name: /^Move the relationships/ });
  const unused = dialog.getByRole("group", { name: "Kinds of relationship you haven't used. Keep any?" });
  await expect(unused.getByRole("checkbox")).toHaveCount(3);
  await unused.getByRole("checkbox", { name: "Coworker of" }).press("Space");
  await both(page);
  await dialog.getByRole("button", { name: "Move them" }).press("Enter");
  await expect(dialog).toHaveCount(0);
  await expect.poll(() => existsSync(join(dir, "index/relationships.yaml"))).toBe(false);
  const yaml = readFileSync(join(dir, "book.yaml"), "utf8");
  expect(yaml).toContain("Partner of");
  expect(yaml).toContain("Coworker of");
  expect(yaml).not.toMatch(/Rival of|Mentor of/);
  // Written from both ends before, it's in one file now, and reads from both.
  expect(readFileSync(join(dir, "index/people/me.md"), "utf8")).not.toContain("partner");
  await palette(page, "person: me");
  await expect(page.getByRole("region", { name: "Me", exact: true }).getByRole("region", { name: "Links" }).getByRole("definition")).toHaveText("Nora");
});

test("in the sidebar's Entry tab, the same Links section, with Add a link… and no Relationships (#458)", async ({ page, app }) => {
  await app.restart(app.novelRepo("tab"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  const sidebar = page.getByRole("complementary", { name: "Right sidebar" });
  await sidebar.getByRole("region", { name: "Details of “The Station”" }).getByRole("button", { name: /^Ada Varn/ }).click();
  const links = sidebar.getByRole("region", { name: "Ada Varn" }).getByRole("region", { name: "Links" });
  await expect(links.getByRole("term").first()).toBeVisible();
  await expect(links).toContainText("Ben Varn");
  await expect(sidebar.getByRole("button", { name: "Add a relationship" })).toHaveCount(0);
  await expect(sidebar.getByRole("button", { name: /^Add to “/ })).toHaveCount(0);
  await both(page);
  await links.getByRole("button", { name: "Add a link…" }).press("Enter");
  await expect(page.getByRole("dialog", { name: "Add a link to Ada Varn" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(links.getByRole("button", { name: "Add a link…" })).toBeFocused();
});
