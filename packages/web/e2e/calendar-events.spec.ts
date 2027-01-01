import { execFileSync } from "node:child_process";
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices, type Page } from "@playwright/test";
import { expect, palette, test, type App } from "./fixtures.ts";
import { audit, fits, openToDos } from "./to-dos.ts";

/** A journal's calendar with its events (#535): on every day each covers, opened from there, and added from a day. On 14 October at noon. */

/** The sample journal with to-dos and these events, on its calendar. */
async function openEvents(page: Page, app: App) {
  // Its events are written first: openToDos commits them with the to-dos.
  const bookRepo = app.bookRepo;
  const event = (id: string, name: string, when: string, duration = "") => `---\nid: ev_${id}\nname: ${name}\nwhen:\n  at: ${when}\n${duration && `duration: ${duration}\n`}---\n`;
  const withEvents: App = Object.assign(Object.create(app) as App, {
    bookRepo: (...args: Parameters<App["bookRepo"]>) => {
      const dir = bookRepo.apply(app, args);
      const folder = join(dir, "index", "events");
      mkdirSync(folder, { recursive: true });
      const write = (name: string, text: string) => writeFileSync(join(folder, name), text);
      write("ferry-trip.md", event("ferry0", "Ferry trip", "2026-10-30", "P4D"));
      write("tide-talk.md", event("ta1k00", "Tide talk", "2026-10-16T18:30", "PT2H"));
      write("open-day.md", event("0pen00", "Open day", "2026-10-16"));
      write("boat-out.md", event("b0at00", "Boat out of the water", "2026-10"));
      write("long-year.md", event("year00", "The long year", '"2026"'));
      return dir;
    },
  });
  const { dir } = await openToDos(page, withEvents, "calendar");
  return { dir, file: (name: string) => join(dir, "index", "events", name) };
}

const cell = (page: Page, day: number) => page.getByRole("table").getByRole("cell", { name: new RegExp(`^${day}\\b`) });

test("events are on every day they cover, across months, and open from the calendar", async ({ page, app }) => {
  await openEvents(page, app);
  await expect(cell(page, 16).getByRole("link", { name: "Open day" })).toBeVisible();
  await expect(cell(page, 16)).toContainText("18:30Tide talk");
  await expect(cell(page, 30).getByRole("link", { name: "Ferry trip", exact: true })).toBeVisible();
  await expect(cell(page, 31).getByRole("link", { name: "Ferry trip (continues)" })).toBeVisible();
  // One known by its month is above the days; one known by its year isn't here.
  await expect(page.getByText("Some time in October: Boat out of the water")).toBeVisible();
  await expect(page.getByText("The long year")).toHaveCount(0);
  await expect(page.getByRole("main").getByRole("status").filter({ hasText: /entr/ })).toContainText("· 5 events ·");
  await audit(page);

  await page.getByRole("button", { name: "Later month" }).click();
  await expect(cell(page, 2).getByRole("link", { name: "Ferry trip (continues)" })).toBeVisible();
  await expect(cell(page, 3).getByRole("link")).toHaveCount(0);
  await expect(page.getByText("Some time in")).toHaveCount(0);
  await cell(page, 1).getByRole("link", { name: "Ferry trip (continues)" }).click();
  await expect(page).toHaveURL(/\/bible\/ev_ferry0/);
  await expect(page.getByRole("heading", { name: "Ferry trip" })).toBeVisible();
});

test("an event is added from a day by mouse and by keyboard, and the writer stays on the calendar", async ({ page, app }) => {
  const { file } = await openEvents(page, app);
  await page.getByRole("button", { name: "Add an event on Tuesday 20 October" }).click();
  const form = page.getByRole("dialog", { name: "Add an event" });
  await expect(form.getByLabel("Name")).toBeFocused();
  await expect(form.getByLabel("Day", { exact: true })).toHaveValue("2026-10-20");
  await audit(page);
  await form.getByLabel("Name").fill("Seal survey");
  await form.getByLabel("How long (optional)").fill("two");
  await expect(form.getByRole("alert")).toHaveText("A whole number, like 2.");
  await expect(form.getByRole("button", { name: "Add event" })).toBeDisabled();
  await form.getByLabel("How long (optional)").fill("2");
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form).toHaveCount(0);
  await expect(cell(page, 20).getByRole("link", { name: "Seal survey" })).toBeVisible();
  await expect(cell(page, 21).getByRole("link", { name: "Seal survey (continues)" })).toBeVisible();
  expect(readFileSync(file("seal-survey.md"), "utf8")).toMatch(/^---\nid: ev_\w+\nname: Seal survey\nwhen:\n {2}at: 2026-10-20\nduration: P2D\n---\n$/);

  // By keyboard, with a time; the focus is back on the day's + after.
  const plus = page.getByRole("button", { name: "Add an event on Thursday 22 October" });
  await plus.focus();
  await page.keyboard.press("Enter");
  await expect(form.getByLabel("Name")).toBeFocused();
  await page.keyboard.type("Net mending");
  await form.getByLabel("Time (optional)").fill("09:15");
  await form.getByLabel("Name").press("Enter");
  await expect(cell(page, 22)).toContainText("09:15Net mending");
  await expect(plus).toBeFocused();
  expect(readFileSync(file("net-mending.md"), "utf8")).toContain("when:\n  at: 2026-10-22T09:15\n---\n");

  // Escape adds nothing.
  await page.keyboard.press("Enter");
  await page.keyboard.type("Never mind");
  await page.keyboard.press("Escape");
  await expect(form).toHaveCount(0);
  await expect(plus).toBeFocused();
  expect(existsSync(file("never-mind.md"))).toBe(false);
});

