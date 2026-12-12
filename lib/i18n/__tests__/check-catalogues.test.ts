import { spawnSync } from "node:child_process";
import { readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { COVERED, checkCatalogues, icuSignature, samePlaceholders } from "@/scripts/check-catalogues.mjs";

const FIXTURES = join(process.cwd(), "lib/i18n/__tests__/fixtures");
const run = (...args: string[]) => spawnSync(process.execPath, ["scripts/check-catalogues.mjs", ...args], { encoding: "utf8" });

describe("AC5 check-catalogues", () => {
  it("passes on today's catalogues (and the generated locale files are fresh)", () => {
    const { failures, reports } = checkCatalogues({ dir: "messages" });
    expect(failures).toEqual([]);
    // Incomplete locales are reported, not failed.
    expect(reports.some((r) => r.startsWith("zh-Hans:"))).toBe(true);
    const gen = spawnSync(process.execPath, ["scripts/gen-locales.mjs", "--check"], { encoding: "utf8" });
    expect(gen.status, gen.stderr).toBe(0);
    const cli = run();
    expect(cli.status, cli.stderr).toBe(0);
    expect(cli.stdout).toContain("catalogues ok");
  });

  it("fails on a placeholder mismatch, a stray key and an empty string, and exits non-zero", () => {
    const dir = join(FIXTURES, "broken/messages");
    const { failures } = checkCatalogues({ dir });
    const text = failures.join("\n");
    expect(text).toMatch(/es\/common\.json greeting: placeholders differ from English/);
    expect(text).toMatch(/es\/common\.json kind: placeholders differ from English/); // select cases must match
    expect(text).toMatch(/es\/common\.json help: placeholders differ from English/); // rich-text tag dropped
    expect(text).toMatch(/es\/common\.json extra: stray key/);
    expect(text).toMatch(/es\/common\.json title: empty string/);
    expect(text).not.toMatch(/ count: /); // a translated plural with its own words is fine

    const cli = run("--dir", dir);
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain("stray key");
    expect(cli.stderr).toContain("empty string");
    expect(cli.stderr).toContain("placeholders differ");
  });

  it("reports missing keys of a locale still being translated, and fails them once the locale is offered", () => {
    const dir = join(FIXTURES, "partial/messages");
    const partial = checkCatalogues({ dir });
    // Also: es keeps English's intentional "" (common.suffix) and ja writes {count} for a plural: both fine.
    expect(partial.failures).toEqual([]);
    expect(partial.reports).toEqual([expect.stringMatching(/^ja: 7 key\(s\) still in English \(2\/3 namespaces\)$/)]);
    expect(run("--dir", dir).status).toBe(0);

    const offered = checkCatalogues({ dir, available: ["es", "ja"] });
    expect(offered.failures).toEqual(
      expect.arrayContaining([expect.stringContaining("ja/common.json actions.cancel: missing"), expect.stringContaining("ja/print.json: missing namespace")]),
    );
  });
});

describe("covered namespaces (coverage tests)", () => {
  const dir = join(FIXTURES, "covered/messages");

  it("fails a missing key in a covered namespace with one block, and the CLI exits 1", () => {
    const { failures, reports } = checkCatalogues({ dir });
    const block = failures.find((f) => f.startsWith("de/shipments.json:"));
    expect(block).toBe(
      [
        "de/shipments.json: 2 key(s) missing (covered by lib/i18n/__tests__/de-ship.test.tsx)",
        "    record.header.subtitle",
        "    tabs.history",
        "  Fix: add the keys to messages/de/shipments.json (same names as messages/en/shipments.json),",
        "  keep ICU placeholders ({count}, plural/select cases) identical, see docs/i18n/TRANSLATION_GUIDE.md.",
      ].join("\n"),
    );
    // A covered namespace with no file is listed once.
    expect(failures.filter((f) => f.startsWith("de/customs.json:"))).toEqual([
      expect.stringContaining("namespace file missing (covered by lib/i18n/__tests__/de-trade.test.tsx)"),
    ]);
    // An uncovered namespace only counts.
    expect(failures.join("\n")).not.toContain("notes.json");
    expect(reports).toEqual([expect.stringMatching(/^de: 5 key\(s\) still in English/)]);
    const cli = run("--dir", dir);
    expect(cli.status).toBe(1);
    expect(cli.stderr).toContain("de/shipments.json: 2 key(s) missing");
  });

  it("still fails a stray key in a covered locale", () => {
    const stray = checkCatalogues({ dir: join(FIXTURES, "broken/messages") });
    expect(stray.failures.join("\n")).toMatch(/stray key/);
  });

  it("matches the namespaces the coverage tests import", () => {
    for (const [locale, tests] of Object.entries(COVERED)) {
      for (const [file, list] of Object.entries(tests)) {
        const src = readFileSync(join(process.cwd(), "lib/i18n/__tests__", file), "utf8");
        const imported = [...src.matchAll(new RegExp(`from "@/messages/${locale}/([\\w-]+)\\.json"`, "g"))].map((m) => m[1]);
        expect([...list].sort(), file).toEqual([...imported].sort());
      }
    }
    for (const locale of Object.keys(COVERED)) {
      const files = readdirSync(join(process.cwd(), "lib/i18n/__tests__")).filter((f) => f.startsWith(`${locale}-`) && f.endsWith(".test.tsx"));
      expect(files.sort(), locale).toEqual(Object.keys(COVERED[locale as keyof typeof COVERED]).sort());
    }
  });
});

describe("ICU placeholder signature", () => {
  it("lists arguments, formatted arguments, plural and select arguments and tags", () => {
    expect(icuSignature("Hello {name}")).toEqual(["name"]);
    expect(icuSignature("Due {at, date, short} for {n, number}")).toEqual(["at, date, short", "n, number"]);
    expect(icuSignature("{count, plural, one {# item from {who}} other {# items from {who}}}")).toEqual(["count, plural", "who"]);
    expect(icuSignature("{kind, select, b {B} a {A} other {X}}")).toEqual(["kind, select: a|b|other"]);
    expect(icuSignature("Read <b>this</b> and <link>that</link>")).toEqual(["<b>", "<link>"]);
  });
  it("treats quoted braces and a top-level } as text, as next-intl does", () => {
    expect(icuSignature("'{%' {tag} '%}' is never closed.")).toEqual(["tag"]);
    expect(icuSignature("It''s {n}")).toEqual(["n"]);
  });
  it("rejects broken syntax and a plural without other", () => {
    expect(() => icuSignature("Hello {name")).toThrow();
    expect(() => icuSignature("{count, plural, one {# item}}")).toThrow(/other/);
  });
  it("lets a single-plural-form language write {count} for an English plural, nothing else", () => {
    expect(samePlaceholders(["count, plural"], ["count"])).toBe(true);
    expect(samePlaceholders(["count, plural"], ["count, number"])).toBe(true);
    expect(samePlaceholders(["count, plural"], ["total"])).toBe(false);
    expect(samePlaceholders(["name"], ["name", "extra"])).toBe(false);
    expect(samePlaceholders(["at, date, short"], ["at, date, long"])).toBe(false);
  });
});

describe("AC7 translation guide", () => {
  const guide = readFileSync(join(process.cwd(), "docs/i18n/TRANSLATION_GUIDE.md"), "utf8");

  it("has the sections translators need", () => {
    for (const heading of ["Tone", "Never translate", "Placeholders and plurals (ICU)", "Length", "Right to left", "Use the authority's own terms", "Glossary"]) {
      expect(guide).toMatch(new RegExp(`^## \\d+\\. ${heading.replace(/[()]/g, "\\$&")}$`, "m"));
    }
    for (const kept of ["EximFlow", "Purser", "Incoterms", "VGM", "HS", "ISO"]) expect(guide).toContain(kept);
    expect(guide).toMatch(/\+?30%/);
  });

  it("has a glossary row per core term and a column per new locale", () => {
    const header = guide.split("\n").find((l) => l.startsWith("| Term (en)"));
    expect(header?.split("|").map((c) => c.trim()).filter(Boolean)).toEqual(["Term (en)", "Meaning in EximFlow", "zh-Hant", "zh-Hans", "ja", "ko", "th", "vi", "id", "ms", "pt-BR", "tr", "de", "it"]);
    const terms = ["shipment", "consignee", "shipper", "notify party", "bill of lading", "commercial invoice", "packing list", "letter of credit", "customs declaration", "Trade Declaration (HK TDEC)", "proforma invoice", "purchase order", "sales order", "approval", "workspace", "realisation of export proceeds", "drawback", "duty", "VAT / GST", "HS code"];
    const rows = guide.split("\n").filter((l) => l.startsWith("| ") && !l.startsWith("| Term") && !l.startsWith("|---"));
    for (const term of terms) expect(rows.some((r) => r.startsWith(`| ${term}`))).toBe(true);
    for (const authority of ["C&ED", "Japan Customs", "Korea Customs Service", "Thai Customs", "Vietnam Customs"]) expect(guide).toContain(authority);
  });
});
