import { ApiError, type CloneProgress, type LibraryEntry } from "@writer/client";
import { slugify } from "@writer/core";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Lock } from "lucide-react";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { api, keys } from "../api.ts";
import { ChooseFolder } from "../desktop-bridge.tsx";
import { desktop, useOpenNovel } from "../desktop.ts";
import { useIdentity } from "../identity.tsx";
import { ago } from "../format.ts";
import { GitHubMark, useConnect, useGitHub } from "../github/connect.tsx";
import { cn } from "../ui/cn.ts";
import { ErrorAlert } from "../ui/alert.tsx";
import { Button } from "../ui/button.tsx";
import { Modal } from "../ui/dialog.tsx";
import { Field } from "../ui/field.tsx";

/**
 * After a novel joins the library: refresh the shelf and open the novel (in the desktop app, in its
 * own window, so the library closes its dialog and stays).
 */
function useOpenAdded(onClose: () => void) {
  const open = useOpenNovel();
  const queryClient = useQueryClient();
  return async (novel: LibraryEntry) => {
    await queryClient.invalidateQueries({ queryKey: keys.library });
    open(novel.id);
    if (desktop) onClose();
  };
}

/**
 * Start a book: its kind (a novel, a journal), a title, an author, and where it goes (by default a
 * folder named after the title in the library's folder). If git doesn't know the author yet, ask for
 * a name and email for its history.
 */
