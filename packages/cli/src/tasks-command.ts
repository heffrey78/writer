import { resolve } from "node:path";
import { intoTasks, vocabulary } from "@writer/core";
import { githubFromEnv, IssuesError, NovelWorkspace, OperationError, type GitHub } from "@writer/server";

/**
 * `writer tasks import [dir]`: the book's open GitHub issues brought in as tasks (#310), as the Tasks
 * page's *Bring your GitHub issues in as tasks* does: one commit, each issue given its task's ID, and
 * the mirror turned on. Returns the process exit code.
 */
export async function runTasksImport(dir: string, out: (s: string) => void = console.log, err: (s: string) => void = console.error, github: GitHub = githubFromEnv()): Promise<number> {
  const ws = await NovelWorkspace.open(resolve(dir), { commit: false, sync: false, github });
  try {
    const mirror = ws.taskMirror!;
    const w = vocabulary(ws.kind).task;
    const result = await mirror.importIssues();
    await mirror.sync().catch(() => {});
    const issues = (n: number) => `${n} ${n === 1 ? "issue" : "issues"}`;
    if (!result.commit && !result.linked) out(`No open GitHub issues to bring in: each is ${w.a} already.`);
    else {
      const made = result.made ? `Brought ${issues(result.made)} ${intoTasks(w)}, in commit ${result.commit?.slice(0, 7)}.` : `Their ${w.many} were here already.`;
      out(`${made} Each issue names its ${w.one} on GitHub now, and the mirror to GitHub is on.`);
    }
    for (const f of result.failed) err(`  #${f.number} doesn't name its ${w.one} yet (${f.message}): the next sync does it.`);
    if (result.closed) out(`${issues(result.closed)} closed on GitHub ${result.closed === 1 ? "stays" : "stay"} there.`);
    if (result.commit) out("Sync the book to send them to your other devices.");
    return 0;
  } catch (e) {
    if (!(e instanceof OperationError || e instanceof IssuesError)) throw e;
    err(e.message);
    return 1;
  } finally {
    await ws.close();
  }
}
