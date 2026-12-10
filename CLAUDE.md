# Writer

Writer is a local-first writing app for desktop (Tauri) and Android, a general base where each kind of book gets its own words, structure and features. The kinds are Novel, Journal, Campaign (tabletop RPG) and Non-fiction. A book is a git repository of plain Markdown and YAML, synced through GitHub. Books sit on a shelf: a journal is one book, and so is a novel or a campaign.

**Writer should not try to be everything to everyone.** A feature belongs in the base only if every kind wants it. Anything else goes in a module that some kinds use.

Writer began as a copy of [gh-writer](https://github.com/heffrey78/gh-writer), a novel-writing app it now replaces. gh-writer's decisions D1–D12 still hold where none of Writer's (D13 on) replaces them. Refer to its issues as `heffrey78/gh-writer#N`, never `#N`, which is Writer's.

## Where things stand

The plan is this repository's issues, read through the `gh-project` MCP server (*Project tracking*, below). Start a session with `get_status`. It gives the open milestones, what's ready, what waits and on what, and what's done and awaits the owner.

Decisions (ADRs) are issues too: `query_records` with `kind: decision` lists them. Read the decision before changing what it decided. Don't build on a proposed decision as if it were settled, and point it out when work depends on one.

## Principles

- **Files are the truth.** What the writer writes and plans lives in the book's files, tasks included (D26): GitHub Issues are an optional mirror. A book is readable and editable without the app.
- **One home per fact. References use immutable IDs. Order lives in order files.**
- **Never lose words.** Writes are atomic and refused when the file changed underneath, which raises a conflict to resolve. Unsaved text survives a crash. YAML edits keep the author's comments and layout. Untouched Markdown is saved byte for byte.
- **Writers, not developers.** No git terms in the UI ("checkpoint", not "tag"; "sync", not "push"). Messages say what happened and what to do next. Each kind uses its own words: never show "scene" to a journal keeper.
- **Keyboard and screen readers first.** Everything works without a mouse and is in the command palette. Dialogs trap and restore focus. Live regions announce changes.
- **Phone and desktop alike.** Every feature works by touch at phone width as well as on the desktop.
- **Same bytes everywhere.** Compiled files and diagram snapshots are identical in the app, on the CLI and in a book's GitHub Action, in any time zone.
- **Git and GitHub underneath:** sync, versions as branches, checkpoints as tags, and issues anchored to passages.

## Architecture

[DEVELOPER.md](DEVELOPER.md) has the details, the desktop and Android shells and the release steps.

```
web (React) ── client (API, autosave) ──HTTP──► server (Hono, 127.0.0.1, per-launch secret) ── core (format, model)
                                                  ├── git port (system or bundled portable git; git2-port on Android)
                                                  ├── GitHub (REST, device-flow sign-in)
                                                  └── export (DOCX, EPUB, PDF)
cli (serve, validate, snapshots, compile, migrate)
desktop (Tauri 2 shell running the server bundle on bundled Node + git)
mobile (Tauri 2 on Android: the engine runs in the page, the Rust is its host)
dictation (the speech model, heard on the device, for both shells)
```

- `core` runs in the browser and in Node, so keep `node:` imports out of it. Its Node-only parts are behind `@…/core/node`.
- Books vendor their tools (validate, snapshots, compile) as esbuild bundles under `.github/gh-writer/`. After changing core, export or the CLI entry points, rebuild the template (`npm run build:template`). A test fails if the bundles are stale.
- A few names still say gh-writer (that folder, `.git/gh-writer/`, the EPUB `urn:gh-writer:`; DEVELOPER.md lists them; the issue and board markers say writer but the old ones are still read). Existing books use them, so renaming one needs a migration of those books.

Extensibility (D14): three layers, all shipped in the app.

- **Base:** shelf, outline, writing view, index, notes, events, tasks, sync, issues and compile.
- **Kinds:** data-first definitions of structure, vocabulary, types, statuses and templates.
- **Modules:** first-party features contributed only through typed extension points.

The base never imports a module or a kind. There are no run-time third-party plugins.

The server's logic is the engine (`@writer/server/engine`, D16): it never imports `node:` or uses Node's globals (`test/engine.test.ts` bundles it for a browser). It reaches git, the disk and the host only through its ports (`gitPort()`, `filesPort()`, `host()`); Node-only code lives in the Node host (`node-host.ts`, `app.ts`, `server.ts`) and the ports' Node adapters. A new git or file operation goes in the port, its adapters and its contract suite together.

## Stack and commands

TypeScript throughout, on Node ≥ 22.18, which runs `.ts` directly (no build for the server or CLI). The code uses erasable syntax only: no enums, no namespaces, no parameter properties. Strict tsconfig with `noUncheckedIndexedAccess` and `verbatimModuleSyntax`. npm workspaces under `packages/*`. React 19, TipTap/ProseMirror, React Flow, react-query, zustand, Radix, cmdk and Tailwind 4 on Vite. Hono on the server. Tauri 2 (Rust) for the desktop and Android shells.

| Command | Runs |
|---|---|
| `npm run check` | typecheck and the unit tests: run before every commit |
| `npm test` | Vitest (`packages/*/test`) |
| `npm run test:e2e` | Playwright: the editor playground, then the **built** web app against real servers |
| `npm run dev` | the web app with hot reload and a real server. Set `WRITER_CONFIG_DIR` to a scratch folder so it doesn't use your own library |
| `npx writer serve examples/sample-novel` | the app on the sample novel, after `npm run build` |
| `npm run build:template` | rebuild the vendored tools and diagram snapshots |
| `npm run desktop` | the desktop app in development |
| `npm run desktop:arch` | the Arch package, `packages/desktop/arch/writer-*.pkg.tar.zst` |
| `npm run android` | the Android APK for a phone (`npm run android:emulator` for the emulator; DEVELOPER.md, *The Android app*) |
| `npm run android:install` | install the last APK on the attached phone and open it |
| `node packages/mobile/e2e.ts [APK]` | the Android app end to end on a device or the emulator, against a fake GitHub |

## Testing

- **Tests come with the change.** A bug fix includes the test that would have caught it.
- Unit and integration tests use Vitest, in `packages/<pkg>/test/`. Property tests use fast-check where input space is wide (IDs, merges, round-trips).
- **Round-trips are byte-exact**: Markdown through the editor, and YAML edits with comments and layout kept.
- e2e uses Playwright against the built app. Each test starts its own server on a temp copy of a sample book, with a fake GitHub that serves REST, the device flow and git over HTTP. Run in Chromium and WebKit (`E2E_BROWSERS=chromium,webkit`), since WebKit is the desktop webview. Phone tests (`phone.spec.ts`) run in Chromium only, as Android's webview is Chromium. On Arch, WebKit needs Ubuntu's libraries copied in and `PLAYWRIGHT_SKIP_VALIDATE_HOST_DEPENDENCIES=1` (DEVELOPER.md, *Checks*).
- New UI gets an axe audit, in light and dark themes.
- Performance benchmarks (`*.performance.spec.ts`) guard the 10,000-word chapter, large books, the index, the shelf and pictures. Don't regress them.

## Project tracking (gh-project MCP)

Work is tracked as issues in heffrey78/writer.

- **Requirements** go Draft → Under Review → Approved → Implemented → Validated. **Approving and validating are the owner's decisions: ask before moving a requirement to Approved or Validated.** Move one to Implemented once every task under it is Complete.
- **Decisions** (ADRs) are Proposed → Accepted/Rejected, numbered from D13. A decided one isn't rewritten: amend it with a dated correction, or supersede it.
- **Tasks** are sub-issues of their requirement, with effort, acceptance criteria, an implementation plan and a test plan. A task is Complete when it's committed, pushed and CI is green. Record the commit and the evidence (test counts, e2e results in both browsers) when setting it Complete.
- Projects are milestones; `get_status` lists the open ones.

## Conventions

- **Commits:** the subject is a plain sentence saying what changed, in the writer's terms where it's user-facing ("Focus mode stays in the writing view: other pages keep their chrome"). The body says why. End with `Refs #N` for the task.
- **Code:** match the surrounding code: its comment density, naming and idiom. Comments explain why. Prefer plain, specific names. Use the neutral terms (book, section, page, index, entry) in base code, and each kind's own words in what the writer sees.
- **Docs:** plain, concrete sentences, as in DEVELOPER.md and the format spec. Say what something does and what to do; no marketing.
- `main` is the default branch.