test("a full day lists its events under the calendar", async ({ page, app }) => {
  await openEvents(page, app);
  for (const name of ["Raft race", "Supper"]) {
    await page.getByRole("button", { name: "Add an event on Friday 16 October" }).click();
    await page.getByRole("dialog").getByLabel("Name").fill(name);
    await page.keyboard.press("Enter");
    await expect(page.getByRole("dialog")).toHaveCount(0);
  }
  const more = page.getByRole("button", { name: "2 more events on Friday 16 October" });
  await more.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("region", { name: "Friday 16 October" });
  await expect(list.getByRole("heading", { level: 2 })).toBeFocused();
  await expect(list.getByRole("list", { name: "Events" }).getByRole("link")).toHaveText(["Open day", "Raft race", "Supper", "Tide talk"]);
  await expect(list.getByRole("list", { name: "Events" })).toContainText("18:30 · 2 h");
  await expect(list.getByRole("list", { name: "To do" }).getByRole("link")).toHaveCount(4);
  await audit(page);
  await page.keyboard.press("Escape");
  await expect(more).toBeFocused();
});

test("from the palette, an event is added on today or another day, and its month is shown", async ({ page, app }) => {
  await openEvents(page, app);
  await page.goto(page.url().replace(/\/calendar$/, "/notes"));
  // The book's commands come with the book.
  await expect(page.getByRole("heading", { level: 1, name: /^Notes/ })).toBeVisible();
  await palette(page, "add an event to the calendar");
  const form = page.getByRole("dialog", { name: "Add an event" });
  await expect(form.getByLabel("Day", { exact: true })).toHaveValue("2026-10-14");
  await form.getByLabel("Name").fill("Winter count");
  await form.getByLabel("Day", { exact: true }).fill("2026-12-05");
  await form.getByRole("button", { name: "Add event" }).click();
  await expect(form).toHaveCount(0);
  await expect(page).toHaveURL(/\/calendar\?month=2026-12$/);
  await expect(cell(page, 5).getByRole("link", { name: "Winter count" })).toBeVisible();
  await page.getByRole("status").getByRole("button", { name: "Open" }).click();
  await expect(page.getByRole("heading", { name: "Winter count" })).toBeVisible();
});

/** Events made before events had a time: one with the writer's own Date, one an entry names, one with neither. */
async function openUndated(page: Page, app: App) {
  const bookRepo = app.bookRepo;
  const withUndated: App = Object.assign(Object.create(app) as App, {
    bookRepo: (...args: Parameters<App["bookRepo"]>) => {
      const dir = bookRepo.apply(app, args);
      const manifest = join(dir, "book.yaml");
      writeFileSync(manifest, readFileSync(manifest, "utf8").replace("entity_fields:\n", "entity_fields:\n  event:\n    - { key: date, holds: time }\n"));
      const write = (name: string, text: string) => writeFileSync(join(dir, "index", "events", name), text);
      write("raft-race.md", "---\nid: ev_raft00\nname: Raft race\nfields: # mine\n  date: 10/2/2026\n---\nWe lost.\n");
      write("net-mending.md", "---\nid: ev_net000\nname: Net mending\n---\n");
      write("the-storm.md", "---\nid: ev_st0rm0\nname: The storm\n---\n");
      const entry = execFileSync("grep", ["-rl", "at: 2026-10-01", join(dir, "entries")], { encoding: "utf8" }).trim().split("\n")[0]!;
      writeFileSync(entry, `${readFileSync(entry, "utf8").trimEnd()}\n\nAfter [the storm](#ev_st0rm0).\n`);
      return dir;
    },
  });
  const { dir } = await openToDos(page, withUndated, "calendar");
  return { file: (name: string) => join(dir, "index", "events", name) };
}

