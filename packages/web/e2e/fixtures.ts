import { execFileSync, spawn, type ChildProcess } from "node:child_process";
import { cpSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { AxeBuilder } from "@axe-core/playwright";
import { test as base, expect, type Locator, type Page } from "@playwright/test";
import { fakeGitHub, type FakeGitHub } from "../../server/test/fake-github.ts";

const repo = fileURLToPath(new URL("../../..", import.meta.url));
export const sample = join(repo, "examples/sample-novel");
/** A sample book as it was before its relationships moved into its entries (#444): for what format 3 does, and the move itself. */
export const unmoved = (name: string) => join(repo, "packages/core/test/fixtures/format-3", name);
const cli = join(repo, "packages/cli/src/main.ts");
/** The CLI, knowing the test kinds too (#35): for a spec on a book of one, `test.use({ entry: withTestKinds })`. */
export const withTestKinds = join(repo, "packages/cli/test/with-test-kinds.ts");

/** A running `writer serve`. */
export interface Server {
  launchUrl: string;
  url: string;
  stop: () => Promise<void>;
  kill: () => Promise<void>;
}

export interface App {
  /** A temp folder standing in for the author's home: config, clones and novels live here. */
  home: string;
  /** The GitHub the server talks to: a fake, with its repositories under home/github. */
  github: FakeGitHub;
  /** The launch URL, with its token. */
  launchUrl: string;
  /** The server's own address. */
  url: string;
  env: NodeJS.ProcessEnv;
  /** Start (or restart) the server; options are `writer serve` arguments. */
  restart: (...args: string[]) => Promise<void>;
  /** Stop the server (SIGTERM, a clean shutdown). */
  stop: () => Promise<void>;
  /** Kill the server outright (SIGKILL): no shutdown, no last commit, as in a crash. */
  kill: () => Promise<void>;
  /** Another Writer on this machine (another "computer" when given its own config dir), stopped after the test. */
  serveAnother: (args: string[], env?: Record<string, string>) => Promise<Server>;
  /** A git repository holding a copy of the sample novel, committed. */
  novelRepo: (name?: string) => string;
  /** A git repository holding a copy of another sample book (examples/sample-field-guide), committed. */
  bookRepo: (source: string, name?: string) => string;
  /** A bare repository with the sample novel, for cloning from. */
  bareRepo: (name?: string) => string;
  git: (dir: string, ...args: string[]) => string;
}

/** What the stand-in for the desktop app's shell answers. */
export interface Shell {
  /** What page_ready answers: commands kept for the page. */
  pending?: { name: string; arg?: string }[];
  /** What pick_folder answers. */
  folder?: string | null;
  /** What clipboard_text answers: the clipboard's text. */
  clipboard?: string | null;
  /** What can_inspect answers. */
  inspect?: boolean;
  /** A shell that can hear (#79): dictation_available answers true, and the test says what's heard with `hear`. */
  dictation?: boolean;
  /** Its speech model (#83): missing until downloaded, which takes a moment. Ready by default. */
  model?: "ready" | "missing";
  /** What reminders_missed_since answers (#312): since when reminders passed while Writer was closed. */
  missedSince?: number | null;
  /** What tray_setting answers (#312); set_tray answers it with `on` changed where it's available. */
  tray?: { on: boolean; available: boolean; why?: string };
}

/**
 * Stand in for the desktop app's shell before the page loads; its calls are kept in window.__calls.
 * Its `edit` answers false (as on macOS and Windows), so the page cuts, copies and pastes itself.
 */
export async function asDesktop(page: Page, shell: Shell = {}) {
  await page.addInitScript((s: Shell) => {
    const calls: [string, unknown][] = [];
    (window as unknown as { __calls: typeof calls }).__calls = calls;
    (window as unknown as { __TAURI__: unknown }).__TAURI__ = {
      core: {
        invoke: (command: string, args?: unknown) => {
          calls.push([command, args]);
          if (command === "page_ready") return Promise.resolve(s.pending ?? []);
          if (command === "pick_folder") return Promise.resolve(s.folder ?? null);
          if (command === "show_library") return Promise.resolve(true);
          if (command === "edit") return Promise.resolve(false);
          if (command === "clipboard_text") return Promise.resolve(s.clipboard ?? null);
          if (command === "can_inspect") return Promise.resolve(s.inspect ?? false);
          if (command === "dictation_available") return Promise.resolve(s.dictation ?? false);
          if (command === "reminders_missed_since") return Promise.resolve(s.missedSince ?? null);
          if (command === "tray_setting") return Promise.resolve(s.tray ?? null);
          if (command === "set_tray" && s.tray) {
            if (s.tray.available) s.tray = { ...s.tray, on: (args as { on: boolean }).on };
            return Promise.resolve(s.tray);
          }
          const w = window as unknown as { __hear?: (e: unknown) => void; __lastPhrase?: string; __model?: string; __dictationSettings?: unknown; __holdDownload?: () => void };
          w.__model ??= s.model ?? "ready";
          // Its settings (#80): two recognizers, for the choice, and a microphone that's Bluetooth.
          w.__dictationSettings ??= { recognizer: null, microphone: null, silenceSeconds: 60, announce: false };
          if (command === "dictation_settings")
            return Promise.resolve({
              settings: w.__dictationSettings,
              recognizers: [
                { id: "writer", words: "On this computer, with Writer's speech model" },
                { id: "system", words: "On this computer, by the system" },
              ],
              microphones: [
                { id: "pulseaudio:alsa_input.pci", name: "Built-in Audio Analog Stereo", bluetooth: false },
                { id: "pulseaudio:bluez_input.4C", name: "Bose NC 700", bluetooth: true },
              ],
            });
          if (command === "dictation_save_settings") w.__dictationSettings = (args as { settings: unknown }).settings;
          if (command === "dictation_remove_model") w.__model = "missing";
          if (command === "dictation_model") return Promise.resolve({ state: w.__model, installedBytes: 208_048_243, downloadBytes: w.__model === "ready" ? 0 : 419_093_000 });
          if (command === "dictation_download") {
            const progress = (args as { progress: Channel }).progress;
            return new Promise((done) => {
              let at = 0;
              // Held halfway while the test has set window.__holdDownload, until it calls it.
              const step = () => {
                at = Math.min(at + 104_773_250, 419_093_000);
                progress.onmessage({ done: at, total: 419_093_000 });
                if (at === 209_546_500 && w.__holdDownload) return void (w.__holdDownload = () => setTimeout(step, 50));
                if (at < 419_093_000) return void setTimeout(step, 50);
                w.__model = "ready";
                done(null);
              };
              step();
            });
          }
          if (command === "dictate_start") {
            w.__hear = (args as { events: Channel }).events.onmessage;
            if (w.__model !== "ready") w.__hear({ kind: "failed", reason: "model", message: "the speech model isn't all there" });
          }
          // Stopping settles what the test left to settle (window.__lastPhrase), then says it stopped.
          if (command === "dictate_stop") {
            if (w.__lastPhrase) w.__hear?.({ kind: "settled", text: w.__lastPhrase });
            w.__lastPhrase = undefined;
            w.__hear?.({ kind: "stopped" });
          }
          return Promise.resolve(null);
        },
        Channel: class {
          onmessage: (message: unknown) => void = () => {};
        },
      },
    };
    type Channel = { onmessage: (message: unknown) => void };
  }, shell);
}

/** What the stand-in shell hears, as the page is told it (asDesktop with `dictation`). */
export const hear = (page: Page, event: { kind: "heard" | "settled"; text: string } | { kind: "failed"; reason: string } | { kind: "stopped" }) =>
  page.evaluate((e) => (window as unknown as { __hear: (e: unknown) => void }).__hear(e), event);

/** The arguments of each call the page made to the stand-in shell's `command`. */
export const calls = (page: Page, command: string) =>
  page.evaluate((c) => (window as unknown as { __calls: [string, unknown][] }).__calls.filter(([name]) => name === c).map(([, args]) => args), command);

export const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", stdio: ["ignore", "pipe", "pipe"] });

/**
 * A copy of the sample novel in `dir` turned back into format 2, its settings in novel.yaml
 * with no kind, which Writer refuses (#334). Committed.
 */
export function asOlderFormat(dir: string): string {
  const manifest = readFileSync(join(dir, "book.yaml"), "utf8");
  rmSync(join(dir, "book.yaml"));
  writeFileSync(join(dir, "novel.yaml"), manifest.replace(/^schema_version: 3\nkind: novel\n/, "schema_version: 2\n"));
  git(dir, "add", "-A");
  // Its own author: the machine running the tests may have none (CI hasn't).
  git(dir, "-c", "user.name=Writer", "-c", "user.email=writer@example.com", "commit", "-qm", "Format 2");
  return dir;
}

/**
 * No axe violations on the page as it settles: colour transitions (a theme switch, a hover) finish
 * first, or axe would measure the colours halfway.
 *
 * Waiting for the running ones isn't enough in WebKit: an element it hasn't restyled since the switch
 * (the page behind an open dialog) has no transition yet when asked, and starts one from the old
 * colours when axe reads its style. On CI that measured dark's text on light's buttons (#339). So
 * transitions are off while axe looks: every element at the colours it settles on.
 * `caretScrolls` names a box in editable text that scrolls with the caret: axe asks every scrolling
 * box for a focus stop, not knowing the caret goes there. A test that names one shows that it does.
 */
export async function axe(page: Page, { caretScrolls }: { caretScrolls?: string } = {}) {
  await page.waitForFunction(() => document.getAnimations().every((a) => !(a instanceof CSSTransition) || a.playState !== "running"));
  // A constructed sheet, which the page's Content Security Policy allows (a <style> it would refuse).
  await page.evaluate(() => {
    const still = new CSSStyleSheet();
    still.replaceSync("*, *::before, *::after { transition: none !important; }");
    document.adoptedStyleSheets = [...document.adoptedStyleSheets, still];
    (window as unknown as { __axeStill: CSSStyleSheet }).__axeStill = still;
    // Restyled now, at once, before axe reads a colour.
    void document.documentElement.offsetHeight;
  });
  try {
    const { violations } = await new AxeBuilder({ page }).analyze();
    const known = (id: string, target: unknown) => id === "scrollable-region-focusable" && caretScrolls !== undefined && String(target).endsWith(caretScrolls);
    expect(violations.filter((v) => !v.nodes.every((n) => known(v.id, n.target)))).toEqual([]);
  } finally {
    await page
      .evaluate(() => {
        const still = (window as unknown as { __axeStill?: CSSStyleSheet }).__axeStill;
        document.adoptedStyleSheets = document.adoptedStyleSheets.filter((s) => s !== still);
      })
      .catch(() => {});
  }
}

/**
 * The caret at the end of a text box, by keyboard (Ctrl+End), checked: in WebKit a Ctrl+End pressed
 * as the box takes focus can be lost, and the typing that follows lands where the caret was.
 */
export async function caretAtEnd(page: Page, box: Locator) {
  await box.focus();
  await expect(async () => {
    await page.keyboard.press("Control+End");
    const atEnd = await box.evaluate((el) => {
      const selection = getSelection();
      if (!selection?.rangeCount || !selection.isCollapsed || !el.contains(selection.focusNode) || !el.lastChild) return false;
      const after = document.createRange();
      after.setStart(selection.focusNode!, selection.focusOffset);
      after.setEndAfter(el.lastChild);
      return after.toString().trim() === "";
    });
    expect(atEnd).toBe(true);
  }).toPass({ timeout: 5_000 });
}

/**
 * Prose written on the ground around it, as a scene is in the writing view (#127): nothing from the text box up to
 * `ground` paints a background of its own, so what shows behind the words is the ground's, with the caret in them
 * and with the focus `elsewhere`, in light and dark. axe audits it with the caret in.
 */
export async function proseOnItsGround(page: Page, box: Locator, ground: Locator, elsewhere: Locator) {
  for (const colorScheme of ["light", "dark"] as const) {
    await page.emulateMedia({ colorScheme });
    await caretAtEnd(page, box);
    await expectNothingPainted(box, ground);
    await axe(page);
    await elsewhere.focus();
    await expect(box).not.toBeFocused();
    await expectNothingPainted(box, ground);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

async function expectNothingPainted(box: Locator, ground: Locator) {
  const painted = await box.evaluate(
    (el, ground) => {
      const found: string[] = [];
      let at: Element | null = el;
      for (; at && at !== ground; at = at.parentElement) {
        const background = getComputedStyle(at).backgroundColor;
        if (background !== "rgba(0, 0, 0, 0)" && background !== "transparent") found.push(`${at.tagName.toLowerCase()}.${at.className}: ${background}`);
      }
      if (!at) found.push("the ground isn't around the text box");
      return found;
    },
    await ground.elementHandle(),
  );
  expect(painted).toEqual([]);
}

/** Open the app with its launch URL, and wait until it has traded the token for a session. */
/**
 * A piece's text, just opened: focused on a wide screen, keyboard first; on a phone, waiting for a tap,
 * since focus there opens the keyboard over the page (#277).
 */
export async function textOpened(text: Locator) {
  await expect(text).toBeVisible();
  if ((text.page().viewportSize()?.width ?? 1280) >= 768) await expect(text).toBeFocused();
  else await expect(text).not.toBeFocused();
}

export async function launch(page: Page, app: App, path = "/") {
  await page.goto(app.launchUrl.replace("/?", `${path}?`));
  await expect(page).not.toHaveURL(/token=/);
}

export const test = base.extend<{ app: App; csp: void; entry: string; serveArgs: string[] }>({
  // The script `writer serve` runs: the CLI, or one that registers test kinds first.
  entry: [cli, { option: true }],
  // More for every `writer serve` the test starts: --engine-in-page, for the engine in the page (#51).
  serveArgs: [[], { option: true }],
  // Every test fails on a Content Security Policy violation: the page must work within its own policy.
  csp: [
    async ({ page }, use) => {
      const violations: string[] = [];
      page.on("console", (m) => /Content Security Policy/i.test(m.text()) && violations.push(m.text().slice(0, 300)));
      await use();
      expect(violations, "Content Security Policy violations").toEqual([]);
    },
    { auto: true },
  ],
  app: async ({ entry, serveArgs }, use, testInfo) => {
    const home = mkdtempSync(join(tmpdir(), "writer-web-"));
    writeFileSync(join(home, ".gitconfig"), "[user]\n\tname = Test Author\n\temail = author@example.com\n[init]\n\tdefaultBranch = main\n");
    const github = await fakeGitHub({ gitRoot: join(home, "github") });
    const { GH_TOKEN: _gh, GITHUB_TOKEN: _github, ...outside } = process.env;
    const env: NodeJS.ProcessEnv = {
      ...outside,
      // Never the author's keychain or github.com: a fake GitHub, and the sign-in kept in memory.
      WRITER_GITHUB_URL: github.url,
      WRITER_GITHUB_API_URL: github.url,
      WRITER_GITHUB_CLIENT_ID: github.clientId,
      WRITER_TOKEN_STORE: "memory",
      HOME: home,
      WRITER_CONFIG_DIR: join(home, "config"),
      GIT_CONFIG_GLOBAL: join(home, ".gitconfig"),
      GIT_CONFIG_NOSYSTEM: "1",
      FORCE_COLOR: "0",
    };
    const gitHere = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, ...args], { encoding: "utf8", env, stdio: ["ignore", "pipe", "pipe"] });
    let n = 0;
    let child: ChildProcess | undefined;
    /** Everything the servers printed, for a failed test's report. */
    let log = "";
    const app: App = {
      home,
      github,
      launchUrl: "",
      url: "",
      env,
      git: gitHere,
      novelRepo: (name = `novel-${++n}`) => app.bookRepo(sample, name),
      bookRepo: (source, name = `book-${++n}`) => {
        const dir = join(home, "novels", name);
        mkdirSync(join(home, "novels"), { recursive: true });
        cpSync(source, dir, { recursive: true });
        gitHere(dir, "init", "-q");
        gitHere(dir, "add", "-A");
        gitHere(dir, "commit", "-qm", "Start");
        return dir;
      },
      bareRepo: (name = `remote-${++n}.git`) => {
        const seed = app.novelRepo(`seed-${n}`);
        const bare = join(home, "remotes", name);
        mkdirSync(join(home, "remotes"), { recursive: true });
        gitHere(home, "clone", "-q", "--bare", seed, bare);
        return bare;
      },
      restart: async (...args) => {
        await stop(child);
        const started = await serve(entry, [...args, ...serveArgs], env, (s) => (log += s));
        child = started.child;
        app.launchUrl = started.launchUrl;
        app.url = new URL(started.launchUrl).origin;
      },
      stop: () => stop(child),
      kill: () => stop(child, "SIGKILL"),
      serveAnother: async (args, extra = {}) => {
        const started = await serve(entry, [...args, ...serveArgs], { ...env, ...extra }, (s) => (log += `[another] ${s}`));
        others.push(started.child);
        return { launchUrl: started.launchUrl, url: new URL(started.launchUrl).origin, stop: () => stop(started.child), kill: () => stop(started.child, "SIGKILL") };
      },
    };
    const others: ChildProcess[] = [];
    await app.restart();
    await use(app);
    await Promise.all([stop(child), ...others.map((o) => stop(o))]);
    await github.close();
    if (testInfo.status !== testInfo.expectedStatus) await testInfo.attach("writer serve output", { body: log, contentType: "text/plain" });
    rmSync(home, { recursive: true, force: true });
  },
});

/** Start `writer serve` and wait for its launch URL. */
function serve(entry: string, args: string[], env: NodeJS.ProcessEnv, log: (s: string) => void): Promise<{ child: ChildProcess; launchUrl: string }> {
  const child = spawn("node", [entry, "serve", "--no-open", ...args], { cwd: env.HOME, env, stdio: ["ignore", "pipe", "pipe"] });
  return new Promise((resolve, reject) => {
    let out = "";
    child.stdout!.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      log(chunk.toString());
      const m = /(http:\/\/127\.0\.0\.1:\d+\/\S*\?token=\S+)/.exec(out);
      if (m) resolve({ child, launchUrl: m[1]! });
    });
    child.stderr!.on("data", (chunk: Buffer) => {
      out += chunk.toString();
      log(chunk.toString());
    });
    child.once("exit", (code, signal) => log(`[writer serve exited: ${code ?? signal}]\n`));
    child.once("exit", (code) => reject(new Error(`writer serve exited (${code}):\n${out}`)));
  });
}

