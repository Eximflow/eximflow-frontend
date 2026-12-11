import { execFileSync, spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { gzipSync } from "node:zlib";
import { afterAll, describe, expect, it } from "vitest";
import { evaluate, measure, parsePageKey } from "../check-bundle.mjs";

const SCRIPT = join(process.cwd(), "scripts/check-bundle.mjs");
const roots: string[] = [];

/** Incompressible-ish payload so the gzip size is close to `bytes`. */
function payload(seed: number, bytes: number): string {
  let x = seed;
  let out = "";
  while (out.length < bytes) {
    x = (x * 1103515245 + 12345) % 2147483648;
    out += x.toString(36);
  }
  return out.slice(0, bytes);
}

/** A fixture `.next` with a shared bootstrap chunk, two (app) pages, one server-only page and one (auth) page. */
function fixtureBuild(): string {
  const dir = mkdtempSync(join(tmpdir(), "check-bundle-"));
  roots.push(dir);
  const chunk = (name: string, bytes: number, seed: number) => {
    mkdirSync(join(dir, "static/chunks"), { recursive: true });
    writeFileSync(join(dir, `static/chunks/${name}`), payload(seed, bytes));
  };
  chunk("boot.js", 4000, 1);
  chunk("shell.js", 6000, 2);
  chunk("list.js", 8000, 3);
  chunk("auth.js", 2000, 4);
  chunk("style.css", 9000, 5);
  const c = (n: string) => `static/chunks/${n}`;
  writeFileSync(
    join(dir, "build-manifest.json"),
    JSON.stringify({ rootMainFiles: [c("boot.js")], polyfillFiles: [c("style.css"), c("auth.js")] }),
  );
  const pages = {
    "/(app)/page": { "[project]/app/(app)/layout": [c("boot.js"), c("shell.js")], "[project]/app/(app)/error": [c("auth.js")], "[project]/node_modules/next/dist/client/components/builtin/global-error": [c("list.js")] },
    "/(app)/shipments/page": {
      "[project]/app/(app)/layout": [c("boot.js"), c("shell.js")],
      "[project]/app/(app)/shipments/page": [c("boot.js"), c("shell.js"), c("list.js"), c("style.css")],
    },
    "/(auth)/sign-in/page": { "[project]/app/(auth)/sign-in/page": [c("boot.js"), c("auth.js")] },
  };
  const routes: Record<string, string> = { "/_not-found/page": "/_not-found", "/manifest.webmanifest/route": "/manifest.webmanifest" };
  for (const [key, entry] of Object.entries(pages)) {
    routes[key] = key.replace(/\/\([^)]+\)/g, "").replace(/\/page$/, "") || "/";
    const file = join(dir, "server/app", `${key}_client-reference-manifest.js`);
    mkdirSync(join(file, ".."), { recursive: true });
    writeFileSync(file, `globalThis.__RSC_MANIFEST = globalThis.__RSC_MANIFEST || {};\nglobalThis.__RSC_MANIFEST[${JSON.stringify(key)}] = ${JSON.stringify({ entryJSFiles: entry })};`);
  }
  writeFileSync(join(dir, "app-path-routes-manifest.json"), JSON.stringify(routes));
  return dir;
}

afterAll(() => roots.forEach((r) => rmSync(r, { recursive: true, force: true })));

describe("parsePageKey", () => {
  it("maps page keys to routes and groups, ignoring route handlers and Next internals", () => {
    expect(parsePageKey("/(app)/shipments/[id]/page")).toEqual({ route: "/shipments/[id]", group: "(app)" });
    expect(parsePageKey("/(app)/page")).toEqual({ route: "/", group: "(app)" });
    expect(parsePageKey("/_not-found/page")).toBeNull();
    expect(parsePageKey("/manifest.webmanifest/route")).toBeNull();
  });
});

