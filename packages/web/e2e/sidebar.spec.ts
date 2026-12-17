import { axe, expect, test } from "./fixtures.ts";

test("the sidebar groups the views, collapses to a strip of icons with Ctrl+\\, and remembers it", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const views = page.getByRole("navigation", { name: "Views" });

  await expect(sidebar.getByRole("heading", { name: "Write" })).toBeVisible();
  await expect(sidebar.getByRole("tree", { name: "Manuscript" })).toBeVisible();
  // Write is the manuscript alone (heffrey78/gh-writer#232): events and notes are in their galleries.
  await expect(sidebar.getByRole("region", { name: /Off the page|Notes/ })).toHaveCount(0);
  await expect(views.getByRole("group")).toHaveCount(2);
  for (const [group, places] of [
    ["Plan", ["Outline", "Story map", "Relationships", "Notes", "Pictures", "Progress", "Story bible", "Boards"]],
    ["Revise", ["Compare", "Tasks"]],
  ] as const) {
    // Its views, not the Story bible's types and recent entries listed under it.
    await expect(views.getByRole("group", { name: group }).locator(":scope > ul > li > a")).toHaveText([...places]);
  }
  await axe(page);

  // Collapsed from the keyboard, with the caret in the text: the text keeps the focus.
  await page.keyboard.press("ControlOrMeta+\\");
  await expect(sidebar.getByRole("tree")).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  await expect(views.getByRole("link")).toHaveText(Array(11).fill(""));
  await expect(views.getByRole("link", { name: "Relationships" })).toHaveAttribute("title", "Relationships");
  await axe(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page);
  await page.emulateMedia({ colorScheme: "light" });

  await page.reload();
  await expect(sidebar.getByRole("button", { name: "Expand the sidebar" })).toBeVisible();
  // The text takes the focus once loaded: wait for it, or it would take it back from the strip.
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  // Every place by keyboard from the strip.
  await sidebar.getByRole("button", { name: "Expand the sidebar" }).focus();
  await page.keyboard.press("Tab");
  await expect(views.getByRole("link", { name: "Manuscript" })).toBeFocused();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Tab");
  await expect(views.getByRole("link", { name: "Story map" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("heading", { level: 1, name: "Story map" })).toBeVisible();
  await expect(views.getByRole("link", { name: "Story map" })).toHaveAttribute("aria-current", "page");

  await sidebar.getByRole("button", { name: "Expand the sidebar" }).click();
  await expect(sidebar.getByRole("tree", { name: "Manuscript" })).toBeVisible();
  await expect(views.getByRole("group", { name: "Plan" }).getByRole("link", { name: "Story map" })).toHaveAttribute("aria-current", "page");
  await page.reload();
  await expect(sidebar.getByRole("button", { name: "Collapse the sidebar" })).toBeVisible();
});

test("the sidebar's sections fold shut and open, remembered; the views take at most half of it, so Write keeps its room", async ({ page, app }) => {
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeFocused();
  const sidebar = page.getByRole("complementary", { name: "Sidebar" });
  const views = page.getByRole("navigation", { name: "Views" });
  const write = sidebar.getByRole("button", { name: "Write" });
  const plan = views.getByRole("button", { name: "Plan" });
  await expect(write).toHaveAttribute("aria-expanded", "true");
  const height = async (l: typeof views) => (await l.boundingBox())!.height;
  // (The book's sidebar: the right one is named Sidebar too.)
  expect(await height(views)).toBeLessThanOrEqual((await height(sidebar.filter({ has: views }))) / 2 + 1);

  // Plan folded, by keyboard: its views go, the group's heading stays.
  await plan.focus();
  await page.keyboard.press("Enter");
  await expect(plan).toHaveAttribute("aria-expanded", "false");
  await expect(views.getByRole("link", { name: "Outline" })).toHaveCount(0);
  await expect(views.getByRole("link", { name: "Compare" })).toBeVisible();
  // Write folded: its tree goes, and the views have the room.
  await write.click();
  await expect(sidebar.getByRole("tree", { name: "Manuscript" })).toHaveCount(0);
  await axe(page);
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page);

  // Remembered next time.
  await page.reload();
  await expect(sidebar.getByRole("button", { name: "Write" })).toHaveAttribute("aria-expanded", "false");
  await expect(views.getByRole("button", { name: "Plan" })).toHaveAttribute("aria-expanded", "false");
  await sidebar.getByRole("button", { name: "Write" }).click();
  await views.getByRole("button", { name: "Plan" }).click();
  await expect(sidebar.getByRole("tree", { name: "Manuscript" })).toBeVisible();
  await expect(views.getByRole("link", { name: "Outline" })).toBeVisible();
});

test("too narrow for it beside the text, there's no sidebar: the book's bar at the bottom, and the top bar fits (#100)", async ({ page, app }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await app.restart(app.novelRepo("varn"));
  await page.goto(app.launchUrl);
  const text = page.getByRole("textbox", { name: "Chapter text" });
  await expect(text).toBeVisible();
  // Nothing beside the text: it has the width.
  await expect(page.getByRole("complementary", { name: "Sidebar" })).toHaveCount(0);
  await expect(page.getByRole("tree", { name: "Manuscript" })).toHaveCount(0);
  expect((await text.boundingBox())!.x).toBeLessThan(40);
  // The top bar fits: the page's name, the sync badge and ⋯.
  await expect(page.getByRole("banner").getByRole("button", { name: /^Arrival, in The Bridge at Varn/ })).toBeVisible();
  await expect(page.getByRole("button", { name: /^Sync: / })).toBeVisible();
  expect((await page.getByRole("banner").boundingBox())!.height).toBeLessThan(64);
  await axe(page);

  // The bar's pages, and More with the rest; going somewhere closes it.
  const bar = page.getByRole("navigation", { name: "Book" });
  await bar.getByRole("link", { name: "Bible" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Story bible" })).toBeVisible();
  await bar.getByRole("button", { name: "More" }).click();
  const more = page.getByRole("dialog", { name: "The Bridge at Varn: more" });
  await expect(more.locator(":focus")).toHaveCount(1);
  await axe(page);
  await page.keyboard.press("Escape");
  await expect(more).toHaveCount(0);
  await bar.getByRole("button", { name: "More" }).click();
  await more.getByRole("link", { name: "Relationships" }).click();
  await expect(more).toHaveCount(0);
  await expect(page).toHaveURL(/\/relationships$/);
});
