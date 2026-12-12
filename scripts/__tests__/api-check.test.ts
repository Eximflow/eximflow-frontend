import { spawnSync } from "node:child_process";
import { copyFileSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";

const cwd = process.cwd();
const check = join(cwd, "scripts/api-check.mjs");
const sync = join(cwd, "scripts/contract-sync.mjs");
const gen = join(cwd, "scripts/gen-operations.mjs");
const tsGen = join(cwd, "node_modules/.bin/openapi-typescript");
const dirs: string[] = [];

const MINI = {
  openapi: "3.1.0",
  info: { title: "mini", version: "0" },
  paths: {
    "/api/v1/parties": {
      get: {
        operationId: "list_parties",
        responses: {
          "200": {
            description: "ok",
            content: { "application/json": { schema: { type: "object", properties: { name: { type: "string" } } } } },
          },
        },
      },
      post: { operationId: "create_party", "x-screens": ["PTY-02"], responses: { "201": { description: "created" } } },
    },
    "/api/v1/parties/{id}": {
      get: {
        operationId: "get_party",
        parameters: [{ name: "id", in: "path", required: true, schema: { type: "string" } }],
        responses: { "200": { description: "ok" } },
      },
    },
  },
};

function tmp() {
  const d = mkdtempSync(join(tmpdir(), "api-check-test-"));
  dirs.push(d);
  return d;
}

let base: string;
beforeAll(() => {
  base = tmp();
  writeFileSync(join(base, "openapi.json"), JSON.stringify(MINI, null, 2) + "\n");
  expect(spawnSync(tsGen, [join(base, "openapi.json"), "-o", join(base, "schema.d.ts")]).status).toBe(0);
  expect(spawnSync("node", [gen, join(base, "openapi.json"), "--out", join(base, "operations.gen.ts")]).status).toBe(0);
}, 60_000);

afterEach(() => {
  for (const d of dirs.splice(1)) rmSync(d, { recursive: true, force: true });
});

// dirs[0] is `base`; remove it at the end of the file.
afterAll(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

function copies() {
  const d = tmp();
  for (const f of ["openapi.json", "schema.d.ts", "operations.gen.ts"]) copyFileSync(join(base, f), join(d, f));
  return d;
}

function runCheck(d: string, contract = "openapi.json") {
  const r = spawnSync(
    "node",
    [check, "--contract", join(d, contract), "--schema", join(d, "schema.d.ts"), "--ops", join(d, "operations.gen.ts")],
    { encoding: "utf8" },
  );
  return { code: r.status, out: r.stdout + r.stderr };
}

describe("api:check and contract:sync", () => {
  it("exits 0 when generated files match", () => {
    const r = runCheck(copies());
    expect(r.code).toBe(0);
    expect(r.out).toContain("(3 operations)");
  });

  it("exits 1 naming schema.d.ts after a hand edit", () => {
    const d = copies();
    const f = join(d, "schema.d.ts");
    writeFileSync(f, readFileSync(f, "utf8").replace("name?: string", "name?: number"));
    const r = runCheck(d);
    expect(r.code).toBe(1);
    expect(r.out).toContain("schema.d.ts differs from");
    expect(r.out).toContain("first difference at line");
    expect(r.out).not.toContain("operations.gen.ts differs");
    expect(r.out).toContain("pnpm contract:sync");
  });

  it("exits 1 naming operations.gen.ts after a hand edit", () => {
    const d = copies();
    const f = join(d, "operations.gen.ts");
    writeFileSync(f, readFileSync(f, "utf8").replace('"/parties/{id}"', '"/parties/{pid}"'));
    const r = runCheck(d);
    expect(r.code).toBe(1);
    expect(r.out).toContain("operations.gen.ts differs from");
    expect(r.out).not.toContain("schema.d.ts differs");
  });

  it("exits 1 when the contract is missing", () => {
    const r = runCheck(copies(), "missing.json");
    expect(r.code).toBe(1);
    expect(r.out).toContain("not found");
  });

  it("contract:sync copies a given contract byte-for-byte", () => {
    const d = tmp();
    const r = spawnSync("node", [sync, join(base, "openapi.json"), "--dest", d], { encoding: "utf8" });
    expect(r.status).toBe(0);
    expect(readFileSync(join(d, "openapi.json")).equals(readFileSync(join(base, "openapi.json")))).toBe(true);
    const bad = spawnSync("node", [sync, join(d, "nope.json"), "--dest", d], { encoding: "utf8" });
    expect(bad.status).toBe(1);
    expect(readFileSync(join(d, "openapi.json")).equals(readFileSync(join(base, "openapi.json")))).toBe(true);
  });

  it("gen-operations --out writes only the given file", () => {
    const real = join(cwd, "lib/api/operations.gen.ts");
    const before = { m: statSync(real).mtimeMs, c: readFileSync(real, "utf8") };
    const d = tmp();
    const out = join(d, "ops.ts");
    expect(spawnSync("node", [gen, join(base, "openapi.json"), "--out", out]).status).toBe(0);
    const text = readFileSync(out, "utf8");
    expect(text).toContain('"create_party": ["POST", "/parties", "parties", ["PTY-02"]],');
    expect(text).toContain("(3 operations)");
    expect(statSync(real).mtimeMs).toBe(before.m);
    expect(readFileSync(real, "utf8")).toBe(before.c);
  });
});
