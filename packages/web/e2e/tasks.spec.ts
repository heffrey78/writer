import { existsSync, readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import type { Page } from "@playwright/test";
import { axe, expect, palette, test, asFormat2 } from "./fixtures.ts";

/**
 * The Tasks page (D26, #307) in each format-3 sample book, in its kind's words: a task made from the
 * palette, given a due day, a repeat, a time, a reminder and a zone on its page, ticked by keyboard
 * on the Tasks page, and one added about a passage, marked in the margin. Axe in light and dark.
 */

const sample = (name: string) => fileURLToPath(new URL(`../../../examples/sample-${name}`, import.meta.url));

async function audit(page: Page) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

/** The task files in a book's tasks/, and the text of the one whose name starts with `slug`. */
const taskFile = (dir: string, slug: string) => {
  const name = existsSync(join(dir, "tasks")) ? readdirSync(join(dir, "tasks")).find((f) => f.startsWith(slug)) : undefined;
  return name ? readFileSync(join(dir, "tasks", name), "utf8") : "";
};
const log = (dir: string) => (existsSync(join(dir, "tasks/_done.yaml")) ? readFileSync(join(dir, "tasks/_done.yaml"), "utf8") : "");

for (const { name, words, now, piece, pieceTab, passage } of [
  { name: "journal", words: { many: "To do", one: "to-do" }, now: "Today", piece: "ent_28sep0", pieceTab: "Entry", passage: "had already counted forty curlew" },
  { name: "campaign", words: { many: "To do", one: "to-do" }, now: "Before the next session", piece: "scn_0ne001", pieceTab: "Scene", passage: "asks them to find out why" },
  { name: "nonfiction", words: { many: "Tasks", one: "task" }, now: "Now", piece: "sec_th3w0r", pieceTab: "Section", passage: "Few naturalists of his day agreed" },
] as const) {
  test(`a ${name}'s ${words.many}: made, dated, repeated, timed, ticked by keyboard, and one about a passage`, async ({ page, app }) => {
    test.setTimeout(150_000);
    const dir = app.bookRepo(sample(name), name);
    await app.restart(dir);
    await page.goto(app.launchUrl);
    const views = page.getByRole("navigation", { name: "Views" });
    await expect(views).toBeVisible();
    const id = new URL(page.url()).pathname.split("/")[2]!;
    const today = await page.evaluate(() => {
      const d = new Date();
      return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
    });

    // In Issues' place in the sidebar, in the kind's words.
    await views.getByRole("link", { name: words.many, exact: true }).click();
    await expect(page.getByRole("heading", { level: 1, name: words.many })).toBeVisible();
    for (const heading of [now, "Any time"]) await expect(page.getByRole("heading", { level: 2, name: heading })).toBeVisible();
    await expect(page.getByRole("main")).not.toContainText(/\bissues?\b/i);
    await audit(page);

    // Made from the palette: the dialog traps the focus, and the task's page opens.
    await palette(page, `Add a ${words.one}`);
    const dialog = page.getByRole("dialog", { name: `New ${words.one}` });
    await expect(dialog.getByRole("textbox", { name: "Title" })).toBeFocused();
    await page.keyboard.type("Water the ferns");
    await page.keyboard.press("Enter");
    await expect(dialog).toHaveCount(0);
    const title = page.getByRole("textbox", { name: "Title" });
    await expect(title).toHaveValue("Water the ferns");
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain("title: Water the ferns");

    // Its due day and a repeat, picked from the rule's forms or typed.
    await page.getByLabel("Due", { exact: true }).fill(today);
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain(`due: ${today}`);
    const repeats = page.getByRole("combobox", { name: "Repeats" });
    await repeats.fill("every someday");
    await repeats.press("Enter");
    await expect(page.getByRole("alert").filter({ hasText: "can't read “every someday” as a repeat" })).toBeVisible();
    await repeats.fill("daily");
    await repeats.press("Enter");
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain("repeat: daily");
    await expect(page.getByRole("region", { name: "Where it stands" })).toContainText("Due today");

    // A time, a reminder, and a zone fixed on request, then taken off.
    await page.getByLabel("Time", { exact: true }).fill("07:30");
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain('at: "07:30"');
    const remind = page.getByRole("combobox", { name: "Add a reminder" });
    await remind.fill("30 min before");
    await remind.press("Enter");
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain("remind: 30 min before");
    await expect(page.getByRole("button", { name: "Remove the reminder “30 min before”" })).toBeVisible();
    // The web build says where reminders come.
    await expect(page.getByText("Reminders come in the desktop and phone apps.")).toBeVisible();
    const fix = page.getByRole("button", { name: "Fix to a time zone…" });
    await fix.click();
    const zones = page.getByRole("dialog", { name: "Fix to a time zone" });
    await expect(zones.getByRole("combobox", { name: "Search time zones" })).toBeFocused();
    await audit(page);
    await page.keyboard.type("New York");
    await expect(zones.getByRole("option", { name: /New York/ }).first()).toHaveAttribute("aria-selected", "true");
    await page.keyboard.press("Enter");
    await expect(zones).toHaveCount(0);
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain('at: "07:30 America/New_York"');
    await expect(page.getByText("Fixed to New York time")).toBeVisible();
    await page.getByRole("button", { name: "Remove the time zone" }).click();
    await expect.poll(() => taskFile(dir, "water-the-ferns")).toContain('at: "07:30"\n');
    await expect(fix).toBeVisible();
    await audit(page);

    // On the Tasks page, now, with its time: ticked with Space, and said.
    await page.getByRole("link", { name: words.many, exact: true }).first().click();
    const nowList = page.getByRole("list", { name: now });
    const row = nowList.getByRole("listitem").filter({ hasText: "Water the ferns" });
    await expect(row).toContainText("07:30");
    const box = row.getByRole("checkbox", { name: "Water the ferns" });
    await box.focus();
    await page.keyboard.press("Space");
    await expect(page.getByRole("status").filter({ hasText: "Ticked “Water the ferns”." })).toBeAttached();
    await expect(box).toBeChecked();
    await expect.poll(() => log(dir)).toMatch(new RegExp(`- \\{ task: task_[0-9a-z]{6}, on: ${today} \\}`));
    await expect(row.getByRole("link", { name: "Water the ferns" })).toHaveClass(/line-through/);
    await audit(page);

    // One about a passage: from the selection's menu, then marked in the margin.
    await page.goto(new URL(`/novels/${id}/scene/${piece}`, app.url).href);
    const text = page.getByRole("textbox", { name: / text$/ }).first();
    const words_ = text.getByText(new RegExp(passage));
    await words_.click({ clickCount: 3 });
    await words_.click({ button: "right" });
    const menu = page.getByRole("menu", { name: "Selected text" });
    await expect(menu.getByRole("menuitem", { name: `Add a ${words.one} about this…` })).toBeFocused();
    await page.keyboard.press("Enter");
    const panel = page.getByRole("complementary", { name: `Add a ${words.one} about this` });
    await expect(panel).toContainText(passage);
    await expect(panel.getByRole("textbox", { name: "Title" })).toBeFocused();
    await audit(page);
    await page.keyboard.type("Check the count");
    await page.keyboard.press("Enter");
    await expect(panel).toHaveCount(0);
    await expect.poll(() => taskFile(dir, "check-the-count")).toContain(`piece: ${piece}`);
    expect(taskFile(dir, "check-the-count")).toContain(passage);
    const marker = text.getByRole("button", { name: `${words.one.charAt(0).toUpperCase()}${words.one.slice(1)}: Check the count` });
    await expect(marker).toBeVisible();
    await marker.click();
    const beside = page.getByRole("complementary", { name: `${words.many} about this passage` });
    await expect(beside.getByRole("link", { name: "Check the count" })).toBeVisible();
    await audit(page);
    // The pointer off the text, where it may have opened a mention's card, whose Escape that would be.
    await page.mouse.move(0, 0);
    await expect(page.getByRole("dialog")).toHaveCount(0);
    await beside.getByRole("link", { name: "Check the count" }).focus();
    await page.keyboard.press("Escape");
    await expect(beside).toHaveCount(0);

    // The piece's details list it.
    await page.getByRole("tab", { name: pieceTab, exact: true }).click();
    await expect(page.getByRole("region", { name: words.many, exact: true }).getByRole("link", { name: "Check the count" })).toBeVisible();
  });
}

test("a gh-writer novel keeps its Issues, and has no Tasks page", async ({ page, app }) => {
  await app.restart(asFormat2(app.novelRepo()));
  await page.goto(app.launchUrl);
  const views = page.getByRole("navigation", { name: "Views" });
  await expect(views).toBeVisible();
  await expect(views.getByRole("link", { name: "Tasks" })).toHaveCount(0);
  const id = new URL(page.url()).pathname.split("/")[2]!;
  await page.goto(new URL(`/novels/${id}/tasks`, app.url).href);
  await expect(page).not.toHaveURL(/\/tasks$/);
});
