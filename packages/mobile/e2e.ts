import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { _android, expect as baseExpect, type AndroidDevice, type Page } from "@playwright/test";
import { toInstant } from "../core/src/reminders.ts";
import { fakeGitHub } from "../server/test/fake-github.ts";

/**
 * Writer on Android, end to end (#52): the app on a device or the emulator, its webview driven by
 * Playwright, against a fake GitHub on this computer that the device
 * reaches through `adb reverse`. It signs in with a code, starts a journal and writes in it,
 * dictates into it (#86: Writer's own speech model on the device, hearing a recording in place of
 * the microphone), puts it on GitHub and syncs; clones a novel, takes a change made elsewhere by
 * syncing, and checks the files on the device and on GitHub.
 *
 * `node packages/mobile/e2e.ts [APK]`, with one device attached, or the one ANDROID_SERIAL names
 * (ADB names adb, if not on PATH). The
 * APK is installed and the app's data cleared first. The speech model comes from
 * packages/dictation/models (its fetch-models.sh), pushed once and copied into the app each run.
 */

const PACKAGE = "io.github.heffrey78.writer";
const ADB = process.env.ADB ?? "adb";
const repo = fileURLToPath(new URL("../../", import.meta.url));
const adb = (...args: string[]) => execFileSync(ADB, args, { encoding: "utf8" });
/** A shell command in the app's own folder on the device. */
const inApp = (command: string, input?: string) => execFileSync(ADB, ["shell", `run-as ${PACKAGE} sh -c '${command}'`], { encoding: "utf8", ...(input !== undefined ? { input } : {}) });
// A phone, or the emulator, is slower than this computer.
const expect = baseExpect.configure({ timeout: 20_000 });
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
/** What Android shows now, outside the webview too: each node's text, description, class and bounds. */
function androidUi() {
  const ui = execFileSync(ADB, ["exec-out", "uiautomator", "dump", "/dev/tty"], { encoding: "utf8" });
  return [...ui.matchAll(/<node [^>]*>/g)].map(([n]) => {
    const [x1, y1, x2, y2] = (/bounds="\[(\d+),(\d+)\]\[(\d+),(\d+)\]"/.exec(n) ?? []).slice(1).map(Number) as [number, number, number, number];
    const attr = (name: string) => new RegExp(` ${name}="([^"]*)"`).exec(n)?.[1] ?? "";
    return { text: attr("text"), desc: attr("content-desc"), cls: attr("class"), x1, y1, x2, y2 };
  });
}

