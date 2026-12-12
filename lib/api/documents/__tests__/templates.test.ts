import { describe, expect, it } from "vitest";
import {
  applyDefault,
  availableLanguages,
  baseLanguage,
  defaultVariantOptions,
  documentLocale,
  findKeyClash,
  parseTemplate,
  pickTemplate,
  renderTemplate,
  TemplateError,
  templateCandidates,
  validateLetterhead,
  templateErrorLine,
  type TemplateCheck,
  validateTemplate,
  variantFor,
} from "../logic/templates";
import type { BuiltinTemplate, DocumentTemplate, TemplateVariant } from "../types";

describe("renderTemplate", () => {
  const data = { doc_number: "INV/1", buyer: { name: "Rhein <Chemie>" }, lines: [{ d: "A" }, { d: "B" }], lc: null, notes: [] as string[], address: ["Line 1", "Line 2"] };

  it("prints values (escaped), loops and conditions", () => {
    const src = "<h1>{{ doc_number }}</h1>{{ buyer.name }}{% for l in lines %}<i>{{ l.d }}{{ loop.index }}</i>{% endfor %}{% if lc %}LC{% else %}no LC{% endif %}{% if not notes %}none{% endif %}<p>{{ address }}</p>";
    const { html, used } = renderTemplate(src, data);
    expect(html).toBe("<h1>INV/1</h1>Rhein &lt;Chemie&gt;<i>A1</i><i>B2</i>no LCnone<p>Line 1<br>Line 2</p>");
    expect(used).toEqual(["address", "buyer.name", "doc_number", "l.d", "lines", "loop.index"]);
  });

  it("refuses an unknown value with its line (a typo must not print an empty box)", () => {
    try {
      renderTemplate("ok\n\n{{ buyer.nmae }}", data);
      expect.unreachable();
    } catch (e) {
      expect(e).toBeInstanceOf(TemplateError);
      expect((e as TemplateError).kind).toBe("unknown_variable");
      expect((e as TemplateError).line).toBe(3);
    }
    expect(renderTemplate("{{ missing }}", data, { strict: false }).html).toBe("");
  });

  it("reports unclosed and stray blocks and unknown tags", () => {
    expect(() => parseTemplate("{% for x in lines %}\nno end")).toThrow(/never closed/);
    expect(() => parseTemplate("{% endif %}")).toThrow(/without an open/);
    expect(() => parseTemplate("{% else %}")).toThrow(/without an open/);
    expect(() => parseTemplate("{% include x %}")).toThrow(/Unknown tag/);
    expect(() => parseTemplate("{{ 1+1 }}")).toThrow(/Not a value/);
  });
});

describe("validateTemplate", () => {
  const sample = { doc: { number: "S-1", date: "2026-12-01" }, buyer: { name: "B" }, totals: { amount: "1.00", packages: 1 }, terms: { currency: "USD" } };

  it("an invoice must print the values other documents and the records agree on", () => {
    const res = validateTemplate("CI", "{{ doc.number }} {{ buyer.name }}", sample);
    expect(res.ok).toBe(false);
    expect(res.error).toMatchObject({ code: "template_disagrees", fields: ["doc.date", "totals.amount", "terms.currency"] });
    expect(validateTemplate("CI", "{{ doc.number }}{{ doc.date }}{{ buyer.name }}{{ totals.amount }}{{ terms.currency }}", sample)).toMatchObject({ ok: true });
  });

  it("accepts the tags the backend sandbox accepts (built-in sources) and leaves the verdict to the preview", () => {
    const src = '{% extends "_base.html" %}{% import "_macros.html" as m %}\n{% block body %}{{ m.f("a", totals.x) | upper }}{% endblock %}';
    expect(validateTemplate("CI", src, sample)).toEqual({ ok: true, deferred: true });
  });

  it("leaves what the small renderer cannot read to the backend preview", () => {
    for (const src of ["{% if a and b %}x{% endif %}", "{%- if x -%}x{% endif %}", "{{- x -}}", "{% for r in rows %}{{ r }}{% else %}none{% endfor %}", "{% if x == 1 %}y{% endif %}", "{% print x %}"]) {
      expect(validateTemplate("SI", src, sample), src).toEqual({ ok: true, deferred: true });
    }
    expect(validateTemplate("SI", "{% if x %}{{ x }}{% else %}-{% endif %}", sample).deferred).toBeUndefined();
  });

  it("does not read comments or raw bodies as tags, and keeps line numbers", () => {
    expect(validateTemplate("SI", "{# {% frobnicate %} #}{% raw %}{% nope %}{{ 1+1 }}{% endraw %}", sample)).toEqual({ ok: true, deferred: true });
    expect(validateTemplate("SI", "{# a\nb #}\n{% nope %}", sample).error).toMatchObject({ line: 3 });
  });

  it("still reports a tag the backend refuses, with its line", () => {
    expect(validateTemplate("SI", "a\n{% extends 'x' %}\n{%- frobnicate x -%}", sample).error).toMatchObject({ code: "template_invalid", kind: "syntax", line: 3 });
    expect(validateTemplate("SI", "a\n{% if x %}", sample).error).toMatchObject({ kind: "unclosed", line: 2 });
  });

  it("broken syntax is template_invalid with the line", () => {
    expect(validateTemplate("SI", "a\n{% if x %}", sample).error).toMatchObject({ code: "template_invalid", kind: "unclosed", line: 2 });
    expect(validateTemplate("SI", "   ", sample).error?.code).toBe("template_invalid");
  });
});

