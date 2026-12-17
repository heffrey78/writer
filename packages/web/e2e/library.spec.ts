import { existsSync, mkdirSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import { createServer as createHttpServer } from "node:http";
import type { AddressInfo } from "node:net";
import { join } from "node:path";
import type { Page } from "@playwright/test";
import { axe, expect, git, launch, shelfAdd, test } from "./fixtures.ts";

/** The books on the shelf (not the + tile). */
const novels = (page: Page) => page.getByRole("list", { name: "Books" }).getByRole("listitem").filter({ has: page.getByRole("link") });

/** Open a book's menu, where its folder is shown. */
async function bookMenu(page: Page, title: string) {
  await page.getByRole("button", { name: `More for “${title}”` }).click();
  return page.getByRole("menu");
}

/** Add a folder through the Open a folder dialog. */
async function openFolder(page: Page, dir: string) {
  await shelfAdd(page, "Open a folder");
  await page.getByRole("dialog", { name: "Open a folder" }).getByRole("textbox", { name: "Folder" }).fill(dir);
  await page.getByRole("dialog", { name: "Open a folder" }).getByRole("button", { name: "Open", exact: true }).click();
}

async function cloneFrom(page: Page, repo: string) {
  await shelfAdd(page, "Clone from GitHub");
  await page.getByRole("dialog", { name: "Clone from GitHub" }).getByRole("textbox", { name: "Repository" }).fill(repo);
  await page.getByRole("dialog", { name: "Clone from GitHub" }).getByRole("button", { name: "Clone", exact: true }).click();
}

test("the launch URL opens the app and trades its token for a session", async ({ page, app }) => {
  await launch(page, app);
  await expect(page).toHaveURL(`${app.url}/`);
  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await expect(page.getByText("No books yet")).toBeVisible();
  await expect(page.getByRole("list", { name: "Books" }).getByRole("button", { name: "New book" })).toBeVisible();
  // Without the session, nothing answers.
  const other = await page.context().browser()!.newContext();
  expect((await (await other.newPage()).goto(app.url))!.status()).toBe(403);
  await other.close();
});

test("opens a folder by keyboard alone, then shelves it", async ({ page, app }) => {
  const dir = app.novelRepo("the-bridge");
  await launch(page, app);
  // Add, then Book's Open a folder: the last but one of its choices.
  await page.getByRole("button", { name: "Add", exact: true }).focus();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("menuitem", { name: "New book" })).toBeFocused();
  await page.keyboard.press("End");
  await expect(page.getByRole("menuitem", { name: "Clone from GitHub" })).toBeFocused();
  await page.keyboard.press("ArrowUp");
  await expect(page.getByRole("menuitem", { name: "Open a folder" })).toBeFocused();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("dialog", { name: "Open a folder" }).getByRole("textbox", { name: "Folder" })).toBeFocused();
  await page.keyboard.type(dir);
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/novels\/lib_\w+$/);
  await expect(page).toHaveTitle("The Bridge at Varn · Writer");

  await page.getByRole("link", { name: "writer" }).click();
  await expect(novels(page)).toHaveCount(1);
  await expect(novels(page).getByRole("link", { name: "The Bridge at Varn, by Writer sample" })).toBeVisible();
  await expect(novels(page)).toContainText("Not on GitHub yet");
  await expect(await bookMenu(page, "The Bridge at Varn")).toContainText(dir);
  await page.keyboard.press("Escape");

  // The cover opens the novel.
  await novels(page).getByRole("link").click();
  await expect(page).toHaveTitle("The Bridge at Varn · Writer");
});

test("the shelf catches up when its window comes forward: a novel opened elsewhere and put on GitHub since", async ({ page, app }) => {
  // In the desktop app the library stays visible behind a novel's window, so only focus says it's back.
  await page.clock.install();
  await launch(page, app);
  const r = await page.request.post(`${app.url}/api/library`, { data: { path: app.novelRepo("the-bridge") }, headers: { origin: app.url } });
  const { novel } = (await r.json()) as { novel: { id: string; path: string } };
  await page.reload();
  await expect(novels(page)).toContainText("Not on GitHub yet");

  git(novel.path, "remote", "add", "origin", "https://github.com/writer/the-bridge.git");
  expect((await page.request.get(`${app.url}/api/novels/${novel.id}`)).ok()).toBe(true);
  await page.clock.fastForward(10_000);
  await page.evaluate(() => window.dispatchEvent(new Event("focus")));
  await expect(novels(page)).toContainText("writer/the-bridge");
});