export function NewNovelDialog({
  folder,
  authors,
  kinds,
  onClose,
  focusAfter,
}: {
  folder: string | undefined;
  authors: string[];
  kinds: { key: string; label: string; sets?: { key: string; label: string; description: string }[] }[];
  onClose: () => void;
  /** Where the focus goes once it's closed, where the page has nothing of its own to give it back to. */
  focusAfter?: () => HTMLElement | null | undefined;
}) {
  const opened = useOpenAdded(onClose);
  const [kind, setKind] = useState(kinds[0]?.key ?? "novel");
  // A set of types the kind has (#213), or none: the kind's own types and fields.
  const [set, setSet] = useState("");
  const sets = kinds.find((k) => k.key === kind)?.sets ?? [];
  const kindLabel = kinds.find((k) => k.key === kind)?.label ?? "";
  const [title, setTitle] = useState("");
  const [author, setAuthor] = useState(authors[0] ?? "");
  const [path, setPath] = useState("");
  const [identity, setIdentity] = useState<{ name: string; email: string }>();
  const suggestion = useIdentity().data?.suggestion;
  const create = useMutation({
    mutationFn: () =>
      api.createNovel({
        kind,
        ...(set && sets.some((s) => s.key === set) ? { set } : {}),
        title: title.trim(),
        ...(author.trim() ? { author: author.trim() } : {}),
        ...(path.trim() ? { path: path.trim() } : {}),
        ...(identity ? { identity: { name: identity.name.trim(), email: identity.email.trim() } } : {}),
      }),
    onSuccess: opened,
    onError: (e) => {
      // The GitHub account's name and noreply address, if signed in.
      if (e instanceof ApiError && e.code === "NEEDS_IDENTITY" && !identity) setIdentity({ name: author.trim() || (suggestion?.name ?? ""), email: suggestion?.email ?? "" });
    },
  });
  const askingIdentity = identity !== undefined;
  const ready = title.trim() && (!identity || (identity.name.trim() && identity.email.trim()));
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (ready) create.mutate();
  };
  const where = folder ? `${folder}/${slugify(title) || kind}` : undefined;
  const failed = create.isError && !(create.error instanceof ApiError && create.error.code === "NEEDS_IDENTITY");

  return (
    <Modal title="New book" onClose={onClose} focusAfter={focusAfter}>
      <form onSubmit={submit} className="grid gap-3">
        {kinds.length > 1 && (
          <fieldset className="grid gap-1.5 text-sm">
            <legend className="mb-1 font-medium">Kind of book</legend>
            <div className="flex flex-wrap gap-4">
              {kinds.map((k) => (
                <label key={k.key} className="flex items-center gap-2">
                  <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} />
                  {k.label}
                </label>
              ))}
            </div>
          </fieldset>
        )}
        {sets.length > 0 && (
          <fieldset className="grid gap-1.5 text-sm">
            <legend className="mb-1 font-medium">Types and fields</legend>
            <label className="flex items-start gap-2">
              <input type="radio" name="set" value="" checked={!sets.some((s) => s.key === set)} onChange={() => setSet("")} className="mt-1" />
              <span>
                The {kindLabel}'s own
                <span className="block text-muted">Its usual types, with a few fields each. You can import a set of types later, from the palette.</span>
              </span>
            </label>
            {sets.map((s) => (
              <label key={s.key} className="flex items-start gap-2">
                <input type="radio" name="set" value={s.key} checked={set === s.key} onChange={() => setSet(s.key)} className="mt-1" />
                <span>
                  {s.label}
                  <span className="block text-muted">{s.description}</span>
                </span>
              </label>
            ))}
          </fieldset>
        )}
        <Field label="Title" value={title} onChange={(e) => setTitle(e.target.value)} required autoFocus />
        <Field label="Author" value={author} onChange={(e) => setAuthor(e.target.value)} hint="Optional. Shown on the cover and in the book's settings." />
        <Field
          label="Folder"
          value={path}
          onChange={(e) => setPath(e.target.value)}
          placeholder={where}
          hint={where ? <>Leave empty for {where}. It must be new or empty.</> : "It must be new or empty."}
        />
        <ChooseFolder title="Where the new book goes (a new or empty folder)" onChosen={setPath} />
        {askingIdentity && (
          <fieldset className="grid gap-3 rounded-md border border-rule p-3">
            <legend className="px-1 text-sm font-medium">Who's writing?</legend>
            <p className="text-sm text-muted">git records a name and email with every change to the book, and doesn't know yours yet. They are kept with this book only.</p>
            <Field label="Name" value={identity.name} onChange={(e) => setIdentity({ ...identity, name: e.target.value })} required autoFocus />
            <Field label="Email" type="email" value={identity.email} onChange={(e) => setIdentity({ ...identity, email: e.target.value })} required />
          </fieldset>
        )}
        {failed && <ErrorAlert title="Couldn't start the book">{create.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={!ready || create.isPending}>
            {create.isPending ? "Creating…" : "Create"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * Add a novel that is already on this computer. Given a folder (one dropped on the desktop app, or
 * passed to it), it opens it at once, saying here what's wrong if it can't.
 */
export function OpenFolderDialog({ onClose, initial, focusAfter }: { onClose: () => void; initial?: string | undefined; focusAfter?: () => HTMLElement | null | undefined }) {
  const opened = useOpenAdded(onClose);
  const [path, setPath] = useState(initial ?? "");
  const add = useMutation({ mutationFn: (p: string) => api.addNovel(p), onSuccess: opened });
  const submit = (e?: FormEvent) => {
    e?.preventDefault();
    if (path.trim()) add.mutate(path.trim());
  };
  const tried = useRef(false);
  useEffect(() => {
    if (initial && !tried.current) {
      tried.current = true;
      add.mutate(initial);
    }
  }, [initial, add]);
  return (
    <Modal title="Open a folder" onClose={onClose} focusAfter={focusAfter}>
      <form onSubmit={submit} className="grid gap-3">
        <Field label="Folder" placeholder="~/writer/my-book" value={path} onChange={(e) => setPath(e.target.value)} hint="A git repository holding a book: its book.yaml." required autoFocus />
        <ChooseFolder title="A book's folder" onChosen={setPath} />
        {add.isError && <ErrorAlert title="Couldn't open that folder">{add.error.message}</ErrorAlert>}
        <div className="flex justify-end gap-2">
          <Button onClick={onClose}>Cancel</Button>
          <Button type="submit" variant="primary" disabled={add.isPending}>
            {add.isPending ? "Opening…" : "Open"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/** Clone a novel from GitHub (or any git address), with progress; closing the dialog cancels it. */
export function CloneDialog({ folder, onClose, focusAfter }: { folder: string | undefined; onClose: () => void; focusAfter?: () => HTMLElement | null | undefined }) {
  const opened = useOpenAdded(onClose);
  const [repo, setRepo] = useState("");
  const [into, setInto] = useState("");
  const [progress, setProgress] = useState<CloneProgress>();
  const abort = useRef<AbortController>(undefined);
  const clone = useMutation({
    mutationFn: async ({ repo, into }: { repo: string; into: string }) => {
      abort.current = new AbortController();
      setProgress(undefined);
      return api.clone(repo, { ...(into ? { path: into } : {}), onProgress: setProgress, signal: abort.current.signal });
    },
    onSuccess: opened,
  });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (repo.trim()) clone.mutate({ repo: repo.trim(), into: into.trim() });
  };
  const close = () => {
    abort.current?.abort();
    onClose();
  };
  const cancelled = clone.error instanceof DOMException && clone.error.name === "AbortError";
  return (
    <Modal title="Clone from GitHub" onClose={close} focusAfter={focusAfter} className="w-[min(34rem,calc(100vw-2rem))]">
      <form onSubmit={submit} className="grid gap-3">
        <YourRepositories chosen={repo} onChoose={setRepo} />
        <Field label="Repository" placeholder="owner/name or a URL" value={repo} onChange={(e) => setRepo(e.target.value)} required autoFocus />
        <Field label="Into folder (optional)" placeholder={`${folder ?? "~/writer"}/<name>`} value={into} onChange={(e) => setInto(e.target.value)} />
        <ChooseFolder title="Where the clone goes (a new or empty folder)" onChosen={setInto} />
        {clone.isPending && (
          <div className="grid gap-1">
            <div
              role="progressbar"
              aria-label="Cloning"
              aria-valuemin={0}
              aria-valuemax={100}
              aria-valuenow={progress?.progress ?? 0}
              aria-valuetext={progress ? `${progress.stage} ${progress.progress}%` : "Starting"}
              className="h-2 overflow-hidden rounded-full bg-panel"
            >
              <div className="h-full bg-accent transition-[width]" style={{ width: `${progress?.progress ?? 0}%` }} />
            </div>
            <p className="text-xs text-muted">{progress ? `${capitalise(progress.stage)}: ${progress.progress}%` : "Starting…"}</p>
          </div>
        )}
        {clone.isError && !cancelled && (
          <ErrorAlert title="Couldn't clone that repository" detail={clone.error instanceof ApiError ? clone.error.detail : undefined}>
            {clone.error.message}
          </ErrorAlert>
        )}
        {clone.error instanceof ApiError && clone.error.code === "AUTH" && (
          <Button className="justify-self-start" onClick={() => useConnect.getState().show(() => clone.mutate({ repo: repo.trim(), into: into.trim() }))}>
            <GitHubMark className="size-4" /> Connect GitHub and try again
          </Button>
        )}
        <div className="flex justify-end gap-2">
          {clone.isPending ? <Button onClick={() => abort.current?.abort()}>Cancel clone</Button> : <Button onClick={close}>Cancel</Button>}
          <Button type="submit" variant="primary" disabled={clone.isPending}>
            {clone.isPending ? "Cloning…" : "Clone"}
          </Button>
        </div>
      </form>
    </Modal>
  );
}

/**
 * The signed-in author's repositories, filtered as they type; choosing one fills in its address.
 * Signed out, an offer to connect instead.
 */
function YourRepositories({ chosen, onChoose }: { chosen: string; onChoose: (url: string) => void }) {
  const github = useGitHub();
  const signedIn = github.data?.signedIn ?? false;
  const repos = useQuery({ queryKey: ["github", "repos"], queryFn: api.github.repos, enabled: signedIn, staleTime: 60_000 });
  const [filter, setFilter] = useState("");
  if (!github.data) return null;
  if (!signedIn) {
    return (
      <p className="text-sm text-muted">
        <button type="button" className="text-accent underline-offset-2 hover:underline" onClick={() => useConnect.getState().show()}>
          Connect GitHub
        </button>{" "}
        to pick from your repositories, or type an address below.
      </p>
    );
  }
  const words = filter.toLowerCase().split(/\s+/).filter(Boolean);
  const shown = (repos.data ?? []).filter((r) => words.every((w) => `${r.fullName} ${r.description ?? ""}`.toLowerCase().includes(w))).slice(0, 50);
  return (
    <fieldset className="grid gap-2">
      <legend className="mb-1 text-sm font-medium">Your repositories</legend>
      <input
        type="search"
        aria-label="Filter your repositories"
        placeholder="Filter"
        value={filter}
        onChange={(e) => setFilter(e.target.value)}
        className="h-9 w-full rounded-md border border-rule bg-raised px-3 text-sm text-ink placeholder:text-muted"
      />
      {repos.isPending ? (
        <p className="text-sm text-muted" role="status">
          Loading your repositories…
        </p>
      ) : repos.isError ? (
        <ErrorAlert title="Couldn't list your repositories">{repos.error.message}</ErrorAlert>
      ) : (
        <ul aria-label="Your repositories" className="grid max-h-56 gap-0.5 overflow-y-auto rounded-md border border-rule p-1">
          {shown.map((r) => (
            <li key={r.fullName}>
              <button
                type="button"
                aria-pressed={chosen === r.cloneUrl}
                onClick={() => onChoose(r.cloneUrl)}
                className={cn("grid w-full gap-0.5 rounded px-2 py-1.5 text-left text-sm hover:bg-panel", chosen === r.cloneUrl && "bg-accent-soft hover:bg-accent-soft")}
              >
                <span className="flex items-center gap-1.5 font-medium">
                  {r.fullName}
                  {r.private && <Lock className="size-3 text-muted" aria-label="private" />}
                </span>
                {(r.description || r.pushedAt) && (
                  <span className="truncate text-xs text-muted">
                    {[r.description, r.pushedAt && `pushed ${ago(r.pushedAt)}`].filter(Boolean).join(" · ")}
                  </span>
                )}
              </button>
            </li>
          ))}
          {!shown.length && <li className="px-2 py-1.5 text-sm text-muted">{repos.data?.length ? "None match." : "You have no repositories yet."}</li>}
        </ul>
      )}
    </fieldset>
  );
}

const capitalise = (s: string) => s.charAt(0).toUpperCase() + s.slice(1);
