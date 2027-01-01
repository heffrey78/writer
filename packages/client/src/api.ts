/**
 * A typed client for the local server's API (packages/server). In the browser it rides on the session
 * cookie and the page's own Origin; elsewhere (tests, tools) pass them as `headers`.
 */

import type { Comparison, ParagraphDiff } from "@writer/core/compare";
import type { FoldChoice, LabelFold, LinkSide, RelationshipsMovePlan, LinkChanges, LinkRequest, Day, EntryFieldDef, PictureUse, Noun, FieldChange, FieldValue, SetPlan, NoteColor, NotName, SeriesSlot, SidebarFile, Standing, StoryTime, Task, TaskStatus, TaskTick, WritingDay } from "@writer/core";

/** GET /stats: the open version's writing days, the manuscript's words now, and book.yaml's target. */
/** How a relationship type is drawn: a palette slot and a line. */
export interface RelationshipTypeStyle {
  color?: SeriesSlot;
  line?: "solid" | "dashed" | "dotted";
}

export interface WritingStats {
  days: WritingDay[];
  words: number;
  target: { words?: number; date?: string; daily?: number } | null;
  /** Saved work not committed yet: what today's history will add. */
  pending: { added: number; removed: number };
}

export type { ChapterComparison, ChangeStatus, Comparison, DiffPart, EntryComparison, FieldChange, ParagraphDiff, RecordComparison, RelationshipComparison, SceneComparison } from "@writer/core/compare";

/** The GitHub connection, as the server describes it (never with the token). */
/** A name and email git signs commits with. */
export interface GitIdentity {
  name: string;
  email: string;
}

/** What the running app is: GET /api/app. */
export interface AppInfo {
  /** Running as the desktop app (otherwise from a terminal). */
  desktop: boolean;
  version: string | null;
  node: string;
  git: { version: string | null; bundled: boolean };
  /** A newer release, for the desktop app. */
  update: Release | null;
}

export interface Release {
  version: string;
  /** Its page on GitHub, with the downloads. */
  url: string;
  /** Markdown. */
  notes: string;
}

export interface License {
  name: string;
  text: string;
}

export interface GitHubStatus {
  signedIn: boolean;
  account?: { login: string; name?: string; avatarUrl?: string };
  /** Whether signing in with a code on github.com is available. */
  deviceFlow: boolean;
  /** The gh CLI's account, offered while signed out. */
  gh?: { login: string };
  /** GitHub stopped accepting the sign-in (said once). */
  expired?: boolean;
  /** Signed in, but GitHub can't be reached. */
  offline?: boolean;
  /** Signed in, but without permissions Writer needs: reconnect to grant them. */
  missingScopes?: string[];
  /** Signed in, but without what the drafting board needs (`project`): only the board asks for a reconnect. */
  missingBoardScopes?: string[];
  /** Why the system keychain couldn't be read. */
  keychain?: string;
}

export interface DeviceCode {
  userCode: string;
  verificationUri: string;
  expiresIn: number;
  interval: number;
}

/** One of the author's GitHub repositories. */
export interface RepoSummary {
  fullName: string;
  description?: string;
  private: boolean;
  pushedAt?: string;
  cloneUrl: string;
}

export type DevicePoll = { status: "pending"; interval: number } | { status: "expired" | "denied" | "none" } | { status: "done"; account: GitHubStatus };

export interface NewNovel {
  /** The kind of book, by its key: a novel by default. */
  kind?: string;
  /** A set of types its kind has (#213), by key: written into it from the start. */
  set?: string;
  title: string;
  author?: string;
  /** The folder; default: one named after the title in the library's folder. */
  path?: string;
  /** Who commits, for this novel only. */
  identity?: { name: string; email: string };
}

export interface LibraryEntry {
  id: string;
  path: string;
  title: string;
  author?: string;
  /** The cover from book.yaml, a path in the novel (images/cover.jpg), and its version for imageUrl. */
  cover?: string;
  coverVersion?: string;
  remote?: string;
  lastOpened: string;
  /** Its kind of book, and the kind's modules, where it's of one this Writer ships. */
  kind?: string;
  modules?: string[];
  /** The kind's word for tasks ("To-do", "To do"), where it has its own. */
  tasks?: Noun;
}

export interface LibraryNotice {
  code: "MISSING" | "UNREADABLE";
  message: string;
  path: string;
}

export interface TextFile {
  content: string;
  hash: string;
}

export interface CommitStatus {
  state: "idle" | "pending" | "committing" | "blocked" | "off";
  pendingChanges?: number;
  lastCommit?: { hash: string; summary: string; date: string } | null;
  blocked?: { code: string; message: string };
}

/** The sync state ("off" when the server doesn't sync), with the background commit status. */
export interface SyncStatus {
  state: "local" | "syncing" | "synced" | "ahead" | "behind" | "offline" | "needs-sign-in" | "conflict" | "error" | "off";
  remote?: string | null;
  branch?: string | null;
  ahead?: number;
  behind?: number;
  lastSync?: string | null;
  /** Files changed on both sides, for the resolver (heffrey78/gh-writer#47). */
  conflict?: { files: string[] };
  error?: { code: string; message: string; detail?: string };
  commit: CommitStatus;
  /** The GitHub repository the novel syncs with; null (or absent from an older server) when it isn't on GitHub. */
  github?: GitHubRepo | null;
  /** Changes to the status before it was read, counted from `run`: of two statuses from one run, the higher is newer (#93). Absent from an older server. */
  revision?: number;
  run?: string;
}

/** A repository on GitHub. */
export interface GitHubRepo {
  owner: string;
  name: string;
  /** Its page, e.g. https://github.com/ada/the-salt-road. */
  url: string;
}

export interface Checkpoint {
  /** For URLs, e.g. "2026-10-05-183012-before-the-big-cut". */
  id: string;
  name: string;
  date: string;
  words: number;
  /** Taken automatically before a restore. */
  auto: boolean;
  commit: string;
  /** The version it belongs to, or null for a discarded version's (absent where it isn't known: a new checkpoint). */
  version?: string | null;
}

/** An alternate version of the novel (or the main one). */
export interface Version {
  /** "main" for the main version. */
  id: string;
  name: string;
  main: boolean;
  current: boolean;
  /** Made on another computer: opening it brings it here. */
  remoteOnly: boolean;
  words: number;
  /** When it last changed (ISO). */
  date: string;
  commit: string;
}

export interface DiscardResult {
  /** Restoring this checkpoint brings the discarded version's text back. */
  checkpoint: Checkpoint;
  /** The version open now. */
  current: string;
}

export interface AdoptResult {
  /** The main version as it was: restoring it undoes the adoption. */
  checkpoint: Checkpoint;
  commit: string | null;
  /** Passages both changed, to settle (resolveAdoption); the main version is open meanwhile, unchanged. */
  conflicts?: Conflicts;
}

export interface RestoreResult {
  /** Restore this checkpoint to undo the restore. */
  undo: Checkpoint;
  commit: string | null;
  files: string[];
}

/** A paragraph-level merge chunk (core's MergeChunk). */
export type MergeChunk = { type: "same"; text: string } | { type: "conflict"; base: string; ours: string; theirs: string; field?: string };

/** What a sync conflict leaves to settle (server: GET /conflicts). */
export interface Conflicts {
  /** The remote commit being merged: send it back with the resolution. */
  upstream: string;
  files: { path: string; ours: string | null; inOurs: boolean; inTheirs: boolean; binary: boolean; chunks: MergeChunk[] }[];
}

/** A file's resolution: its text (null deletes it) or one side kept, with the `ours` hash from the conflict. */
export type FileResolution = { ours: string | null } & ({ content: string | null } | { keep: "ours" | "theirs" });

export type ResolveAdoptionResult = { ok: true; commit: string } | { ok: false; conflicts: Conflicts | null };

export type ResolveResult = { ok: true; status: SyncStatus } | { ok: false; conflicts: Conflicts | null };

/** git's progress while cloning. `progress` is a percentage of the current stage. */
export interface CloneProgress {
  stage: string;
  progress: number;
  processed: number;
  total: number;
}

export interface CloneOptions {
  /** Where to clone to. Default: a folder named after the repository in ~/writer. */
  path?: string;
  onProgress?: (p: CloneProgress) => void;
  /** Aborting closes the request, which stops the clone. */
  signal?: AbortSignal;
}

