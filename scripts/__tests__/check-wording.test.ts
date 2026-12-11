import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { afterEach, describe, expect, it } from "vitest";

const script = join(process.cwd(), "scripts/check-wording.mjs");
const dirs: string[] = [];

function run(files: Record<string, string>) {
  const dir = mkdtempSync(join(tmpdir(), "check-wording-"));
  dirs.push(dir);
  for (const [name, src] of Object.entries(files)) writeFileSync(join(dir, name), src);
  writeFileSync(join(dir, "openapi.json"), JSON.stringify({ components: { schemas: { PartyRole: { enum: ["customer", "agent"] } } } }));
  const r = spawnSync("node", [script, dir, "--contract", join(dir, "openapi.json")], { encoding: "utf8" });
  return { code: r.status, out: r.stdout + r.stderr };
}

afterEach(() => {
  for (const d of dirs.splice(0)) rmSync(d, { recursive: true, force: true });
});

describe("check:wording gate", () => {
  it("fails UI text that says agent", () => {
    const r = run({ "a.tsx": 'export const A = () => <p>Ask your agent</p>;\nexport const B = "Sales agent";\n' });
    expect(r.code).toBe(1);
    expect(r.out).toContain("Sales agent");
  });

  it("allows a string that is exactly a contract enum value", () => {
    const r = run({ "role.ts": 'export const ROLE = "agent";\n' });
    expect(r.code).toBe(0);
  });

  it("still fails a longer string that merely contains the enum value", () => {
    expect(run({ "role.ts": 'export const L = "agent desk";\n' }).code).toBe(1);
  });
});
