import { writeFileSync } from "node:fs";
import { join } from "node:path";
import { devices } from "@playwright/test";
import { caretAtEnd, expect, hear, palette, selectionSettled, test } from "./fixtures.ts";
import { audit, fits, openToDos, PACK } from "./to-dos.ts";

/**
 * A to-do's page (#476, #477, #478): the formatting bar always in sight and a checklist made from it,
 * when it's for in one short block, cancelled and brought back, and dictated into. Axe in light and dark.
 */

test("a to-do's page: the formatting bar in sight, a checklist made from it and ticked, byte for byte in the file; when it's for in one short block", async ({ page, app }) => {
  const { read } = await openToDos(page, app, "tasks/task_pack00");
  const text = page.getByRole("textbox", { name: "To-do: Pack for the count" });
  await expect(text).toBeVisible();
  const bar = page.getByRole("toolbar", { name: "Formatting" });
  for (const name of ["Bulleted list", "Numbered list", "Checklist"]) await expect(bar.getByRole("button", { name })).toBeEnabled();
  await expect(bar.getByRole("button", { name: "Hide the formatting bar" })).toHaveCount(0);
  expect((await page.getByRole("region", { name: "When" }).boundingBox())!.height).toBeLessThan(160);
  await expect(page.getByRole("heading", { level: 2, name: "Details" })).toBeVisible();
  await expect(page.getByRole("main")).not.toContainText(/Drop it|Notes on it/);
  await audit(page);

  await caretAtEnd(page, text);
  await selectionSettled(page);
  await page.keyboard.press("Enter");
  await bar.getByRole("button", { name: "Checklist" }).click();
  await expect(text).toBeFocused();
  await page.keyboard.type("Telescope");
  await page.keyboard.press("Enter");
  await page.keyboard.type("Flask");
  await expect.poll(() => read("pack-for-the-count.md"), { timeout: 10_000 }).toBe(`${PACK}\n- [ ] Telescope\n- [ ] Flask\n`);
  await text.getByRole("checkbox", { name: "Telescope" }).click();
  await expect.poll(() => read("pack-for-the-count.md"), { timeout: 10_000 }).toBe(`${PACK}\n- [x] Telescope\n- [ ] Flask\n`);
});

test("a to-do is cancelled, and brought back from the notice or by Reopen; its other fields and words as they were", async ({ page, app }) => {
  const { read } = await openToDos(page, app, "tasks/task_pack00");
  await page.getByRole("button", { name: "Cancel to-do" }).click();
  await expect.poll(() => read("pack-for-the-count.md")).toContain("status: dropped\n");
  await expect(page.getByText("Cancelled: it isn't in the lists.")).toBeVisible();
  await audit(page);
  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(() => read("pack-for-the-count.md")).toContain("status: open\n");
  await page.getByRole("button", { name: "Cancel to-do" }).click();
  await page.getByRole("button", { name: "Reopen" }).click();
  await expect(page.getByRole("button", { name: "Cancel to-do" })).toBeVisible();
  await expect.poll(() => read("pack-for-the-count.md").replace("status: open\n", "")).toBe(PACK);
});

test("the To do page has one way to add: its line, with the palette's", async ({ page, app }) => {
  await openToDos(page, app, "tasks");
  await expect(page.getByRole("textbox", { name: "Add a to-do" })).toBeVisible();
  await expect(page.getByRole("button", { name: "New to-do" })).toHaveCount(0);
  await palette(page, "Add a to-do…");
  await expect(page.getByRole("dialog", { name: "New to-do" })).toBeVisible();
});

test("a to-do's type is never asked for, but one in its file is shown, kept, cleared and put back", async ({ page, app }) => {
  const { read } = await openToDos(page, app, "tasks/task_p0st00");
  await expect(page.getByRole("heading", { level: 2, name: "Details" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveCount(0);

  await page.goto(page.url().replace("task_p0st00", "task_pack00"));
  const type = page.getByRole("combobox", { name: "Type" });
  await expect(type).toHaveValue("follow-up");
  // Another change leaves it alone.
  await page.getByLabel("Due", { exact: true }).fill("2026-10-17");
  await expect.poll(() => read("pack-for-the-count.md")).toBe(PACK.replace("2026-10-16", "2026-10-17"));
  await type.selectOption("");
  await expect.poll(() => read("pack-for-the-count.md")).not.toContain("kind:");
  // The field stays while the page is open, so it can be put back.
  await expect(type).toHaveValue("");
  await type.selectOption("follow-up");
  await expect.poll(() => read("pack-for-the-count.md")).toContain("kind: follow-up\n");
});

test("a type this kind of book doesn't have is shown as it's written, and kept", async ({ page, app }) => {
  const { dir, read } = await openToDos(page, app, "tasks");
  const text = PACK.replace("follow-up", "plot-hole");
  writeFileSync(join(dir, "tasks", "pack-for-the-count.md"), text);
  await page.goto(page.url() + "/task_pack00");
  await expect(page.getByRole("combobox", { name: "Type" })).toHaveValue("plot-hole");
  await page.getByLabel("Due", { exact: true }).fill("2026-10-17");
  await expect.poll(() => read("pack-for-the-count.md")).toBe(text.replace("2026-10-16", "2026-10-17"));
});

test("words dictated into a to-do's details are in its file", async ({ page, app }) => {
  const { read } = await openToDos(page, app, "tasks/task_pack00");
  await caretAtEnd(page, page.getByRole("textbox", { name: "To-do: Pack for the count" }));
  await selectionSettled(page);
  await page.getByRole("main").getByRole("button", { name: "Dictate" }).click();
  await expect(page.getByRole("group", { name: "Dictation" })).toContainText("Listening…");
  await hear(page, { kind: "settled", text: "And the spare gloves." });
  await expect.poll(() => read("pack-for-the-count.md"), { timeout: 10_000 }).toBe(PACK.replace("weekend.\n", "weekend. And the spare gloves.\n"));
  await page.getByRole("button", { name: "Stop dictating" }).first().click();
});

test.describe("on a phone", () => {
  const { deviceScaleFactor, isMobile, hasTouch, userAgent } = devices["Pixel 7"]!;
  test.use({ viewport: { width: 390, height: 844 }, deviceScaleFactor, isMobile, hasTouch, userAgent });
  test.skip(({ browserName }) => browserName !== "chromium", "Phones' webviews are Chromium.");
  test("a to-do's formatting bar is in sight before a tap, and makes a checklist by touch, with Dictate over the keyboard", async ({ page, app }) => {
    const { read } = await openToDos(page, app, "tasks/task_pack00");
    const bar = page.getByRole("toolbar", { name: "Formatting" });
    await expect(bar).toBeInViewport({ ratio: 1 });
    expect((await bar.getByRole("button", { name: "Checklist" }).boundingBox())!.height).toBeGreaterThanOrEqual(44);
    await fits(page);
    await audit(page);
    const text = page.getByRole("textbox", { name: "To-do: Pack for the count" });
    await text.getByText("For the weekend.").tap();
    const writing = page.getByRole("toolbar", { name: "Writing" });
    await expect(writing.getByRole("button", { name: "Dictate" })).toBeVisible();
    await expect(writing.getByRole("button", { name: "Formatting bar" })).toHaveCount(0);
    await bar.getByRole("button", { name: "Checklist" }).tap();
    await expect(text).toBeFocused();
    await expect.poll(() => read("pack-for-the-count.md"), { timeout: 10_000 }).toBe(PACK.replace("For the", "- [ ] For the"));
    await audit(page);
  });
});
