import { existsSync, readdirSync, readFileSync, statSync } from "node:fs";
import { dirname, join, relative, resolve } from "node:path";
import { describe, expect, it } from "vitest";
import { GRANDFATHERED_IMPORTS } from "./import-boundary.allowlist";

/**
 * Import boundary guard (#359, option A). Several domain barrels (`lib/api/<domain>/index.ts`) register their mock
 * handlers as an import side effect, so a file in one domain importing another domain's barrel silently changes
 * global mock state. This scan covers `components/`, `app/` and `lib/api/*`: a file may import only its own domain's
 * barrel (components/<dir> owns lib/api/<dir>, app routes own the matching segment, lib/api/<dir> owns itself).
 * Type-only imports and dynamic `import()` are allowed. Otherwise import another domain's deep module
 * (`@/lib/api/<domain>/http`) or lazy-import it instead.
 *
 * Known limits: regex scan, not a parser. Comments are not stripped (an import inside a comment or string would be
 * flagged), and multi-line `export { ... } from` with unusual formatting may be missed.
 *
 * Existing offenders are in the sorted allow-list data file, one `file -> @/lib/api/<domain>` entry per pair. New
 * offenders fail, and so do stale entries, so the list only shrinks. `core` is shared infrastructure and exempt.
 * Follow-up: Eximflow/eximflow-frontend#383.
 */

const ROOT = process.cwd();
const API = join(ROOT, "lib", "api");
const EXEMPT = new Set(["core"]);

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" || name === "node_modules" || name === ".next" ? [] : sources(p);
    return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) && !name.endsWith(".d.ts") ? [p] : [];
  });
}

/** A domain barrel is a directory `lib/api/<domain>/` with an `index.ts(x)`; single files like schema.d.ts are not. */
const isBarrel = (domain: string) => existsSync(join(API, domain, "index.ts")) || existsSync(join(API, domain, "index.tsx"));

const norm = (p: string) => p.split("\\").join("/");

/** The domain a file belongs to, or null when it has none (then any non-exempt barrel import counts). */
function ownerOf(rel: string): string | null {
  const parts = rel.split("/");
  if (parts[0] === "lib" && parts[1] === "api") return parts.length > 3 ? parts[2]! : null;
  if (parts[0] === "components") return parts.length > 2 ? parts[1]! : null;
  if (parts[0] === "app") return parts.slice(1).find((s) => !s.startsWith("(") && !s.startsWith("[") && !s.includes(".")) ?? null;
  return null;
}

/** Domain name when `spec` (as written in `file`) is a domain barrel, else null. */
function barrelDomain(spec: string, file: string): string | null {
  if (spec.startsWith("@/lib/api/")) {
    const m = /^@\/lib\/api\/([a-z0-9-]+)(?:\/index)?$/.exec(spec);
    return m ? m[1]! : null;
  }
  if (spec.startsWith(".")) {
    const abs = resolve(dirname(file), spec);
    const m = /^([a-z0-9-]+)(?:\/index)?$/.exec(norm(relative(API, abs)));
    return m && !abs.slice(API.length).startsWith("..") && norm(abs).startsWith(norm(API) + "/") ? m[1]! : null;
  }
  return null;
}

/**
 * Static `import ... from "x"` / `export ... from "x"` statements, side-effect `import "x"` and `require("x")`.
 * Dynamic `import("x")` is deliberately not matched: a runtime lazy load inside a query or handler is allowed
 * (and `import("x").Type` in a type position is not a runtime import at all).
 */
const SPEC = /\b(import|export)(\s+type\b)?([^;"'`]*?\bfrom\s*|\s+)["']([^"']+)["']|\brequire\s*\(\s*["']([^"']+)["']\s*\)/g;

/** True when the statement only pulls types: `import type ...`, `export type ...`, or `{ type A, type B }`. */
function typeOnly(typeKw: string | undefined, clause: string): boolean {
  if (typeKw) return true;
  const named = /^\s*(?:[\w$]+\s*,\s*)?\{([^}]*)\}\s*from\s*$/.exec(clause);
  if (!named) return false;
  const items = named[1]!.split(",").map((x) => x.trim()).filter(Boolean);
  return items.length > 0 && items.every((x) => /^type\s/.test(x));
}

function offenders(): string[] {
  const found = new Set<string>();
  for (const dir of ["components", "app", join("lib", "api")]) {
    for (const file of sources(join(ROOT, dir))) {
      const rel = norm(relative(ROOT, file));
      const owner = ownerOf(rel);
      for (const m of readFileSync(file, "utf8").matchAll(SPEC)) {
        if (m[1] && typeOnly(m[2], m[3]!)) continue;
        const domain = barrelDomain(m[4] ?? m[5]!, file);
        if (domain && isBarrel(domain) && !EXEMPT.has(domain) && domain !== owner) found.add(`${rel} -> @/lib/api/${domain}`);
      }
    }
  }
  return [...found].sort();
}

describe("domain barrel import boundary", () => {
  const found = offenders();

  it("finds the grandfathered offenders (guards the scan itself)", () => {
    expect(found.length).toBeGreaterThan(50);
  });

  it("has no new cross-domain barrel import", () => {
    const allowed = new Set(GRANDFATHERED_IMPORTS);
    const fresh = found.filter((e) => !allowed.has(e));
    expect(fresh, "Import the other domain's deep module (e.g. @/lib/api/<domain>/http) or lazy-import it inside the query/handler; do not add to the allow-list").toEqual([]);
  });

  it("has no stale allow-list entry (the list only shrinks)", () => {
    const present = new Set(found);
    expect(GRANDFATHERED_IMPORTS.filter((e) => !present.has(e)), "Remove these from import-boundary.allowlist.ts").toEqual([]);
  });

  it("keeps the allow-list sorted and free of duplicates", () => {
    expect([...GRANDFATHERED_IMPORTS]).toEqual([...new Set(GRANDFATHERED_IMPORTS)].sort());
  });
});