/** Whether Writer's window keeps the screen on (with Playwright let go of the webview: its connection keeps it on too). */
function screenOn() {
  const windows = execFileSync(ADB, ["shell", "dumpsys", "window", "windows"], { encoding: "utf8" }).split(/\n(?=  Window #)/);
  return windows.some((w) => w.includes(`${PACKAGE}/`) && /\bKEEP_SCREEN_ON\b/.test(w));
}

/** Whether Writer's window has the focus: nothing of Android's (the shade, a dialog) is over it. */
const focused = () => new RegExp(`mCurrentFocus=Window\\{\\S+ \\S+ ${PACKAGE}/`).test(execFileSync(ADB, ["shell", "dumpsys", "window"], { encoding: "utf8" }));

const tapAt = (n: { x1: number; y1: number; x2: number; y2: number }) => adb("shell", "input", "tap", String((n.x1 + n.x2) >> 1), String((n.y1 + n.y2) >> 1));

/** Tap what Android shows with text matching `text` (its own dialogs, outside the webview), once it's there. */
async function tapAndroid(text: RegExp) {
  for (let i = 0; i < 40; i++, await sleep(500)) {
    const node = androidUi().find((n) => text.test(n.text));
    if (node) return void tapAt(node);
  }
  throw new Error(`Android showed nothing matching ${text}.`);
}

/**
 * In the shade, the button `button` of the notification titled `title` pressed: the notification
 * expanded first where Android shows it collapsed (only the top one is expanded, and another app's
 * may be on top). Playwright lets go of the device first: its connection holds the UI automation.
 */
async function pressInShade(title: string, button: RegExp) {
  const middle = (n: { y1: number; y2: number }) => (n.y1 + n.y2) / 2;
  for (let i = 0; ; i++, await sleep(500)) {
    adb("shell", "cmd", "statusbar", "expand-notifications");
    const ui = androidUi();
    const heading = ui.find((n) => n.text === title);
    if (heading) {
      const press = ui.find((n) => (button.test(n.text) || button.test(n.desc)) && n.y1 >= heading.y1);
      if (press) return void tapAt(press);
      const expand = ui.filter((n) => /^expand/i.test(n.desc)).sort((a, b) => Math.abs(middle(a) - middle(heading)) - Math.abs(middle(b) - middle(heading)))[0];
      if (expand && Math.abs(middle(expand) - middle(heading)) < 200) tapAt(expand);
    }
    if (i > 30) throw new Error(`The notification “${title}” has no ${button}.`);
  }
}

/**
 * A photo taken with the camera app and kept: the camera key (each camera app's shutter button is its
 * own), then its tick to keep it, found by name through Playwright's driver once the photo holds
 * still. The key again if the photo wasn't taken.
 */
async function shoot(device: AndroidDevice) {
  await sleep(3000);
  for (let tries = 0; tries < 6; tries++) {
    adb("shell", "input", "keyevent", "KEYCODE_CAMERA");
    if (await device.wait({ desc: "Done" }, { timeout: 10_000 }).then(() => true, () => false)) return device.tap({ desc: "Done" });
  }
  throw new Error("The camera didn't take the photo, or showed no way to keep it.");
}

/** Where Writer's webview was on the screen the last time Android said. */
let webviewAt: ReturnType<typeof androidUi>[number] | undefined;

/** Long-press the first `word` in `page`'s element `selector`, at its place on the screen. */
async function longPress(page: Page, selector: string, word: string) {
  // Measured once it holds still: the page scrolls as the keyboard comes up, and can pause for a
  // frame or two on the way, so one unchanged reading isn't enough. A second without moving is.
  let at = await where(page, selector, word);
  for (let i = 0, still = 0; i < 40 && still < 4; i++) {
    await sleep(250);
    const now = await where(page, selector, word);
    still = now.x === at.x && now.y === at.y ? still + 1 : 0;
    at = now;
  }
  // Android's dump of the screen can leave the webview out (with a large page, as a novel's, open):
  // asked again, then where it was the last time, since it doesn't move.
  let view: ReturnType<typeof androidUi>[number] | undefined;
  for (let i = 0; i < 6 && !view; i++) {
    view = androidUi().find((n) => n.cls === "android.webkit.WebView");
    if (!view) await sleep(500);
  }
  view ??= webviewAt;
  if (!view) throw new Error("Android's screen shows no webview to long-press in.");
  webviewAt = view;
  const x = Math.round(view.x1 + at.x * at.dpr);
  const y = Math.round(view.y1 + at.y * at.dpr);
  adb("shell", "input", "swipe", String(x), String(y), String(x), String(y), "900");
}

/** Where the first `word` in `selector` is in the page, and the page's pixel ratio. */
function where(page: Page, selector: string, word: string) {
  return page.evaluate(
    ([selector, word]) => {
      const el = document.querySelector(selector)!;
      const walker = document.createTreeWalker(el, NodeFilter.SHOW_TEXT);
      for (let t = walker.nextNode(); t; t = walker.nextNode()) {
        const i = t.textContent!.indexOf(word);
        if (i < 0) continue;
        const range = document.createRange();
        range.setStart(t, i);
        range.setEnd(t, i + word.length);
        const r = range.getBoundingClientRect();
        return { x: r.left + r.width / 2, y: r.top + r.height / 2, dpr: devicePixelRatio };
      }
      throw new Error(`No “${word}” in ${selector}`);
    },
    [selector, word] as const,
  );
}

const tmp = mkdtempSync(join(tmpdir(), "writer-mobile-"));
const fake = await fakeGitHub({ gitRoot: join(tmp, "github") });
const git = (dir: string, ...args: string[]) => execFileSync("git", ["-C", dir, "-c", "user.name=Ada Writer", "-c", "user.email=ada@example.com", ...args], { encoding: "utf8" });

// The sample novel on GitHub, as ada/varn, to clone.
mkdirSync(join(tmp, "github/ada"), { recursive: true });
const varn = fake.repoPath("ada", "varn");
execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", varn]);
const seed = join(tmp, "varn");
execFileSync("cp", ["-r", join(repo, "examples/sample-novel"), seed]);
// A mood board with a note's card on it, to move by touch (#210).
const TOLL_HOUSE = "boards/the-toll-house.yaml";
mkdirSync(join(seed, "boards"));
writeFileSync(join(seed, TOLL_HOUSE), "id: board_t0llhs\ntitle: The Toll House\ncards:\n  - { note: note_w1fben, at: [ 0, 0 ], size: [ 252, 300 ] }\n");
git(seed, "init", "-q", "-b", "main");
git(seed, "add", "-A");
git(seed, "commit", "-q", "-m", "The Bridge at Varn");
git(seed, "push", "-q", varn, "main");
fake.repos.push({ owner: "ada", name: "varn", private: true, pushedAt: new Date().toISOString() });

// The sample campaign on GitHub, as ada/camp: arcs to add on the phone and from elsewhere (#285).
const camp = fake.repoPath("ada", "camp");
execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", camp]);
const campSeed = join(tmp, "camp");
execFileSync("cp", ["-r", join(repo, "examples/sample-campaign"), campSeed]);
// Those who sing for a faction, each with a role (#391), among the fields the sample declares for it: edited by touch on the faction's page.
const campManifest = readFileSync(join(campSeed, "book.yaml"), "utf8");
const withSingers = campManifest.replace(
  /^entity_fields:\n(?: .*\n)*? {2}faction:\n/m,
  (fields) => `${fields}    - key: singers\n      holds: entries\n      type: npc\n      item:\n        - key: role\n          kind: choice\n          values: [leader, member, spy]\n          default: member\n`,
);
if (withSingers === campManifest) throw new Error("The sample campaign declares no fields for its factions, to add singers to.");
writeFileSync(join(campSeed, "book.yaml"), withSingers);
git(campSeed, "init", "-q", "-b", "main");
git(campSeed, "add", "-A");
git(campSeed, "commit", "-q", "-m", "The Drowned Bell");
git(campSeed, "push", "-q", camp, "main");
fake.repos.push({ owner: "ada", name: "camp", private: true, pushedAt: new Date().toISOString() });

// The sample recipe book on GitHub, as ada/suppers: timers rung by the phone (#497).
const suppers = fake.repoPath("ada", "suppers");
execFileSync("git", ["init", "--quiet", "--bare", "--initial-branch=main", suppers]);
const suppersSeed = join(tmp, "suppers");
execFileSync("cp", ["-r", join(repo, "examples/sample-recipes"), suppersSeed]);
git(suppersSeed, "init", "-q", "-b", "main");
git(suppersSeed, "add", "-A");
git(suppersSeed, "commit", "-q", "-m", "Weeknight suppers");
git(suppersSeed, "push", "-q", suppers, "main");
fake.repos.push({ owner: "ada", name: "suppers", private: true, pushedAt: new Date().toISOString() });

// What dictation hears in place of the microphone: the first sentence of the speech crate's clip,
// "Then dear, said Missus Whitney, you must be kinder to her than ever…", and a moment's quiet.
const wav = readFileSync(join(repo, "packages/dictation/tests/clips/librispeech.wav"));
const data = wav.indexOf("data") + 8;
const sentence = join(tmp, "dictated.wav");
const pcm = wav.subarray(data, data + 2 * 16_000 * 11);
const header = Buffer.from(wav.subarray(0, data));
header.writeUInt32LE(header.length - 8 + pcm.length, 4);
header.writeUInt32LE(pcm.length, data - 4);
writeFileSync(sentence, Buffer.concat([header, pcm]));
const MODELS = "/data/local/tmp/writer-dictation";

// YouTube's pictures of videos (#229), as img.youtube.com serves them: one video's, and a 404 for any other.
const VIDEO = "AAAAAAAAAAA";
const videoPictures = createServer((req, res) => {
  if (req.url !== `/vi/${VIDEO}/hqdefault.jpg`) return void res.writeHead(404, { "content-type": "image/jpeg" }).end();
  res.writeHead(200, { "content-type": "image/png" }).end(readFileSync(join(repo, "packages/mobile/src-tauri/icons/icon.png")));
});
await new Promise<void>((done) => videoPictures.listen(0, "127.0.0.1", done));
const videoPort = (videoPictures.address() as { port: number }).port;

const port = new URL(fake.url).port;
const steps: [string, number][] = [];
let started = Date.now();
const step = (name: string) => {
  steps.push([name, Date.now() - started]);
  console.log(`ok   ${name} (${Date.now() - started} ms)`);
  started = Date.now();
};

let android: AndroidDevice | undefined;
/** The device, as Playwright's driver sees it. */
const attach = async () => (await _android.devices()).find((d) => !process.env.ANDROID_SERIAL || d.serial() === process.env.ANDROID_SERIAL);
try {
  const device = adb("devices").split("\n").slice(1).find((l) => /\tdevice$/.test(l) && (!process.env.ANDROID_SERIAL || l.startsWith(`${process.env.ANDROID_SERIAL}\t`)));
  if (!device) throw new Error("No Android device: start the emulator, or connect a phone with USB debugging on.");
  // The same port on both sides: the fake's own URLs (a new repository's clone URL) work on the device.
  adb("reverse", `tcp:${port}`, `tcp:${port}`);
  adb("reverse", `tcp:${videoPort}`, `tcp:${videoPort}`);
  const apk = process.argv[2];
  if (apk) adb("install", "-r", apk);
  adb("shell", "am", "force-stop", PACKAGE);
  adb("shell", "pm", "clear", PACKAGE);
  inApp("cat > env.json", JSON.stringify({ WRITER_GITHUB_URL: fake.url, WRITER_GITHUB_API_URL: fake.url, WRITER_GITHUB_CLIENT_ID: fake.clientId, WRITER_DICTATION_CLIP: "dictated.wav", WRITER_VIDEO_PICTURES_URL: `http://127.0.0.1:${videoPort}` }));
  // The speech model, as its download leaves it (pushed once: 208 MB), and the recording.
  if (adb("shell", `test -f ${MODELS}/models/parakeet/encoder.int8.onnx && echo there || true`).trim() !== "there") {
    adb("shell", "mkdir", "-p", `${MODELS}/models`);
    for (const part of ["parakeet", "zipformer", "silero_vad.onnx"]) adb("push", "-q", join(repo, "packages/dictation/models", part), `${MODELS}/models/`);
  }
  adb("push", "-q", sentence, `${MODELS}/dictated.wav`);
  inApp(`cp -r ${MODELS}/models ${MODELS}/dictated.wav .`);
  adb("shell", "pm", "revoke", PACKAGE, "android.permission.RECORD_AUDIO");
  // The shade put away first: a run stopped while it was open (the notification steps open it), or an
  // emulator booted from a snapshot taken then, leaves it over the app. Everything in the webview
  // still works under it, through Playwright, but Android raises no keyboard for a window without
  // the focus, and the first tap that wants one (after voice typing) fails.
  adb("shell", "cmd", "statusbar", "collapse");
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  await expect.poll(focused, { message: "Writer's window in front, with the focus" }).toBe(true);

  // The app's webview, through Playwright's own adb driver (its CDP connection wants a browser's
  // contexts, which a webview hasn't).
  android = await attach();
  if (!android) throw new Error("Playwright sees no Android device.");
  let page: Page = await (await android.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message));

  await expect(page.getByRole("heading", { level: 1, name: "Your books" })).toBeVisible();
  await expect(page.getByText("No books yet. Start one, or clone one from GitHub.")).toBeVisible();
  // One Add (#384), its sheet with a new book and a clone, and no folders of the writer's to open on a phone.
  await page.getByRole("button", { name: "Add", exact: true }).click();
  const adds = page.getByRole("dialog", { name: "Add", exact: true });
  await expect(adds.getByRole("list", { name: "Book" }).getByRole("button")).toHaveText(["New book", "Clone from GitHub"]);
  await page.keyboard.press("Escape");
  await expect(adds).toHaveCount(0);
  step("the shelf, from the engine in the page");

  // Signed in with a code; the name and email git signs with, as GitHub suggests them.
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menuitem", { name: /Connect GitHub/ }).click();
  const connect = page.getByRole("dialog", { name: "Connect to GitHub" });
  await connect.getByRole("button", { name: "Sign in with a code" }).click();
  await expect(connect.getByLabel("Your code")).toHaveText(fake.userCode);
  // GitHub's page opens outside the app (the phone's browser): the app stays where it was, waiting.
  // Clicked from the page: Playwright's own click would wait for a navigation here that never comes.
  await connect.getByRole("link", { name: /login\/device/ }).evaluate((a: HTMLElement) => a.click());
  const top = () => /topResumedActivity=\S+ \S+ (\S+)\//.exec(adb("shell", "dumpsys", "activity", "activities"))?.[1];
  for (let i = 0; i < 40 && top() === PACKAGE; i++) await sleep(250);
  if (top() === PACKAGE) throw new Error("Nothing opened GitHub's page outside the app.");
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  for (let i = 0; i < 40 && top() !== PACKAGE; i++) await sleep(250);
  if (!page.url().startsWith("http://tauri.localhost/")) throw new Error(`GitHub's page opened in the app: ${page.url()}`);
  // Connected afresh: after the link's cancelled navigation, Playwright's Android driver finds nothing
  // with the old connection's locators, though the page shows it all.
  await android.close();
  android = await attach();
  page = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message));
  const waiting = page.getByRole("dialog", { name: "Connect to GitHub" });
  await expect(waiting.getByLabel("Your code")).toHaveText(fake.userCode);
  fake.approve();
  await expect(waiting).toHaveCount(0);
  const identity = page.getByRole("dialog", { name: "Your name and email" });
  await expect(identity.getByLabel("Name")).toHaveValue("Ada Writer");
  await identity.getByRole("button", { name: "Save" }).click();
  await expect(identity).toHaveCount(0);
  if (!/name = Ada Writer/.test(inApp("cat .gitconfig"))) throw new Error("The name and email weren't kept in the app's git configuration.");
  const token = inApp("cat secrets/github | base64");
  if (!token.trim() || Buffer.from(token, "base64").includes(fake.deviceToken)) throw new Error("The token isn't kept sealed.");
  step("signed in with a code, GitHub's page opened outside the app; the token sealed by the keystore; the name git signs with kept");

  // A journal, and today's entry written in. The page's height first, before a field brings the keyboard up.
  const tall = await page.evaluate(() => innerHeight);
  await page.getByRole("list", { name: "Books" }).getByRole("button", { name: "New book" }).click();
  const making = page.getByRole("dialog", { name: "New book" });
  await making.getByRole("radio", { name: "Journal" }).check();
  await making.getByRole("textbox", { name: "Title" }).fill("Days");
  await making.getByRole("button", { name: "Create" }).click();
  // A journal opens on its journal page (#64), today's place at the top.
  await expect(page.getByRole("heading", { level: 1, name: "Journal" })).toBeVisible();
  await page.keyboard.press("Control+k");
  await page.getByRole("dialog", { name: "Command palette" }).getByRole("combobox").fill("today's entry");
  await page.keyboard.press("Enter");
  const text = page.getByRole("textbox", { name: "Write today's entry" });
  await expect(text).toBeFocused();
  // The keyboard's voice typing (#85), as Gboard sends it: each phrase one composition, rewritten
  // whole as more is heard (an earlier word corrected on the way), committed at a sentence's end;
  // then the last word heard again, composed over where it was. The first words make today's entry,
  // mid-composition. Replayed with the device's keyboards switched off: a keyboard ends a
  // composition it didn't start, as its own voice typing's never are.
  const keyboard = adb("shell", "settings", "get", "secure", "default_input_method").trim();
  const keyboards = adb("shell", "ime", "list", "-s").trim().split(/\s+/);
  for (const k of keyboards) adb("shell", "ime", "disable", k);
  try {
    const ime = await page.context().newCDPSession(page);
    const compose = async (text: string) => {
      await ime.send("Input.imeSetComposition", { text, selectionStart: text.length, selectionEnd: text.length });
      await sleep(150);
    };
    const commit = (text: string) => ime.send("Input.insertText", { text });
    for (const heard of ["Spoken ", "Spoken to ", "Spoken to a ", "Spoken to the keyboard ", "Spoken to the keyboard every ", "Spoken to the keyboard, every word "]) await compose(heard);
    // A pause longer than the editor's (300 ms): what's composed so far is reported mid-phrase.
    await sleep(600);
    await compose("Spoken to the keyboard, every word.");
    await commit("Spoken to the keyboard, every word.");
    for (const heard of [" Kept ", " Kept as ", " Kept as sad"]) await compose(heard);
    await commit(" Kept as sad");
    await text.evaluate((el) => {
      const words = [...el.querySelectorAll("p")].at(-1)!.lastChild!;
      const at = words.textContent!.lastIndexOf("sad");
      getSelection()!.setBaseAndExtent(words, at, words, at + 3);
    });
    await compose("said");
    await commit("said.");
    await ime.detach();
  } finally {
    for (const k of keyboards) adb("shell", "ime", "enable", k);
    adb("shell", "ime", "set", keyboard);
  }
  await expect(text).toHaveText("Spoken to the keyboard, every word. Kept as said.");
  const spoken = () => inApp("grep -rh \"Spoken to\" books/days/entries/*/*/*.md || true").trim();
  await expect.poll(spoken).toBe("Spoken to the keyboard, every word. Kept as said.");
  step("voice typing from the keyboard: today's entry made from the first words, every word kept");

  // A tap on today's place, as a person would: the page has put the caret there already, and a click
  // here raises the keyboard only if it moves the focus.
  await text.evaluate((el) => el.blur());
  await text.click();
  // Typing once Android has the keyboard up.
  await expect.poll(() => /mInputShown=true/.test(adb("shell", "dumpsys", "input_method")), { timeout: 10_000, message: "the keyboard up for today's entry" }).toBe(true);
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Written on the phone.");
  let entry = "";
  for (let i = 0; i < 40 && !entry; i++, await sleep(250)) entry = inApp("grep -rl \"Written on the phone.\" books/days/entries/*/*/*.md || true").trim();
  if (!entry) throw new Error("The entry wasn't saved in the app's storage.");
  // The keyboard takes room from the page rather than covering it.
  await expect.poll(() => page.evaluate(() => innerHeight)).toBeLessThan(tall);
  step("a journal started, and today's entry saved on the device");

  // Dictated (#86): Writer says why it wants the microphone, Android asks, and the sentence is heard
  // by the speech model on the device and written into the entry.
  await page.keyboard.press("Control+End");
  await page.getByRole("button", { name: "Dictate", exact: true }).click();
  const why = page.getByRole("status").filter({ hasText: "Writer hears you through the phone's microphone." });
  await expect(why).toContainText("What you say is heard on this phone and never leaves it, and nothing is recorded.");
  await why.getByRole("button", { name: "Allow the microphone" }).click();
  await tapAndroid(/^While using the app$/i);
  const dictating = page.getByRole("group", { name: "Dictation" });
  await expect(dictating).toContainText("Listening…", { timeout: 30_000 });
  await expect(page.locator(".ghw-heard")).toBeVisible({ timeout: 30_000 });
  await expect(text).toContainText(/kinder to her than ever/i, { timeout: 60_000 });
  await dictating.getByRole("button", { name: "Stop dictating" }).click();
  await expect(dictating).toHaveCount(0);
  let dictated = "";
  for (let i = 0; i < 40 && !dictated; i++, await sleep(250)) dictated = inApp("grep -rli \"kinder to her than ever\" books/days/entries/*/*/*.md || true").trim();
  if (!dictated) throw new Error("The dictated words weren't saved.");
  console.log(`     heard: ${inApp(`cat ${dictated}`).split("Written on the phone.")[1]?.trim()}`);
  step("dictated: the microphone allowed when asked, the words heard on the device and saved");

  // To the background mid-phrase: the words heard so far are written and saved at once, and it
  // stops; the phrase the speech model settles as it stops takes their place, with its capitals and
  // punctuation (#97), not the greyed words' lower case.
  const said = () => Number(inApp(`grep -oi "dear" ${dictated} | wc -l`).trim());
  // Settled, it's punctuated ("…dear, said Mrs Whitney"); the greyed words never are.
  const settled = () => Number(inApp(`grep -o "dear, said" ${dictated} | wc -l`).trim());
  await page.getByRole("button", { name: "Dictate", exact: true }).click();
  await expect(dictating).toContainText("Listening…", { timeout: 30_000 });
  await expect(page.locator(".ghw-heard")).toContainText(/dear/i, { timeout: 30_000 });
  // The screen kept on while listening (#97): set down, the phone would time out, and that stops
  // it. Read with Playwright let go of the webview, whose connection keeps the screen on too.
  await android!.close();
  if (!screenOn()) throw new Error("The screen isn't kept on while listening.");
  adb("shell", "input", "keyevent", "KEYCODE_HOME");
  await expect.poll(said, { timeout: 20_000 }).toBe(2);
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  for (let i = 0; i < 40 && top() !== PACKAGE; i++) await sleep(250);
  if (screenOn()) throw new Error("The screen is still kept on once listening stopped.");
  android = await attach();
  page = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  page.on("pageerror", (e) => console.error("PAGEERROR", e.message));
  await expect(page.getByRole("group", { name: "Dictation" })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Dictate", exact: true })).toBeVisible();
  await expect.poll(settled, { timeout: 20_000, message: "the settled phrase in place of the greyed words" }).toBe(2);
  if (/dear said/.test(inApp(`cat ${dictated}`))) throw new Error("The greyed words are still in the entry.");
  console.log(`     after the background: ${inApp(`cat ${dictated}`).split("Think what it would").at(-1)?.trim().slice(0, 60)}`);
  step("to the background mid-phrase: the screen kept on till then; what was heard saved, settled in place, and listening stopped");

  // Dictation's settings list the phone's microphone, and a headset first when one's connected (#261).
  await page.getByRole("banner").getByRole("button", { name: /^More/ }).click();
  await page.getByRole("menuitem", { name: "Dictation…" }).click();
  const choice = page.getByRole("combobox", { name: "Microphone" });
  await expect(choice.locator("option")).toContainText(["A headset when one's connected, else this phone's", "This phone's microphone"]);
  await page.keyboard.press("Escape");
  step("dictation's settings: a headset when connected, else the phone's, or the phone's chosen");

  // Put on GitHub, then synced.
  const badge = page.getByRole("button", { name: /^Sync: / });
  await badge.click();
  await page.getByRole("dialog").getByRole("button", { name: "Put on GitHub…" }).click();
  await page.getByRole("dialog", { name: "Put on GitHub" }).getByRole("button", { name: "Create and push" }).click();
  await expect(badge).toHaveAccessibleName("Sync: Synced", { timeout: 30_000 });
  const days = fake.repoPath("ada", "days");
  const pushed = execFileSync("git", ["--git-dir", days, "grep", "-l", "Written on the phone.", "main"], { encoding: "utf8" });
  if (!pushed.trim()) throw new Error("The entry isn't on GitHub.");
  const author = execFileSync("git", ["--git-dir", days, "log", "-1", "--format=%an <%ae>", "main"], { encoding: "utf8" }).trim();
  if (author !== "Ada Writer <4242+ada@users.noreply.127.0.0.1>") throw new Error(`The commits are by ${author}.`);
  step("put on GitHub: the entry there");

  // A word selected by long-press: Android's own toolbar, with Writer's Add a to-do about this… in it
  // (#95; Raise an issue… before a book kept tasks, D26), and the keyboard still up.
  await (await page.getByRole("textbox", { name: /Write today's entry|Entry text/ }).first()).click();
  await expect.poll(() => /mInputShown=true/.test(adb("shell", "dumpsys", "input_method")), { timeout: 10_000, message: "the keyboard up" }).toBe(true);
  await longPress(page, ".ghw-prose", "phone");
  await expect.poll(() => page.evaluate(() => getSelection()?.toString()), { timeout: 10_000, message: "the word selected" }).toBe("phone");
  // Android's toolbar is a window of its own: Playwright's driver sees it, uiautomator's dump doesn't.
  await android!.wait({ text: "Copy" }, { timeout: 10_000 });
  // No menu of Writer's own over it.
  await expect(page.getByRole("menu", { name: "Selected text" })).toHaveCount(0);
  if (!/mInputShown=true/.test(adb("shell", "dumpsys", "input_method"))) throw new Error("The keyboard went away as the word was selected.");
  // Writer's item after Android's, under More options when the toolbar is full.
  const raise = { text: "Add a to-do about this…" };
  if (!(await android!.wait(raise, { timeout: 2_000 }).then(() => true, () => false))) await android!.tap({ desc: "More options" });
  await android!.tap(raise);
  const raising = page.getByRole("complementary", { name: "Add a to-do about this" });
  await expect(raising).toBeVisible();
  await raising.getByRole("button", { name: "Back to the text" }).click();
  step("a word selected by long-press: Android's toolbar, Add a to-do about this… in it, the keyboard kept");

  // Writing: the bar on top of the keyboard (#96); its Commands opens the palette, the keyboard kept.
  await (await page.getByRole("textbox", { name: /Write today's entry|Entry text/ }).first()).click();
  const bar = page.getByRole("toolbar", { name: "Writing" });
  await expect(bar).toBeVisible();
  writeFileSync(join(tmp, "..", "writing-bar.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
  await bar.getByRole("button", { name: "Commands" }).click();
  await expect(page.getByRole("dialog", { name: "Command palette" })).toBeVisible();
  if (!/mInputShown=true/.test(adb("shell", "dumpsys", "input_method"))) throw new Error("The keyboard went away as the palette opened.");
  await page.keyboard.press("Escape");
  await expect(page.getByRole("dialog", { name: "Command palette" })).toHaveCount(0);
  step("writing: the bar on top of the keyboard, Commands from it with the keyboard kept");

  // The book's bar (#100): gone while the keyboard's up, back once Done puts it away; More over the
  // page, closed by Android's back; a page from the bar.
  const book = page.getByRole("navigation", { name: "Book" });
  await expect(book).toHaveCount(0);
  await bar.getByRole("button", { name: "Hide the keyboard" }).click();
  await expect.poll(() => /mInputShown=false/.test(adb("shell", "dumpsys", "input_method")), { timeout: 10_000, message: "the keyboard put away" }).toBe(true);
  await expect(book.getByRole("link")).toHaveText(["Journal", "Calendar", "Notes", "Index"]);
  writeFileSync(join(tmp, "..", "book-bar.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
  await book.getByRole("button", { name: "More" }).click();
  const more = page.getByRole("dialog", { name: "Days: more" });
  await expect(more.getByRole("region", { name: "This entry" })).toBeVisible();
  // Who's in the entry (#149), from More: on the entry's tab (#160), as a sheet. While the keyboard's away:
  // back on the journal's page, today's entry is shown and the keyboard stays down until a tap (#325).
  await more.getByRole("button", { name: "Details" }).click();
  const sheet = page.getByRole("complementary", { name: "Right sidebar" });
  await expect(sheet.getByRole("tab").first()).toHaveAttribute("aria-selected", "true");
  await expect(sheet.getByRole("heading", { name: /^In this entry · / })).toBeVisible();
  await sheet.getByRole("button", { name: "Hide the right sidebar" }).click();
  await expect(sheet).toHaveCount(0);
  await book.getByRole("button", { name: "More" }).click();
  await expect(more.getByRole("region", { name: "This entry" })).toBeVisible();
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(more).toHaveCount(0);
  await book.getByRole("link", { name: "Calendar" }).click();
  await expect(book.getByRole("link", { name: "Calendar" })).toHaveAttribute("aria-current", "page");
  await book.getByRole("link", { name: "Journal" }).click();
  await expect(page.getByRole("textbox", { name: /Entry text/ }).first()).toBeVisible();
  await sleep(1_000);
  expect(/mInputShown=false/.test(adb("shell", "dumpsys", "input_method")), "the keyboard still down on the journal's page").toBe(true);
  await expect(book.getByRole("link")).toHaveText(["Journal", "Calendar", "Notes", "Index"]);
  step("the book's bar: away for the keyboard, back once it's hidden; More closed by Android's back; a page from it; who's in the entry from it");

  // A note's writing bar (#278): on the keyboard while it's up, and back on the screen's foot once the
  // keyboard's own key (Back, here) puts it away, the text keeping the focus.
  await page.goto(`http://tauri.localhost/novels/${new URL(page.url()).pathname.split("/")[2]}/notes`);
  await page.getByRole("button", { name: /^New note/ }).first().click();
  const noteBar = page.getByRole("toolbar", { name: "Writing" }).locator("..");
  await expect(noteBar).toBeVisible();
  await expect.poll(() => /mInputShown=true/.test(adb("shell", "dumpsys", "input_method")), { timeout: 10_000, message: "the keyboard up for the new note" }).toBe(true);
  const barFoot = () => noteBar.evaluate((b) => Math.abs(Math.round(innerHeight - b.getBoundingClientRect().bottom)));
  await expect.poll(barFoot, { message: "the bar on the keyboard" }).toBe(0);
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect.poll(() => /mInputShown=false/.test(adb("shell", "dumpsys", "input_method")), { timeout: 10_000, message: "the keyboard put away" }).toBe(true);
  await expect.poll(() => page.evaluate(() => innerHeight), { message: "the page given back its height" }).toBe(tall);
  await expect.poll(barFoot, { message: "the bar back on the screen's foot" }).toBe(0);
  writeFileSync(join(tmp, "..", "note-bar.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
  step("a note's writing bar: on the keyboard, and back on the screen's foot once the keyboard's own key puts it away");

  // A novel cloned from GitHub, opened; a change made elsewhere, taken by a sync.
  await page.goto("http://tauri.localhost/");
  // A to-do from the shelf's Add (#384): its sheet, the journal's own word, the file in the book.
  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("dialog", { name: "Add", exact: true }).getByRole("button", { name: "To-do", exact: true }).click();
  const toDo = page.getByRole("dialog", { name: "Add a to-do" });
  await expect(toDo.getByRole("textbox", { name: "Add a to-do to Days" })).toBeFocused();
  await page.keyboard.type("Fill the feeders today");
  await page.keyboard.press("Enter");
  await expect(page.getByRole("status").filter({ hasText: /^Added “Fill the feeders” to Days, due today\.$/ })).toBeAttached();
  let added = "";
  for (let i = 0; i < 40 && !added; i++, await sleep(250)) added = inApp("grep -l \"Fill the feeders\" books/days/tasks/*.md 2>/dev/null || true").trim();
  if (!added) throw new Error("The to-do added from the shelf wasn't saved in the book.");
  await page.keyboard.press("Escape");
  await expect(toDo).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Today", exact: true }).getByRole("link", { name: "Fill the feeders" })).toBeVisible();
  step("a to-do added from the shelf's Add, in its sheet, saved in the journal and shown under Today");

  await page.getByRole("button", { name: "Add", exact: true }).click();
  await page.getByRole("dialog", { name: "Add", exact: true }).getByRole("button", { name: "Clone from GitHub" }).click();
  const clone = page.getByRole("dialog", { name: "Clone from GitHub" });
  // Picked from the account's repositories: their clone URLs are the fake's ("ada/varn" typed is github.com's).
  await clone.getByRole("button", { name: /^ada\/varn/ }).click();
  await clone.getByRole("button", { name: "Clone", exact: true }).click();
  await expect(page).toHaveTitle("The Bridge at Varn · Writer", { timeout: 60_000 });
  step("a novel cloned from GitHub and opened");

  git(seed, "pull", "-q", varn, "main");
  execFileSync("sh", ["-c", `printf '\\nA line from the desktop.\\n' >> ${JSON.stringify(join(seed, "README.md"))}`]);
  git(seed, "commit", "-q", "-am", "From the desktop");
  git(seed, "push", "-q", varn, "main");
  await page.getByRole("button", { name: /^Sync: / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let taken = "";
  for (let i = 0; i < 80 && !taken; i++, await sleep(250)) taken = inApp("grep -l \"A line from the desktop.\" books/*/README.md || true").trim();
  if (!taken) throw new Error("The change from GitHub didn't arrive.");
  step("synced: a change made elsewhere arrived");

  // The index on the phone (#175): a type from its chips; an entry opened, and Android's back to the list where it was.
  await page.getByRole("navigation", { name: "Book" }).getByRole("link", { name: "Bible" }).click();
  await page.getByRole("group", { name: "Types" }).getByRole("button", { name: "Characters" }).click();
  await expect(page.locator("section[aria-labelledby^='type-']")).toHaveCount(1);
  const tomas = page.getByRole("link", { name: /^Tomas Hale/ });
  await tomas.scrollIntoViewIfNeeded();
  const listTop = await page.evaluate(() => scrollY);
  await tomas.click();
  await expect(page.getByRole("heading", { level: 1, name: "Tomas Hale" })).toBeVisible();
  // Its strip of parts (#176): a jump to Appears in, the focus on its heading; the way back still at the top.
  await page.getByRole("navigation", { name: "Parts of the entry" }).getByRole("button", { name: /^Appears in/ }).click();
  await expect(page.getByRole("region", { name: /^Appears in/ }).getByRole("heading", { name: /^Appears in/ })).toBeFocused();
  // Once the page has moved there: the jump scrolls smoothly unless the phone asks for less motion (Android's
  // animations off), and the heading has the focus at once, before the page is there.
  await expect.poll(() => page.locator("#index-entry > div").first().evaluate((e) => e.getBoundingClientRect().top), { message: "the way back at the top" }).toBe(0);
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(tomas).toBeFocused();
  expect(await page.evaluate(() => scrollY)).toBe(listTop);
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  step("the index: a type from its chips, an entry opened, a jump to Appears in, and Android's back to the list where it was");

  // The Theme picker (#190): a page on the phone, Study picked by touch, Android's back to leave it, kept.
  await page.getByRole("banner").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Theme…" }).click();
  const picker = page.getByRole("dialog", { name: "Theme" });
  await expect(picker).toContainText("the theme is kept on this phone");
  await picker.getByText("Study", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "study");
  const study = await page.evaluate(() => getComputedStyle(document.body).backgroundColor);
  expect(["rgb(243, 234, 215)", "rgb(32, 26, 19)"]).toContain(study);
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(picker).toHaveCount(0);
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Chapter text" })).toBeVisible();
  expect(await page.evaluate(() => getComputedStyle(document.body).backgroundColor)).toBe(study);
  await page.getByRole("banner").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Theme…" }).click();
  step("the Theme picker: a page on the phone, Study picked by touch and kept after a reload, Android's back to leave it");

  // A livelier theme (#276): Lagoon, its top bar teal (light or dark), and the book's bar at the foot when it shows.
  await picker.getByText("Lagoon", { exact: true }).click();
  await expect(page.locator("html")).toHaveAttribute("data-palette", "lagoon");
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(picker).toHaveCount(0);
  const background = (l: ReturnType<Page["locator"]>) => l.evaluate((el) => getComputedStyle(el).backgroundColor);
  const teal = ["rgb(10, 96, 89)", "rgb(14, 90, 83)"];
  expect(teal).toContain(await background(page.getByRole("banner")));
  const bookBar = page.getByRole("navigation", { name: "Book" });
  if (await bookBar.isVisible()) expect(teal).toContain(await background(bookBar));
  await page.getByRole("banner").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Theme…" }).click();
  step("Lagoon picked: the top bar and the book's bar teal");

  // Literata at Large (#192): the font read from the app itself, the writing that size; no interface size on a phone.
  await picker.getByRole("combobox", { name: "Writing font" }).selectOption("literata");
  await picker.getByRole("radiogroup", { name: "Writing size" }).getByText("Large", { exact: true }).click();
  await expect(picker.getByRole("radiogroup", { name: "Interface size" })).toHaveCount(0);
  await expect(picker).toContainText("The interface's size follows Android's own font size.");
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(picker).toHaveCount(0);
  const chapter = page.getByRole("textbox", { name: "Chapter text" });
  await expect(chapter).toHaveCSS("font-size", "21px");
  await expect(chapter).toHaveCSS("font-family", /^"?Literata/);
  await expect
    .poll(() => page.evaluate(async () => (await document.fonts.ready, [...document.fonts].some((f) => f.family.replace(/"/g, "") === "Literata" && f.status === "loaded"))))
    .toBe(true);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await page.getByRole("banner").getByRole("button", { name: "More" }).click();
  await page.getByRole("menuitem", { name: "Theme…" }).click();
  await picker.getByRole("button", { name: "Back to Paper" }).click();
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(page.locator("html")).not.toHaveAttribute("data-palette");
  await expect(chapter).toHaveCSS("font-size", "19px");
  step("Literata at Large: the font from the app itself, the writing that size, and back to today's");

  // Words selected in the novel, into an entry from Android's toolbar (#157).
  await page.getByRole("textbox", { name: "Chapter text" }).click();
  // On screen above the keyboard.
  await longPress(page, ".ghw-prose", "spine");
  await expect.poll(() => page.evaluate(() => getSelection()?.toString()), { timeout: 10_000, message: "the word selected" }).toBe("spine");
  await android!.wait({ text: "Copy" }, { timeout: 10_000 });
  const add = { text: "Add to an entry…" };
  if (!(await android!.wait(add, { timeout: 2_000 }).then(() => true, () => false))) await android!.tap({ desc: "More options" });
  await android!.tap(add);
  await expect(page.getByRole("dialog", { name: "Add to an entry" })).toContainText("spine");
  await page.keyboard.type("ada");
  await page.keyboard.press("Enter");
  await page.getByRole("dialog", { name: "Add to Ada Varn" }).getByRole("button", { name: "Add to your notes on Ada Varn" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Added to your notes on Ada Varn, from “The Station”." })).toBeVisible();
  let kept = "";
  // In the note about her (D20), which her notes were moved into.
  for (let i = 0; i < 40 && !kept; i++, await sleep(250)) kept = inApp("grep -l \"spine\" books/*/notes/ada-varn.md || true").trim();
  if (!kept) throw new Error("The words weren't saved to the note about Ada Varn.");
  step("words selected in a novel, added to an entry from Android's toolbar");

  // A picture into a note from the bar above the keyboard (#203): Picture, then Choose from your
  // photos, the photo described, resized and saved on the phone, then synced to GitHub.
  await page.goto(`${new URL(page.url()).origin}${new URL(page.url()).pathname.split("/").slice(0, 3).join("/")}/note/note_w1fben`);
  const noteText = page.getByRole("textbox", { name: "Note: What if Ben never sold the plans?" });
  await noteText.click();
  const writingBar = page.getByRole("toolbar", { name: "Writing" });
  await writingBar.getByRole("button", { name: "Picture" }).click();
  for (const button of await writingBar.getByRole("button").all()) if ((await button.boundingBox())!.height < 48) throw new Error("A button on the bar is smaller than a finger.");
  // The file chooser taken by Playwright, in place of Android's photo picker.
  // The app's own icon, a sketch's stand-in.
  const photo = readFileSync(join(repo, "packages/mobile/src-tauri/icons/128x128.png"));
  const chooser = page.waitForEvent("filechooser");
  await writingBar.getByRole("button", { name: "Choose from your photos" }).click();
  await (await chooser).setFiles({ name: "IMG_2041.png", mimeType: "image/png", buffer: photo });
  const insert = page.getByRole("dialog", { name: "Insert a picture" });
  await insert.getByLabel("Description").fill("A sketch of the toll house");
  await expect(insert.getByRole("button", { name: "Insert" })).toBeEnabled();
  await insert.getByRole("button", { name: "Insert" }).click();
  await expect(noteText.getByRole("img", { name: "A sketch of the toll house" })).toBeVisible();
  let pictured = "";
  for (let i = 0; i < 40 && !pictured; i++, await sleep(250)) pictured = inApp("grep -l \"a-sketch-of-the-toll-house\" books/varn/notes/what-if-ben-never-sold.md || true").trim();
  if (!pictured) throw new Error("The picture wasn't saved in the note on the phone.");
  step("a picture chosen from the photos into a note from the bar above the keyboard, saved on the phone");

  // The picture menu (#371): a finger held on the picture opens it as a sheet; Copy picture puts it on
  // Android's clipboard as an image, which Android's own Paste then puts back into the note.
  const sketch = noteText.getByRole("img", { name: "A sketch of the toll house" });
  await sketch.scrollIntoViewIfNeeded();
  const held = (await sketch.boundingBox())!;
  const touch = await page.context().newCDPSession(page);
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: held.x + held.width / 2, y: held.y + held.height / 2 }] });
  await sleep(800);
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  const pictureSheet = page.getByRole("dialog", { name: "A sketch of the toll house" });
  await pictureSheet.getByRole("button", { name: "Copy picture" }).click();
  await expect(page.getByRole("status").filter({ hasText: "Picture copied." })).toBeVisible();
  // The words, not the box's middle: the picture copied is selected there, with its toolbar on it.
  await noteText.locator("p").first().click();
  await page.keyboard.press("Control+End");
  adb("shell", "input", "keyevent", "KEYCODE_PASTE");
  const pasted = page.getByRole("dialog", { name: "Insert a picture" });
  await expect(pasted.getByLabel("Description")).toBeVisible();
  await pasted.getByRole("button", { name: "Cancel" }).click();
  step("a picture's menu by a long press, as a sheet; Copy picture, and Android's clipboard pastes it back as an image");

  // Take a photo (#282): the phone's camera app, not its photos (the webview opens the camera for
  // `capture` only when it can see a camera app). The emulator's camera takes it; Writer asks about it.
  // The caret after the words: the picture just put in is selected, and the bar has its actions then.
  await noteText.click();
  await page.keyboard.press("Control+End");
  await writingBar.getByRole("button", { name: "Picture" }).click();
  await writingBar.getByRole("button", { name: "Take a photo" }).click();
  for (let i = 0; i < 40 && top() === PACKAGE; i++) await sleep(250);
  const camera = top();
  writeFileSync(join(tmp, "..", "camera.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
  if (!camera || camera === PACKAGE || /documentsui|photopicker|providers\.media/.test(camera)) throw new Error(`Take a photo opened ${camera}, not the camera.`);
  await shoot(android!);
  for (let i = 0; i < 40 && top() !== PACKAGE; i++) await sleep(250);
  const photoDialog = page.getByRole("dialog", { name: "Insert a picture" });
  await photoDialog.getByLabel("Description").fill("The river from the bridge");
  await expect(photoDialog.getByRole("button", { name: "Insert" })).toBeEnabled();
  await photoDialog.getByRole("button", { name: "Insert" }).click();
  await expect(noteText.getByRole("img", { name: "The river from the bridge" })).toBeVisible();
  let photographed = "";
  for (let i = 0; i < 40 && !photographed; i++, await sleep(250)) photographed = inApp("ls books/varn/images/ | grep the-river-from-the-bridge || true").trim();
  if (!photographed) throw new Error("The photo wasn't saved in the book's images on the phone.");
  step(`a photo taken with the camera (${camera}) into a note from the bar, saved on the phone`);

  // The Pictures page (#374, #375): the note's two pictures as thumbnails, made in the page and kept in the
  // app's cache folder, not the book; one opened large and swiped to the other.
  const noteUrl = page.url();
  const novelPath = new URL(noteUrl).pathname.split("/").slice(0, 3).join("/");
  await page.goto(`http://tauri.localhost${novelPath}/pictures`);
  const grid = page.getByRole("list", { name: "Pictures", exact: true });
  for (const name of ["The river from the bridge", "A sketch of the toll house"]) {
    await expect.poll(() => grid.getByRole("button", { name }).locator("img").evaluate((img: HTMLImageElement) => img.complete && img.naturalWidth > 0)).toBe(true);
  }
  let thumbs = 0;
  for (let i = 0; i < 40 && thumbs < 2; i++, await sleep(250)) thumbs = Number(inApp("find . -path \"*cache/thumbnails*\" -name \"*.jpg\" | wc -l").trim());
  if (thumbs < 2) throw new Error(`The thumbnails weren't kept in the app's cache (${thumbs}).`);
  if (inApp("find books/varn -path \"*thumbnails*\" | head -1").trim()) throw new Error("A thumbnail was written into the book.");
  const first = grid.getByRole("button").first();
  const viewer = page.getByRole("dialog", { name: (await first.getAttribute("aria-label")) ?? (await first.innerText()) });
  await first.click();
  await expect(viewer.getByText(/^1 of \d+$/)).toBeVisible();
  const across = (await viewer.boundingBox())!;
  const y = across.y + across.height / 2;
  await touch.send("Input.dispatchTouchEvent", { type: "touchStart", touchPoints: [{ x: across.x + across.width * 0.8, y }] });
  for (let i = 1; i <= 6; i++) await touch.send("Input.dispatchTouchEvent", { type: "touchMove", touchPoints: [{ x: across.x + across.width * (0.8 - i * 0.1), y }] });
  await touch.send("Input.dispatchTouchEvent", { type: "touchEnd", touchPoints: [] });
  await expect(page.getByRole("dialog").getByText(/^2 of \d+$/)).toBeVisible();
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.goto(noteUrl);
  await expect(noteText.getByRole("img", { name: "The river from the bridge" })).toBeVisible();
  step("the Pictures page: the note's pictures as thumbnails kept in the app's cache, not the book; one opened large and swiped to the next");

  // The note colored from its sheet (#228): its page takes the color, its file the one line. Android's
  // back closes the sheet, then the note, for the gallery, filtered by the color from its sheet (#226).
  // Hidden from a screen reader while the sheet is over it, so found all the same.
  const theNote = page.getByRole("dialog", { name: "What if Ben never sold the plans?", includeHidden: true });
  await theNote.getByRole("button", { name: "Color: none" }).click();
  await page.getByRole("dialog", { name: "Color" }).getByRole("radio", { name: "Teal" }).click();
  await expect(theNote).toHaveClass(/bg-note-teal/);
  let colored = "";
  for (let i = 0; i < 40 && !colored; i++, await sleep(250)) colored = inApp("grep -l \"^color: teal$\" books/varn/notes/what-if-ben-never-sold.md || true").trim();
  if (!colored) throw new Error("The note's color wasn't saved on the phone.");
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(page.getByRole("dialog", { name: "Color" })).toHaveCount(0);
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(page.getByRole("dialog")).toHaveCount(0);
  await page.getByRole("button", { name: "Sort and filter" }).click();
  const filterSheet = page.getByRole("dialog", { name: "Sort and filter" });
  await filterSheet.getByRole("radiogroup", { name: "Color" }).getByRole("radio", { name: "Teal" }).click();
  await filterSheet.getByRole("button", { name: "Show 1 note" }).click();
  await expect(page.getByRole("list", { name: "Notes" }).getByRole("listitem")).toHaveCount(1);
  await page.getByRole("button", { name: "Remove the filter: Teal" }).click();
  step("a note colored from its sheet, its page in the color and the line in its file; the gallery filtered by it from Sort and filter");

  await page.getByRole("button", { name: /^Sync: / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let onGitHub = false;
  for (let i = 0; i < 80 && !onGitHub; i++, await sleep(250)) onGitHub = git(varn, "ls-tree", "-r", "--name-only", "main").split("\n").some((f) => /^images\/a-sketch-of-the-toll-house\.(png|jpg)$/.test(f));
  if (!onGitHub) throw new Error("The picture didn't reach GitHub.");
  step("the picture and the note's color synced to GitHub");

  // A board by touch (#210): its card dragged by a finger, as Android's own touch sends it, goes where
  // it's let go; its line in the board's file, and only that, changed on the phone and, synced, on GitHub.
  const bookPath = new URL(page.url()).pathname.replace(/^(\/novels\/[^/]+).*/, "$1");
  await page.goto(`http://tauri.localhost${bookPath}/boards/board_t0llhs`);
  await expect(page.getByRole("heading", { level: 1, name: "The Toll House" })).toBeVisible();
  const boardCard = page.locator(".react-flow__node").first();
  await expect(boardCard).toBeVisible();
  await sleep(500);
  let view: ReturnType<typeof androidUi>[number] | undefined;
  for (let i = 0; i < 6 && !view; i++) {
    view = androidUi().find((n) => n.cls === "android.webkit.WebView");
    if (!view) await sleep(500);
  }
  view ??= webviewAt;
  if (!view) throw new Error("Android's screen shows no webview to drag on.");
  const cardBox = (await boardCard.boundingBox())!;
  const dpr = await page.evaluate(() => devicePixelRatio);
  const [fromX, fromY] = [Math.round(view.x1 + (cardBox.x + cardBox.width / 2) * dpr), Math.round(view.y1 + (cardBox.y + cardBox.height / 2) * dpr)];
  adb("shell", "input", "swipe", String(fromX), String(fromY), String(fromX + 150), String(fromY + 120), "800");
  const boardOnPhone = () => inApp(`cat books/varn/${TOLL_HOUSE}`);
  let placedOnPhone = "";
  for (let i = 0; i < 40 && !placedOnPhone; i++, await sleep(250)) placedOnPhone = /at: \[ 0, 0 \]/.test(boardOnPhone()) ? "" : boardOnPhone();
  if (!placedOnPhone) throw new Error("The card dragged on the board wasn't moved in its file on the phone.");
  const [, cardX, cardY] = (/at: \[\s*(-?\d+),\s*(-?\d+)\s*\], size: \[ 252, 300 \]/.exec(placedOnPhone) ?? []).map(Number);
  if (!(cardX! > 0 && cardY! > 0)) throw new Error(`The card wasn't moved right and down:\n${placedOnPhone}`);
  await page.getByRole("button", { name: /^Sync: / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let boardSynced = false;
  for (let i = 0; i < 80 && !boardSynced; i++, await sleep(250)) boardSynced = git(varn, "show", `main:${TOLL_HOUSE}`) === placedOnPhone;
  if (!boardSynced) throw new Error("The board's moved card didn't reach GitHub.");
  const changed = git(varn, "log", "--format=", "--numstat", "main", "--", TOLL_HOUSE).trim().split("\n")[0];
  if (changed !== `1\t1\t${TOLL_HOUSE}`) throw new Error(`The board's file changed more than its card's line: ${changed}`);
  step("a board's card dragged by touch: its one line changed on the phone, and synced to GitHub");

  // Shared from another app (#204, #205), as Android's share sheet sends it: a picture from the
  // phone's photos, then a link with its words, each to Save to Writer, into the novel, offline.
  // The picture behind the app's own FileProvider (its cache), standing in for a photos app's: one
  // that grants Writer reading it, which a share from adb's shell can't.
  adb("push", "-q", join(repo, "packages/mobile/src-tauri/icons/128x128.png"), "/data/local/tmp/toll-house.png");
  inApp("mkdir -p cache && cp /data/local/tmp/toll-house.png cache/toll-house.png");
  adb("shell", "svc", "wifi", "disable");
  adb("shell", "svc", "data", "disable");
  adb("shell", "am", "start", "-a", "android.intent.action.SEND", "-t", "image/png", "--grant-read-uri-permission", "--eu", "android.intent.extra.STREAM", `content://${PACKAGE}.fileprovider/my_cache_images/toll-house.png`, "-n", `${PACKAGE}/.MainActivity`);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await expect(page.getByRole("combobox", { name: "Book" }).locator("option:checked")).toHaveText("The Bridge at Varn");
  // Only the title asked for: a picture alone has none to start with. Its description is optional.
  await page.getByRole("textbox", { name: "Title" }).fill("The toll house");
  await page.getByRole("button", { name: "Save as a new note" }).click();
  await expect(page.getByRole("textbox", { name: "Note: The toll house" })).toBeVisible();
  adb("shell", "am", "start", "-a", "android.intent.action.SEND", "-t", "text/plain", "--es", "android.intent.extra.TEXT", "'Toll houses of the valley https://example.com/tolls'", "-n", `${PACKAGE}/.MainActivity`);
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await page.getByRole("radio", { name: "Add to a note…" }).click();
  await page.getByRole("searchbox", { name: "Search the notes" }).fill("toll house");
  await page.getByRole("radio", { name: /The toll house/ }).click();
  await page.getByRole("button", { name: "Add to the note" }).click();
  await expect(page.getByRole("textbox", { name: "Note: The toll house" })).toContainText("Toll houses of the valley");
  const tollHouse = inApp("cat books/varn/notes/the-toll-house.md");
  if (!/!\[The toll house\]\(\/images\/the-toll-house\.png\)/.test(tollHouse) || !tollHouse.includes("Toll houses of the valley <https://example.com/tolls>")) throw new Error(`The shares weren't written into the note: ${tollHouse}`);
  if (inApp("ls files/shared 2>/dev/null || true").trim()) throw new Error("What was shared is still kept after it was written.");
  adb("shell", "svc", "wifi", "enable");
  adb("shell", "svc", "data", "enable");
  // The book's page, for its Sync.
  await page.goto(`${new URL(page.url()).origin}${new URL(page.url()).pathname.split("/").slice(0, 3).join("/")}`);
  await page.getByRole("button", { name: /^Sync: / }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let sharedOnGitHub = false;
  for (let i = 0; i < 80 && !sharedOnGitHub; i++, await sleep(250)) sharedOnGitHub = git(varn, "ls-tree", "-r", "--name-only", "main").split("\n").includes("notes/the-toll-house.md");
  if (!sharedOnGitHub) throw new Error("The note made of what was shared didn't reach GitHub.");
  step("shared from another app offline: a picture made a new note, a link added to it, both synced to GitHub once back online");

  // A YouTube link shared online (#229): its video's picture fetched as it's saved, first in the
  // note, and on its card with the link's site; a video with no picture saved at once without one.
  const shareVideo = (id: string, title: string) => adb("shell", "am", "start", "-a", "android.intent.action.SEND", "-t", "text/plain", "--es", "android.intent.extra.TEXT", `'https://youtu.be/${id}?si=x'`, "--es", "android.intent.extra.SUBJECT", `'${title}'`, "-n", `${PACKAGE}/.MainActivity`);
  shareVideo(VIDEO, "Riveting a truss bridge");
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await expect(page.getByText("The video's picture is fetched from YouTube as it's saved")).toBeVisible();
  await page.getByRole("button", { name: "Save as a new note" }).click();
  await expect(page.getByRole("textbox", { name: "Note: Riveting a truss bridge" })).toBeVisible();
  const riveting = inApp("cat books/varn/notes/riveting-a-truss-bridge.md");
  if (!/---\n\n!\[Riveting a truss bridge\]\(\/images\/riveting-a-truss-bridge\.(png|jpg)\)\n\n\[Riveting a truss bridge\]\(https:\/\/youtu\.be\/AAAAAAAAAAA\?si=x\)\n$/.test(riveting)) throw new Error(`The video's picture isn't first in its note: ${riveting}`);
  shareVideo("BBBBBBBBBBB", "A video with no picture");
  await expect(page.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await page.getByRole("button", { name: "Save as a new note" }).click();
  await expect(page.getByRole("textbox", { name: "Note: A video with no picture" })).toBeVisible();
  const noPicture = inApp("cat books/varn/notes/a-video-with-no-picture.md");
  if (noPicture.includes("![")) throw new Error(`A video with no picture was given one: ${noPicture}`);
  await page.goto(`${new URL(page.url()).origin}${new URL(page.url()).pathname.split("/").slice(0, 3).join("/")}/notes`);
  const videoCard = page.getByRole("link", { name: /^youtu\.be ?Riveting a truss bridge/ });
  await expect(videoCard.locator("img")).toBeVisible();
  step("a YouTube link shared online: its video's picture first in the note and on its card; a video with no picture saved without one");

  // Typing, then the app killed before the autosave lands; opened again, the text is there and saved.
  const todaysEntry = async (p: Page) => {
    await p.goto("http://tauri.localhost/");
    await p.getByRole("list", { name: "Books" }).getByRole("link", { name: /Days/ }).click();
    await p.keyboard.press("Control+k");
    const palette = p.getByRole("dialog", { name: "Command palette" });
    await palette.getByRole("combobox").fill("today's entry");
    await palette.getByRole("option", { name: "Today's entry" }).click();
    return p.getByRole("textbox", { name: /^Entry text: / }).first();
  };
  await (await todaysEntry(page)).click();
  await page.keyboard.press("Control+End");
  await page.keyboard.type(" Typed as Android closed the app.");
  // Killed past the editor's pause (300 ms), well inside the autosave interval (2 s). A backgrounded
  // app that Android kills has had its page hidden first, which hands the editor's text on at once.
  await sleep(1000);
  adb("shell", "am", "force-stop", PACKAGE);
  if (inApp("grep -rl \"closed the app\" books/days/entries/*/*/*.md || true").trim()) throw new Error("The text was saved before the app was killed: nothing to recover.");
  // Playwright lets go of the killed app's webview before it's asked for the new one's.
  const killed = android;
  // Writer's: another app's webview (the Google app's search, on the emulator) may be there too.
  await expect.poll(() => killed.webViews().filter((w) => w.pkg() === PACKAGE).length).toBe(0);
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  const again: Page = await (await android.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  await expect(await todaysEntry(again)).toContainText("Typed as Android closed the app.");
  let recovered = "";
  for (let i = 0; i < 40 && !recovered; i++, await sleep(250)) recovered = inApp("grep -rl \"Typed as Android closed the app.\" books/days/entries/*/*/*.md || true").trim();
  if (!recovered) throw new Error("The recovered text wasn't saved.");
  step("killed mid-sentence: reopened, the text was there and saved");

  // Books on the phone (#98): taken off the shelf, a book is offered under On this phone, to add
  // back or delete; deleted, its folder is gone from the app's storage.
  await again.goto("http://tauri.localhost/");
  const bookMenu = (title: string) => again.getByRole("button", { name: `More for “${title}”` }).click();
  await bookMenu("The Bridge at Varn");
  await again.getByRole("menuitem", { name: "Remove from library…" }).click();
  await expect(again.getByRole("alertdialog")).toContainText("It stays on this phone, under On this phone below the shelf");
  await again.getByRole("alertdialog").getByRole("button", { name: "Remove" }).click();
  const onPhone = again.getByRole("list", { name: "On this phone" });
  await expect(onPhone).toContainText("The Bridge at Varn");
  await onPhone.getByRole("button", { name: "Add “The Bridge at Varn” back to the shelf" }).click();
  await expect(again.getByRole("list", { name: "Books" }).getByRole("link", { name: /The Bridge at Varn/ })).toBeVisible();
  const varnHere = () => inApp("ls books").split(/\s+/).includes("varn");
  if (!varnHere()) throw new Error("The novel's folder isn't in the app's storage.");
  await bookMenu("The Bridge at Varn");
  await again.getByRole("menuitem", { name: "Delete the book…" }).click();
  await expect(again.getByRole("alertdialog")).toContainText("The copy on GitHub stays");
  await again.getByRole("alertdialog").getByRole("button", { name: "Delete the book" }).click();
  await expect(again.getByRole("status").filter({ hasText: "Deleted “The Bridge at Varn” from this phone." })).toBeVisible();
  if (varnHere()) throw new Error("The deleted novel's folder is still in the app's storage.");
  step("books on the phone: one taken off the shelf offered to add back, and one deleted, folder and all");

  // Dictate from the shelf, then the phone put away (#254, #262): the notification asked for in
  // Writer's words; with the app behind, it goes on listening in a microphone service, the app
  // keeping each phrase in the dictation's file; Pause from the notification stops it, and back in
  // front the page has every word. Killed while listening behind, every phrase kept is waiting on the
  // shelf. And the launcher's Dictate opens straight into listening.
  await again.goto("http://tauri.localhost/");
  await again.getByRole("button", { name: "Add", exact: true }).click();
  await again.getByRole("dialog", { name: "Add", exact: true }).getByRole("button", { name: "Dictate", exact: true }).click();
  const shelfDictation = again.getByRole("region", { name: "Dictation" });
  await expect(shelfDictation).toContainText("Listening…", { timeout: 30_000 });
  // The notification, asked for in Writer's words the first time it listens, then Android's prompt.
  // (Granted here rather than tapped: the listening page's clock keeps Android's UI dump from
  // settling while its prompt is up.)
  const allowNote = again.getByRole("status").filter({ hasText: "Allow Writer's notification" });
  await expect(allowNote.getByRole("button", { name: "Allow notifications" })).toBeVisible();
  adb("shell", "pm", "grant", PACKAGE, "android.permission.POST_NOTIFICATIONS");
  await allowNote.getByRole("button", { name: "Not now" }).click();
  adb("shell", "input", "keyevent", "KEYCODE_HOME");
  const service = () => /DictationService[\s\S]*isForeground=true/.test(adb("shell", "dumpsys", "activity", "services", PACKAGE));
  await expect.poll(service, { timeout: 10_000, message: "the microphone service running behind" }).toBe(true);
  const keptNow = () => inApp("cat config/dictations/*.md 2>/dev/null || true");
  await expect.poll(keptNow, { timeout: 60_000, message: "the phrases kept by the app while it's behind" }).toMatch(/away from home/i);
  // Pause from the notification: Playwright let go of the device first (its connection holds the UI
  // automation that reads the shade), and the shade opened each time it's looked in.
  await android!.close();
  adb("shell", "am", "force-stop", "com.microsoft.playwright.androiddriver");
  await pressInShade("Dictating", /^pause$/i);
  await expect.poll(service, { timeout: 10_000, message: "the service stopped by Pause" }).toBe(false);
  adb("shell", "cmd", "statusbar", "collapse");
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  android = await attach();
  const onShelf: Page = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  const shelfWords = onShelf.getByRole("textbox", { name: "Dictation" });
  await expect(shelfWords).toContainText(/kinder to her than ever/i, { timeout: 20_000 });
  await expect(shelfWords).toContainText(/away from home/i);
  await expect(onShelf.getByRole("region", { name: "Dictation" })).toContainText("Paused");
  step("dictated from the shelf with the app behind: the service kept it listening, the app kept each phrase, Pause from the notification, every word there on return");

  await onShelf.getByRole("button", { name: "Go on" }).click();
  await expect(onShelf.getByRole("region", { name: "Dictation" })).toContainText("Listening…", { timeout: 30_000 });
  adb("shell", "input", "keyevent", "KEYCODE_HOME");
  await expect.poll(service, { timeout: 10_000 }).toBe(true);
  const before = keptNow().split(/kinder to her than ever/i).length;
  await expect.poll(() => keptNow().split(/kinder to her than ever/i).length, { timeout: 60_000, message: "heard again behind" }).toBeGreaterThan(before);
  adb("shell", "am", "force-stop", PACKAGE);
  await expect.poll(() => android!.webViews().filter((w) => w.pkg() === PACKAGE).length).toBe(0);
  adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
  let back: Page = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  const waitingHere = back.getByRole("region", { name: /^Waiting to be placed/ });
  await expect(waitingHere).toContainText(/kinder to her than ever/i, { timeout: 30_000 });
  const words = Number(/words: (\d+)/.exec(keptNow())?.[1]);
  await expect(waitingHere).toContainText(`${words} words`);
  step("killed while listening behind: every phrase the app kept is waiting on the shelf");

  adb("shell", "am", "start", "-a", "io.github.heffrey78.writer.DICTATE", "-n", `${PACKAGE}/${PACKAGE}.MainActivity`);
  await expect(back.getByRole("region", { name: "Dictation" })).toContainText("Listening…", { timeout: 30_000 });
  await expect(back.getByRole("textbox", { name: "Dictation" })).toContainText(/kinder to her than ever/i, { timeout: 30_000 });
  await back.getByRole("button", { name: "Done: choose where it goes" }).click();
  await expect(back.getByRole("heading", { level: 1, name: "Where do these words go?" })).toBeVisible({ timeout: 20_000 });
  step("the launcher's Dictate: straight into listening; Done asks where it goes");

  // Arcs on the phone (#285): the campaign cloned; an arc made elsewhere, with a session, synced in;
  // then one added on the phone, with nothing in it yet. Each in the dropdown, its sessions in it.
  await back.goto("http://tauri.localhost/");
  await back.getByRole("button", { name: "Add", exact: true }).click();
  await back.getByRole("dialog", { name: "Add", exact: true }).getByRole("button", { name: "Clone from GitHub" }).click();
  const cloning = back.getByRole("dialog", { name: "Clone from GitHub" });
  await cloning.getByRole("button", { name: /^ada\/camp/ }).click();
  await cloning.getByRole("button", { name: "Clone", exact: true }).click();
  await expect(back).toHaveTitle("The Drowned Bell · Writer", { timeout: 60_000 });
  git(campSeed, "pull", "-q", camp, "main");
  const thaw = join(campSeed, "sessions/02-the-thaw");
  mkdirSync(join(thaw, "01-session-3"), { recursive: true });
  writeFileSync(join(thaw, "_arc.yaml"), "id: arc_th4w00\ntitle: The Thaw\nsessions: [ses_thr003]\n");
  writeFileSync(join(thaw, "01-session-3/_session.yaml"), "id: ses_thr003\ntitle: Session 3\nstatus: planned\nscenes: []\n");
  writeFileSync(join(campSeed, "sessions/_order.yaml"), "arcs: [arc_be11ab, arc_th4w00]\n");
  git(campSeed, "add", "-A");
  git(campSeed, "commit", "-q", "-m", "The Thaw");
  git(campSeed, "push", "-q", camp, "main");
  await back.getByRole("button", { name: /^Sync: / }).click();
  await back.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let thawed = "";
  for (let i = 0; i < 80 && !thawed; i++, await sleep(250)) thawed = inApp("ls books/*/sessions/02-the-thaw/_arc.yaml 2>/dev/null || true").trim();
  if (!thawed) throw new Error("The arc made elsewhere didn't arrive.");
  await back.keyboard.press("Escape");
  const goToButton = back.getByRole("banner").getByRole("button", { name: /go to a scene$/ });
  const goToDialog = back.getByRole("dialog", { name: "Go to a scene" });
  await goToButton.click();
  await expect(goToDialog.getByRole("list", { name: "The Thaw" }).getByRole("button", { name: /^Session 3/ })).toBeVisible();
  await expect(goToDialog.getByRole("list", { name: "The Drowned Bell" }).getByRole("button", { name: /^Session 2/ })).toBeVisible();
  await goToDialog.getByRole("button", { name: "New arc" }).click();
  const arcName = back.getByRole("dialog", { name: "New arc" });
  await arcName.getByRole("textbox").fill("Lake Living");
  await arcName.getByRole("button", { name: "Add arc" }).click();
  await expect(goToDialog.getByRole("list", { name: "Lake Living" })).toBeVisible();
  await expect(goToDialog.getByRole("list", { name: "Lake Living" }).getByRole("button", { name: "New session in Lake Living" })).toBeVisible();
  await expect(goToDialog.getByRole("list", { name: "The Thaw" }).getByRole("button", { name: /^Session 3/ })).toBeVisible();
  writeFileSync(join(tmp, "..", "arcs.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
  step("arcs on the phone: one synced in from elsewhere with its session, one added on the phone with none yet, both in the dropdown");

  // What's due now on the phone's shelf (#308): a to-do made on the desktop, synced in; ticked in the
  // shelf's Today row on the phone's own date; synced, and the tick is on the desktop.
  await back.keyboard.press("Escape");
  const phoneToday = adb("shell", "date", "+%F").trim();
  git(campSeed, "pull", "-q", camp, "main");
  mkdirSync(join(campSeed, "tasks"), { recursive: true });
  writeFileSync(join(campSeed, "tasks/read-the-notes.md"), `---\nid: task_n0tes0\ntitle: Read the notes\ndue: ${phoneToday}\nrepeat: daily\n---\n`);
  git(campSeed, "add", "-A");
  git(campSeed, "commit", "-q", "-m", "Read the notes");
  git(campSeed, "push", "-q", camp, "main");
  await back.getByRole("button", { name: /^Sync: / }).click();
  await back.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let noted = "";
  for (let i = 0; i < 80 && !noted; i++, await sleep(250)) noted = inApp("ls books/*/tasks/read-the-notes.md 2>/dev/null || true").trim();
  if (!noted) throw new Error("The to-do made on the desktop didn't arrive.");
  await back.keyboard.press("Escape");
  await back.goto("http://tauri.localhost/");
  await expect(back.getByRole("list", { name: "Books" }).getByRole("link", { name: /^The Drowned Bell/ })).toHaveAccessibleDescription("1 to-do before the next session");
  const dueToday = back.getByRole("region", { name: "Today", exact: true });
  await dueToday.getByRole("checkbox", { name: "Read the notes" }).click();
  await expect(back.getByRole("status").filter({ hasText: "Ticked “Read the notes”." })).toBeAttached();
  const tick = `- { task: task_n0tes0, on: ${phoneToday} }`;
  let ticked = "";
  for (let i = 0; i < 80 && !ticked; i++, await sleep(250)) ticked = inApp(`grep -lF -e "${tick}" books/*/tasks/_done.yaml 2>/dev/null || true`).trim();
  if (!ticked) throw new Error("The tick isn't in the campaign's log on the phone.");
  if (await back.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("The shelf scrolls sideways.");
  writeFileSync(join(tmp, "..", "shelf-today.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
  await back.getByRole("list", { name: "Books" }).getByRole("link", { name: /^The Drowned Bell/ }).click();
  await expect(back).toHaveTitle("The Drowned Bell · Writer");
  await back.getByRole("button", { name: /^Sync: / }).click();
  await back.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let pushedTick = false;
  for (let i = 0; i < 120 && !pushedTick; i++, await sleep(250)) {
    try {
      pushedTick = execFileSync("git", ["--git-dir", camp, "show", "main:tasks/_done.yaml"], { encoding: "utf8", stdio: ["ignore", "pipe", "ignore"] }).includes(tick);
    } catch {
      // Not there yet.
    }
  }
  if (!pushedTick) throw new Error("The tick didn't reach GitHub.");
  git(campSeed, "pull", "-q", camp, "main");
  if (!readFileSync(join(campSeed, "tasks/_done.yaml"), "utf8").includes(tick)) throw new Error("The tick isn't on the desktop after its sync.");
  step("a to-do made on the desktop, ticked in the phone's Today row on its own date, and the tick on the desktop after a sync");

  // Quick add (#366): on the campaign's To do, offline, a to-do added by touch from the line, its day
  // from its word; the line kept for the next. Synced to GitHub once the network is back.
  const campPath = /^\/novels\/[^/]+/.exec(new URL(back.url()).pathname)![0];
  adb("shell", "svc", "wifi", "disable");
  adb("shell", "svc", "data", "disable");
  await back.goto(`http://tauri.localhost${campPath}/tasks`);
  await expect(back.getByRole("heading", { level: 1, name: "To do" })).toBeVisible();
  const quickLine = back.getByRole("textbox", { name: "Add a to-do" });
  await quickLine.click();
  await quickLine.fill("Ask about the bell tomorrow");
  await expect(back.getByText("Due tomorrow", { exact: true })).toBeVisible();
  await back.getByRole("button", { name: "Add", exact: true }).click();
  await expect(back.getByRole("status").filter({ hasText: "Added “Ask about the bell”, due tomorrow." })).toBeAttached();
  await expect(quickLine).toBeFocused();
  await expect(quickLine).toHaveValue("");
  await expect(back.getByRole("link", { name: "Ask about the bell" })).toBeVisible();
  const phoneTomorrow = new Date(Date.parse(`${phoneToday}T00:00:00Z`) + 86_400_000).toISOString().slice(0, 10);
  const asked = inApp("cat books/*/tasks/ask-about-the-bell.md 2>/dev/null || true");
  if (!asked.includes("title: Ask about the bell\n") || !asked.includes(`due: ${phoneTomorrow}\n`)) throw new Error(`The quick add wasn't written as its own file, due tomorrow: ${asked}`);
  if (await back.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("To do scrolls sideways.");
  adb("shell", "svc", "wifi", "enable");
  adb("shell", "svc", "data", "enable");
  await back.getByRole("button", { name: /^Sync: / }).click();
  await back.getByRole("dialog").getByRole("button", { name: "Sync now" }).click();
  let pushedAsk = false;
  for (let i = 0; i < 120 && !pushedAsk; i++, await sleep(250)) pushedAsk = git(camp, "ls-tree", "-r", "--name-only", "main").split("\n").includes("tasks/ask-about-the-bell.md");
  if (!pushedAsk) throw new Error("The to-do added offline didn't reach GitHub.");
  await back.keyboard.press("Escape");
  step("quick add offline on the phone's To do: by touch, its day from its word, the line kept; synced to GitHub once back online");

  // A list on an entry's page (#391): one added to the faction by Add a link…, by touch, and given a role on its row.
  await back.goto(`http://tauri.localhost${campPath}/bible/fac_t1de00`);
  const choir = back.getByRole("region", { name: "The Tide Choir" });
  await choir.getByRole("button", { name: "Add a link…" }).click();
  const linking = back.getByRole("dialog", { name: "Add a link to The Tide Choir" });
  await linking.getByRole("combobox", { name: "Kind of link" }).selectOption({ label: "Singers" });
  await linking.getByRole("button", { name: /^With/ }).click();
  await back.getByRole("option", { name: "Voss" }).click();
  await linking.getByRole("button", { name: "Add link" }).click();
  await expect(linking).toBeHidden();
  await choir.getByRole("button", { name: "Edit singers" }).click();
  const singers = choir.getByRole("list", { name: "Singers" });
  await singers.getByRole("combobox", { name: "Role of “Voss”" }).selectOption("leader");
  if (await back.evaluate(() => document.documentElement.scrollWidth > innerWidth)) throw new Error("The singers' rows scroll sideways.");
  await choir.getByRole("button", { name: "Save" }).click();
  await expect(choir.getByRole("region", { name: "Links" })).toContainText("Voss (leader)");
  let joined = "";
  for (let i = 0; i < 40 && !joined.includes("role: leader"); i++, await sleep(250)) joined = inApp("cat books/*/codex/factions/tide-choir.md 2>/dev/null || true");
  if (!/^ {2}singers:\n {4}- (?:\{ id: npc_v0ss01, role: leader \}|id: npc_v0ss01\n {6}role: leader)\n/m.test(joined)) throw new Error(`The singer and role weren't written to the faction: ${joined}`);
  step("a link added by touch on a faction's page and given a role on its row, written to the faction's file");

  // Reminders (#313): a task in the campaign reminds at its time with the app killed; Done there
  // keeps the tick on the phone, and the next open writes it into the book. Snooze arms it again in
  // ten minutes. A new zone moves a reminder of the phone's own clock, and not a zoned one's; a
  // reboot arms it again, all without the page.
  const campId = decodeURIComponent(/\/novels\/([^/]+)/.exec(back.url())![1]!);
  const deviceZone = adb("shell", "getprop", "persist.sys.timezone").trim() || "UTC";
  const deviceNow = () => Number(adb("shell", "date", "+%s").trim()) * 1000;
  const wallIn = (instant: number, zone: string) => {
    const p = Object.fromEntries(new Intl.DateTimeFormat("en-US", { timeZone: zone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit" }).formatToParts(new Date(instant)).map((x) => [x.type, x.value]));
    return { day: `${p.year}-${p.month}-${p.day}`, time: `${p.hour}:${p.minute}` };
  };
  const armed = () => JSON.parse(inApp("cat files/reminders/armed.json")) as { at: number | null; exact: boolean; zone: string; when: number };
  /** A task made in the campaign as the page makes one, and the page told, as its API tells it. */
  const newTask = async (fields: Record<string, unknown>) => {
    const made = await back.evaluate(
      async ([book, fields]) => {
        const res = await fetch(`/api/novels/${encodeURIComponent(book)}/tasks`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(fields) });
        dispatchEvent(new Event("writer-tasks-changed"));
        return (await res.json()) as { id: string };
      },
      [campId, fields] as const,
    );
    return made.id;
  };
  /** The notification titled `title` in the shade, and its button `button` pressed (Playwright let go of the device first). */
  const pressInNotification = async (title: string, button: RegExp) => {
    await expect.poll(() => adb("shell", "dumpsys", "notification", "--noredact").includes(`android.title=String (${title})`), { timeout: 240_000, message: `the notification “${title}”` }).toBe(true);
    await pressInShade(title, button);
    adb("shell", "cmd", "statusbar", "collapse");
  };
  const killBehind = async () => {
    await android!.close();
    adb("shell", "am", "force-stop", "com.microsoft.playwright.androiddriver");
    adb("shell", "input", "keyevent", "KEYCODE_HOME");
    await sleep(1000);
    // Killed as Android kills an app behind when it wants the memory, not force-stopped (which would
    // cancel its alarms too). `am kill` leaves an app it doesn't think idle; the app's own user may kill it.
    const pid = adb("shell", `pidof ${PACKAGE} || true`).trim();
    if (pid) inApp(`kill -9 ${pid}`);
    await expect.poll(() => adb("shell", `pidof ${PACKAGE} || true`).trim(), { timeout: 10_000, message: "the app killed" }).toBe("");
    // Android hears of it a moment later: until then, what opens the app goes to the one that died.
    await sleep(1000);
  };
  const reopen = async () => {
    adb("shell", "monkey", "-p", PACKAGE, "-c", "android.intent.category.LAUNCHER", "1");
    android = await attach();
    return (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  };

  const soon = wallIn(deviceNow() + 150_000, deviceZone);
  const bell = await newTask({ title: "Ring the bell", due: soon.day, at: soon.time, remind: "at the time" });
  const bellAt = toInstant(`${soon.day}T${soon.time}`, deviceZone);
  await expect.poll(() => armed().at, { message: "the reminder armed, inexact" }).toBe(bellAt);
  if (armed().exact) throw new Error("Reminders are on the minute before the writer asked.");
  // On the minute, as the writer would ask for it, with exact alarms allowed as Android's settings allow them.
  adb("shell", "appops", "set", PACKAGE, "SCHEDULE_EXACT_ALARM", "allow");
  await back.evaluate(() => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__.invoke("reminders", { op: "reminderTiming", args: { exact: true } }));
  await expect.poll(() => armed().exact, { message: "the reminder armed on the minute" }).toBe(true);
  await killBehind();
  await pressInNotification("To do: Ring the bell", /^done$/i);
  await expect.poll(() => inApp("cat config/pending-ticks/*.json 2>/dev/null || true"), { message: "Done's tick kept on the phone" }).toContain(`"task":"${bell}"`);
  await expect.poll(() => adb("shell", "dumpsys", "notification", "--noredact").includes("android.title=String (Done: Ring the bell)"), { message: "the notification saying Done" }).toBe(true);
  back = await reopen();
  await expect.poll(() => inApp(`grep -l "status: done" books/*/tasks/*.md 2>/dev/null || true`), { timeout: 30_000, message: "the tick written into the book on the next open" }).toMatch(/ring-the-bell\.md/);
  await expect.poll(() => inApp("ls config/pending-ticks 2>/dev/null || true").trim(), { message: "the kept tick let go" }).toBe("");
  step("a reminder with the app killed: in the kind's words, Done from the notification kept on the phone, and written into the book on the next open");

  const later = wallIn(deviceNow() + 150_000, deviceZone);
  const lanterns = await newTask({ title: "Light the lanterns", due: later.day, at: later.time, remind: "at the time" });
  await expect.poll(() => armed().at, { message: "the second reminder armed" }).toBe(toInstant(`${later.day}T${later.time}`, deviceZone));
  await killBehind();
  await pressInNotification("To do: Light the lanterns", /^snooze/i);
  const snoozed = () => inApp(`cat config/snoozes/*.${lanterns}.*.json 2>/dev/null || true`);
  await expect.poll(snoozed, { message: "the snooze kept on the phone" }).toContain('"until":');
  const until = (JSON.parse(snoozed()) as { until: number }).until;
  if (Math.abs(until - deviceNow() - 10 * 60_000) > 60_000) throw new Error(`Snoozed till ${new Date(until).toISOString()}, not ten minutes on.`);
  await expect.poll(() => armed().at, { message: "armed again for the snooze" }).toBe(until);
  if (inApp("ls books/*/tasks/").includes("light-the-lanterns") && inApp(`grep -c "status: done" books/*/tasks/light-the-lanterns.md || true`).trim() !== "0") throw new Error("Snooze ticked the task.");
  step("Snooze from the notification: kept on the phone only, and the reminder armed again ten minutes on");

  // A new zone: a reminder on the phone's own clock moves with it, a zoned one keeps its instant.
  back = await reopen();
  const away = deviceZone === "Asia/Tokyo" ? "America/New_York" : "Asia/Tokyo";
  const day3 = wallIn(deviceNow() + 3 * 86_400_000, deviceZone).day;
  await back.evaluate(() => (window as unknown as { __TAURI_INTERNALS__: { invoke: (c: string, a: unknown) => Promise<unknown> } }).__TAURI_INTERNALS__.invoke("reminders", { op: "reminderTiming", args: { exact: false } }));
  // The snooze let go, so the next is the new task's.
  inApp("rm -f config/snoozes/*.json");
  await newTask({ title: "Toll the hour", due: day3, at: "06:00", remind: "at the time" });
  await expect.poll(() => armed().at, { message: "the unzoned reminder armed on this clock" }).toBe(toInstant(`${day3}T06:00`, deviceZone));
  await android!.close();
  adb("shell", "cmd", "alarm", "set-timezone", away);
  await expect.poll(() => armed().zone, { message: "re-armed in the new zone" }).toBe(away);
  if (armed().at !== toInstant(`${day3}T06:00`, away)) throw new Error(`The unzoned reminder didn't move to the new clock: ${armed().at}.`);
  back = await reopen();
  await newTask({ title: "Call the harbour", due: day3, at: "05:00 Europe/Stockholm", remind: "at the time" });
  const harbour = toInstant(`${day3}T05:00`, "Europe/Stockholm");
  // In the app's list first: the earlier reminder here may be either.
  await expect.poll(() => inApp("cat files/reminders/list.json"), { message: "the zoned task handed to the alarms" }).toContain('"zone":"Europe\\/Stockholm"');
  await expect.poll(() => armed().at, { message: "the zoned reminder armed at its instant" }).toBe(Math.min(harbour, toInstant(`${day3}T06:00`, away)));
  await android!.close();
  adb("shell", "cmd", "alarm", "set-timezone", deviceZone);
  await expect.poll(() => armed().zone, { message: "re-armed back home" }).toBe(deviceZone);
  if (armed().at !== Math.min(harbour, toInstant(`${day3}T06:00`, deviceZone))) throw new Error(`Back home, armed at ${armed().at}.`);
  step("a new zone: the reminder on the phone's clock moved with it, the zoned one kept its instant, re-armed without the page");

  // A recipe's timers (#497), with alarms of their own. Without exact alarms the first says it rings
  // only while Writer is open, and offers Android's setting; allowed, one rings with the app killed
  // and the screen off, one stopped doesn't, and the notification answers it and opens its recipe.
  // Android kills an app whose exact alarms are taken away, so while nothing's attached.
  adb("shell", "appops", "set", PACKAGE, "SCHEDULE_EXACT_ALARM", "deny");
  await sleep(2000);
  back = await reopen();
  await back.goto("http://tauri.localhost/");
  await back.getByRole("button", { name: "Add", exact: true }).click();
  await back.getByRole("dialog", { name: "Add", exact: true }).getByRole("button", { name: "Clone from GitHub" }).click();
  const recipes = back.getByRole("dialog", { name: "Clone from GitHub" });
  await recipes.getByRole("button", { name: /^ada\/suppers/ }).click();
  await recipes.getByRole("button", { name: "Clone", exact: true }).click();
  await expect.poll(() => inApp("ls books/*/cooked.yaml 2>/dev/null || true"), { timeout: 60_000, message: "the recipe book cloned" }).toContain("cooked.yaml");
  await expect(back).toHaveURL(/\/novels\/[^/]+/);
  const recipeFile = readFileSync(join(suppersSeed, "recipes/01-weeknights/01-lemon-chickpea-stew.md"), "utf8");
  const stewId = /^id: (\S+)/m.exec(recipeFile)![1]!;
  const supperBook = /\/novels\/([^/]+)/.exec(back.url())![1]!;
  const cookPath = `/novels/${supperBook}/cook/${stewId}`;
  /** The recipe's session, at its steps (shown in place of its ingredients, at a phone's width). */
  const cookSteps = async () => {
    await back.goto(`http://tauri.localhost${cookPath}`);
    await back.getByRole("button", { name: /^Steps/ }).click();
  };
  await cookSteps();
  const minute = back.getByRole("button", { name: "Start a timer for 1 minute, step 2" });
  const strip = back.getByRole("region", { name: "Timers" });
  const TIMES_UP = "Time’s up: Step 2: Stir in the garlic";
  const timersKept = () => JSON.parse(inApp("cat files/timers/timers.json")) as { timers: { id: string; ends: number }[]; answers: unknown[] };
  const timerArmed = () => (JSON.parse(inApp("cat files/timers/armed.json")) as { at: number | null }).at;
  /** The titles of Writer's timer notifications showing now. */
  const rung = () => [...adb("shell", "dumpsys", "notification", "--noredact").matchAll(/android\.title=String \((Time’s up: [^\n]*)\)/g)].map((m) => m[1]!);
  await minute.click();
  await expect(back.getByText("Timer started. It rings only while this book is open and the device is awake.")).toBeVisible();
  if (timerArmed() !== null) throw new Error("A timer's alarm was armed without exact alarms allowed.");
  await back.getByRole("button", { name: "Let it ring with the phone locked…" }).click();
  await expect.poll(() => focused(), { message: "Android's setting for alarms opened" }).toBe(false);
  adb("shell", "appops", "set", PACKAGE, "SCHEDULE_EXACT_ALARM", "allow");
  adb("shell", "input", "keyevent", "KEYCODE_BACK");
  await expect(back.getByText("Timer started. It rings with the phone locked, too.")).toBeVisible();
  if (armed().exact) throw new Error("Allowing a timer's alarms put the reminders on the minute.");
  step("a recipe's first timer without exact alarms: says when it rings, and offers Android's setting; allowed there, the phone rings it");

  // The first stopped, in the page: its alarm goes, and the second's is armed. The second alone rings.
  await strip.getByRole("button", { name: /^Stop the timer/ }).first().click();
  await expect.poll(() => timerArmed(), { message: "the stopped timer's alarm cancelled" }).toBeNull();
  await minute.click();
  await sleep(3000);
  await minute.click();
  await expect.poll(() => timersKept().timers.length, { message: "both timers handed over" }).toBe(2);
  const [stoppedOne, rings] = timersKept().timers.sort((a, b) => a.ends - b.ends) as [{ ends: number }, { ends: number }];
  await expect.poll(() => timerArmed(), { message: "the earlier timer armed" }).toBe(stoppedOne.ends);
  await strip.getByRole("button", { name: /^Stop the timer/ }).first().click();
  await expect.poll(() => timerArmed(), { message: "the later timer armed once the earlier is stopped" }).toBe(rings.ends);
  await killBehind();
  adb("shell", "input", "keyevent", "KEYCODE_SLEEP");
  await sleep(Math.max(0, rings.ends - deviceNow() - 3000));
  if (rung().length) throw new Error("A stopped timer rang, or one rang early.");
  await expect.poll(() => rung().length, { timeout: 15_000, message: "the timer rung on time, with the screen off and the app killed" }).toBe(1);
  if (!rung()[0]!.startsWith(TIMES_UP)) throw new Error(`The timer's notification says “${rung()[0]}”.`);
  const wakeScreen = () => {
    adb("shell", "input", "keyevent", "KEYCODE_WAKEUP");
    adb("shell", "wm", "dismiss-keyguard");
  };
  wakeScreen();
  await pressInShade(rung()[0]!, /^\+1 minute$/i);
  await expect.poll(() => rung().length, { message: "the notification gone with one more minute" }).toBe(0);
  const oneMore = timerArmed();
  if (oneMore === null || Math.abs(oneMore - deviceNow() - 60_000) > 15_000) throw new Error(`One more minute armed at ${oneMore}.`);
  adb("shell", "cmd", "statusbar", "collapse");
  step("a timer with the screen off and the app killed: rung on time, the stopped one silent, and +1 minute from its notification armed again");

  // Rung again, a tap on it opens its recipe's session, which takes the answer and rings it itself.
  await expect.poll(() => rung().length, { timeout: 90_000, message: "the timer rung a minute later" }).toBe(1);
  const title = rung()[0]!;
  adb("shell", "cmd", "statusbar", "expand-notifications");
  await tapAndroid(new RegExp(`^${title.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}$`));
  android = await attach();
  back = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  await expect.poll(() => new URL(back.url()).pathname, { timeout: 30_000, message: "the recipe's session opened from the notification" }).toBe(cookPath);
  await expect(back.getByRole("region", { name: "Timers" }).getByRole("listitem")).toHaveCount(1);
  await expect.poll(() => rung().length, { message: "the notification gone with its page in front" }).toBe(0);
  await back.getByRole("region", { name: "Timers" }).getByRole("button", { name: /^Stop the timer/ }).click();
  await expect.poll(() => timersKept(), { message: "nothing left to ring" }).toEqual({ timers: [], answers: [] });
  if (timerArmed() !== null) throw new Error("An alarm was left after the last timer stopped.");
  await android!.close();
  step("a tap on a timer's notification: its recipe's session, the timer there to stop, and no alarm left");

  // One that ends with Writer's notifications off isn't taken as shown: it rings once they're on again.
  back = await reopen();
  await cookSteps();
  await back.getByRole("button", { name: "Start a timer for 1 minute, step 2" }).click();
  await expect.poll(() => timersKept().timers.length, { message: "the timer handed over" }).toBe(1);
  const unseen = timersKept().timers[0]!.ends;
  await killBehind();
  adb("shell", "pm", "revoke", PACKAGE, "android.permission.POST_NOTIFICATIONS");
  await sleep(Math.max(0, unseen - deviceNow()) + 5000);
  if (rung().length) throw new Error("A timer rang with Writer's notifications off.");
  adb("shell", "pm", "grant", PACKAGE, "android.permission.POST_NOTIFICATIONS");
  back = await reopen();
  await expect.poll(() => rung().length, { timeout: 30_000, message: "the timer shown with notifications on again" }).toBe(1);
  await back.goto(`http://tauri.localhost${cookPath}`);
  await back.getByRole("region", { name: "Timers" }).getByRole("button", { name: /^Stop the timer/ }).click();
  await expect.poll(() => timersKept(), { message: "nothing left to ring after that" }).toEqual({ timers: [], answers: [] });
  await expect.poll(() => rung().length, { message: "its notification gone" }).toBe(0);
  await android!.close();
  step("a timer that ended with notifications off: kept, and shown once they're on again");

  // Killed behind, then opened again by a reminder's tap and by a share: Android brings its window back and
  // hands these over before the plugin has loaded. Neither is lost.
  back = await reopen();
  await killBehind();
  adb("shell", "am", "start", "-a", "io.github.heffrey78.writer.OPEN_TASK", "--es", "book", supperBook, "--es", "task", "tsk_ab0ut1", "-n", `${PACKAGE}/.MainActivity`);
  android = await attach();
  back = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  await expect.poll(() => new URL(back.url()).pathname, { message: "the reminder's task opened" }).toBe(`/novels/${supperBook}/tasks/tsk_ab0ut1`);
  await killBehind();
  adb("shell", "am", "start", "-a", "android.intent.action.SEND", "-t", "text/plain", "--es", "android.intent.extra.TEXT", "'Lemons keep for weeks in salt'", "-n", `${PACKAGE}/.MainActivity`);
  android = await attach();
  back = await (await android!.webView({ pkg: PACKAGE }, { timeout: 30_000 })).page();
  await expect(back.getByRole("heading", { level: 1, name: "Save to Writer" })).toBeVisible();
  await android!.close();
  step("opened again after Android closed it behind, by a reminder's tap and by a share: the task's page, and the share to save");

  const armedBefore = armed();
  const rebooted = deviceNow();
  adb("reboot");
  adb("wait-for-device");
  for (let i = 0; i < 120 && adb("shell", "getprop", "sys.boot_completed").trim() !== "1"; i++) await sleep(1000);
  await expect.poll(() => armed().when, { timeout: 120_000, message: "armed again after the reboot" }).toBeGreaterThan(rebooted);
  if (armed().at !== armedBefore.at) throw new Error(`After the reboot, armed at ${armed().at}, not ${armedBefore.at}.`);
  await expect.poll(() => adb("shell", "dumpsys alarm | grep -c 'writer.reminders.FIRE' || true").trim(), { message: "Writer's alarms set after the reboot" }).not.toBe("0");
  step("rebooted: the next reminder armed again without the app opened");

  console.log(`\nAll ${steps.length} steps passed on ${device.split("\t")[0]}.`);
} catch (e) {
  console.error(`FAIL ${e instanceof Error ? e.message : String(e)}`);
  try {
    writeFileSync(join(tmp, "..", "failed.png"), execFileSync(ADB, ["exec-out", "screencap", "-p"]));
    // The shade left open over the app would keep the keyboard down in the next run.
    adb("shell", "cmd", "statusbar", "collapse");
  } catch {
    // Only a picture of what went wrong.
  }
  process.exitCode = 1;
} finally {
  await android?.close();
  try {
    adb("reverse", "--remove", `tcp:${port}`);
    adb("reverse", "--remove", `tcp:${videoPort}`);
  } catch {
    // Only a picture of what went wrong.
  }
  await fake.close();
  videoPictures.close();
  rmSync(tmp, { recursive: true, force: true });
}
// Done, cleaned up: leave. Something of Playwright's Android connection keeps the process alive
// otherwise, and a run left hanging holds the device's UI automation, so the next run can't read
// Android's own dialogs (the microphone's question) and fails there.
process.exit();
