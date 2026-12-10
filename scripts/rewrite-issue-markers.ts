// Run once before the release that renames Writer's markers on GitHub (#336), then delete this file.
// Lists every issue body (open and closed) and every GitHub Project readme of the owner's that carries
// one of gh-writer's hidden markers, and with --apply rewrites each to Writer's own: only the marker's
// name changes, every other byte of the body or readme is sent back as it came.
// Usage: node scripts/rewrite-issue-markers.ts [--owner heffrey78] [--apply]
// Reading projects needs the read:project scope (gh auth refresh -s read:project), rewriting them project.
import { execFileSync } from "node:child_process";

const args = process.argv.slice(2);
const apply = args.includes("--apply");
const owner = (args.includes("--owner") && args[args.indexOf("--owner") + 1]) || "heffrey78";

/**
 * The old markers, whole, as Writer's readers find them (an anchor only if its JSON parses), so an
 * issue that only writes about a marker, as Writer's own specs do, is left alone. Each is rewritten
 * by dropping its "gh-".
 */
const MARKERS = [
  { name: "anchor", find: /<!-- gh-writer (\{[\s\S]*?\}) -->/g, real: (m: RegExpExecArray) => namesAnId(m[1]!) },
  { name: "create", find: /<!-- gh-writer-create: [\w-]+ -->/g, real: () => true },
  { name: "board", find: /<!--\s*gh-writer-board:\s*(\S+)\s*-->/g, real: (m: RegExpExecArray) => ID.test(m[1]!) },
] as const;

/** A real ID (sc_5tat1n), not a spec's placeholder (sc_…). */
const ID = /^[a-z]+_[0-9a-z]+$/;

function namesAnId(json: string): boolean {
  try {
    const data = JSON.parse(json) as Record<string, unknown>;
    return [data.scene, data.task].some((id) => typeof id === "string" && ID.test(id));
  } catch {
    return false;
  }
}

function rewrite(text: string): { text: string; found: string[] } {
  const found: string[] = [];
  let out = text;
  for (const { name, find, real } of MARKERS) {
    let count = 0;
    out = out.replace(find, (...m) => {
      const match = m as unknown as RegExpExecArray;
      if (!real(match)) return match[0];
      count++;
      return match[0].replace("gh-writer", "writer");
    });
    if (count) found.push(count > 1 ? `${name} ×${count}` : name);
  }
  // Only "gh-" went, once per marker: the rest is the same bytes.
  const removed = found.reduce((n, f) => n + Number(/×(\d+)/.exec(f)?.[1] ?? 1), 0);
  if (out.length !== text.length - 3 * removed) throw new Error("A rewrite changed more than the markers.");
  return { text: out, found };
}

function gh(ghArgs: string[], input?: string): string {
  return execFileSync("gh", ghArgs, { encoding: "utf8", maxBuffer: 256 * 1024 * 1024, ...(input === undefined ? {} : { input }), stdio: ["pipe", "pipe", "pipe"] });
}

/** gh api --paginate prints one JSON array per page. */
function pages<T>(path: string): T[] {
  const raw = gh(["api", "--paginate", path, "--jq", ".[]|@json"]);
  return raw.split("\n").filter(Boolean).map((line) => JSON.parse(line) as T);
}

interface Repo {
  nameWithOwner: string;
  hasIssuesEnabled: boolean;
}
interface Issue {
  number: number;
  state: string;
  title: string;
  body: string | null;
  pull_request?: unknown;
}

let total = 0;
let failed = 0;

const repos = JSON.parse(gh(["repo", "list", owner, "--limit", "200", "--json", "nameWithOwner,hasIssuesEnabled"])) as Repo[];
console.log(`${apply ? "Rewriting" : "Dry run: listing"} gh-writer markers on ${owner}'s ${repos.length} repositories.\n`);

for (const repo of repos) {
  if (!repo.hasIssuesEnabled) continue;
  let issues: Issue[];
  try {
    issues = pages<Issue>(`repos/${repo.nameWithOwner}/issues?state=all&per_page=100`);
  } catch (e) {
    console.log(`${repo.nameWithOwner}: couldn't list issues (${String((e as { stderr?: string }).stderr ?? e).trim()})`);
    failed++;
    continue;
  }
  for (const issue of issues) {
    if (issue.pull_request || !issue.body) continue;
    const { text, found } = rewrite(issue.body);
    if (!found.length) continue;
    total++;
    console.log(`${repo.nameWithOwner}#${issue.number} (${issue.state}) ${found.join(", ")}: ${issue.title}`);
    if (apply) {
      try {
        gh(["api", "-X", "PATCH", `repos/${repo.nameWithOwner}/issues/${issue.number}`, "--input", "-"], JSON.stringify({ body: text }));
        console.log("  rewritten");
      } catch (e) {
        console.log(`  not rewritten: ${String((e as { stderr?: string }).stderr ?? e).trim()}`);
        failed++;
      }
    }
  }
}

// Boards are projects owned by the repository's owner, so the owner's projects are all of them.
interface Project {
  id: string;
  number: number;
  title: string;
  readme: string | null;
}
const projects: Project[] = [];
try {
  let after: string | null = null;
  do {
    const query = `query($login: String!, $after: String) { user(login: $login) { projectsV2(first: 50, after: $after) { nodes { id number title readme } pageInfo { hasNextPage endCursor } } } }`;
    const res = JSON.parse(gh(["api", "graphql", "-f", `query=${query}`, "-f", `login=${owner}`, ...(after ? ["-f", `after=${after}`] : [])])) as {
      data: { user: { projectsV2: { nodes: Project[]; pageInfo: { hasNextPage: boolean; endCursor: string | null } } } };
    };
    const page = res.data.user.projectsV2;
    projects.push(...page.nodes);
    after = page.pageInfo.hasNextPage ? page.pageInfo.endCursor : null;
  } while (after);
} catch (e) {
  console.log(`\nCouldn't list ${owner}'s projects (${String((e as { stderr?: string }).stderr ?? e).trim().split("\n")[0]}). Run gh auth refresh -s read:project, or -s project to rewrite them.`);
  failed++;
}
for (const project of projects) {
  if (!project.readme) continue;
  const { text, found } = rewrite(project.readme);
  if (!found.length) continue;
  total++;
  console.log(`project ${owner}/${project.number} ${found.join(", ")}: ${project.title}`);
  if (apply) {
    try {
      const mutation = `mutation($id: ID!, $readme: String!) { updateProjectV2(input: { projectId: $id, readme: $readme }) { projectV2 { id } } }`;
      gh(["api", "graphql", "-f", `query=${mutation}`, "-f", `id=${project.id}`, "-f", `readme=${text}`]);
      console.log("  rewritten");
    } catch (e) {
      console.log(`  not rewritten: ${String((e as { stderr?: string }).stderr ?? e).trim()}`);
      failed++;
    }
  }
}

console.log(`\n${total} ${total === 1 ? "body carries" : "bodies carry"} an old marker${apply ? "" : ". Nothing was changed: run with --apply to rewrite them"}.${failed ? ` ${failed} couldn't be read or rewritten.` : ""}`);
if (failed) process.exitCode = 1;
