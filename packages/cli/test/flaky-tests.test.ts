import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { afterEach, expect, test } from "vitest";

// CI's list of flaky tests (#339), from a Playwright JSON report shaped as Playwright 1.63 writes it.
const script = fileURLToPath(new URL("../../../scripts/flaky-tests.ts", import.meta.url));
const dir = mkdtempSync(join(tmpdir(), "writer-flaky-"));
afterEach(() => rmSync(join(dir, "summary.md"), { force: true }));

const spec = (title: string, line: number, status: string, results: { status: string; error?: { message: string } }[]) => ({
  title,
  file: "phone.spec.ts",
  line,
  tests: [{ projectName: "chromium", status, results }],
});
const report = {
  suites: [
    {
      title: "phone.spec.ts",
      specs: [spec("opens", 5, "expected", [{ status: "passed" }])],
      suites: [
        {
          title: "on a phone",
          specs: [
            spec("a 50% link opens", 12, "flaky", [
              { status: "failed", error: { message: "\u001b[31mError: expect(locator).toBeVisible() failed\u001b[39m\n\nLocator: getByRole('toolbar')" } },
              { status: "passed" },
            ]),
            spec("a real failure", 30, "unexpected", [{ status: "failed", error: { message: "Error: no" } }, { status: "failed" }]),
          ],
        },
      ],
    },
  ],
};

test("names each test that failed and then passed, with what it failed on first, as a warning and in the summary", () => {
  writeFileSync(join(dir, "results.json"), JSON.stringify(report));
  const run = spawnSync("node", [script, join(dir, "results.json"), join(dir, "not-run.json")], {
    encoding: "utf8",
    env: { ...process.env, GITHUB_STEP_SUMMARY: join(dir, "summary.md") },
  });
  expect(run.status).toBe(0);
  expect(run.stdout).toBe(
    "::warning title=Flaky test::[chromium] phone.spec.ts:12 › on a phone › a 50%25 link opens%0AFailed first: Error: expect(locator).toBeVisible() failed\n1 flaky test.\n",
  );
  expect(readFileSync(join(dir, "summary.md"), "utf8")).toContain(
    "- `[chromium] phone.spec.ts:12 › on a phone › a 50% link opens`\n  failed first: Error: expect(locator).toBeVisible() failed\n",
  );
});

test("says so when nothing was flaky, and writes no summary", () => {
  writeFileSync(join(dir, "results.json"), JSON.stringify({ suites: [{ title: "a.spec.ts", specs: [spec("opens", 5, "expected", [{ status: "passed" }])] }] }));
  const run = spawnSync("node", [script, join(dir, "results.json")], { encoding: "utf8", env: { ...process.env, GITHUB_STEP_SUMMARY: join(dir, "summary.md") } });
  expect(run.stdout).toBe("No flaky tests.\n");
  expect(() => readFileSync(join(dir, "summary.md"))).toThrow();
});