async function stop(child: ChildProcess | undefined, signal: NodeJS.Signals = "SIGTERM"): Promise<void> {
  if (!child || child.exitCode !== null || child.signalCode !== null) return;
  const exited = new Promise((resolve) => child.once("exit", resolve));
  child.kill(signal);
  await exited;
}

export { expect };

/**
 * Wait until the editor has taken in a click's caret. ProseMirror reads the selection on the
 * browser's selectionchange event, which comes after the click; a key pressed sooner (as
 * Playwright can, and no person does) acts on the old selection.
 *
 * The same once an editor has taken the focus. TipTap focuses it again in the next frame (WebKit), and
 * ProseMirror, 20 ms after it's focused, puts its own selection back if the page's differs: a caret
 * moved by a key in between (Ctrl+End) whose selectionchange hasn't come yet goes back where it was,
 * and the words typed next land there (CI: an entry's words typed at its start, not its end). Both
 * are set before the focus is seen, so two frames and then a timer of 20 ms come after them.
 */
export async function selectionSettled(page: Page): Promise<void> {
  await expect.poll(() => page.evaluate(() => document.activeElement?.contains(getSelection()?.anchorNode ?? null) ?? false)).toBe(true);
  await page.evaluate(() => new Promise((done) => requestAnimationFrame(() => requestAnimationFrame(done))));
  // Not a wait for time to pass: ProseMirror's timer can't be seen from outside (the selections agree
  // until a key moves the caret), but timers run in the order they're due, so one of 20 ms set now
  // runs after it, however slow the machine (on CI it ran 200 ms after the focus).
  await page.evaluate(() => new Promise((done) => setTimeout(done, 20)));
}

