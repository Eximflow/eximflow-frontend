#!/usr/bin/env node
/**
 * Proves the committed typed client matches the committed backend contract snapshot: regenerates schema.d.ts and
 * operations.gen.ts from contracts/openapi.json into a temp dir and compares them byte for byte.
 * Options: --contract <file> --schema <file> --ops <file> (defaults below; the unit test passes temp copies).
 */
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, readFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { dirname, join, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const args = process.argv.slice(2);
const opt = (name, def) => {
  const i = args.indexOf(name);
  return resolve(i >= 0 ? process.cwd() : root, i >= 0 ? (args[i + 1] ?? def) : def);
};
const contract = opt("--contract", "contracts/openapi.json");
const schema = opt("--schema", "lib/api/schema.d.ts");
const ops = opt("--ops", "lib/api/operations.gen.ts");
const show = (p) => (p.startsWith(root + "/") ? relative(root, p) : p);

const firstDiff = (a, b) => {
  const x = a.toString("utf8").split("\n");
  const y = b.toString("utf8").split("\n");
  const n = Math.max(x.length, y.length);
  for (let i = 0; i < n; i++) if (x[i] !== y[i]) return i + 1;
  return 1;
};

let code = 0;
let tmp;
try {
  if (!existsSync(contract)) {
    console.log(`api:check: ${show(contract)} not found`);
    code = 1;
  } else {
    tmp = mkdtempSync(join(tmpdir(), "api-check-"));
    const genSchema = join(tmp, "schema.d.ts");
    const genOps = join(tmp, "operations.gen.ts");
    const a = spawnSync(join(root, "node_modules/.bin/openapi-typescript"), [contract, "-o", genSchema], { encoding: "utf8" });
    const b = spawnSync("node", [join(root, "scripts/gen-operations.mjs"), contract, "--out", genOps], { encoding: "utf8" });
    if (a.status !== 0 || b.status !== 0) {
      console.log(`api:check: generating from ${show(contract)} failed\n${a.error?.message ?? a.stderr ?? ""}${b.error?.message ?? b.stderr ?? ""}`);
      code = 1;
    } else {
      for (const [committed, generated] of [[schema, genSchema], [ops, genOps]]) {
        const want = readFileSync(generated);
        const have = existsSync(committed) ? readFileSync(committed) : Buffer.alloc(0);
        if (!want.equals(have)) {
          console.log(`api:check: ${show(committed)} differs from ${show(contract)} (first difference at line ${firstDiff(have, want)})`);
          code = 1;
        }
      }
      if (code === 0) {
        const m = /\((\d+) operations\)/.exec(readFileSync(genOps, "utf8"));
        const count = m ? m[1] : "?";
        console.log(`api:check: ${show(schema)} and ${show(ops)} match ${show(contract)} (${count} operations)`);
      } else {
        console.log("Run pnpm contract:sync (new backend contract) or pnpm api:types (snapshot already updated) and commit the result.");
      }
    }
  }
} finally {
  if (tmp) rmSync(tmp, { recursive: true, force: true });
}
process.exit(code);
