import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/check-strings.mjs");
const dirs: string[] = [];

function run(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "check-strings-"));
  dirs.push(dir);
  for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, name), src);
  const r = spawnSync("node", [script, dir], { encoding: "utf8" });
  return { code: r.status, out: r.stdout };
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("check:strings gate", () => {
  it("AC2: a bare JSX string exits 1 and is reported", () => {
    const r = run({ "bare.tsx": "export const A = () => <p>Hello world</p>;\n" });
    expect(r.code).toBe(1);
    expect(r.out).toContain("Hello world");
    expect(r.out).toContain("1 untranslated string(s)");
  });

  it("AC2: a bare text attribute exits 1", () => {
    expect(run({ "attr.tsx": 'export const A = () => <input aria-label="Search orders" />;\n' }).code).toBe(1);
  });

  it("AC2: ALLOW_TEXT entries are not reported", () => {
    const r = run({ "allow.tsx": 'export const A = () => <span>Tally</span>;\nexport const B = () => <i label="SWIFT / BIC" />;\n' });
    expect(r.code).toBe(0);
    expect(r.out).toContain("0 untranslated");
  });

  it("AC2: `// i18n-ignore: reason` on the line above is not reported", () => {
    const src = ["export const A = () => {", "  // i18n-ignore: brand name", "  return <p title=\"Acme Corp\" />;", "};", ""].join("\n");
    expect(run({ "ignore.tsx": src }).code).toBe(0);
  });

  it("AC2: the JSX comment form works, but a bare `i18n-ignore` without a reason does not", () => {
    const ok = ["export const A = () => (", "  <div>", "    {/* i18n-ignore: legal name */}", "    Acme Corp", "  </div>", ");", ""].join("\n");
    expect(run({ "ok.tsx": ok }).code).toBe(0);
    const bad = ["export const A = () => {", "  // i18n-ignore", "  return <p title=\"Acme Corp\" />;", "};", ""].join("\n");
    expect(run({ "bad.tsx": bad }).code).toBe(1);
  });

  it("AC1: the repository has no findings", () => {
    const r = spawnSync("node", [script], { encoding: "utf8" });
    expect(r.stdout).toContain("0 untranslated string(s)");
    expect(r.status).toBe(0);
  });
});