/** What an operation committed: the commit (null if nothing changed) and the files it wrote. */
export interface OperationResult {
  commit: string | null;
  files: string[];
}

export interface EntityFields {
  name?: string;
  aliases?: string[];
  summary?: string | null;
  image?: string | null;
  image_focus?: [number, number] | null;
  fields?: Record<string, FieldValue>;
  /** Its fields' values from pieces on (D18, format 3), the whole list; null removes it. */
  changes?: FieldChange[] | null;
  /** When it happened, and for how long (D31): an event's; null removes it. */
  when?: StoryTime | null;
  duration?: string | null;
  tags?: string[];
}

/** A writer's note's fields (null removes one); `note` is its prose. */
export interface NoteFields {
  title?: string;
  tags?: string[] | null;
  /** The scenes it belongs to (heffrey78/gh-writer#222). */
  scenes?: string[] | null;
  /** On a new note: the scenes, of its own, it's pinned in. */
  pinned?: string[];
  /** The color the writer gave it (D24); null takes it off. */
  color?: NoteColor | null;
  note?: string | null;
}

export interface RelationshipFields {
  from?: string;
  to?: string;
  type?: string;
  since?: string | null;
  until?: string | null;
  note?: string | null;
}

/** Something that refers to an entity, listed when deleting it is refused. */
export type Reference =
  | { kind: "scene"; id: string; title: string; via: string[] }
  | { kind: "relationship"; id: string; type: string; other: string }
  /** An entry naming it in one of its fields (D18): `field` is that field's label. */
  | { kind: "entity"; id: string; title: string; field?: string }
  | { kind: "note"; id: string; title: string }
  /** A module's record, by its type's key: an off-page event, "event". */
  | { kind: string & {}; id: string; title: string };

/** A scene, chapter or part that was deleted and can be brought back. */
export interface DeletedItem {
  commit: string;
  date: string;
  /** The piece's key in the book's kind ("scene"), or the section's level ("chapter", "part"). */
  kind: string;
  id: string;
  title: string;
  path: string;
}

export type DeleteResult = ({ ok: true } & OperationResult) | { ok: false; references: Reference[] };

/** A dictation not yet placed, as the shelf lists it: its first words and how many. */
export interface DictationListed {
  id: string;
  created: string;
  words: number;
  first: string;
  hash: string;
}

/** A dictation's text, with the hash to write it over. */
export interface DictationFile {
  id: string;
  created: string;
  text: string;
  hash: string;
}

export type WriteResult = { ok: true; hash: string } | { ok: false; current: TextFile | null };

/** A non-2xx answer other than a write conflict. `status` 0 means the server couldn't be reached. */
export class ApiError extends Error {
  readonly status: number;
  readonly code: string;
  /** git's own output behind a git failure, for a "details" disclosure. */
  readonly detail: string | undefined;

  constructor(status: number, code: string, message: string, detail?: string) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }

  /** Worth trying again: the server was unreachable or failed, rather than refusing the request. */
  get retryable(): boolean {
    return this.status === 0 || this.status >= 500 || this.status === 408 || this.status === 429;
  }
}

export interface ApiOptions {
  /** Where the server is. Default: the page's own origin. */
  baseUrl?: string;
  /** Extra headers on every request. */
  headers?: Record<string, string>;
  fetch?: typeof globalThis.fetch;
}

export interface RequestOptions {
  /** Let the request outlive the page (page hide, unload). Browsers cap keepalive bodies at 64 kB. */
  keepalive?: boolean;
}

export type Api = ReturnType<typeof createApi>;

/**
 * Where the app shows a picture from: images/<path> through the server, with its version (the model's
 * `images`) so a replaced picture isn't shown from the cache. Undefined for a path outside images/,
 * which the server doesn't serve.
 */
export function imageUrl(novelId: string, path: string | undefined, version?: string, baseUrl = ""): string | undefined {
  if (!path?.startsWith("images/") || path.split("/").some((s) => s === "" || s.startsWith("."))) return undefined;
  const rest = path.slice("images/".length).split("/").map(encodeURIComponent).join("/");
  return `${baseUrl}/api/novels/${encodeURIComponent(novelId)}/images/${rest}${version ? `?v=${encodeURIComponent(version)}` : ""}`;
}

/** Where the thumbnail of the picture at `path` (images/…) is kept on this device (#374), at a grid's width: 192 or 384. */
export function thumbnailUrl(novelId: string, path: string, width: 192 | 384, version?: string, baseUrl = ""): string | undefined {
  const image = imageUrl(novelId, path, undefined, baseUrl);
  return image && `${image.replace("/images/", "/thumbnails/")}?w=${width}${version ? `&v=${encodeURIComponent(version)}` : ""}`;
}

/** A library novel's cover, for the shelf (read without opening the novel), or undefined if it has none. */
export function coverUrl(novel: { id: string; cover?: string; coverVersion?: string }, baseUrl = ""): string | undefined {
  if (!novel.cover || !novel.coverVersion) return undefined;
  return `${baseUrl}/api/library/${encodeURIComponent(novel.id)}/cover?v=${encodeURIComponent(novel.coverVersion)}`;
}

/** Browsers refuse keepalive requests with larger bodies; stay under their 64 kB budget. */
const KEEPALIVE_LIMIT = 60_000;

