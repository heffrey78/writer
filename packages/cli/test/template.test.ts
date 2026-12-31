import { spawnSync } from "node:child_process";
import { appendFileSync, cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterAll, describe, expect, it } from "vitest";
import { parse } from "yaml";
import { nodeSource } from "@writer/core/node";
import { knownSet, loadBook, manifestWithSet, planSet, readmeWithSet, validate, vocabulary } from "@writer/core";
import { KINDS } from "@writer/kinds";
import { runCompile } from "../src/compile-command.ts";
import { runSnapshots } from "../src/snapshots-command.ts";

const repo = fileURLToPath(new URL("../../../", import.meta.url));
const template = join(repo, "templates/novel");
const tmp = mkdtempSync(join(tmpdir(), "writer-template-"));
afterAll(() => rmSync(tmp, { recursive: true, force: true }));

const node = (args: string[], cwd = repo, env: Record<string, string> = {}) => spawnSync("node", args, { cwd, encoding: "utf8", env: { ...process.env, NO_COLOR: "1", ...env } });

describe("novel template", () => {
  it("validates cleanly with its own vendored validator", () => {
    const r = node([join(template, ".github/writer/validate.mjs"), template]);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("0 errors, 0 warnings");
  });

  it("vendors a validator that matches the current source", () => {
    const fresh = join(tmp, "validate.mjs");
    expect(node([join(repo, "scripts/build-validator.ts"), fresh]).status).toBe(0);
    const vendored = readFileSync(join(template, ".github/writer/validate.mjs"), "utf8");
    expect(vendored === readFileSync(fresh, "utf8"), "run `npm run build:template`").toBe(true);
  }, 30_000);

  it("vendors a snapshot writer that matches the current source, and its own snapshots are current", () => {
    const fresh = join(tmp, "snapshots.mjs");
    expect(node([join(repo, "scripts/build-validator.ts"), "--snapshots", fresh]).status).toBe(0);
    const vendored = readFileSync(join(template, ".github/writer/snapshots.mjs"), "utf8");
    expect(vendored === readFileSync(fresh, "utf8"), "run `npm run build:template`").toBe(true);
    for (const dir of [template, join(repo, "examples/sample-novel"), join(repo, "packages/core/test/fixtures/format-3/sample-novel")]) {
      const check = node([join(template, ".github/writer/snapshots.mjs"), dir, "--check"]);
      expect(check.status, `${dir}: ${check.stdout} (run \`npm run build:template\`)`).toBe(0);
    }
  }, 30_000);

  it("vendors a compiler that matches the current source, with Writer's type alongside", () => {
    const fresh = join(tmp, "compile", "compile.mjs");
    expect(node([join(repo, "scripts/build-validator.ts"), "--compile", fresh]).status).toBe(0);
    const vendored = join(template, ".github/writer");
    expect(readFileSync(join(vendored, "compile.mjs"), "utf8") === readFileSync(fresh, "utf8"), "run `npm run build:template`").toBe(true);
    const fonts = join(repo, "packages/export/fonts");
    expect(readdirSync(join(vendored, "fonts")).sort()).toEqual(readdirSync(fonts).sort());
    for (const f of readdirSync(fonts)) expect(readFileSync(join(vendored, "fonts", f)).equals(readFileSync(join(fonts, f))), f).toBe(true);
  }, 60_000);

  it("the vendored compiler makes the same files, byte for byte, as the app's compiler from the same commit", async () => {
    const novel = join(tmp, "compile-sample");
    cpSync(join(repo, "packages/core/test/fixtures/format-3/sample-novel"), novel, { recursive: true });
    // With a cover, and the kind the PDF has to flatten: a PNG with transparency.
    mkdirSync(join(novel, "images"));
    cpSync(join(repo, "packages/export/test/fixtures/cover-alpha.png"), join(novel, "images/cover.png"));
    appendFileSync(join(novel, "book.yaml"), "cover: images/cover.png\n");
    // And a scene holding a heading, a list, a table and a picture (D10).
    cpSync(join(repo, "packages/export/test/fixtures/cover.jpg"), join(novel, "images/map.jpg"));
    appendFileSync(join(novel, "manuscript/01-return/01-arrival/01-the-station.md"), "\n## A letter\n\n1. Sell.\n2. Pay.\n\n| Day | Miles |\n|:--|--:|\n| Monday | 12 |\n\n![A map](/images/map.jpg \"The valley\")\n");
    for (const args of [["init", "-q"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "Draft"]]) spawnSync("git", ["-C", novel, ...args]);
    // In another clock zone than this process's, as GitHub's (UTC) and the author's machine may be.
    const bundled = node([join(template, ".github/writer/compile.mjs"), novel, "--out", join(tmp, "by-bundle")], repo, { TZ: "Pacific/Kiritimati" });
    expect(bundled.status, bundled.stdout + bundled.stderr).toBe(0);
    expect(await runCompile(novel, { out: join(tmp, "by-app") }, () => {})).toBe(0);
    const files = readdirSync(join(tmp, "by-app")).sort();
    expect(files).toEqual(["the-bridge-at-varn.docx", "the-bridge-at-varn.epub", "the-bridge-at-varn.pdf"]);
    expect(readdirSync(join(tmp, "by-bundle")).sort()).toEqual(files);
    for (const f of files) expect(readFileSync(join(tmp, "by-bundle", f)).equals(readFileSync(join(tmp, "by-app", f))), f).toBe(true);
    // The cover went in (a zip's file names are plain in its headers).
    expect(readFileSync(join(tmp, "by-app", "the-bridge-at-varn.epub")).includes("OEBPS/images/cover.png")).toBe(true);
    expect(readFileSync(join(tmp, "by-app", "the-bridge-at-varn.epub")).includes("OEBPS/pictures/map.jpg")).toBe(true);
  }, 60_000);

  it("compiles named checkpoints into a Release, and on demand with a preset and range", () => {
    const wf = parse(readFileSync(join(template, ".github/workflows/compile.yml"), "utf8")) as {
      on: { push: { tags: string[] }; workflow_dispatch: { inputs: Record<string, unknown> } };
      permissions: { contents: string };
      jobs: { compile: { if: string; steps: { if?: string; run?: string; uses?: string }[] } };
    };
    expect(wf.on.push.tags).toEqual(["checkpoint/**"]);
    expect(Object.keys(wf.on.workflow_dispatch.inputs)).toEqual(["preset", "from", "to", "format"]);
    expect(wf.permissions.contents).toBe("write");
    expect(wf.jobs.compile.if).toContain("is_template");
    const steps = wf.jobs.compile.steps;
    const runs = steps.map((s) => s.run ?? "").join("\n");
    // Checkpoints Writer takes by itself carry this trailer (packages/server/src/checkpoints.ts).
    expect(runs).toContain("grep -q '^Checkpoint: *auto$'");
    expect(runs).toContain("node .github/writer/compile.mjs . --out compiled");
    expect(runs).toContain('gh release create "$TAG" compiled/* --verify-tag --title "$NAME"');
    expect(steps.find((s) => s.uses?.startsWith("actions/upload-artifact"))?.if).toBe("github.event_name == 'workflow_dispatch'");
  });

  it("the vendored snapshot writer redraws a novel's relationships after a relationship changes", () => {
    const novel = join(tmp, "sample-copy");
    cpSync(join(repo, "packages/core/test/fixtures/format-3/sample-novel"), novel, { recursive: true });
    // The sample carries its snapshots: start from none.
    for (const f of ["README.md", "relationships.svg", "plotlines.svg", "presence-characters.svg", "presence-themes.svg", "timeline.svg"]) rmSync(join(novel, "diagrams", f), { force: true });
    const writer = join(template, ".github/writer/snapshots.mjs");
    expect(node([writer, novel]).stdout).toContain("Wrote diagrams/relationships.svg");
    const before = readFileSync(join(novel, "diagrams/relationships.svg"), "utf8");
    const rels = join(novel, "bible/relationships.yaml");
    writeFileSync(rels, readFileSync(rels, "utf8").replace("    type: allies\n    since: sc_r1vet8", "    type: rivals\n    since: sc_r1vet8"));
    expect(node([writer, novel]).stdout).toContain("Wrote diagrams/relationships.svg, diagrams/README.md");
    const after = readFileSync(join(novel, "diagrams/relationships.svg"), "utf8");
    expect(before).toContain(">Allied with<");
    expect(after).not.toContain(">Allied with<");
    expect(after).toContain(">Rivals with<");
  });

  it("a book with lists, and links with details, compiles and draws the same in the app and its Action, in two time zones (#393)", async () => {
    const made = [undefined, "Pacific/Kiritimati", "Pacific/Pago_Pago"].map((TZ, i) => {
      const book = join(tmp, `lists-${i}`);
      cpSync(join(repo, "packages/core/test/fixtures/format-3/sample-campaign"), book, { recursive: true });
      appendFileSync(join(book, "book.yaml"), "entity_fields:\n  faction:\n    - key: members\n      holds: entries\n      type: npc\n      reverse: Member of\n      item:\n        - { key: role, kind: choice, values: [leader, member], default: member }\n        - { key: since, kind: time }\n  npc:\n    - { key: aliases, holds: text, list: true }\n");
      const give = (file: string, fields: string) => writeFileSync(join(book, file), readFileSync(join(book, file), "utf8").replace(/\n---\n$/, `\nfields:\n${fields}---\n`));
      give("codex/factions/tide-choir.md", "  members: [{ id: npc_v0ss01, role: leader, since: 1490-03-12 }, npc_ma7ra1]\n");
      give("codex/npcs/voss.md", "  aliases: [The Reed, Low Singer]\n");
      const git = (args: string[], env = {}) => spawnSync("git", ["-C", book, ...args], { env: { ...process.env, ...env } });
      git(["init", "-q"]);
      git(["add", "-A"]);
      git(["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "Draft"], { GIT_AUTHOR_DATE: "2026-01-01T23:30:00Z", GIT_COMMITTER_DATE: "2026-01-01T23:30:00Z" });
      return { book, TZ };
    });
    const outs: string[] = [];
    for (const [i, { book, TZ }] of made.entries()) {
      const out = join(tmp, `lists-out-${i}`);
      if (TZ) {
        const tools = join(repo, "templates/campaign/.github/writer");
        for (const args of [[join(tools, "compile.mjs"), book, "--out", out], [join(tools, "snapshots.mjs"), book]]) {
          const run = node(args, repo, { TZ });
          expect(run.status, run.stdout + run.stderr).toBe(0);
        }
      } else {
        expect(await runCompile(book, { out }, () => {})).toBe(0);
        expect(await runSnapshots(book, {}, () => {})).toBe(0);
      }
      outs.push(out);
    }
    const same = (dirs: string[]) => {
      const files = readdirSync(dirs[0]!).filter((f) => statSync(join(dirs[0]!, f)).isFile()).sort();
      expect(files.length).toBeGreaterThan(0);
      for (const d of dirs.slice(1)) for (const f of files) expect(readFileSync(join(d, f)).equals(readFileSync(join(dirs[0]!, f))), `${d}/${f}`).toBe(true);
    };
    same(outs);
    same(made.map(({ book }) => join(book, "diagrams")));
  }, 60_000);

  it("runs the snapshot writer on pushes that change the story, and commits only diagrams/", () => {
    const wf = parse(readFileSync(join(template, ".github/workflows/diagrams.yml"), "utf8")) as {
      on: { push: { branches: string[]; paths: string[] }; workflow_dispatch: unknown };
      permissions: { contents: string };
      jobs: { snapshots: { if: string; steps: { run?: string }[] } };
    };
    expect(wf.on.push.branches).toEqual(["main"]);
    expect(wf.on.push.paths).toEqual(["manuscript/**", "bible/**", "book.yaml", "diagrams/layouts.yaml"]);
    expect(wf.permissions.contents).toBe("write");
    expect(wf.jobs.snapshots.if).toContain("is_template");
    const runs = wf.jobs.snapshots.steps.map((s) => s.run ?? "");
    expect(runs).toContain("node .github/writer/snapshots.mjs");
    expect(runs.find((r) => r.includes("git commit"))).toMatch(/git add diagrams\n/);
    const setup = readFileSync(join(template, ".github/workflows/setup.yml"), "utf8");
    expect(setup).toContain("run: node .github/writer/snapshots.mjs");
  });

  it("init.mjs gives a copy fresh IDs and a title, stays valid, and is idempotent", () => {
    const copy = join(tmp, "my-great-novel");
    cpSync(template, copy, { recursive: true });
    const init = join(copy, ".github/writer/init.mjs");

    expect(node([init, "my-great-novel"], copy).status).toBe(0);
    const novel = parse(readFileSync(join(copy, "book.yaml"), "utf8")) as { id: string; title: string };
    expect(novel.title).toBe("My Great Novel");
    expect(novel.id).toMatch(/^nv_[0-9a-hjkmnp-tv-z]{6}$/);
    expect(novel.id).not.toBe("nv_temp1a");
    const scene = readFileSync(join(copy, "manuscript/01-chapter-one/01-opening.md"), "utf8");
    expect(scene).not.toContain("temp1a");

    expect(node([join(copy, ".github/writer/validate.mjs"), copy]).status).toBe(0);

    const again = node([init, "Something Else"], copy);
    expect(again.stdout).toContain("already set up");
    expect((parse(readFileSync(join(copy, "book.yaml"), "utf8")) as { id: string }).id).toBe(novel.id);
  });
});

// Every kind the app ships, one added later too: its books compile on GitHub in its own words.
describe.each(KINDS.map((kind) => [kind.key, kind] as const))("%s template's Compile workflow", (key, kind) => {
  it("asks for the range in the kind's words: the sections compile takes the IDs of, under inputs every book's workflow has", () => {
    const wf = parse(readFileSync(join(repo, "templates", key, ".github/workflows/compile.yml"), "utf8")) as {
      on: { workflow_dispatch: { inputs: Record<string, { description: string }> } };
    };
    const { inputs } = wf.on.workflow_dispatch;
    // A chapter, a month, a campaign's session: what holds the pieces, not the arc or part outside it.
    const { one } = vocabulary(kind).level(kind.levels.at(-1)!.key);
    expect(inputs.from!.description).toBe(`First ${one}, by ID (empty: the first)`);
    expect(inputs.to!.description).toBe(`Last ${one}, by ID (empty: the last)`);
    // Passed on by name, and typed by whoever runs it from a script: the same in every kind.
    expect(Object.keys(inputs)).toEqual(["preset", "from", "to", "format"]);
  });
});

// Each kind's template vendors the novel template's tools; its sample book's snapshots are drawn with them.
describe.each([
  ["journal", "examples/sample-journal"],
  ["campaign", "examples/sample-campaign"],
  ["nonfiction", "examples/sample-nonfiction"],
  ["recipes", "examples/sample-recipes"],
])("%s template", (kind, sample) => {
  const dir = join(repo, "templates", kind);

  it("vendors the novel template's tools, byte for byte, which validate it cleanly", () => {
    const novelTools = join(template, ".github/writer");
    const tools = join(dir, ".github/writer");
    for (const f of ["validate.mjs", "snapshots.mjs", "compile.mjs"]) expect(readFileSync(join(tools, f)).equals(readFileSync(join(novelTools, f))), `${f}: run \`npm run build:template\``).toBe(true);
    expect(readdirSync(join(tools, "fonts")).sort()).toEqual(readdirSync(join(novelTools, "fonts")).sort());
    const r = node([join(tools, "validate.mjs"), dir]);
    expect(r.status, r.stdout).toBe(0);
    expect(r.stdout).toContain("0 errors, 0 warnings");
  });

  it("and its vendored validator reads a type's fields as the app does (D18)", async () => {
    if (kind !== "campaign") return;
    const copy = join(tmp, "fields-campaign");
    // The campaign as it was before its relationships moved: an NPC with no fields of her own.
    cpSync(join(repo, sample.replace("examples/", "packages/core/test/fixtures/format-3/")), copy, { recursive: true });
    const voss = join(copy, "codex/npcs/voss.md");
    writeFileSync(voss, readFileSync(voss, "utf8").replace("summary: Choirmaster of the Tide Choir.\n", "summary: Choirmaster of the Tide Choir.\nfields:\n  status: drowned\n  faction: npc_ma7ra1\n  allies: [fac_watch0]\nchanges:\n  - field: voice\n    value: hoarse\n    since: scn_tw0002\n"));
    appendFileSync(join(copy, "book.yaml"), "entity_fields:\n  faction:\n    - key: motto\n      holds: text\n");
    const r = node([join(dir, ".github/writer/validate.mjs"), copy, "--json"]);
    const app = await validate(nodeSource(copy));
    expect(app.diagnostics.map((d) => [d.code, d.pointer])).toEqual([
      ["E_REF_TYPE", "/fields/faction"],
      ["W_FIELD_CHANGE", "/changes/0/field"],
      ["W_FIELD_VALUE", "/fields/status"],
    ]);
    expect(JSON.parse(r.stdout).diagnostics).toEqual(app.diagnostics);
  });

  it("and its vendored validator reads mood boards as the app does, or leaves them alone where the kind has none (#206)", async () => {
    const copy = join(tmp, `boards-${kind}`);
    cpSync(join(repo, sample), copy, { recursive: true });
    mkdirSync(join(copy, "boards"), { recursive: true });
    writeFileSync(join(copy, "boards/the-belfry.yaml"), "id: board_be1fry\ntitle: The Belfry\ncards:\n  - { note: note_zzzzzz, at: [ 0, 0 ], size: [ 200, 150 ] }\n  - { picture: images/gone.jpg, at: [ 240, 0 ], size: [ 200, 150 ] }\n  - { picture: none, at: [ 480, 0 ], size: [ 200, 150 ] }\n  - { piece: scn_zzzzzz, at: [ 720, 0 ], size: [ 200, 150 ] }\n");
    const r = node([join(dir, ".github/writer/validate.mjs"), copy, "--json"]);
    const app = await validate(nodeSource(copy));
    expect(app.diagnostics.map((d) => [d.code, d.pointer])).toEqual(
      kind !== "nonfiction" ? [["E_SCHEMA", "/cards/2"], ["W_MISSING_IMAGE", undefined], ["W_BOARD_UNKNOWN", "/cards/0/note"], ["W_BOARD_UNKNOWN", "/cards/3/piece"]] : [],
    );
    expect(JSON.parse(r.stdout).diagnostics).toEqual(app.diagnostics);
  });

  it("and its vendored validator reads tasks and their log as the app does (D26)", async () => {
    const copy = join(tmp, `tasks-${kind}`);
    cpSync(join(repo, sample), copy, { recursive: true });
    mkdirSync(join(copy, "tasks"));
    writeFileSync(join(copy, "tasks/morning-pages.md"), '---\nid: task_m0rn1n\ndue: 2026-12-01\nrepeat: on mon, thu\nat: "07:30 US/Eastern"\nremind: [30 min before, soon]\nentries: [task_m0rn1n]\n---\n');
    writeFileSync(join(copy, "tasks/_done.yaml"), "- { task: task_m0rn1n, on: 2026-12-03 }\n- { task: task_m0rn1n, on: 2026-12-02 }\n");
    const r = node([join(dir, ".github/writer/validate.mjs"), copy, "--json"]);
    const app = await validate(nodeSource(copy));
    expect(app.diagnostics.map((d) => [d.code, d.pointer ?? d.line])).toEqual([["W_TASK_TICK", 2], ["E_REF_TYPE", "/entries/0"], ["E_SCHEMA", "/remind/1"]]);
    expect(JSON.parse(r.stdout).diagnostics).toEqual(app.diagnostics);
  });

  it("and its vendored compiler makes the files the app makes, in another time zone", async () => {
    const book = join(tmp, `compiled-${kind}`);
    cpSync(join(repo, sample), book, { recursive: true });
    for (const args of [["init", "-q"], ["add", "-A"], ["-c", "user.name=t", "-c", "user.email=t@t", "commit", "-qm", "Draft"]]) spawnSync("git", ["-C", book, ...args]);
    const [byApp, byBundle] = [join(tmp, `${kind}-by-app`), join(tmp, `${kind}-by-bundle`)];
    expect(await runCompile(book, { out: byApp }, () => {})).toBe(0);
    const r = node([join(dir, ".github/writer/compile.mjs"), book, "--out", byBundle], repo, { TZ: "Pacific/Kiritimati" });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const files = readdirSync(byApp).sort();
    expect(files).toHaveLength(3);
    expect(readdirSync(byBundle).sort()).toEqual(files);
    for (const f of files) expect(readFileSync(join(byBundle, f)).equals(readFileSync(join(byApp, f))), f).toBe(true);
  }, 60_000);

  it("and its sample book's snapshots are current", () => {
    for (const book of [dir, join(repo, sample)]) {
      const check = node([join(dir, ".github/writer/snapshots.mjs"), book, "--check"]);
      expect(check.status, `${book}: ${check.stdout} (run \`npm run build:template\`)`).toBe(0);
    }
  });
});

// A set of types written into a campaign (#213) reads the same in the app, the CLI and the book's Action.
describe("a campaign with the D&D 5.5e set", () => {
  it("validates the same with `writer validate`, the vendored validator and the app's", async () => {
    const copy = join(tmp, "campaign-with-a-set");
    cpSync(join(repo, "packages/core/test/fixtures/format-3/sample-campaign"), copy, { recursive: true });
    cpSync(join(repo, "templates/campaign/.github"), join(copy, ".github"), { recursive: true });
    const set = knownSet("dnd-5e")!;
    const book = await loadBook(nodeSource(copy));
    const manifest = join(copy, "book.yaml");
    writeFileSync(manifest, manifestWithSet(readFileSync(manifest, "utf8"), set, planSet(set, book.entityTypes), (t) => book.entityTypes.find((x) => x.key === t)?.builtin ?? false));
    writeFileSync(join(copy, "README.md"), readmeWithSet(readFileSync(join(copy, "README.md"), "utf8"), set)!);
    // A value its field doesn't hold, said the same way everywhere.
    const aya = join(copy, "codex/player-characters/aya.md");
    writeFileSync(aya, readFileSync(aya, "utf8").replace("(played by Jo).\n", "(played by Jo).\nfields:\n  species: Kobold\n  strength: 10\n"));
    const app = (await validate(nodeSource(copy))).diagnostics.map((d) => `${d.code} ${d.file}`);
    expect(app).toEqual(["W_FIELD_VALUE codex/player-characters/aya.md"]);
    const vendored = node([join(copy, ".github/writer/validate.mjs"), copy]);
    const cli = node([join(repo, "packages/cli/src/main.ts"), "validate", copy]);
    for (const r of [vendored, cli]) {
      expect(r.stdout).toContain("codex/player-characters/aya.md");
      expect(r.stdout).toContain("W_FIELD_VALUE");
      expect(r.stdout).toContain("0 errors, 1 warning");
    }
  });
});
