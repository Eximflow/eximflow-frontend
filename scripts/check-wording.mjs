// Fails when user-facing source text says "agent" (CLAUDE.md rule 7).
// Scans JSX text and string literals in app/, components/ and lib/**/mock*.ts fixtures.
import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";

// Optional arguments: folders to scan (tests), and `--contract <openapi.json>` (default contracts/openapi.json).
const argv = process.argv.slice(2);
const ci = argv.indexOf("--contract");
const contractPath = ci >= 0 ? argv.splice(ci, 2)[1] : "contracts/openapi.json";
const roots = argv.length ? argv : ["app", "components", "lib"];

// A string that is exactly a contract enum value (a PartyRole of "agent") is an API identifier, not UI text.
const enumValues = new Set();
if (existsSync(contractPath)) {
  const schemas = JSON.parse(readFileSync(contractPath, "utf8")).components?.schemas ?? {};
  for (const schema of Object.values(schemas)) for (const v of schema.enum ?? []) if (typeof v === "string") enumValues.add(v);
}
const ok = /\.(tsx?|mts)$/;
const bad = /\bagents?\b/i;
const failures = [];

function walk(dir) {
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    // Tests aren't UI (and may name the rule they enforce).
    if (statSync(p).isDirectory()) {
      if (name !== "__tests__") walk(p);
    }
    // operations.gen.ts is generated from the backend contract (operation ids are not user-facing text).
    else if (ok.test(name) && !name.endsWith(".d.ts") && name !== "operations.gen.ts") check(p);
  }
}

function check(file) {
  const lines = readFileSync(file, "utf8").split("\n");
  lines.forEach((line, i) => {
    const trimmed = line.trim();
    if (trimmed.startsWith("//") || trimmed.startsWith("*") || trimmed.startsWith("import ")) return;
    // Only string literals and JSX text: strip identifiers by looking inside quotes/backticks or between > and <.
    const texts = [...line.matchAll(/(["'`])((?:\\.|(?!\1).)*)\1|>([^<>{}]+)</g)].filter((m) => m[2] === undefined || !enumValues.has(m[2])).map((m) => m[2] ?? m[3] ?? "");
    if (texts.some((t) => bad.test(t))) failures.push(`${relative(process.cwd(), file)}:${i + 1}: ${trimmed}`);
  });
}

roots.forEach((r) => walk(r));
if (failures.length) {
  console.error('User-facing text must not say "agent" (say "AI" or name the job):\n' + failures.join("\n"));
  process.exit(1);
}
console.log("wording ok");