export function createApi({ baseUrl = "", headers = {}, fetch = globalThis.fetch.bind(globalThis) }: ApiOptions = {}) {
  /** `passing` names the 409 code the caller handles itself (a stale write or resolution); any other failure throws. */
  async function request<T>(
    method: string,
    path: string,
    body?: unknown,
    { keepalive = false, passing }: RequestOptions & { passing?: string } = {},
  ): Promise<{ status: number; data: T }> {
    const text = body === undefined ? undefined : JSON.stringify(body);
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, {
        method,
        headers: { ...(text !== undefined ? { "content-type": "application/json" } : {}), ...headers },
        ...(text !== undefined ? { body: text } : {}),
        credentials: "same-origin",
        keepalive: keepalive && (text?.length ?? 0) < KEEPALIVE_LIMIT,
      });
    } catch (e) {
      throw new ApiError(0, "UNREACHABLE", `Couldn't reach Writer: ${e instanceof Error ? e.message : String(e)}`);
    }
    const data = (res.status === 204 ? undefined : await res.json().catch(() => undefined)) as T & { code?: string; error?: string; detail?: string };
    if (!res.ok && !(res.status === 409 && passing !== undefined && data?.code === passing)) {
      throw new ApiError(res.status, data?.code ?? "HTTP", data?.error ?? `${method} ${path}: HTTP ${res.status}`, typeof data?.detail === "string" ? data.detail : undefined);
    }
    return { status: res.status, data };
  }

  const file = (novelId: string, path: string) => `/api/novels/${encodeURIComponent(novelId)}/files/${path.split("/").map(encodeURIComponent).join("/")}`;

  /** Send an image's bytes (the request's body, with its type); failures throw as `request`'s do. */
  async function upload<T>(method: string, path: string, image: Blob): Promise<T> {
    let res: Response;
    try {
      res = await fetch(`${baseUrl}${path}`, { method, headers: { "content-type": image.type || "application/octet-stream", ...headers }, body: image, credentials: "same-origin" });
    } catch (e) {
      throw new ApiError(0, "UNREACHABLE", `Couldn't reach Writer: ${e instanceof Error ? e.message : String(e)}`);
    }
    const data = (await res.json().catch(() => undefined)) as T & { code?: string; error?: string };
    if (!res.ok) throw new ApiError(res.status, data?.code ?? "HTTP", data?.error ?? `${method} ${path}: HTTP ${res.status}`);
    return data;
  }

  return {
    session: async () => (await request<{ authenticated: boolean }>("GET", "/api/session")).data,
    /** The app's version, its Node and git, and a newer release if there is one. */
    app: async () => (await request<AppInfo>("GET", "/api/app")).data,
    /** Who git signs as on this computer (null if it doesn't know), and a suggestion from the GitHub account (null signed out). */
    identity: async () => (await request<{ identity: GitIdentity | null; suggestion: GitIdentity | null }>("GET", "/api/identity")).data,
    /** Set who git signs as on this computer. Work waiting for it is committed. Rejects with BAD_IDENTITY. */
    setIdentity: async (identity: GitIdentity) => (await request<{ identity: GitIdentity }>("PUT", "/api/identity", identity)).data.identity,
    /** The licence texts the desktop app ships. */
    licenses: async () => (await request<{ licenses: License[] }>("GET", "/api/app/licenses")).data.licenses,
    /** The library, its notices, and the folder new novels and clones go in (~ for home). */
    library: async () =>
      (await request<{ novels: LibraryEntry[]; notices: LibraryNotice[]; folder: string; kinds: { key: string; label: string; sets: { key: string; label: string; description: string }[] }[]; strays: { path: string; title: string }[] }>("GET", "/api/library")).data,
    /** Start a novel from the template. Rejects with NEEDS_IDENTITY when git doesn't know the author: send `identity` then. */
    createNovel: async (novel: NewNovel) => (await request<{ novel: LibraryEntry }>("POST", "/api/library/new", novel)).data.novel,
    addNovel: async (path: string) => (await request<{ novel: LibraryEntry }>("POST", "/api/library", { path })).data.novel,
    /** Clone owner/name or a URL into the library. Rejects with an ApiError carrying git's code (AUTH, NOT_FOUND…) and guidance. */
    clone: async (repo: string, { path, onProgress, signal }: CloneOptions = {}): Promise<LibraryEntry> => {
      let res: Response;
      try {
        res = await fetch(`${baseUrl}/api/library/clone`, {
          method: "POST",
          headers: { "content-type": "application/json", ...headers },
          body: JSON.stringify(path ? { repo, path } : { repo }),
          credentials: "same-origin",
          ...(signal ? { signal } : {}),
        });
      } catch (e) {
        if (signal?.aborted) throw e;
        throw new ApiError(0, "UNREACHABLE", `Couldn't reach Writer: ${e instanceof Error ? e.message : String(e)}`);
      }
      if (!res.ok || !res.body) {
        const data = (await res.json().catch(() => undefined)) as { code?: string; error?: string } | undefined;
        throw new ApiError(res.status, data?.code ?? "HTTP", data?.error ?? `Clone: HTTP ${res.status}`);
      }
      for await (const { event, data } of serverEvents(res.body)) {
        if (event === "progress") onProgress?.(data as CloneProgress);
        else if (event === "done") return (data as { novel: LibraryEntry }).novel;
        else if (event === "error") {
          const { code, error, detail } = data as { code: string; error: string; detail?: string };
          throw new ApiError(400, code, error, detail);
        }
      }
      throw new ApiError(0, "UNREACHABLE", "The clone stopped before it finished.");
    },
    github: {
      account: async () => (await request<GitHubStatus>("GET", "/api/github/account")).data,
      /** Start signing in with a code entered on github.com. */
      startDevice: async () => (await request<DeviceCode>("POST", "/api/github/device")).data,
      /** Ask once whether the code has been entered. */
      pollDevice: async () => (await request<DevicePoll>("POST", "/api/github/device/poll")).data,
      /** Sign in with the gh CLI's account. */
      useGh: async () => (await request<GitHubStatus>("POST", "/api/github/gh")).data,
      signOut: async () => (await request<GitHubStatus>("DELETE", "/api/github/account")).data,
      /** The author's repositories, most recently pushed first. */
      repos: async () => (await request<{ repos: RepoSummary[] }>("GET", "/api/github/repos")).data.repos,
      /** Put a local novel on GitHub: a new repository (private unless `private: false`), pushed to and synced with. */
      publish: async (novelId: string, repo: { name: string; description?: string; private?: boolean }) =>
        (await request<{ remote: string; status: SyncStatus }>("POST", `/api/novels/${encodeURIComponent(novelId)}/publish`, repo)).data,
    },
    removeNovel: async (id: string) => void (await request("DELETE", `/api/library/${encodeURIComponent(id)}`)),
    /** What deleting the book in `path` would lose (#98): whether it's on GitHub, and its changes and versions not there. */
    unsynced: async (path: string) => (await request<{ onGitHub: boolean; changes: number; versions: number }>("GET", `/api/library/unsynced?path=${encodeURIComponent(path)}`)).data,
    /** Delete a book on the shelf, or one in the books folder that isn't on it: its folder too. */
    deleteBook: async (path: string) => void (await request("POST", "/api/library/delete", { path })),
    /** The story model (core's Novel), the hash of each file it was read from, and a version of each picture it shows. */
    novel: async <Novel = unknown>(id: string) => (await request<{ novel: Novel; files: Record<string, string>; images: Record<string, string> }>("GET", `/api/novels/${encodeURIComponent(id)}`)).data,
    /** Give the book a cover (JPEG or PNG bytes, already resized): images/cover.jpg and `cover:` in book.yaml, one commit. */
    setCover: (id: string, image: Blob) => upload<OperationResult & { cover: string }>("PUT", `/api/novels/${encodeURIComponent(id)}/cover`, image),
    /** Save a picture for the prose (JPEG or PNG, already resized) under images/, named from `name`; the scene that names it commits it. */
    addPicture: (id: string, image: Blob, name: string) => upload<{ path: string }>("PUT", `/api/novels/${encodeURIComponent(id)}/images?name=${encodeURIComponent(name)}`, image),
    /** The picture menu (#372): Copy to… another place, Delete from the book (every use, and the file), Replace… everywhere. Each one commit, undone by bible.undo. */
    pictures: {
      /** A picture nothing shows yet (JPEG or PNG, already resized), with its description if it has one (#530); without, named from `name`. */
      add: (id: string, image: Blob, { description, name }: { description: string; name: string }) =>
        upload<OperationResult & { path: string }>("PUT", `/api/novels/${encodeURIComponent(id)}/pictures?description=${encodeURIComponent(description)}&name=${encodeURIComponent(name)}`, image),
      /** What a picture shows, kept for it while no text or board describes it (D36). */
      describe: async (id: string, path: string, description: string) => (await request<OperationResult>("POST", `/api/novels/${encodeURIComponent(id)}/pictures/describe`, { path, description })).data,
      copy: async (id: string, picture: { path: string; alt: string; width?: number; height?: number }, to: { kind: "piece" | "note" | "entry" | "record" | "file"; id: string }) =>
        (await request<OperationResult & { file: string }>("POST", `/api/novels/${encodeURIComponent(id)}/pictures/copy`, { ...picture, to })).data,
      delete: async (id: string, path: string) => (await request<OperationResult & { uses: PictureUse[] }>("POST", `/api/novels/${encodeURIComponent(id)}/pictures/delete`, { path })).data,
      replace: async (id: string, from: string, to: string) => (await request<OperationResult>("POST", `/api/novels/${encodeURIComponent(id)}/pictures/replace`, { from, to })).data,
    },
    /** Every picture file in images/, newest first (#374): what the Pictures page lists, with what uses each from the model. */
    pictureFiles: async (id: string) => (await request<{ pictures: { path: string; size: number; modified: number }[] }>("GET", `/api/novels/${encodeURIComponent(id)}/pictures`)).data.pictures,
    /** Keep a thumbnail the page made (a JPEG) in this device's cache: never in the book. */
    keepThumbnail: async (id: string, path: string, width: 192 | 384, image: Blob) => void (await upload<unknown>("PUT", thumbnailUrl(id, path, width)!, image)),
    removeCover: async (id: string) => (await request<OperationResult>("POST", `/api/novels/${encodeURIComponent(id)}/cover/delete`)).data,
    readFile: async (novelId: string, path: string) => (await request<TextFile & { path: string }>("GET", file(novelId, path))).data,
    /** Write if the file on disk still has hash `base` (null: doesn't exist); otherwise the current file comes back. */
    writeFile: async (novelId: string, path: string, content: string, base: string | null, options?: RequestOptions): Promise<WriteResult> => {
      const { status, data } = await request<{ hash: string; current: TextFile | null }>("PUT", file(novelId, path), { content, base }, { ...options, passing: "CONFLICT" });
      return status === 409 ? { ok: false, current: data.current } : { ok: true, hash: data.hash };
    },
    sync: async (id: string) => (await request<SyncStatus>("GET", `/api/novels/${encodeURIComponent(id)}/sync`)).data,
    /** Compile the manuscript (or chapters from…to) with a preset, to one format: the file, its name, and characters the PDF couldn't show. */
    compile: async (id: string, options: { format: "docx" | "epub" | "pdf"; preset?: string; from?: string; to?: string }) => {
      const res = await fetch(`${baseUrl}/api/novels/${encodeURIComponent(id)}/compile`, {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify(options),
        credentials: "same-origin",
      }).catch((e: unknown) => {
        throw new ApiError(0, "UNREACHABLE", `Couldn't reach Writer: ${e instanceof Error ? e.message : String(e)}`);
      });
      if (!res.ok) {
        const data = (await res.json().catch(() => ({}))) as { code?: string; error?: string };
        throw new ApiError(res.status, data.code ?? "HTTP", data.error ?? `Compile failed: HTTP ${res.status}`);
      }
      const filename = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `novel.${options.format}`;
      const missing = [...decodeURIComponent(res.headers.get("x-missing-characters") ?? "")];
      const coverProblem = res.headers.get("x-cover-problem");
      return { blob: await res.blob(), filename, missing, ...(coverProblem ? { coverProblem: decodeURIComponent(coverProblem) } : {}) };
    },
    /** Newest first. */
    checkpoints: async (id: string) => (await request<{ checkpoints: Checkpoint[] }>("GET", `/api/novels/${encodeURIComponent(id)}/checkpoints`)).data.checkpoints,
    createCheckpoint: async (id: string, name: string) =>
      (await request<{ checkpoint: Checkpoint }>("POST", `/api/novels/${encodeURIComponent(id)}/checkpoints`, { name })).data.checkpoint,
    /** The whole manuscript, or one scene; `undo` in the result is the checkpoint that reverses it. */
    restoreCheckpoint: async (id: string, checkpointId: string, sceneId?: string) =>
      (
        await request<RestoreResult>(
          "POST",
          `/api/novels/${encodeURIComponent(id)}/checkpoints/${encodeURIComponent(checkpointId)}/restore`,
          sceneId === undefined ? {} : { sceneId },
        )
      ).data,
    /** The main version first. */
    versions: async (id: string) => (await request<{ versions: Version[] }>("GET", `/api/novels/${encodeURIComponent(id)}/versions`)).data.versions,
    /** Start a version from the open one (or from checkpoint `from`: a discarded version brought back), and open it. */
    startVersion: async (id: string, name: string, from?: string) =>
      (await request<{ version: Version }>("POST", `/api/novels/${encodeURIComponent(id)}/versions`, from === undefined ? { name } : { name, from })).data.version,
    switchVersion: async (id: string, versionId: string) =>
      (await request<{ version: Version }>("POST", `/api/novels/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/switch`)).data.version,
    /** Merge a version into the main version (which opens). */
    adoptVersion: async (id: string, versionId: string) => (await request<AdoptResult>("POST", `/api/novels/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/adopt`)).data,
    /** Finish adopting with the author's choices; if things moved on, the fresh conflicts instead. */
    resolveAdoption: async (id: string, versionId: string, upstream: string, files: Record<string, FileResolution>): Promise<ResolveAdoptionResult> => {
      const { status, data } = await request<{ commit: string; conflicts?: Conflicts | null }>(
        "POST",
        `/api/novels/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/adopt/resolve`,
        { upstream, files },
        { passing: "STALE" },
      );
      return status === 409 ? { ok: false, conflicts: data.conflicts ?? null } : { ok: true, commit: data.commit };
    },
    /** A scene from another version, into the open one; `undo` in the result reverses it. */
    bringScene: async (id: string, versionId: string, sceneId: string) =>
      (await request<RestoreResult>("POST", `/api/novels/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}/scenes/${encodeURIComponent(sceneId)}/bring`)).data,
    /** Kept as an automatic checkpoint first: `checkpoint` in the result brings it back. */
    discardVersion: async (id: string, versionId: string) =>
      (await request<DiscardResult>("DELETE", `/api/novels/${encodeURIComponent(id)}/versions/${encodeURIComponent(versionId)}`)).data,
    /** The writer's arrangement of the sidebar in book.yaml, or null for the kind's again (#63): one commit. */
    setSidebar: async (id: string, sidebar: SidebarFile | null) => (await request<OperationResult>("PUT", `/api/novels/${encodeURIComponent(id)}/sidebar`, { sidebar })).data,
    /** Set book.yaml's targets (null removes one): one commit. */
    setTarget: async (id: string, target: { words?: number | null; date?: string | null; daily?: number | null }) =>
      (await request<OperationResult>("PUT", `/api/novels/${encodeURIComponent(id)}/target`, target)).data,
    /**
     * A module's route under a book (D14): /api/novels/:id/<module>/<path>, such as story-time's PUT
     * calendar. A refusal with the code `passing` (409) is answered, its `code` saying so, not thrown.
     */
    module: async <T>(id: string, module: string, method: string, path: string, body?: unknown, { passing }: { passing?: string } = {}) =>
      (await request<T>(method, `/api/novels/${encodeURIComponent(id)}/${encodeURIComponent(module)}${path ? `/${path}` : ""}`, body, passing === undefined ? {} : { passing })).data,
    /** The writing history: days with words added and removed and the book's length, the words now, and the target. */
    stats: async (id: string) => (await request<WritingStats>("GET", `/api/novels/${encodeURIComponent(id)}/stats`)).data,
    /** What changed between two states of the novel: each "now", "version:<id>" or "checkpoint:<id>". */
    compare: async (id: string, from: string, to: string) =>
      (await request<{ comparison: Comparison }>("GET", `/api/novels/${encodeURIComponent(id)}/compare?${new URLSearchParams({ from, to })}`)).data.comparison,
    /** One scene's text between the two, paragraph by paragraph, word by word where reworded. */
    compareScene: async (id: string, sceneId: string, from: string, to: string) =>
      (await request<{ paragraphs: ParagraphDiff[] }>("GET", `/api/novels/${encodeURIComponent(id)}/compare/scene/${encodeURIComponent(sceneId)}?${new URLSearchParams({ from, to })}`)).data.paragraphs,
    /** The conflicts a sync left to settle, or null. */
    conflicts: async (id: string) => (await request<{ conflicts: Conflicts | null }>("GET", `/api/novels/${encodeURIComponent(id)}/conflicts`)).data.conflicts,
    /**
     * Settle the conflicts: the merge is committed and pushed. If they changed since they were read
     * (the remote moved, or a file changed), nothing happens and the fresh conflicts come back.
     */
    resolveConflicts: async (id: string, upstream: string, files: Record<string, FileResolution>): Promise<ResolveResult> => {
      const { status, data } = await request<SyncStatus & { conflicts?: Conflicts | null }>(
        "POST",
        `/api/novels/${encodeURIComponent(id)}/conflicts/resolve`,
        { upstream, files },
        { passing: "STALE" },
      );
      return status === 409 ? { ok: false, conflicts: data.conflicts ?? null } : { ok: true, status: data };
    },
    /** The story bible's changes: each is one commit; refusals throw ApiError with the server's code (STALE, BAD_REQUEST, BLOCKED…). */
    bible: bibleApi((id) => `/api/novels/${encodeURIComponent(id)}/bible`, request, upload),
    issues: issuesApi((id) => `/api/novels/${encodeURIComponent(id)}/issues`, request),
    /**
     * A book's tasks (D26), saved like typing: committed with the next autosave. Refusals throw ApiError
     * (STALE, BAD_REQUEST, NOT_FOUND). The prose saves through files.write.
     */
    tasks: tasksApi((id) => `/api/novels/${encodeURIComponent(id)}/tasks`, request),
    /** Across the shelf, and what's kept on this device only: what's due, reminders, snoozes, ticks from a notification's Done. */
    shelfTasks: shelfTasksApi(request),
    /** Reshaping the manuscript: each is one commit; IDs never change. */
    manuscript: manuscriptApi((id) => `/api/novels/${encodeURIComponent(id)}/manuscript`, request),
    /** Hand-placed diagram positions (diagrams/layouts.yaml), saved like typing: committed with the next autosave. */
    saveLayout: async (id: string, diagram: string, positions: Record<string, { x: number; y: number }>) =>
      (await request<{ file: string; hash: string }>("PUT", `/api/novels/${encodeURIComponent(id)}/diagrams/${encodeURIComponent(diagram)}/layout`, { positions })).data,
    /** Sync with the remote now; resolves with the status once it's done. */
    syncNow: async (id: string) => (await request<SyncStatus>("POST", `/api/novels/${encodeURIComponent(id)}/sync`)).data,
    /** Dictations not yet placed (D25): files of their own on this device, in no book. */
    dictations: {
      list: async () => (await request<{ dictations: DictationListed[] }>("GET", "/api/dictations")).data.dictations,
      read: async (id: string) => (await request<DictationFile>("GET", `/api/dictations/${encodeURIComponent(id)}`)).data,
      /** Write if the file still has hash `base` (null: a new one); otherwise what's there now comes back (null: gone). */
      write: async (id: string, text: string, base: string | null, options?: RequestOptions): Promise<{ ok: true; hash: string } | { ok: false; current: DictationFile | null }> => {
        const { status, data } = await request<{ hash: string; current: DictationFile | null }>("PUT", `/api/dictations/${encodeURIComponent(id)}`, { text, base }, { ...options, passing: "CONFLICT" });
        return status === 409 ? { ok: false, current: data.current } : { ok: true, hash: data.hash };
      },
      remove: async (id: string) => void (await request("DELETE", `/api/dictations/${encodeURIComponent(id)}`)),
    },
    /** The writer's notes (D12), one commit each. */
    notes: {
      /** Without a title, its first words are its title (as Keep's), its file named from them once it's left (settle). */
      create: (id: string, fields: NoteFields) => request<OperationResult & { id: string; file: string }>("POST", `/api/novels/${encodeURIComponent(id)}/notes`, fields).then((r) => r.data),
      update: (id: string, note: string, changes: NoteFields, base?: string) =>
        request<OperationResult & { file: string }>("PATCH", `/api/novels/${encodeURIComponent(id)}/notes/${encodeURIComponent(note)}`, { changes, ...(base ? { base } : {}) }).then((r) => r.data),
      /** Pin it to the top of a scene's notes (the scene's other unpinned), or unpin it. */
      pin: (id: string, note: string, scene: string, pinned: boolean) =>
        request<OperationResult>("POST", `/api/novels/${encodeURIComponent(id)}/notes/${encodeURIComponent(note)}/pin`, { scene, pinned }).then((r) => r.data),
      /** Left: untitled and empty, removed (`file` null); untitled, its file named from its first words; `named`, its file follows its new title. */
      settle: (id: string, note: string, { base, named }: { base?: string | undefined; named?: boolean }) =>
        request<OperationResult & { file: string | null }>("POST", `/api/novels/${encodeURIComponent(id)}/notes/${encodeURIComponent(note)}/settle`, { ...(base ? { base } : {}), ...(named ? { named } : {}) }).then((r) => r.data),
      delete: (id: string, note: string, base?: string) => request<OperationResult>("POST", `/api/novels/${encodeURIComponent(id)}/notes/${encodeURIComponent(note)}/delete`, base ? { base } : {}).then((r) => r.data),
      /** To a scene at the end of `chapter`; the note kept (naming it) or removed. What a module makes of a note is its route's. */
      promote: (id: string, note: string, chapter: string, { keep }: { keep: boolean }) =>
        request<OperationResult & { id: string; file: string }>("POST", `/api/novels/${encodeURIComponent(id)}/notes/${encodeURIComponent(note)}/promote`, { chapter, keep }).then((r) => r.data),
      /** To an event of a type (D31): one plain line its summary, the note kept (naming it) or removed; a longer note is always kept, mentioning it. */
      toEvent: (id: string, note: string, type: string, { keep }: { keep: boolean }) =>
        request<OperationResult & { id: string; file: string }>("POST", `/api/novels/${encodeURIComponent(id)}/notes/${encodeURIComponent(note)}/event`, { type, keep }).then((r) => r.data),
    },
    /** Make the book a book of the kind `to` (#39), one commit; `notes` say what it did that the writer should know. */
    convert: async (id: string, to: string) => (await request<OperationResult & { notes: string[] }>("POST", `/api/novels/${encodeURIComponent(id)}/convert`, { to })).data,
    /**
     * Move the book on, one commit: with `entryNotes`, its entries' notes into the book's notes (D20);
     * with `shape`, to its kind's newest shape (D23). `migrated` is false when there was nothing to move.
     */
    migrate: async (id: string, { entryNotes = false, shape = false, links = false, sides, choices, labels, leaveOut }: { entryNotes?: boolean; shape?: boolean; links?: boolean; sides?: Record<string, LinkSide>; choices?: Record<string, FoldChoice>; labels?: Record<string, LabelFold>; leaveOut?: string[] } = {}) =>
      (
        await request<OperationResult & { migrated: boolean }>("POST", `/api/novels/${encodeURIComponent(id)}/migrate`, {
          ...(entryNotes ? { entryNotes } : {}),
          ...(shape ? { shape } : {}),
          ...(links ? { links, ...(sides ? { sides } : {}), ...(choices ? { choices } : {}), ...(labels ? { labels } : {}), ...(leaveOut ? { leaveOut } : {}) } : {}),
        })
      ).data,
    /** What moving the book's relationships into its entries would do (#443), as `sides`, `choices` and `labels` ask; null when it has none. */
    linksMove: async (id: string, { sides, choices, labels, leaveOut }: { sides?: Record<string, LinkSide>; choices?: Record<string, FoldChoice>; labels?: Record<string, LabelFold>; leaveOut?: string[] } = {}) =>
      (await request<{ plan: RelationshipsMovePlan | null }>("POST", `/api/novels/${encodeURIComponent(id)}/migrate/links`, { ...(sides ? { sides } : {}), ...(choices ? { choices } : {}), ...(labels ? { labels } : {}), ...(leaveOut ? { leaveOut } : {}) })).data.plan,
  };
}