describe("letterhead", () => {
  it("at most six lines of 120 characters, no blank lines between", () => {
    expect(validateLetterhead(["A", "B"])).toBeNull();
    expect(validateLetterhead(Array(7).fill("x"))).toBe("too_many");
    expect(validateLetterhead(["A", "", "B", "x".repeat(121)])).toEqual([{ index: 1, problem: "blank" }, { index: 3, problem: "too_long" }]);
  });
});

const T = (id: string, o: Partial<DocumentTemplate>): DocumentTemplate => ({
  id,
  document_type_code: "CI",
  name: id,
  description: null,
  locale: "en",
  variant: "standard",
  is_default: false,
  is_active: true,
  letterhead_lines: [],
  logo_document_id: null,
  source: "",
  source_generated: false,
  version: 1,
  created_at: "",
  updated_at: "",
  archived_at: null,
  ...o,
});

const builtins: BuiltinTemplate[] = [
  { document_type_code: "CI", locale: "en", variant: "standard", name: "CI en", ref: "builtin:ci:en", source: "" },
  { document_type_code: "CI", locale: "pt", variant: "standard", name: "CI pt", ref: "builtin:ci:pt", source: "" },
  { document_type_code: "PL", locale: "en", variant: "standard", name: "PL en", ref: "builtin:pl:en", source: "" },
];

describe("one template per type, variant and language; one default per type and language", () => {
  const list = [T("a", { is_default: true }), T("b", { variant: "bank" }), T("c", { locale: "pt-BR", is_default: true }), T("old", { variant: "legacy", archived_at: "x" })];

  it("finds a clash on the same key (language by its first two letters), ignoring archived and itself", () => {
    expect(findKeyClash(list, { document_type_code: "CI", variant: "standard", locale: "en-GB" })?.id).toBe("a");
    expect(findKeyClash(list, { document_type_code: "CI", variant: "standard", locale: "en" }, "a")).toBeUndefined();
    expect(findKeyClash(list, { document_type_code: "CI", variant: "legacy", locale: "en" })).toBeUndefined();
    expect(baseLanguage("pt-BR")).toBe("pt");
  });

  it("making one the default clears the other default of that type and language only", () => {
    const next = applyDefault(list, "b");
    expect(next.filter((t) => t.is_default).map((t) => t.id)).toEqual(["b", "c"]);
  });
});

describe("pickTemplate (ComposeService._pick_template)", () => {
  const list = [T("en-std", { is_default: true, name: "Z" }), T("en-bank", { variant: "bank", name: "A" }), T("pt", { locale: "pt" }), T("off", { locale: "es", is_active: false })];

  it("an explicit template wins", () => {
    expect(pickTemplate(list, builtins, "CI", { locale: "pt", templateId: "en-bank" })).toMatchObject({ kind: "workspace", template: { id: "en-bank" } });
  });

  it("then a variant asked for, then the default in the buyer's language", () => {
    expect(templateCandidates(list, "CI", "en").map((t) => t.id)).toEqual(["en-std", "en-bank"]);
    expect(pickTemplate(list, builtins, "CI", { locale: "en", variant: "bank" })).toMatchObject({ template: { id: "en-bank" } });
    expect(pickTemplate(list, builtins, "CI", { locale: "pt-BR" })).toMatchObject({ template: { id: "pt" } });
  });

  it("falls back to the built-in in that language, else the English one", () => {
    expect(pickTemplate(list, builtins, "CI", { locale: "es" })).toEqual({ kind: "builtin", template: builtins[0] });
    expect(pickTemplate([], builtins, "CI", { locale: "pt" })).toEqual({ kind: "builtin", template: builtins[1] });
    expect(pickTemplate([], builtins, "COO", { locale: "en" })).toEqual({ kind: "builtin", template: null });
  });
});

describe("document language per buyer", () => {
  const v = { locale: "en" } as Pick<TemplateVariant, "locale">;

  it("per document, then the buyer's variant, then the buyer's language, then the workspace", () => {
    expect(documentLocale({ document: "fr", variant: v, buyerLanguage: "de", workspaceLocale: "en-IN" })).toBe("fr");
    expect(documentLocale({ variant: v, buyerLanguage: "de" })).toBe("en");
    expect(documentLocale({ buyerLanguage: "pt-BR", workspaceLocale: "en-IN" })).toBe("pt-BR");
    expect(documentLocale({ workspaceLocale: "de-DE" })).toBe("de-DE");
    expect(documentLocale({})).toBe("en");
  });

  it("offers the languages a type can print in", () => {
    expect(availableLanguages([T("x", { locale: "es" }), T("y", { locale: "ar", is_active: false })], builtins, "CI")).toEqual(["en", "es", "pt"]);
  });

  it("finds the buyer's variant and sensible defaults per type", () => {
    const variants = [{ document_type_code: "CI", party_id: "p1", archived_at: null }, { document_type_code: "CI", party_id: "p2", archived_at: "x" }] as TemplateVariant[];
    expect(variantFor(variants, "CI", "p1")).toBe(variants[0]);
    expect(variantFor(variants, "CI", "p2")).toBeUndefined();
    expect(variantFor(variants, "PL", "p1")).toBeUndefined();
    expect(defaultVariantOptions("PL").show_unit_prices).toBe(false);
    expect(defaultVariantOptions("CI").amount_in_words).toBe(true);
  });
});

describe("templateErrorLine", () => {
  it("a save error wins, then the preview's error line, then the screen's own check", () => {
    const bad: TemplateCheck = { ok: false, error: { code: "template_invalid", kind: "syntax", line: 7, message: "x", fields: [] } };
    expect(templateErrorLine(bad, 2, 5)).toBe(2);
    expect(templateErrorLine({ ok: true, deferred: true }, null, 5)).toBe(5);
    expect(templateErrorLine(bad, null, null)).toBe(7);
    expect(templateErrorLine({ ok: true }, null, null)).toBeNull();
  });
});