/** A view of the open novel, as the sidebar reaches it. */
export type View = "Outline" | "Cards" | "Board" | "Plotlines" | "Presence" | "Timeline" | "Relationships" | "Compare";

/** Open a view from the sidebar: the story map's views through its tabs. */
export async function openView(page: Page, view: View) {
  const views = page.getByRole("navigation", { name: "Views" });
  if (view === "Cards" || view === "Board") {
    await views.getByRole("link", { name: "Outline" }).click();
    // The switch's radios are drawn as their labels: click the one that shows.
    await page.getByRole("radiogroup", { name: "Show the outline as" }).getByText(view, { exact: true }).click();
  } else if (view === "Plotlines" || view === "Presence" || view === "Timeline") {
    await views.getByRole("link", { name: / map$/ }).click();
    await page.getByRole("tab", { name: view }).click();
    await expect(page.getByRole("tab", { name: view, selected: true })).toBeVisible();
  } else await views.getByRole("link", { name: view }).click();
}

/**
 * Run a command from the palette as a person does: type once it's open, and press Enter once the
 * whole query is in it. Keys typed sooner go to the page behind, and Enter then runs whatever the
 * rest matches (a run once typed only "ls" of "show the scene's details", and went to the library).
 * Choosing a command closes the palette.
 */
