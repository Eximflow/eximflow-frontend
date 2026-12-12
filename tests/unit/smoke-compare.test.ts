import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { parse } from "yaml";
import { afterEach, describe, expect, it } from "vitest";
import { baselineFrom, compare, normalisePath } from "../../scripts/smoke-compare.mjs";

const script = join(process.cwd(), "scripts/smoke-compare.mjs");
const dirs: string[] = [];
afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

const baseline0 = { demo_owner: { "/a": ["GET /api/v1/x 404"], "/shipments/[id]": ["GET /api/v1/shipments/{id}/trips 404"], "/cal": ["@error", "GET /api/v1/cal 404"] } };
const call = (method: string, url: string, status: number) => ({ method, url, status });
const visit = (route: string, failing: ReturnType<typeof call>[] = [], extra: Record<string, unknown> = {}) => ({
  route, url: route, status: 200, errText: null, navErr: null, failing, ...extra,
});

/** A run that also has every other route of the baseline section as expected, so a test judges only what it changes. */
type Rec = Record<string, unknown>;
type Base = Record<string, Record<string, string[]>>;
function fill(run: Rec[], base: Base = baseline0, section = "demo_owner") {
  const have = new Set(run.map((r) => r.route));
  const rest = Object.entries(base[section] ?? {}).filter(([r]) => !have.has(r)).map(([r, sigs]) => visit(r, sigs.filter((x) => !x.startsWith("@")).map((x) => { const [m, u, st] = x.split(" "); return call(m, u, Number(st)); }), sigs.includes("@error") ? { errText: "x" } : {}));
  return [...run, ...rest];
}
const cmp = (run: Rec[], base: Base = baseline0, section?: string) => compare(fill(run, base, section ?? "demo_owner"), base, section);

function cli(run: unknown, baseline: unknown, ...rest: string[]) {
  const dir = mkdtempSync(join(tmpdir(), "smoke-compare-"));
  dirs.push(dir);
  writeFileSync(join(dir, "run.json"), JSON.stringify(run));
  writeFileSync(join(dir, "base.json"), JSON.stringify(baseline));
  const r = spawnSync("node", [script, join(dir, "run.json"), join(dir, "base.json"), ...rest], { encoding: "utf8" });
  return { code: r.status, out: r.stdout, err: r.stderr, dir };
}

