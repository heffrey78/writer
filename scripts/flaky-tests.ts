/**
 * The flaky tests of a CI run, from Playwright's JSON reports: each test that failed and then passed
 * on its retry. Each is a warning on the run (shown on the PR) and a line in the job's summary, with
 * the error its first try failed on, so a flake is seen and fixed rather than passed by unnoticed (#339).
 *
 *   node scripts/flaky-tests.ts packages/web/playwright-report/results.json [more reports]
 *
 * A report that isn't there (the tests never ran) is passed over. Always exits 0: the tests' own step
 * says whether the run failed.
 */
import { appendFileSync, existsSync, readFileSync } from "node:fs";

interface Result {
  status: string;
  error?: { message?: string };
}
interface Spec {
  title: string;
  file: string;
  line: number;
  tests: { projectName: string; status: string; results: Result[] }[];
}
interface Suite {
  title: string;
  specs?: Spec[];
  suites?: Suite[];
}

// Playwright's messages carry the terminal's colours.
const plain = (s: string) => s.replace(/\u001b\[[0-9;]*m/g, "");

const flaky: { where: string; error: string }[] = [];
const walk = (suite: Suite, titles: string[]) => {
  for (const spec of suite.specs ?? [])
    for (const test of spec.tests)
      if (test.status === "flaky") {
        const failed = test.results.find((r) => r.status !== "passed");
        flaky.push({
          where: `[${test.projectName}] ${spec.file}:${spec.line} › ${[...titles, spec.title].join(" › ")}`,
          error: plain(failed?.error?.message ?? failed?.status ?? "").split("\n").find((l) => l.trim()) ?? "",
        });
      }
  for (const inner of suite.suites ?? []) walk(inner, inner.title.endsWith(".ts") ? titles : [...titles, inner.title]);
};

for (const report of process.argv.slice(2)) {
  if (!existsSync(report)) continue;
  for (const suite of (JSON.parse(readFileSync(report, "utf8")) as { suites: Suite[] }).suites) walk(suite, []);
}

// A workflow command's message ends at a newline, and % starts an escape.
const escape = (s: string) => s.replace(/%/g, "%25").replace(/\r/g, "%0D").replace(/\n/g, "%0A");
for (const f of flaky) console.log(`::warning title=Flaky test::${escape(`${f.where}\nFailed first: ${f.error}`)}`);
console.log(flaky.length ? `${flaky.length} flaky test${flaky.length === 1 ? "" : "s"}.` : "No flaky tests.");

const summary = process.env.GITHUB_STEP_SUMMARY;
if (summary && flaky.length)
  appendFileSync(
    summary,
    `### Flaky tests\n\nFailed, then passed when run again. Each is a race or a wait to fix (#339).\n\n${flaky
      .map((f) => `- \`${f.where.replace(/`/g, "'")}\`\n  failed first: ${f.error.replace(/`/g, "'")}`)
      .join("\n")}\n`,
  );