test("events with no day are counted above the days, and by keyboard each is put on the day offered or another", async ({ page, app }) => {
  const { file } = await openUndated(page, app);
  const line = page.getByRole("button", { name: "3 events have no day yet" });
  await line.focus();
  await page.keyboard.press("Enter");
  const list = page.getByRole("list", { name: "Events with no day" });
  await expect(list.getByRole("link")).toHaveText(["The storm", "Raft race", "Net mending"]);
  await expect(list).toContainText(/Thursday,? 1 October 2026: “.+” is the first to name it\./);
  await expect(list).toContainText(/Friday,? 2 October 2026: its Date is “10\/2\/2026”, read with the month first\./);
  await expect(list).toContainText("Nothing says when it was.");
  await expect(list.getByRole("button", { name: "Put “Net mending” on this day" })).toBeDisabled();
  await audit(page);
  // Nothing is on a day until it's accepted.
  await expect(cell(page, 2).getByRole("link", { name: "Raft race" })).toHaveCount(0);

  await list.getByRole("button", { name: "Put “The storm” on this day" }).press("Enter");
  await expect(cell(page, 1).getByRole("link", { name: "The storm" })).toBeVisible();
  await expect(page.getByRole("button", { name: "2 events have no day yet" })).toBeVisible();
  const raft = list.getByLabel("Day of “Raft race”");
  await expect(raft).toBeFocused();
  // Another day than the one offered, in another month.
  await raft.fill("2026-02-10");
  await list.getByRole("button", { name: "Put “Raft race” on this day" }).press("Enter");
  await expect(list.getByLabel("Day of “Net mending”")).toBeFocused();
  // Its own field, its comment and its text are as they were.
  expect(readFileSync(file("raft-race.md"), "utf8")).toBe("---\nid: ev_raft00\nname: Raft race\nfields: # mine\n  date: 10/2/2026\nwhen:\n  at: 2026-02-10\n---\nWe lost.\n");

  await list.getByLabel("Day of “Net mending”").fill("2026-10-20");
  await list.getByRole("button", { name: "Put “Net mending” on this day" }).press("Enter");
  await expect(cell(page, 20).getByRole("link", { name: "Net mending" })).toBeVisible();
  await expect(page.getByText("no day yet")).toHaveCount(0);
  await expect(page.getByRole("heading", { level: 1, name: "Calendar" })).toBeFocused();
});

test.describe("on a phone", () => {
  const { userAgent, deviceScaleFactor, isMobile, hasTouch } = devices["Pixel 7"];
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");

  test("a day counts its events, and a tap on any day lists them and adds one", async ({ page, app }) => {
    const { file } = await openEvents(page, app);
    const full = page.getByRole("button", { name: "2 events, 4 to do on Friday 16 October" });
    expect((await full.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fits(page);
    await audit(page);
    await full.tap();
    await expect(page.getByRole("region", { name: "Friday 16 October" }).getByRole("link", { name: "Tide talk" })).toBeVisible();
    await fits(page);
    await audit(page);

    await page.getByRole("button", { name: "Tuesday 20 October" }).tap();
    const day = page.getByRole("region", { name: "Tuesday 20 October" });
    await expect(day).toContainText("Nothing planned.");
    await day.getByRole("button", { name: "Add an event" }).tap();
    const form = page.getByRole("dialog", { name: "Add an event" });
    await form.getByLabel("Name").fill("Seal survey");
    await fits(page);
    await audit(page);
    await form.getByRole("button", { name: "Add event" }).tap();
    await expect(day.getByRole("link", { name: "Seal survey" })).toBeVisible();
    await expect(page.getByRole("button", { name: "1 event on Tuesday 20 October" })).toBeVisible();
    await expect(day.getByRole("button", { name: "Add an event" })).toBeFocused();
    expect(readFileSync(file("seal-survey.md"), "utf8")).toContain("when:\n  at: 2026-10-20\n---\n");
  });

  test("an event with no day is put on one by touch", async ({ page, app }) => {
    await openUndated(page, app);
    await page.getByRole("button", { name: "3 events have no day yet" }).tap();
    const list = page.getByRole("list", { name: "Events with no day" });
    const put = list.getByRole("button", { name: "Put “The storm” on this day" });
    expect((await put.boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fits(page);
    await audit(page);
    await page.screenshot({ path: test.info().outputPath("undated.png") });
    await put.tap();
    await expect(page.getByRole("button", { name: "1 event on Thursday 1 October" })).toBeVisible();
    await expect(page.getByRole("button", { name: "2 events have no day yet" })).toBeVisible();
  });
});