/** The events of a text/event-stream body, as they arrive. */
export async function* serverEvents(body: ReadableStream<Uint8Array>): AsyncGenerator<{ event: string; data: unknown }> {
  const decoder = new TextDecoder();
  let buffer = "";
  for await (const chunk of body as unknown as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true }).replace(/\r\n?/g, "\n");
    let end;
    while ((end = buffer.indexOf("\n\n")) !== -1) {
      const block = buffer.slice(0, end);
      buffer = buffer.slice(end + 2);
      const lines = block.split("\n");
      const data = lines.filter((l) => l.startsWith("data:")).map((l) => l.slice(5).replace(/^ /, "")).join("\n");
      if (!data) continue;
      const event = lines.find((l) => l.startsWith("event:"))?.slice(6).trim() ?? "message";
      yield { event, data: JSON.parse(data) as unknown };
    }
  }
}

type Request = <T>(method: string, path: string, body?: unknown, options?: RequestOptions & { passing?: string }) => Promise<{ status: number; data: T }>;

/** A comment on an issue; a negative ID until one made offline is on GitHub. */
export interface IssueComment {
  id: number;
  body: string;
  author: string;
  createdAt: string;
  updatedAt: string;
  url: string;
  pending?: boolean;
}

/** A GitHub issue of the novel's repository, as Writer has it (number negative while made offline). */
export interface Issue {
  number: number;
  title: string;
  body: string;
  state: "open" | "closed";
  labels: string[];
  milestone: number | null;
  author: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  url: string;
  commentCount: number;
  comments: IssueComment[];
  /** Changes made offline and not on GitHub yet. */
  pending?: boolean;
}