/**
 * Choose from the shelf's Add (#384): its speed dial in a wide window, its sheet in a narrow one.
 */
export async function shelfAdd(page: Page, item: string) {
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const sheet = page.getByRole("dialog", { name: "Add", exact: true });
  const dial = page.getByRole("menu", { name: "Add", exact: true });
  await expect(sheet.or(dial)).toBeVisible();
  if (await sheet.isVisible()) return sheet.getByRole("button", { name: item, exact: true }).click();
  await dial.getByRole("menuitem", { name: item, exact: true }).click();
}

export async function palette(page: Page, query: string) {
  await page.keyboard.press("ControlOrMeta+k");
  const dialog = page.getByRole("dialog", { name: "Command palette" });
  const input = dialog.getByRole("combobox");
  await expect(input).toBeFocused();
  await page.keyboard.type(query);
  // WebKit can drop the first key while a page just opened (a journal's today) still settles its
  // focus: the query is then set whole, so what runs is the command asked for, not what "ndex" matches.
  if ((await input.inputValue()) !== query) await input.fill(query);
  await expect(input).toHaveValue(query);
  await page.keyboard.press("Enter");
  await expect(dialog).toHaveCount(0);
}

/** Who's in a piece, on its card in the right sidebar (#160): one entry's card, by its name. */
export const inPiece = (panel: Locator, name: string) => panel.getByRole("listitem").filter({ has: panel.page().getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}`) }) });

/** A piece's entry field (Characters, Where), opened for editing from Add… over who's in it (#160). */
export async function editField(panel: Locator, label: string) {
  await panel.getByRole("button", { name: /^Add to this / }).click();
  await panel.page().getByRole("menuitem", { name: label, exact: true }).click();
}
