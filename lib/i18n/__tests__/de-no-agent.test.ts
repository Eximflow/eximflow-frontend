// #547: no locale uses a word for "agent". German builds compounds ("Zollagent"), which the word-boundary guards
// miss, so this scans every German catalogue value for "agent" inside words too. "Agentur" (agency, as in an export
// credit agency) is a different word and stays allowed.
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";

const DIR = join(process.cwd(), "messages/de");
const AGENT_IN_WORD = /agent(?!ur)/i;

function values(node: unknown, path: string, out: [string, string][]) {
  if (typeof node === "string") out.push([path, node]);
  else if (node && typeof node === "object") for (const [k, v] of Object.entries(node)) values(v, path ? `${path}.${k}` : k, out);
  return out;
}

export function agentHits(catalogue: unknown, file = "x.json"): string[] {
  return values(catalogue, "", [])
    .filter(([, v]) => AGENT_IN_WORD.test(v))
    .map(([k, v]) => `${file}:${k}: ${v}`);
}

describe("de catalogues never say agent, compounds included (#547)", () => {
  it("rejects compounds and plain uses, allows Agentur", () => {
    expect(agentHits({ a: "Hinweis an den Zollagenten" })).toHaveLength(1);
    expect(agentHits({ a: { b: "Der Agent prüft" } })).toHaveLength(1);
    expect(agentHits({ a: "Exportkreditagentur", b: "Versicherer, Agentur oder Bank", c: "Zollbeauftragter" })).toEqual([]);
  });

  it("no value in messages/de/*.json contains agent", () => {
    const hits = readdirSync(DIR)
      .filter((f) => f.endsWith(".json"))
      .flatMap((f) => agentHits(JSON.parse(readFileSync(join(DIR, f), "utf8")), f));
    expect(hits).toEqual([]);
  });
});