export interface IssueLabel {
  name: string;
  color: string;
  description: string;
}

export interface Milestone {
  number: number;
  title: string;
  state: "open" | "closed";
}

export interface IssuesStatus {
  repo: GitHubRepo | null;
  refreshedAt: string | null;
  error?: { code: string; message: string; resetAt?: string };
  queued: number;
  failed: { id: string; description: string; error: string }[];
}

export interface IssueFilter {
  state?: "open" | "closed" | "all";
  labels?: string[];
  milestone?: number | "none";
  q?: string;
}

export interface IssueInput {
  title?: string;
  body?: string;
  labels?: string[];
  milestone?: number | null;
  state?: "open" | "closed";
}

export interface IssueList {
  issues: Omit<Issue, "comments">[];
  labels: IssueLabel[];
  milestones: Milestone[];
  status: IssuesStatus;
}

function issuesApi(root: (novelId: string) => string, request: Request) {
  const call = async <T>(method: string, novelId: string, path: string, body?: unknown) => (await request<T>(method, `${root(novelId)}${path}`, body)).data;
  return {
    list: (novelId: string, filter: IssueFilter = {}) => {
      const q = new URLSearchParams();
      if (filter.state) q.set("state", filter.state);
      if (filter.labels?.length) q.set("labels", filter.labels.join(","));
      if (filter.milestone !== undefined) q.set("milestone", String(filter.milestone));
      if (filter.q) q.set("q", filter.q);
      const query = q.toString();
      return call<IssueList>("GET", novelId, query ? `?${query}` : "");
    },
    get: (novelId: string, number: number) => call<Issue>("GET", novelId, `/${number}`),
    create: (novelId: string, input: IssueInput & { title: string }) => call<Issue>("POST", novelId, "", input),
    update: (novelId: string, number: number, input: IssueInput) => call<Issue>("PATCH", novelId, `/${number}`, input),
    comment: (novelId: string, number: number, body: string) => call<IssueComment>("POST", novelId, `/${number}/comments`, { body }),
    /** Raise an issue about a passage: quoted, linked, labelled with its kind, and anchored (heffrey78/gh-writer#9). */
    raise: (novelId: string, passage: { path: string; scene: string; sceneTitle: string; quote: string; title: string; details?: string; kind?: IssueLabel; labels?: string[] }) =>
      call<Issue>("POST", novelId, "/passage", passage),
    /** Make a label on the repository (with its colour) if it isn't there yet. */
    ensureLabel: (novelId: string, label: IssueLabel) => call<IssueLabel>("POST", novelId, "/labels", label),
    /** Delete a label from the repository (a deleted entry's): its issues lose it. */
    deleteLabel: (novelId: string, name: string) => call<object>("DELETE", novelId, `/labels/${encodeURIComponent(name)}`),
    /** Make a milestone on GitHub (needs GitHub: not queued offline). */
    createMilestone: (novelId: string, title: string) => call<Milestone>("POST", novelId, "/milestones", { title }),
    updateMilestone: (novelId: string, number: number, change: { title?: string; state?: "open" | "closed" }) => call<Milestone>("PATCH", novelId, `/milestones/${number}`, change),
    /** Bring the cache up to date with GitHub, and send changes made offline. */
    refresh: (novelId: string) => call<{ changed: boolean; status: IssuesStatus }>("POST", novelId, "/refresh"),
    /** Drop a change GitHub refused. */
    discard: (novelId: string, change: string) => call<{ status: IssuesStatus }>("DELETE", novelId, `/queue/${encodeURIComponent(change)}`),
  };
}