test("a novel keeps its cover, and different novels get different ones", async ({ page, app }) => {
  await launch(page, app);
  for (const n of [1, 2, 3, 4, 5, 6]) {
    const r = await page.request.post(`${app.url}/api/library/new`, { data: { title: `Book ${n}` }, headers: { origin: app.url } });
    expect(r.status()).toBe(201);
  }
  await page.reload();
  await expect(novels(page)).toHaveCount(6);
  // Each book's title and cover colour, in shelf order.
  const looks = () => novels(page).getByRole("link").evaluateAll((links) => links.map((a) => [a.getAttribute("aria-label"), getComputedStyle(a.firstElementChild!).backgroundColor]));
  const before = await looks();
  expect(new Set(before.map(([, colour]) => colour)).size).toBeGreaterThan(1);
  await page.reload();
  await expect(novels(page)).toHaveCount(6);
  expect(await looks()).toEqual(before);
  await axe(page);
});

test("explains a folder that isn't a novel", async ({ page, app }) => {
  const empty = join(app.home, "empty");
  mkdirSync(empty);
  await launch(page, app);
  await openFolder(page, empty);
  await expect(page.getByRole("alert")).toContainText("Couldn't open that folder");
  await expect(page.getByRole("alert")).toContainText("isn't a git repository");
});

test("clones from a repository and opens the novel", async ({ page, app }) => {
  const bare = app.bareRepo("varn.git");
  await launch(page, app);
  await cloneFrom(page, `file://${bare}`);
  await expect(page).toHaveTitle("The Bridge at Varn · Writer");
  await page.goto(app.url);
  await expect(novels(page)).toContainText(bare);
  await expect(await bookMenu(page, "The Bridge at Varn")).toContainText(join(app.home, "writer", "varn"));
});

test("says what to do when GitHub refuses the credentials", async ({ page, app }) => {
  const remote = createHttpServer((_req, res) => res.writeHead(401, { "WWW-Authenticate": 'Basic realm="GitHub"' }).end());
  await new Promise<void>((resolve) => remote.listen(0, "127.0.0.1", resolve));
  try {
    await app.restart();
    await launch(page, app);
    await cloneFrom(page, `http://127.0.0.1:${(remote.address() as AddressInfo).port}/writer/novel.git`);
    const alert = page.getByRole("alert");
    await expect(alert).toContainText("Couldn't clone that repository");
    await expect(alert).toContainText("gh auth setup-git");
    await alert.getByText("Details").click();
    await expect(alert.locator("pre")).toContainText(/401|Authentication|terminal prompts disabled/);
    await axe(page);
  } finally {
    remote.close();
  }
});

test("shows a notice for a novel whose folder has gone, and can dismiss it", async ({ page, app }) => {
  mkdirSync(join(app.home, "config"), { recursive: true });
  const gone = join(app.home, "novels", "gone");
  writeFileSync(
    join(app.home, "config", "library.json"),
    JSON.stringify({ version: 1, novels: [{ id: "lib_g0n3g0", path: gone, title: "Gone Novel", lastOpened: new Date().toISOString() }] }),
  );
  await app.restart();
  await launch(page, app);
  const notices = page.getByRole("list", { name: "Notices" });
  await expect(notices).toContainText(gone);
  await notices.getByRole("button", { name: /^Dismiss/ }).click();
  await expect(notices).toHaveCount(0);
});