describe("measure", () => {
  it("sums the gzip size of the unique JS chunks per route (shared chunks once; CSS, polyfillFiles and global-error ignored; error entries counted)", () => {
    const dir = fixtureBuild();
    const size = (n: string) => gzipSync(Buffer.from(payload({ "boot.js": 1, "shell.js": 2, "list.js": 3, "auth.js": 4 }[n]!, { "boot.js": 4000, "shell.js": 6000, "list.js": 8000, "auth.js": 2000 }[n]!))).length;
    const by = Object.fromEntries(measure(dir).map((r: { route: string; bytes: number }) => [r.route, r.bytes]));
    expect(Object.keys(by).sort()).toEqual(["/", "/shipments", "/sign-in"]);
    expect(by["/"]).toBe(size("boot.js") + size("shell.js") + size("auth.js"));
    expect(by["/shipments"]).toBe(size("boot.js") + size("shell.js") + size("list.js"));
    expect(by["/sign-in"]).toBe(size("boot.js") + size("auth.js"));
  });
});

describe("evaluate", () => {
  const results = [
    { route: "/", group: "(app)", bytes: 100 * 1024, files: 1 },
    { route: "/x", group: "(app)", bytes: 100 * 1024, files: 1 },
    { route: "/y", group: "(new)", bytes: 1, files: 1 },
  ];
  it("uses the route budget over the group budget and flags unbudgeted groups", () => {
    const rows = evaluate(results, { groups: { "(app)": 150 }, routes: { "/": 90 } });
    expect(rows.map((r: { status: string }) => r.status)).toEqual(["over", "ok", "nobudget"]);
    expect(rows[0].source).toBe("route");
  });
});

describe("check-bundle CLI", () => {
  const run = (dir: string, budgets: object) => {
    const file = join(dir, "budgets.json");
    writeFileSync(file, JSON.stringify(budgets));
    return spawnSync("node", [SCRIPT, "--dir", dir, "--budgets", file], { encoding: "utf8" });
  };

  it("exits 0 and prints each route when every route is within budget", () => {
    const res = run(fixtureBuild(), { groups: { "(app)": 100, "(auth)": 100 }, routes: {} });
    expect(res.status).toBe(0);
    expect(res.stdout).toContain("/shipments");
    expect(res.stdout).toContain("0 over budget");
  });

  it("exits 1 when a route exceeds its budget", () => {
    const res = run(fixtureBuild(), { groups: { "(app)": 100, "(auth)": 100 }, routes: { "/shipments": 1 } });
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("OVER BUDGET");
  });

  it("exits 1 for a route group without a budget", () => {
    const res = run(fixtureBuild(), { groups: { "(app)": 100 }, routes: {} });
    expect(res.status).toBe(1);
    expect(res.stdout).toContain("NO BUDGET");
  });

  it("exits 1 when a page's client reference manifest is missing", () => {
    const dir = fixtureBuild();
    unlinkSync(join(dir, "server/app/(app)/shipments/page_client-reference-manifest.js"));
    const res = run(dir, { groups: { "(app)": 100, "(auth)": 100 }, routes: {} });
    expect(res.status).toBe(1);
    expect(res.stderr).toContain("production build");
  });

  it("exits 1 when rootMainFiles is empty", () => {
    const dir = fixtureBuild();
    writeFileSync(join(dir, "build-manifest.json"), JSON.stringify({ rootMainFiles: [] }));
    expect(run(dir, { groups: { "(app)": 100, "(auth)": 100 }, routes: {} }).status).toBe(1);
  });

  it("exits 1 when there is no build", () => {
    expect(spawnSync("node", [SCRIPT, "--dir", "/nonexistent-build"], { encoding: "utf8" }).status).toBe(1);
  });

  it("--measure prints JSON", () => {
    const out = execFileSync("node", [SCRIPT, "--dir", fixtureBuild(), "--measure"], { encoding: "utf8" });
    expect(JSON.parse(out)).toHaveLength(3);
  });
});