/** A task's fields as a change gives them (null removes one): times, rules and reminders in words, as the file has them. */
export interface TaskFields {
  title?: string | null;
  status?: TaskStatus;
  due?: Day | null;
  /** daily, every 3 days, on mon, thu, every 2 weeks on fri, monthly… */
  repeat?: string | null;
  until?: Day | null;
  /** "09:00", or "15:00 America/New_York" for a task fixed to another place. */
  at?: string | null;
  /** at the time, 30 min before, the day before at 18:00… */
  remind?: string | string[] | null;
  done?: Day | null;
  kind?: string | null;
  piece?: string | null;
  quote?: string | null;
  entries?: string[] | null;
  /** The prose. */
  body?: string;
}

/** What a task change wrote (`files` empty when nothing changed), and the file it's about with its hash now. */
export interface TaskChange {
  files: string[];
  file: string;
  hash: string;
}

/** A one-off task on its due day, or an occurrence of a repeating one, in a list of what's due. */
export interface AgendaItem {
  task: string;
  day: Day;
  overdue?: true;
  missed?: number;
  ticked?: true;
  skipped?: true;
}

export interface TaskList {
  tasks: Task[];
  /** Each task file's hash, by path: the base for a change. */
  hashes: Record<string, string>;
  ticks: Record<string, TaskTick[]>;
  /** tasks/_done.yaml's hash, null when there's none yet. */
  log: string | null;
  /** On the `today` asked for: Now (due, with missed counts, and ticked today), Next (the next seven days), Any time (IDs). */
  agenda: { now: AgendaItem[]; next: AgendaItem[]; anyTime: string[] };
}

/** A book's tasks due now, for the shelf. */
export interface ShelfDue {
  book: string;
  title: string;
  kind: string;
  /** Its kind's words for tasks and for now ("To do", "Today"). */
  words: { task: Noun; now: string };
  now: ShelfItem[];
}

/** A task due now on the shelf: its occurrence, its title, its time (minutes after midnight, in `zone` if it names one), and whether it repeats. */
export type ShelfItem = AgendaItem & { title: string; repeats?: true; at?: number; zone?: string };

/** A reminder across the shelf: `instant` (ms) when it fires on this device; `wall` the file's own wall-clock time. */
export interface ShelfReminder {
  book: string;
  task: string;
  title: string;
  occurrence: Day;
  wall: string;
  instant: number;
  zone?: string;
  snoozed?: true;
  /** The occurrence's own time (ms), where the task has a time of day. */
  due?: number;
  /** A repeating task's occurrence: Done ticks it. */
  repeats?: true;
}

export interface Snooze {
  book: string;
  task: string;
  on: Day;
  /** When to remind again (ms). */
  until: number;
}

export interface PendingTick {
  book: string;
  task: string;
  on: Day;
  skipped?: boolean;
}

function tasksApi(root: (novelId: string) => string, request: Request) {
  const call = async <T>(method: string, novelId: string, path: string, body?: unknown) => (await request<T>(method, `${root(novelId)}${path}`, body)).data;
  const task = (id: string) => `/${encodeURIComponent(id)}`;
  return {
    /** Every task, with its file's hash, the ticks, and what's due on `today` (the device's date). */
    list: (novelId: string, today?: Day) => call<TaskList>("GET", novelId, today ? `?today=${today}` : ""),
    get: (novelId: string, id: string, today?: Day) =>
      call<{ task: Task; hash: string; ticks: TaskTick[]; standing?: Standing }>("GET", novelId, `${task(id)}${today ? `?today=${today}` : ""}`),
    /** `id`: one the page picked, so a retry gives back the task already made. */
    create: (novelId: string, fields: TaskFields, id?: string) => call<TaskChange & { id: string }>("POST", novelId, "", { ...fields, ...(id ? { id } : {}) }),
    /** A new title moves the file (`file` in the answer). */
    update: (novelId: string, id: string, changes: TaskFields, base?: string) => call<TaskChange>("PATCH", novelId, task(id), { changes, ...(base ? { base } : {}) }),
    /** A repeating task's occurrence `on` (required), done or `skipped`; a one-off done on `on` (today by default). */
    tick: (novelId: string, id: string, { on, skipped }: { on?: Day; skipped?: boolean } = {}) =>
      call<TaskChange>("POST", novelId, `${task(id)}/tick`, { ...(on ? { on } : {}), ...(skipped ? { skipped } : {}) }),
    untick: (novelId: string, id: string, on?: Day) => call<TaskChange>("POST", novelId, `${task(id)}/untick`, on ? { on } : {}),
    /** `removed` is the file's text, for an Undo to write back (files.write with base null). */
    delete: (novelId: string, id: string, base?: string) => call<{ files: string[]; file: string; removed: string }>("POST", novelId, `${task(id)}/delete`, base ? { base } : {}),
    /** The GitHub mirror (D26, #309): turned on in book.yaml, the same on every device. */
    github: {
      /** When it last synced, the fields waiting for the writer's choice, and what the last sync has to say. */
      status: (novelId: string) => call<TaskMirrorStatus>("GET", novelId, "/github"),
      /** Turn the mirror on or off (book.yaml, one commit); on syncs at once. */
      setOn: (novelId: string, on: boolean) => call<TaskMirrorStatus>("PUT", novelId, "/github", { on }),
      sync: (novelId: string) => call<TaskMirrorStatus>("POST", novelId, "/github/sync"),
      /** A task's issue and its comments as cached (null: not mirrored), and its held fields. */
      issue: (novelId: string, id: string) => call<{ issue: TaskIssue | null; conflicts: TaskMirrorConflict[] }>("GET", novelId, `${task(id)}/github`),
      /** Sent now, or queued while GitHub can't be reached (`pending`). */
      comment: (novelId: string, id: string, body: string) => call<IssueComment>("POST", novelId, `${task(id)}/github/comments`, { body }),
      /** Settle a held field: keep this side's value or GitHub's. */
      settle: (novelId: string, id: string, field: TaskMirrorField, keep: "here" | "github") => call<TaskMirrorStatus>("POST", novelId, `${task(id)}/github/settle`, { field, keep }),
      /** The book's GitHub issues that aren't tasks yet (#310): the open ones, and how many are closed. Nothing changes. */
      waiting: (novelId: string) => call<IssuesWaiting>("GET", novelId, "/github/issues"),
      /** Bring the open ones in as tasks: one commit, the mirror turned on, each issue naming its task, then a sync. */
      bringIn: (novelId: string) => call<IssuesBroughtIn>("POST", novelId, "/github/import"),
    },
  };
}