describe("AC1 smoke-compare", () => {
  const baseline = { demo_owner: { "/a": ["GET /api/v1/x 404"], "/shipments/[id]": ["GET /api/v1/shipments/{id}/trips 404"], "/cal": ["@error", "GET /api/v1/cal 404"] } };

  it("normalises ids so runs compare", () => {
    expect(normalisePath("/api/v1/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/trips?x=1")).toBe("/api/v1/shipments/{id}/trips");
    expect(normalisePath("/api/v1/shipments/EXP-0418")).toBe("/api/v1/shipments/{id}");
    expect(normalisePath("/api/v1/me/nav-counts")).toBe("/api/v1/me/nav-counts");
  });

  it("passes when every failure is expected (ids differ, query ignored)", () => {
    const run = [visit("/a", [call("GET", "/api/v1/x?y=1", 404)]), visit("/shipments/[id]", [call("GET", "/api/v1/shipments/01a2315c-d594-77c2-8a25-b9f3724b3494/trips", 404)]), visit("/cal", [call("GET", "/api/v1/cal", 404)], { errText: "Couldn’t load this" })];
    expect(cmp(run, baseline)).toEqual({ regressions: [], improvements: [] });
  });

  it("fails on a new failing call", () => {
    const run = [visit("/a", [call("GET", "/api/v1/x", 404), call("GET", "/api/v1/y", 500)])];
    expect(cmp(run, baseline).regressions).toEqual(["/a: new failing call GET /api/v1/y 500"]);
  });

  it("fails on a same call with a different status", () => {
    expect(cmp([visit("/a", [call("GET", "/api/v1/x", 500)])], baseline).regressions).toHaveLength(1);
  });

  it("fails when an ok route becomes error (error text, navigation error, 5xx page)", () => {
    for (const extra of [{ errText: "Something went wrong" }, { navErr: "Timeout" }, { status: 500 }]) {
      const r = cmp([visit("/ok", [], extra)], baseline).regressions;
      expect(r).toEqual(["/ok: was ok, now shows its error state"]);
    }
  });

  it("fails on a route with no baseline entry that has any failing call", () => {
    expect(cmp([visit("/new", [call("POST", "/api/v1/z", 403)])], baseline).regressions).toEqual(["/new: new failing call POST /api/v1/z 403"]);
  });

  it("merges several visits of one route", () => {
    const run = [visit("/a", [call("GET", "/api/v1/x", 404)]), visit("/a", [call("GET", "/api/v1/q", 404)])];
    expect(cmp(run, baseline).regressions).toEqual(["/a: new failing call GET /api/v1/q 404"]);
  });

  it("reports improvements without failing", () => {
    const run = [visit("/a"), visit("/cal", [call("GET", "/api/v1/cal", 404)])];
    const { regressions, improvements } = cmp(run, baseline);
    expect(regressions).toEqual([]);
    expect(improvements).toEqual(["/a: GET /api/v1/x 404 no longer fails", "/cal: no longer shows its error state"]);
  });

  it("reads the named section", () => {
    const run = [visit("/v", [call("GET", "/api/v1/v", 403)])];
    expect(compare(run, { demo_viewer: { "/v": ["GET /api/v1/v 403"] } }, "demo_viewer").regressions).toEqual([]);
    expect(compare(run, { demo_viewer: { "/v": ["GET /api/v1/v 403"] } }).regressions).toHaveLength(1);
  });

  it("fails on a skipped route the baseline expects to run (a skip must not hide a break)", () => {
    const run = [{ route: "/shipments/[id]", url: null, skipped: "no sample" }];
    expect(cmp(run).regressions).toEqual(["/shipments/[id]: skipped (no sample) but the baseline expects it to run"]);
    expect(compare([{ route: "/ok", url: null, skipped: "no sample" }], baseline0).regressions).toContain("/ok: skipped (no sample) but the baseline expects it to run");
  });

  it("passes a skip the baseline marks @skipped, and reports when it runs again", () => {
    const base = { demo_owner: { "/customs/[id]": ["@skipped"] } };
    expect(compare([{ route: "/customs/[id]", url: null, skipped: "no sample" }], base).regressions).toEqual([]);
    expect(compare([visit("/customs/[id]")], base)).toEqual({ regressions: [], improvements: ["/customs/[id]: no longer skipped"] });
  });

  it("fails on a baseline route that is missing from the run, unless it is @skipped", () => {
    expect(compare([visit("/a", [call("GET", "/api/v1/x", 404)])], baseline0).regressions).toEqual([
      "/cal: in the baseline but missing from the run",
      "/shipments/[id]: in the baseline but missing from the run",
    ]);
    expect(compare([visit("/b")], { demo_owner: { "/gone": ["@skipped"], _note: "x" } }).regressions).toEqual([]);
  });

  it("judges a writes run only against the write: routes of the shared section", () => {
    const base = { demo_owner: { "/a": ["GET /api/v1/x 404"], "write:add-task": ["POST /api/v1/tasks 403", "@error"] } };
    expect(compare([visit("/a", [call("GET", "/api/v1/x", 404)])], base).regressions).toEqual([]);
    expect(compare([visit("write:create-party")], base).regressions).toEqual(["write:add-task: in the baseline but missing from the run"]);
  });

  it("a failed write that its dependants skip is a regression, not a pass", () => {
    const run = [visit("write:create-party", [call("POST", "/api/v1/parties", 500)], { errText: "write failed" }), { route: "write:create-enquiry", skipped: "needs party" }];
    expect(compare(run, { demo_owner: {} }).regressions).toEqual([
      "write:create-enquiry: skipped (needs party) but the baseline expects it to run",
      "write:create-party: new failing call POST /api/v1/parties 500",
      "write:create-party: was ok, now shows its error state",
    ]);
  });

  it("CLI exits 1 on a regression and prints it, 0 otherwise and prints improvements", () => {
    const bad = cli([visit("/a", [call("GET", "/api/v1/new", 404)])], baseline);
    expect(bad.code).toBe(1);
    expect(bad.err).toContain("/a: new failing call GET /api/v1/new 404");
    const good = cli([visit("/a"), visit("/cal", [call("GET", "/api/v1/cal", 404)], { errText: "Couldn’t load this" }), visit("/shipments/[id]", [call("GET", "/api/v1/shipments/1234567/trips", 404)])], baseline);
    expect(good.code).toBe(0);
    expect(good.out).toContain("baseline can shrink");
    expect(good.out).toContain("/a: GET /api/v1/x 404 no longer fails");
  });

  it("CLI exits 2 on unreadable input", () => {
    const r = spawnSync("node", [script, "/nope/run.json", "/nope/base.json"], { encoding: "utf8" });
    expect(r.status).toBe(2);
  });

  it("--init writes the run's failures as the section, and that baseline then passes", () => {
    const run = [visit("/a", [call("GET", "/api/v1/x", 404)]), visit("/cal", [call("GET", "/api/v1/cal", 404)], { errText: "Couldn’t load this" }), visit("/fine")];
    const { dir } = cli(run, {});
    const init = spawnSync("node", [script, "--init", join(dir, "run.json"), join(dir, "new.json"), "demo_owner"], { encoding: "utf8" });
    expect(init.status).toBe(0);
    const written = JSON.parse(readFileSync(join(dir, "new.json"), "utf8"));
    expect(written).toEqual({ demo_owner: { "/a": ["GET /api/v1/x 404"], "/cal": ["GET /api/v1/cal 404", "@error"] } });
    expect(baselineFrom(run)).toEqual(written.demo_owner);
    expect(compare(run, written).regressions).toEqual([]);
    // a second run (the writes) merges into the same section instead of replacing it
    writeFileSync(join(dir, "w.json"), JSON.stringify([visit("write:add-task", [call("POST", "/api/v1/tasks", 403)], { errText: "write failed" })]));
    spawnSync("node", [script, "--init", join(dir, "w.json"), join(dir, "new.json")], { encoding: "utf8" });
    const merged = JSON.parse(readFileSync(join(dir, "new.json"), "utf8")).demo_owner;
    expect(Object.keys(merged)).toEqual(["/a", "/cal", "write:add-task"]);
  });

  it("the committed fixtures pass (the §8 command)", () => {
    const r = spawnSync("node", [script, "tests/fixtures/smoke-run.json", "tests/fixtures/smoke-baseline.json"], { encoding: "utf8" });
    expect(r.status).toBe(0);
  });
});

