#!/usr/bin/env node
/**
 * Copies the backend openapi.json into contracts/openapi.json (byte for byte) and regenerates the typed client from it.
 * Usage: `pnpm contract:sync [path]`. Source order: first argument, OPENAPI_URL, the orchestrator's dev-contract copy.
 * `--dest <dir>` copies to <dir>/openapi.json and skips generation (used by the unit test).
 */
import { spawnSync } from "node:child_process";
import { copyFileSync, existsSync, mkdirSync, readFileSync } from "node:fs";
import { dirname, relative, resolve } from "node:path";
import { fileURLToPath } from "node:url";

const root = resolve(dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_SRC = "/Users/kushaldulani/Documents/projects/nt/eximflow/eximflow-wt/dev-contract/openapi.json";

const args = process.argv.slice(2);
const destIdx = args.indexOf("--dest");
const destDir = destIdx >= 0 ? resolve(process.cwd(), args[destIdx + 1] ?? "") : null;
const positional = args.filter((a, i) => !a.startsWith("--") && !(destIdx >= 0 && i === destIdx + 1));

const fail = (msg) => {
  console.error(`contract:sync: ${msg}`);
  process.exit(1);
};

const srcPath = positional[0] ?? process.env.OPENAPI_URL ?? DEFAULT_SRC;
const src = resolve(process.cwd(), srcPath);
if (!existsSync(src)) fail(`${src} not found`);

const count = (file) => {
  try {
    const spec = JSON.parse(readFileSync(file, "utf8"));
    return Object.values(spec.paths).reduce(
      (n, item) => n + ["get", "post", "put", "patch", "delete"].filter((v) => item[v]?.operationId).length,
      0,
    );
  } catch {
    return null;
  }
};

const after = count(src);
if (after === null) fail(`${src} is not valid OpenAPI JSON with paths`);

const destPath = destDir ? resolve(destDir, "openapi.json") : resolve(root, "contracts/openapi.json");
const before = existsSync(destPath) ? count(destPath) : 0;
mkdirSync(dirname(destPath), { recursive: true });
copyFileSync(src, destPath);
console.log(`contract:sync: ${src} → ${destPath.startsWith(root + "/") ? relative(root, destPath) : destPath} (${before ?? 0} → ${after} operations)`);
if (destDir) process.exit(0);

const run = (cmd, cmdArgs) => {
  const r = spawnSync(cmd, cmdArgs, { cwd: root, stdio: "inherit" });
  if (r.status !== 0) process.exit(r.status ?? 1);
};
run(resolve(root, "node_modules/.bin/openapi-typescript"), ["contracts/openapi.json", "-o", "lib/api/schema.d.ts"]);
run("node", ["scripts/gen-operations.mjs", "contracts/openapi.json"]);