/** GitHub issues that aren't tasks yet: what *Bring your GitHub issues in as tasks* would bring in. */
export interface IssuesWaiting {
  repo: GitHubRepo;
  open: { number: number; title: string; url: string }[];
  /** Closed issues stay on GitHub. */
  closed: number;
}

export interface IssuesBroughtIn {
  /** Tasks written: an issue another copy of the book brought in already is only linked. */
  made: number;
  /** Issues now naming their task. */
  linked: number;
  commit: string | null;
  /** Issues whose footer couldn't be set yet: the next sync does it. */
  failed: { number: number; message: string }[];
  closed: number;
  status: TaskMirrorStatus;
}

/** A task's field the GitHub mirror compares three ways. */
export type TaskMirrorField = "title" | "body" | "status" | "kind" | "entries" | "due" | "at" | "repeat" | "until";

/** A field changed here and on GitHub to different values, held until the writer chooses (*Changed here and on GitHub*). */
export interface TaskMirrorConflict {
  task: string;
  title: string;
  field: TaskMirrorField;
  here: string | string[] | null;
  github: string | string[] | null;
}

export interface TaskMirrorStatus {
  on: boolean;
  repo: GitHubRepo | null;
  /** When the last sync finished (ISO), for "Last synced …". */
  syncedAt: string | null;
  conflicts: TaskMirrorConflict[];
  /** What the last sync has to say: an issue gone, a change from GitHub the file couldn't take. */
  notices: { task: string; title: string; message: string }[];
  error?: { code: string; message: string; resetAt?: string };
}

export interface TaskIssue {
  number: number;
  url: string;
  comments: IssueComment[];
}

function shelfTasksApi(request: Request) {
  const call = async <T>(method: string, path: string, body?: unknown) => (await request<T>(method, `/api/tasks${path}`, body)).data;
  return {
    /** Each book with something due on `today` (the device's date). */
    due: async (today: Day) => (await call<{ books: ShelfDue[] }>("GET", `/due?today=${today}`)).books,
    /** Reminders after `from` (now by default) in the device's `zone`, soonest first, snoozes among them. */
    reminders: async (zone: string, { from, limit }: { from?: number; limit?: number } = {}) =>
      (await call<{ reminders: ShelfReminder[] }>("GET", `/reminders?${new URLSearchParams({ zone, ...(from !== undefined ? { from: String(from) } : {}), ...(limit !== undefined ? { limit: String(limit) } : {}) })}`)).reminders,
    /** Write the ticks a notification's Done kept on the device into their books. */
    applyPending: () => call<{ ticked: PendingTick[]; dropped: (PendingTick & { reason: string })[]; kept: PendingTick[] }>("POST", "/pending"),
    snoozes: async () => (await call<{ snoozes: Snooze[] }>("GET", "/snoozes")).snoozes,
    snooze: (s: Snooze) => call<{ snooze: Snooze }>("PUT", "/snoozes", s),
    /** `removed` false when there was none. */
    unsnooze: (s: Pick<Snooze, "book" | "task" | "on">) => call<{ removed: boolean }>("DELETE", `/snoozes/${encodeURIComponent(s.book)}/${encodeURIComponent(s.task)}/${s.on}`),
  };
}

/** One of the book's kind's statuses (BookKind.statuses), by its key. */
export type SceneStatusName = string;