describe("AC3 the smoke CI job", () => {
  const yml = readFileSync(join(process.cwd(), ".github/workflows/ci.yml"), "utf8");
  const job = yml.slice(yml.indexOf("\n  smoke:"));

  it("is a job of the workflow, after the existing ones, with a 40 minute limit", () => {
    // `changes` (#270) decides what the run has to prove; the test jobs follow it.
    expect(yml).toMatch(/^jobs:\n(?: {2}#.*\n)* {2}changes:/m);
    expect(yml.indexOf("\n  changes:")).toBeLessThan(yml.indexOf("\n  check:"));
    expect(yml.indexOf("\n  check:")).toBeLessThan(yml.indexOf("\n  e2e:"));
    expect(yml.indexOf("\n  e2e:")).toBeLessThan(yml.indexOf("\n  smoke:"));
    expect(job).toMatch(/timeout-minutes: 40/);
  });

  it("runs only in full runs: pushes to dev/main, merge queue, nightly, and PRs labelled ci:full (#270)", () => {
    expect(yml).toMatch(/push:\n\s+branches: \[main, dev\]\n\s+pull_request:/);
    expect(job).toContain("if: needs.changes.outputs.full_run == 'true'");
    // A run is full unless it is a pull_request without the ci:full label.
    const changes = yml.slice(yml.indexOf("\n  changes:"), yml.indexOf("\n  check:"));
    expect(changes).toContain("full=true");
    expect(changes).toContain(`if [ "\${{ github.event_name }}" = pull_request ]`);
    expect(changes).toContain("grep -qx 'ci:full'");
  });

  it("checks out the backend at dev, runs the three smokes and uploads the results", () => {
    expect(job).toMatch(/repository: Eximflow\/eximflow-backend\n\s+ref: dev/);
    expect(job).toContain("scripts/http-smoke.mjs demo_owner smoke-out/smoke-owner.json");
    expect(job).toContain("scripts/http-smoke.mjs demo_viewer smoke-out/smoke-viewer.json");
    expect(job).toContain("--writes");
    expect(job).toContain("scripts/smoke-compare.mjs");
    expect(job).toMatch(/actions\/upload-artifact@v4\n\s+if: always\(\)/);
    expect(job).toContain("smoke-out/");
    expect(job).not.toMatch(/secrets\./);
  });

  it("starts the backend with fake providers", () => {
    for (const v of ["AUTH_PROVIDER: fake", "LLM_PROVIDER_MODE: fake", "EMBEDDING_PROVIDER: fake", "APP_ENV: development", "make migrate", "app.seed demo"]) expect(job).toContain(v);
    expect(job).toContain(`CORS_ORIGINS: '["http://localhost:3098"]'`);
  });

  it("is valid YAML: the workflow parses and the smoke job is gated, bounded and uploads its results", () => {
    const wf = parse(yml, { strict: true, uniqueKeys: true });
    expect(Object.keys(wf.jobs).sort()).toEqual(["changes", "check", "ci", "e2e", "e2e-build", "e2e-shard", "perf", "smoke"]);
    // `e2e` stays the single e2e result: it needs the one build and the whole shard matrix, and fails unless both
    // passed (or `changes` found no spec to run).
    const e2e = wf.jobs.e2e;
    expect(e2e.needs).toEqual(["changes", "e2e-build", "e2e-shard"]);
    expect(wf.jobs["e2e-shard"].needs).toEqual(["changes", "e2e-build"]);
    // The shard list and count come from scripts/ci/select-e2e.mjs (1..n).
    expect(wf.jobs["e2e-shard"].strategy.matrix.shard).toBe("${{ fromJSON(needs.changes.outputs.shard_list) }}");
    expect(wf.jobs["e2e-shard"].strategy["fail-fast"]).toBe(false);
    const run = wf.jobs["e2e-shard"].steps.find((s: { run?: string }) => String(s.run).includes("playwright test"));
    expect(run.run).toContain("--shard=${{ matrix.shard }}/${{ needs.changes.outputs.shards }}");
    const result = e2e.steps.at(-1).run as string;
    expect(result).toContain("needs.e2e-build.result }}\" = success");
    expect(result).toContain("needs.e2e-shard.result }}\" = success");
    // `ci` is the one result for the whole run: every job that ran must have passed.
    expect(wf.jobs.ci.needs).toEqual(["changes", "check", "e2e", "smoke", "perf"]);
    expect(wf.jobs.ci.if).toBe("always()");
    // `perf` follows `check`, reuses the e2e build, and its result is part of the `ci` verdict.
    expect(wf.jobs.perf.needs).toEqual(["changes", "check", "e2e-build"]);
    expect(wf.jobs.perf.if).toBe(
      "${{ !cancelled() && needs.changes.outputs.mode != 'none' && needs.check.result == 'success' && contains(fromJSON('[\"success\",\"skipped\"]'), needs.e2e-build.result) }}",
    );
    expect(wf.jobs.ci.steps.at(-1).run).toContain("needs.perf.result");
    const smoke = wf.jobs.smoke;
    expect(smoke["timeout-minutes"]).toBe(40);
    expect(smoke.if).toBe("needs.changes.outputs.full_run == 'true'");
    expect(wf.on.push.branches).toEqual(["main", "dev"]);
    const backend = smoke.steps.find((s: { with?: Record<string, string> }) => s.with?.repository === "Eximflow/eximflow-backend");
    expect(backend.with.ref).toBe("dev");
    const upload = smoke.steps.find((s: { uses?: string }) => String(s.uses).startsWith("actions/upload-artifact"));
    expect(upload.if).toBe("always()");
    expect(upload.with.path).toContain("smoke-out/");
  });
});
