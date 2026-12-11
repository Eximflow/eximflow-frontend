import { readdirSync, readFileSync, statSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import ui from "@/messages/en/ui.json";
import contract from "@/contracts/openapi.json";

type Tree = { [k: string]: string | Tree };

function has(key: string): boolean {
  let n: string | Tree | undefined = ui as Tree;
  for (const p of key.split(".")) {
    if (!n || typeof n === "string") return false;
    n = n[p];
  }
  return typeof n === "string";
}

function files(dir: string): string[] {
  return readdirSync(dir).flatMap((f) => {
    const p = join(dir, f);
    if (statSync(p).isDirectory()) return f === "__tests__" ? [] : files(p);
    return /\.tsx?$/.test(f) ? [p] : [];
  });
}

/** Every string a contract enum lists (PartyRole "agent" is an API value, not UI wording). */
const enumValues = new Set<string>(Object.values(contract.components.schemas as Record<string, { enum?: unknown[] }>).flatMap((x) => (x.enum ?? []).filter((v): v is string => typeof v === "string")));

/** The catalogue with key names that are exactly an enum value replaced, so only wording is checked. */
function withoutEnumKeys(tree: Tree): Tree {
  return Object.fromEntries(Object.entries(tree).map(([k, v]) => [enumValues.has(k) ? "_" : k, typeof v === "string" ? v : withoutEnumKeys(v)]));
}

describe("ui message catalogue", () => {
  it("has every literal key the primitives use", () => {
    const missing: string[] = [];
    for (const f of [...files("components/ui"), ...files("components/ai"), ...files("app/(dev)/ui/_catalogue")]) {
      const src = readFileSync(f, "utf8");
      for (const m of src.matchAll(/\b(?:t|tUi|tr)\(\s*"([a-zA-Z0-9_.]+)"/g)) if (!has(m[1])) missing.push(`${f}: ${m[1]}`);
    }
    expect(missing).toEqual([]);
  });
  it("has the dynamic families", () => {
    for (const k of ["planning", "pre_shipment", "in_transit", "post_shipment", "closed", "on_hold"]) expect(has(`phase.${k}`)).toBe(true);
    for (const k of ["ops", "documents", "money", "regulatory"]) expect(has(`lanes.${k}`)).toBe(true);
    for (const k of ["always_ask", "ask_if_unsure", "act_then_tell", "never"]) expect(has(`ai.autonomy.${k}`) && has(`ai.autonomy.hint.${k}`)).toBe(true);
    for (const k of ["read", "checked", "decided", "proposed", "drafted", "acted"]) expect(has(`ai.activity.${k}`)).toBe(true);
    for (const k of ["pending", "approved", "edited", "rejected", "sent", "undone"]) expect(has(`ai.outcome.${k}`)).toBe(true);
  });
  it("uses the approved AI vocabulary (wording rule 1)", () => {
    expect(JSON.stringify(withoutEnumKeys(ui))).not.toMatch(/\bagents?\b/i);
  });
  it("lets a key that is exactly a contract enum value through (a PartyRole), but not text", () => {
    expect(enumValues.has("agent")).toBe(true);
    expect(JSON.stringify(withoutEnumKeys({ pickers: { role: { agent: "Sales representative" } } }))).not.toMatch(/\bagents?\b/i);
    expect(JSON.stringify(withoutEnumKeys({ pickers: { role: { agent: "Sales agent" } } }))).toMatch(/\bagents?\b/i);
    expect(JSON.stringify(withoutEnumKeys({ pickers: { "agent-desk": "Desk" } }))).toMatch(/\bagents?\b/i);
  });
  it("has the role label for every contract PartyRole", () => {
    const roles = (contract.components.schemas as unknown as Record<string, { enum: string[] }>).PartyRole.enum;
    expect(roles.filter((r) => !has(`pickers.role.${r}`))).toEqual([]);
  });
});
