import { readdirSync, readFileSync, statSync } from "node:fs";
import { join, relative } from "node:path";
import { describe, expect, it } from "vitest";
import { KNOWN_DUPLICATES } from "./mock-registry.allowlist";

/**
 * Guard for the demo-mode mock registry (#359, option A). `defineMockOp(id, handler)` writes into one module-level Map
 * and the last registration wins silently, so two source files defining the same operation id can overwrite each other
 * depending on which modules a page happened to import. This test scans non-test source for `defineMockOp("<op>"`
 * calls (one-line and multi-line, plus local aliases such as `def("<op>"` / `own("<op>"` declared with
 * `typeof defineMockOp` or a wrapper that calls it) and fails on any op defined in two files that is not in
 * the allow-list (mock-registry.allowlist.ts). A stale allow-list entry fails too, so the list only shrinks. Tests may override ops freely and
 * are not scanned. Known limits: regex scan, not a parser. Only double-quoted literal ids are seen (template or
 * single-quoted ids and ops registered in loops or from arrays are missed), wrapper detection does not handle nested
 * braces in the wrapper body, and comments are not stripped (a commented-out call still counts). Follow-up that removes the duplicates: Eximflow/eximflow-frontend#383.
 */

const ROOT = process.cwd();
const SCAN_DIRS = ["lib", "components", "app"];

/** op id -> the files that define it (see the data file for reasons). */
const KNOWN = new Map<string, string[]>(KNOWN_DUPLICATES.flatMap((e) => e.ops.map((op) => [op, [...e.files].sort()] as const)));

function sources(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) return name === "__tests__" || name === "node_modules" || name === ".next" ? [] : sources(p);
    return /\.tsx?$/.test(name) && !/\.(test|spec)\.tsx?$/.test(name) ? [p] : [];
  });
}

/** Names that register a mock op in this file: defineMockOp itself plus local aliases/wrappers of it. */
function registrarNames(text: string): string[] {
  const names = new Set(["defineMockOp"]);
  const alias = /\b(?:const|function)\s+(\w+)\b[^\n]*?(?:typeof defineMockOp|=>\s*defineMockOp\()/g;
  for (const m of text.matchAll(alias)) names.add(m[1]!);
  // Multi-line wrapper function whose body calls defineMockOp(id, handler).
  const fn = /function\s+(\w+)\s*(?:<[^()]*?>)?\s*\([^)]*\)[^{]*\{([^}]*)\}/g;
  for (const m of text.matchAll(fn)) if (/\bdefineMockOp\s*\(/.test(m[2]!)) names.add(m[1]!);
  return [...names];
}

function scanOps(): Map<string, Set<string>> {
  const ops = new Map<string, Set<string>>();
  for (const dir of SCAN_DIRS) {
    for (const file of sources(join(ROOT, dir))) {
      const text = readFileSync(file, "utf8");
      if (!text.includes("defineMockOp")) continue;
      const rel = relative(ROOT, file).split("\\").join("/");
      const re = new RegExp(`(?<![\\w.])(?:${registrarNames(text).join("|")})\\s*(?:<[^()]*?>)?\\(\\s*"([a-z][a-z0-9_]*)"`, "g");
      for (const m of text.matchAll(re)) {
        const files = ops.get(m[1]!) ?? new Set<string>();
        files.add(rel);
        ops.set(m[1]!, files);
      }
    }
  }
  return ops;
}

describe("mock registry duplicate guard", () => {
  const ops = scanOps();
  const duplicates = new Map([...ops].filter(([, files]) => files.size > 1).map(([op, files]) => [op, [...files].sort()] as const));

  it("finds the mock operations in the source (guards the scan itself)", () => {
    expect(ops.size).toBeGreaterThan(500);
  });

  it("has no operation defined in two source files beyond the allow-list", () => {
    const fresh: string[] = [];
    for (const [op, files] of duplicates) {
      const known = KNOWN.get(op);
      if (!known) fresh.push(`new duplicate: ${op} is defined in ${files.join(" and ")}`);
      else if (JSON.stringify(known) !== JSON.stringify(files)) fresh.push(`allow-list entry for ${op} needs updating: expected [${known.join(", ")}] found [${files.join(", ")}]`);
    }
    expect(fresh, "Register each operation in exactly one file, or (temporarily) allow-list it with a reason").toEqual([]);
  });

  it("has no stale allow-list entry (the list only shrinks)", () => {
    const stale = [...KNOWN.keys()].filter((op) => !duplicates.has(op));
    expect(stale, "These operations are no longer duplicated: remove them from KNOWN_DUPLICATES").toEqual([]);
  });

  it("gives every allow-list entry a reason and at least two files", () => {
    for (const e of KNOWN_DUPLICATES) {
      expect(e.reason.length, e.ops.join()).toBeGreaterThan(10);
      expect(e.files.length, e.ops.join()).toBeGreaterThan(1);
    }
  });
});