test("removes a novel from the library after confirming, keeping its folder", async ({ page, app }) => {
  const dir = app.novelRepo();
  await launch(page, app);
  await openFolder(page, dir);
  await expect(page).toHaveURL(/\/novels\//);
  await page.goto(app.url);
  await page.getByRole("button", { name: "More for “The Bridge at Varn”" }).focus();
  await page.keyboard.press("Enter");
  await page.getByRole("menuitem", { name: "Remove from library…" }).focus();
  await page.keyboard.press("Enter");
  const dialog = page.getByRole("alertdialog");
  await expect(dialog).toContainText("Its folder and files stay where they are");
  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
  await expect(novels(page)).toHaveCount(1);
  await (await bookMenu(page, "The Bridge at Varn")).getByRole("menuitem", { name: "Remove from library…" }).click();
  await dialog.getByRole("button", { name: "Remove" }).click();
  await expect(page.getByText("No books yet")).toBeVisible();
  expect(app.git(dir, "rev-parse", "--is-inside-work-tree").trim()).toBe("true");
});

test("deletes a book once it has said what isn't on GitHub, and offers one taken off the shelf to add back or delete (#98)", async ({ page, app }) => {
  await launch(page, app);
  // A book that isn't on GitHub, in the books folder.
  await page.getByRole("list", { name: "Books" }).getByRole("button", { name: "New book" }).click();
  await page.getByRole("dialog", { name: "New book" }).getByRole("textbox", { name: "Title" }).fill("The Salt Road");
  await page.keyboard.press("Enter");
  await expect(page).toHaveURL(/\/novels\//);
  const road = join(app.home, "writer", "the-salt-road");
  await page.goto(app.url);

  // Taken off the shelf, it's offered below it, and comes back.
  await (await bookMenu(page, "The Salt Road")).getByRole("menuitem", { name: "Remove from library…" }).click();
  await page.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  const strays = page.getByRole("list", { name: "Not on the shelf" });
  await expect(strays.getByRole("listitem")).toContainText("The Salt Road");
  await axe(page);
  await strays.getByRole("button", { name: "Add “The Salt Road” back to the shelf" }).click();
  await expect(page.getByRole("status").filter({ hasText: "“The Salt Road” is back on the shelf." })).toBeVisible();
  await expect(strays).toHaveCount(0);

  // Deleted: it says the book isn't on GitHub, and that it'll be gone for good.
  await (await bookMenu(page, "The Salt Road")).getByRole("menuitem", { name: "Delete the book…" }).click();
  const confirm = page.getByRole("alertdialog", { name: "Delete “The Salt Road”?" });
  await expect(confirm).toContainText("“The Salt Road” isn't on GitHub: deleting it deletes every word of it, and its history, for good.");
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.press("Escape");
  await expect(confirm).toHaveCount(0);
  expect(existsSync(road)).toBe(true);
  await (await bookMenu(page, "The Salt Road")).getByRole("menuitem", { name: "Delete the book…" }).click();
  await confirm.getByRole("button", { name: "Delete the book" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Deleted “The Salt Road” from this computer." })).toBeVisible();
  expect(existsSync(road)).toBe(false);
  await expect(page.getByText("No books yet")).toBeVisible();

  // A clone with a change not synced, deleted from the palette: it says what isn't on GitHub, and that GitHub's copy stays.
  const bare = app.bareRepo("varn.git");
  await cloneFrom(page, `file://${bare}`);
  await expect(page).toHaveTitle("The Bridge at Varn · Writer");
  // GitHub out of reach, so the open book's sync can't take the change there first.
  rmSync(bare, { recursive: true });
  const [clone] = readdirSync(join(app.home, "writer"));
  writeFileSync(join(app.home, "writer", clone!, "README.md"), "Changed here.\n");
  await page.goto(app.url);
  await page.keyboard.press("ControlOrMeta+k");
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("delete the book: the bridge");
  // The command comes with the shelf's books, which may still be on their way.
  await expect(page.getByRole("option", { name: /^Delete the book: The Bridge at Varn/ })).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.getByRole("alertdialog", { name: "Delete “The Bridge at Varn”?" })).toContainText("1 change isn't on GitHub yet, and will be gone. Sync first to keep it. The copy on GitHub stays.");
  await page.getByRole("alertdialog").getByRole("button", { name: "Delete the book" }).click();
  await expect(page.getByText("No books yet")).toBeVisible();
  expect(readdirSync(join(app.home, "writer"))).toEqual([]);
});

test("follows the OS theme, and remembers a chosen one", async ({ page, app }) => {
  await page.emulateMedia({ colorScheme: "dark" });
  await launch(page, app);
  const background = () => page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(await background()).toBe("rgb(27, 26, 24)");
  // In the top bar's ⋯ menu: Theme….
  await page.getByRole("banner").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Theme…" }).click();
  await page.getByRole("dialog", { name: "Theme" }).getByText("Light", { exact: true }).click();
  expect(await background()).toBe("rgb(250, 248, 244)");
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  await page.keyboard.press("Escape");
  await page.reload();
  await page.getByRole("banner").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Theme…" }).click();
  await expect(page.getByRole("radio", { name: "Light" })).toBeChecked();
  expect(await page.evaluate(() => document.documentElement.dataset.theme)).toBe("light");
});

test("unknown pages say so", async ({ page, app }) => {
  await launch(page, app, "/no/such/page");
  await expect(page.getByRole("heading", { name: "Nothing here" })).toBeVisible();
  await page.getByRole("link", { name: "Back to your books" }).click();
  await expect(page.getByRole("heading", { name: "Your books" })).toBeVisible();
});

test("has no accessibility violations, empty or with novels, light or dark", async ({ page, app }) => {
  await launch(page, app);
  await axe(page);
  await openFolder(page, app.novelRepo());
  await expect(page).toHaveURL(/\/novels\//);
  await axe(page);
  await page.goto(app.url);
  await expect(novels(page)).toHaveCount(1);
  await axe(page);
  await bookMenu(page, "The Bridge at Varn");
  await axe(page);
  await page.keyboard.press("Escape");
  for (const dialog of ["Open a folder", "Clone from GitHub", "New book"]) {
    await shelfAdd(page, dialog);
    await expect(page.getByRole("dialog", { name: dialog })).toBeVisible();
    await axe(page);
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog")).toHaveCount(0);
    // Back on Add, which opened it.
    await expect(page.getByRole("button", { name: "Add", exact: true })).toBeFocused();
  }
  await page.emulateMedia({ colorScheme: "dark" });
  await axe(page);
});

test("the shelf's one Add floats over the page, never over the last row of books, and its speed dial passes axe, light and dark (#384)", async ({ page, app }) => {
  await page.setViewportSize({ width: 1024, height: 560 });
  await launch(page, app);
  await openFolder(page, app.novelRepo());
  await expect(page).toHaveURL(/\/novels\//);
  await page.goto(app.url);
  await expect(novels(page)).toHaveCount(1);
  // The header has no adds of its own now, and nothing to dictate into or add a to-do on is on the page.
  for (const gone of ["Open a folder", "Clone from GitHub", "Dictate"]) await expect(page.getByRole("main").getByRole("button", { name: gone, exact: true })).toHaveCount(0);
  await expect(page.getByRole("textbox")).toHaveCount(0);

  // Scrolled to the foot, Add is below the last book, not over it.
  await page.evaluate(() => window.scrollTo(0, document.body.scrollHeight));
  const add = page.getByRole("button", { name: "Add", exact: true });
  const last = page.getByRole("list", { name: "Books" }).getByRole("listitem").last();
  const [book, button] = [await last.boundingBox(), await add.boundingBox()];
  expect(book!.y + book!.height).toBeLessThanOrEqual(button!.y);

  await add.click();
  const dial = page.getByRole("menu", { name: "Add" });
  // A novel's word for its tasks, then Book's three together, nearest Add.
  await expect(dial.getByRole("menuitem")).toHaveText(["Task", "New book", "Open a folder", "Clone from GitHub"]);
  await expect(dial.getByRole("group", { name: "Book" }).getByRole("menuitem")).toHaveCount(3);
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await axe(page);
  }
  await page.keyboard.press("Escape");
  await expect(dial).toHaveCount(0);
  await expect(add).toBeFocused();
});
