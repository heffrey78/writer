import { intoTasks, vocabulary, type Book } from "@writer/core";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { ExternalLink } from "lucide-react";
import { useId, useState } from "react";
import { create } from "zustand";
import { api, keys } from "../api.ts";
import { useCommands } from "../commands.ts";
import { useGitHubRepo } from "../github/repo.ts";
import { useNotice } from "../novel/notice.tsx";
import { Button } from "../ui/button.tsx";

const issues = (n: number) => `${n} ${n === 1 ? "issue" : "issues"}`;

/** Whether issues are being brought in: the page's button and the palette's command share it. */
const useBusy = create<{ busy: boolean; set: (busy: boolean) => void }>((set) => ({ busy: false, set: (busy) => set({ busy }) }));

/** Kept apart from the tasks' own queries, which each change to a task asks again: this one asks GitHub. */
const waitingKey = (novelId: string) => ["tasks-github-issues", novelId] as const;

/** The issues on GitHub that aren't tasks yet:asked of GitHub only for a book that's there, and again each time the page opens. */
function useWaiting(novelId: string, enabled: boolean) {
  return useQuery({ queryKey: waitingKey(novelId), queryFn: () => api.tasks.github.waiting(novelId), enabled, retry: false, refetchOnWindowFocus: false });
}

/** Bringing them in: one commit, each issue naming its task, and the mirror on. The notice (a live region) says what happened. */
function useBringIn(novelId: string, novel: Book) {
  const queryClient = useQueryClient();
  const show = useNotice((n) => n.show);
  const setBusy = useBusy((s) => s.set);
  const w = vocabulary(novel.kind).task;
  return async () => {
    if (useBusy.getState().busy) return;
    setBusy(true);
    try {
      const r = await api.tasks.github.bringIn(novelId);
      const late = r.failed.length ? ` ${issues(r.failed.length)} will name ${r.failed.length === 1 ? `its ${w.one}` : `their ${w.many}`} on GitHub at the next sync.` : "";
      const message = r.made ? `Brought ${issues(r.made)} ${intoTasks(w)}. Each stays in step with its issue on GitHub from now on.${late}` : `Nothing new to bring in: each open issue is ${w.a} already.`;
      show({ message });
    } catch (e) {
      show({ message: `Couldn't bring the issues in: ${e instanceof Error ? e.message : String(e)} Nothing was changed on GitHub.` });
    } finally {
      setBusy(false);
      await Promise.all([keys.tasks(novelId), keys.novel(novelId), waitingKey(novelId)].map((queryKey) => queryClient.invalidateQueries({ queryKey })));
    }
  };
}

/**
 * The book's GitHub issues, on the Tasks page of a book in the new format that's on GitHub (D26,
 * #310): its open issues offered for bringing in as tasks, which nothing does until the writer
 * chooses, and a link to the closed ones, which stay on GitHub. The same is in the palette.
 */
export function BringIssuesIn({ novelId, novel }: { novelId: string; novel: Book }) {
  const repo = useGitHubRepo(novelId);
  const waiting = useWaiting(novelId, !!repo);
  const bring = useBringIn(novelId, novel);
  const busy = useBusy((s) => s.busy);
  const headingId = useId();
  const w = vocabulary(novel.kind).task;
  if (!repo || !waiting.data) return null;
  const { open, closed } = waiting.data;
  const closedLink = closed > 0 && (
    <a href={`${repo.url}/issues?q=${encodeURIComponent("is:issue is:closed")}`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-accent underline">
      <ExternalLink className="size-3.5" aria-hidden /> {issues(closed)} closed on GitHub
    </a>
  );
  if (!open.length) return closedLink ? <p className="text-sm text-muted">Closed issues stay on GitHub: {closedLink}.</p> : null;
  return (
    <section aria-labelledby={headingId} className="grid gap-3 rounded-lg border border-rule bg-raised p-4">
      <h2 id={headingId} className="text-lg font-semibold">
        Your GitHub issues
      </h2>
      <p className="text-sm">
        This book has {issues(open.length)} open on GitHub. Bringing them in makes {w.a} of each here, and keeps each in step with its issue from then on. Until you do, nothing changes here or on GitHub.
        {closed > 0 && " Closed issues stay on GitHub."}
      </p>
      <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
        <Button variant="primary" onClick={() => void bring()} disabled={busy}>
          {busy ? "Bringing them in…" : `Bring your GitHub issues ${intoTasks(w)}`}
        </Button>
        <a href={`${repo.url}/issues`} target="_blank" rel="noreferrer" className="inline-flex items-center gap-1 text-sm text-accent underline">
          <ExternalLink className="size-3.5" aria-hidden /> See them on GitHub
        </a>
        {closedLink && <span className="text-sm">{closedLink}</span>}
      </div>
    </section>
  );
}

/** *Bring your GitHub issues in as tasks* in the palette, while there are some to bring in. */
export function BringIssuesInCommand({ novelId, novel }: { novelId: string; novel: Book }) {
  const repo = useGitHubRepo(novelId);
  const waiting = useWaiting(novelId, !!repo);
  const bring = useBringIn(novelId, novel);
  const w = vocabulary(novel.kind).task;
  const some = !!waiting.data?.open.length;
  useCommands(() => (some ? [{ id: "tasks.bringIn", title: `Bring your GitHub issues ${intoTasks(w)}`, group: w.Many, keywords: ["import", "issues", "github", "tasks", "to do"], run: () => void bring() }] : []), [some, w]);
  return null;
}