function bibleApi(root: (novelId: string) => string, request: Request, upload: <T>(method: string, path: string, image: Blob) => Promise<T>) {
  const call = async <T>(method: string, novelId: string, path: string, body?: unknown) => (await request<T>(method, `${root(novelId)}${path}`, body)).data;
  return {
    /**
     * Give an entry a picture (JPEG or PNG bytes, already cropped and resized), with the point its
     * thumbnails centre on: saved in images/ and set as its image, one commit. `recrop`: the picture it has, cropped again, whose place it takes. `base`: the entry file's hash.
     */
    setPicture: (novelId: string, id: string, base: string, image: Blob, focus?: [number, number], { recrop = false }: { recrop?: boolean } = {}) =>
      upload<OperationResult & { file: string; image: string }>(
        "PUT",
        `${root(novelId)}/entities/${encodeURIComponent(id)}/picture?base=${encodeURIComponent(base)}${focus ? `&focus=${focus.join(",")}` : ""}${recrop ? "&recrop=1" : ""}`,
        image,
      ),
    /** Take an entry's picture away. It stays in the book (D36). */
    removePicture: (novelId: string, id: string, base: string) => call<OperationResult & { file: string }>("POST", novelId, `/entities/${encodeURIComponent(id)}/picture/delete`, { base }),
    /** `id`: one the app picked (e.g. for a mention written before the file); otherwise the server picks. */
    createEntity: (novelId: string, type: string, fields: EntityFields & { name: string }, notes?: string, id?: string) =>
      call<OperationResult & { id: string; file: string }>("POST", novelId, "/entities", { type, ...fields, ...(notes ? { notes } : {}), ...(id ? { id } : {}) }),
    updateEntity: (novelId: string, id: string, base: string, changes: EntityFields) =>
      call<OperationResult & { file: string }>("PATCH", novelId, `/entities/${encodeURIComponent(id)}`, { base, changes }),
    /** Many entries changed in one commit: each checked against its file's hash. */
    editEntries: (novelId: string, edits: { id: string; base: string; changes: EntityFields }[]) => call<OperationResult>("POST", novelId, "/entities/edit", { edits }),
    /** Several relationships added in one commit. */
    addRelationships: (novelId: string, relationships: (RelationshipFields & { from: string; to: string; type: string })[]) =>
      call<OperationResult & { ids: string[] }>("POST", novelId, "/relationships/add", { relationships }),
    /** Put a change the app just made back as it was: its files as before `commit`, one commit; STALE if any changed since. */
    undo: (novelId: string, commit: string, files: string[]) => call<OperationResult>("POST", novelId, "/undo", { commit, files }),
    /** Merge `other` into `keep` (#173): every reference moved to `keep`, `other`'s file gone, one commit; `bases`: both files' hashes. */
    mergeEntries: (novelId: string, other: string, keep: string, bases: { keep: string; other: string }) =>
      call<OperationResult>("POST", novelId, `/entities/${encodeURIComponent(other)}/merge`, { into: keep, bases }),
    /** Link all (#172): every place an entry's names are written as plain words made a mention, in one commit; `pieces` narrows it. */
    linkNames: (novelId: string, id: string, pieces?: string[], bases?: Record<string, string>) =>
      call<OperationResult & { linked: number }>("POST", novelId, `/entities/${encodeURIComponent(id)}/link-names`, { ...(pieces ? { pieces } : {}), ...(bases ? { bases } : {}) }),
    /** "Not a name here" (D19): a word in a piece that looks like an entry's name but isn't it there. */
    notAName: (novelId: string, judgement: NotName) => call<OperationResult>("POST", novelId, "/not-names", judgement),
    forgetNotAName: (novelId: string, judgement: NotName) => call<OperationResult>("POST", novelId, "/not-names/delete", judgement),
    /** "They're different" (D19): two entries that look alike but aren't the same. */
    areDifferent: (novelId: string, a: string, b: string) => call<OperationResult>("POST", novelId, "/different", { a, b }),
    forgetDifferent: (novelId: string, a: string, b: string) => call<OperationResult>("POST", novelId, "/different/delete", { a, b }),
    /** Refused (not thrown) when something refers to it: the references come back; pass confirm to delete anyway. */
    /** An event written as a piece at the end of `section` (D31): kept (naming it) or removed; refused (REFERENCED) where something refers to it. */
    writeEvent: (novelId: string, id: string, { section, keep }: { section: string; keep: boolean }) =>
      call<OperationResult & { piece: string; file: string }>("POST", novelId, `/entities/${encodeURIComponent(id)}/piece`, { section, keep }),
    deleteEntity: async (novelId: string, id: string, base: string, confirm = false): Promise<DeleteResult> => {
      const { status, data } = await request<OperationResult & { references?: Reference[] }>(
        "POST",
        `${root(novelId)}/entities/${encodeURIComponent(id)}/delete`,
        { base, confirm },
        { passing: "REFERENCED" },
      );
      return status === 409 ? { ok: false, references: data.references ?? [] } : { ok: true, ...data };
    },
    createRelationship: (novelId: string, fields: RelationshipFields & { from: string; to: string; type: string }) =>
      call<OperationResult & { id: string }>("POST", novelId, "/relationships", fields),
    updateRelationship: (novelId: string, id: string, changes: RelationshipFields) => call<OperationResult>("PATCH", novelId, `/relationships/${encodeURIComponent(id)}`, { changes }),
    /** From scene `at` on, the relationship is of `type` (or has `note`): the current record ends there and a new one starts. */
    changeRelationship: (novelId: string, id: string, at: string, changes: { type?: string; note?: string | null }) =>
      call<OperationResult & { id: string }>("POST", novelId, `/relationships/${encodeURIComponent(id)}/change`, { at, ...changes }),
    endRelationship: (novelId: string, id: string, at: string) => call<OperationResult>("POST", novelId, `/relationships/${encodeURIComponent(id)}/end`, { at }),
    deleteRelationship: (novelId: string, id: string) => call<OperationResult>("POST", novelId, `/relationships/${encodeURIComponent(id)}/delete`),
    /** A link of a kind between two entries, in the kind's own direction, written where the kind lives (D29): one file. */
    /** Several links added in one commit, or none where one can't be. */
    addLinks: (novelId: string, links: LinkRequest[]) => call<OperationResult & { heldIn: string[] }>("POST", novelId, "/links/add", { links }),
    addLink: (novelId: string, link: LinkRequest) => call<OperationResult & { file: string }>("POST", novelId, "/links", link),
    /** A link's begin, end, note or details changed where it's written; null takes one off. */
    changeLink: (novelId: string, id: string, changes: LinkChanges, base?: string) => call<OperationResult>("POST", novelId, "/links/change", { id, changes, ...(base ? { base } : {}) }),
    endLink: (novelId: string, id: string, at: string, base?: string) => call<OperationResult>("POST", novelId, "/links/end", { id, at, ...(base ? { base } : {}) }),
    removeLink: (novelId: string, id: string, base?: string) => call<OperationResult>("POST", novelId, "/links/delete", { id, ...(base ? { base } : {}) }),
    /** A new kind of link (D29, #439): `field` declared on each of `holders`, in one commit. */
    addLinkKind: (novelId: string, holders: string[], field: EntryFieldDef) => call<OperationResult & { kind: string }>("POST", novelId, "/link-kinds", { holders, field }),
    changeLinkKind: (novelId: string, kind: string, changes: { label?: string | null; reverse?: string | null; style?: EntryFieldDef["style"] | null; graph?: boolean; reverseCard?: boolean }) =>
      call<OperationResult>("POST", novelId, "/link-kinds/change", { kind, changes }),
    /** Refused while links of it are written, saying how many. */
    removeLinkKind: (novelId: string, kind: string) => call<OperationResult>("POST", novelId, "/link-kinds/delete", { kind }),
    createEntityType: (novelId: string, fields: { key: string; prefix: string; label: string; folder?: string; color?: string; is?: "happening" }) =>
      call<OperationResult>("POST", novelId, "/entity-types", fields),
    updateEntityType: (novelId: string, key: string, changes: { label?: string; color?: string | null }) =>
      call<OperationResult>("PATCH", novelId, `/entity-types/${encodeURIComponent(key)}`, changes),
    /** The book's own tools brought up to date, before something they mightn't read. No commit where they are already. */
    updateTools: (novelId: string) => call<OperationResult>("POST", novelId, "/tools"),
    /** A type's fields, the whole list in order (D18); `renames` moves a field's values to its new key in every entry of the type; `events`: whether its entries are events (D31). */
    setTypeFields: (novelId: string, type: string, fields: EntryFieldDef[], renames: { from: string; to: string }[] = [], events?: boolean) =>
      call<OperationResult>("PUT", novelId, `/entity-types/${encodeURIComponent(type)}/fields`, { fields, renames, ...(events === undefined ? {} : { events }) }),
    /** The sets of types the book's kind has (#196), each with what adding it would do now. */
    sets: (novelId: string) => call<{ sets: { key: string; label: string; description: string; plan: SetPlan }[] }>("GET", novelId, "/sets"),
    /** Add a set of types in one commit; `use` names fields (`type.key`) to take as the set has them. */
    addSet: (novelId: string, key: string, use: string[] = []) => call<OperationResult>("POST", novelId, `/sets/${encodeURIComponent(key)}`, { use }),
    createRelationshipType: (novelId: string, fields: { key: string; label: string; inverse_label?: string; symmetric?: boolean; from_types?: string[]; to_types?: string[]; style?: RelationshipTypeStyle }) =>
      call<OperationResult>("POST", novelId, "/relationship-types", fields),
    updateRelationshipType: (novelId: string, key: string, changes: { label?: string; inverse_label?: string; symmetric?: boolean; from_types?: string[]; to_types?: string[]; style?: RelationshipTypeStyle }) =>
      call<OperationResult>("PATCH", novelId, `/relationship-types/${encodeURIComponent(key)}`, changes),
  };
}

function manuscriptApi(root: (novelId: string) => string, request: Request) {
  const call = async <T>(method: string, novelId: string, path: string, body?: unknown) => (await request<T>(method, `${root(novelId)}${path}`, body)).data;
  const item = (id: string) => `/items/${encodeURIComponent(id)}`;
  return {
    /** A new scene in a chapter, after `after` (null: first; omitted: last). */
    createScene: (novelId: string, chapter: string, title: string, after?: string | null) =>
      call<OperationResult & { id: string }>("POST", novelId, "/scenes", { chapter, title, ...(after !== undefined ? { after } : {}) }),
    createChapter: (novelId: string, part: string | null, title?: string, after?: string | null) =>
      call<OperationResult & { id: string }>("POST", novelId, "/chapters", { part, ...(title ? { title } : {}), ...(after !== undefined ? { after } : {}) }),
    createPart: (novelId: string, title: string, after?: string | null) => call<OperationResult & { id: string }>("POST", novelId, "/parts", { title, ...(after !== undefined ? { after } : {}) }),
    /** A section at a level of the book's kind, in `parent` (null: at the top). */
    createSection: (novelId: string, level: string, parent: string | null, title?: string, after?: string | null) =>
      call<OperationResult & { id: string }>("POST", novelId, "/sections", { level, parent, ...(title ? { title } : {}), ...(after !== undefined ? { after } : {}) }),
    rename: (novelId: string, id: string, title: string) => call<OperationResult>("POST", novelId, `${item(id)}/rename`, { title }),
    /** To position `index` in container `to` (a chapter for a scene, a part for a chapter; omitted: where it is). */
    move: (novelId: string, id: string, index: number, to?: string | null) => call<OperationResult>("POST", novelId, `${item(id)}/move`, { index, ...(to !== undefined ? { to } : {}) }),
    /**
     * Notes left on no scene by the delete are kept unattached or deleted as `notes` says; without it,
     * a delete that would leave some is refused (409 NOTES_LEFT { notes }) for the app to ask (heffrey78/gh-writer#222).
     */
    delete: (novelId: string, id: string, notes?: "keep" | "delete") => call<OperationResult>("POST", novelId, `${item(id)}/delete`, notes ? { notes } : undefined),
    /** Before paragraph `paragraph` (0-based); the rest becomes a new scene titled `title`. */
    split: (novelId: string, scene: string, paragraph: number, title: string) => call<OperationResult & { id: string }>("POST", novelId, `/scenes/${encodeURIComponent(scene)}/split`, { paragraph, title }),
    /** With the next scene in its chapter. */
    merge: (novelId: string, scene: string) => call<OperationResult>("POST", novelId, `/scenes/${encodeURIComponent(scene)}/merge`),
    recentlyDeleted: async (novelId: string) => (await call<{ deleted: DeletedItem[] }>("GET", novelId, "/deleted", undefined)).deleted,
    restore: (novelId: string, commit: string, id: string) => call<OperationResult>("POST", novelId, "/deleted/restore", { commit, id }),
  };
}
