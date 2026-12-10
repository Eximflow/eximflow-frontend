import { describe, expect, it } from "vitest";
import backendView from "./fixtures/backend-view.ci.json";
import devLayout from "./fixtures/legacy-layout.dev.json";
import {
  addBlock,
  availableKinds,
  BLOCK_KINDS,
  canHideItem,
  canRemoveBlock,
  defaultLayout,
  layoutSource,
  legacyLayoutSource,
  layoutWords,
  moveBlock,
  moveLayoutItem,
  newBlock,
  nextBlockId,
  normalizeLayout,
  readLayout,
  relabel,
  removeBlock,
  requiredItems,
  updateBlock,
  type BlockKind,
  upgradeLegacyLayout,
  type Layout,
} from "../logic/layout";
import { LEGACY_SOURCE_NAMES } from "../logic/template-view";
import { parseTemplate, renderTemplate, validateTemplate } from "../logic/templates";
import { sampleContext, templateView } from "../mock/compose";
import { SHIPMENTS } from "../mock/world";
import type { ComposeDocType } from "../types";

const sample = (type: ComposeDocType) => templateView(sampleContext(type, SHIPMENTS[0])) as Record<string, unknown>;

describe("defaultLayout", () => {
  it.each(["CI", "PI", "PL", "QUOTATION", "COO", "SI", "VGM", "LC_COVER"] as ComposeDocType[])("writes a source the API accepts for %s", (type) => {
    const src = layoutSource(defaultLayout(type, "en"));
    const check = validateTemplate(type, src, sample(type));
    expect(check.error).toBeUndefined();
    expect(check.ok).toBe(true);
  });

  it("prices invoices and packs packing lists", () => {
    const ci = defaultLayout("CI", "en");
    const pl = defaultLayout("PL", "en");
    expect(ci.blocks.map((b) => b.kind)).toContain("totals");
    expect(ci.blocks.map((b) => b.kind)).toContain("declaration");
    expect(pl.blocks.map((b) => b.kind)).toContain("packing");
    expect(pl.blocks.find((b) => b.kind === "lines")!.items!.filter((i) => i.on).map((i) => i.key)).toEqual(["description", "hs_code", "marks", "quantity", "packages_count", "net_weight", "gross_weight"]);
  });

  it("words the page in the template's language, English where a word is missing", () => {
    const de = defaultLayout("CI", "de");
    expect(de.blocks.find((b) => b.kind === "parties")!.items![1].label).toBe("Käufer");
    expect(layoutWords("pt-BR").buyer).toBe("Comprador");
    expect(layoutWords("sw").buyer).toBe("Buyer");
  });

  it("prints right to left for Arabic", () => {
    expect(layoutSource(defaultLayout("CI", "ar"))).toContain('dir="rtl"');
  });
});

describe("layoutSource and readLayout", () => {
  it("round-trips: the designer opens what it saved", () => {
    const l = defaultLayout("CI", "es");
    const read = readLayout(layoutSource(l));
    expect(read).toEqual({ state: "layout", layout: l });
  });

  it("notices a hand edit after the designer saved", () => {
    const src = layoutSource(defaultLayout("CI", "en")).replace("</article>", "<p>extra</p></article>");
    expect(readLayout(src).state).toBe("edited");
  });

  it("reads a hand-written or standard template as having no layout", () => {
    expect(readLayout("<h1>{{ title }}</h1>")).toEqual({ state: "none" });
    expect(readLayout("<!-- eximflow-layout:v1 !!! -->\n<h1/>")).toEqual({ state: "none" });
    expect(readLayout("<!-- eximflow-layout:v1 bm90IGpzb24= -->\n<h1/>")).toEqual({ state: "none" });
  });

  it("keeps typed text inert: no markup, no template tags", () => {
    let l = defaultLayout("CI", "en");
    const decl = l.blocks.find((b) => b.kind === "declaration")!;
    l = updateBlock(l, decl.id, { text: "<script>x</script> {{ seller.tax_ids }} {% for a in b %}\n\nSecond" });
    const src = layoutSource(l);
    expect(src).not.toContain("<script>");
    expect(src).not.toContain("{{ seller.tax_ids }}");
    const { html } = renderTemplate(src, sample("CI"));
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("&#123;&#123; seller.tax_ids &#125;&#125;");
    expect(html).toContain("<p>Second</p>");
  });

  it("prints optional values only when there is one", () => {
    const l: Layout = { v: 1, lang: "en", blocks: [newBlock("references", "en", "b1")] };
    const scope = { refs: { shipment: "EXP-1", sales_order: "", pi_number: "", customer_po: "PO-9" }, lc: null };
    const { html } = renderTemplate(layoutSource(l), scope);
    expect(html).toContain("EXP-1");
    expect(html).toContain("PO-9");
    expect(html).not.toContain("Letter of credit");
  });

  it("orders table columns as laid out", () => {
    let l = defaultLayout("CI", "en");
    const lines = l.blocks.find((b) => b.kind === "lines")!;
    l = updateBlock(l, lines.id, { items: moveLayoutItem(lines.items!, 4, 0) });
    const src = layoutSource(l);
    expect(src.indexOf(">Amount</th>")).toBeLessThan(src.indexOf(">Description</th>"));
  });
});

describe("normalizeLayout", () => {
  it("drops unknown kinds, duplicate unique blocks, bad ids and unknown items; fills the rest", () => {
    const l = normalizeLayout({
      v: 1,
      lang: "fr",
      blocks: [
        { id: "b1", kind: "title", align: "sideways", text: 5 },
        { id: "b2", kind: "title" },
        { id: "x", kind: "meta" },
        { id: "b3", kind: "hack" },
        { id: "b4", kind: "meta", items: [{ key: "date", label: "Le", on: true }, { key: "evil", on: true }] },
        { id: "b5", kind: "parties", columns: 9 },
      ],
    })!;
    expect(l.lang).toBe("fr");
    expect(l.blocks.map((b) => b.id)).toEqual(["b1", "b4", "b5"]);
    expect(l.blocks[0]).toEqual({ id: "b1", kind: "title", align: "start", text: "" });
    expect(l.blocks[1].items).toEqual([
      { key: "date", label: "Le", on: true },
      { key: "number", label: "Numéro", on: false },
    ]);
    expect(l.blocks[2].columns).toBe(2);
    expect(normalizeLayout({ v: 2, blocks: [] })).toBeNull();
    expect(normalizeLayout(null)).toBeNull();
  });
});

describe("edits", () => {
  it("adds after a position with the next id, moves and removes", () => {
    const l = defaultLayout("CI", "en");
    expect(nextBlockId(l)).toBe(`b${l.blocks.length + 1}`);
    const { layout: added, id } = addBlock(l, "note", 1);
    expect(added.blocks[1]).toMatchObject({ id, kind: "note" });
    const moved = moveBlock(added, 1, added.blocks.length - 1);
    expect(moved.blocks.at(-1)!.id).toBe(id);
    expect(removeBlock(moved, id).blocks).toHaveLength(l.blocks.length);
    expect(moveBlock(l, 99, 0)).toBe(l);
  });

  it("offers each unique block once; notes any number of times", () => {
    const l = defaultLayout("CI", "en");
    const kinds = availableKinds(l);
    expect(kinds).not.toContain("parties");
    expect(kinds).toContain("note");
    expect(kinds).toContain("footer");
    expect(availableKinds({ v: 1, lang: "en", blocks: [] })).toEqual(BLOCK_KINDS);
  });

  it("keeps what an invoice must print on the page", () => {
    expect([...requiredItems("CI")].sort()).toEqual(["meta.date", "meta.number", "parties.buyer", "totals.total"]);
    expect([...requiredItems("PL")]).toContain("packing.packages");
    expect(requiredItems("COO").size).toBe(0);
    const ci = defaultLayout("CI", "en");
    expect(canRemoveBlock(ci.blocks.find((b) => b.kind === "totals")!, "CI")).toEqual({ ok: false, item: "total" });
    expect(canRemoveBlock(ci.blocks.find((b) => b.kind === "terms")!, "CI")).toEqual({ ok: true });
    expect(canHideItem("parties", "buyer", "CI")).toBe(false);
    expect(canHideItem("parties", "notify", "CI")).toBe(true);
  });

  it("re-words for another language but keeps customised text", () => {
    let l = defaultLayout("CI", "en");
    const parties = l.blocks.find((b) => b.kind === "parties")!;
    l = updateBlock(l, parties.id, { items: parties.items!.map((i) => (i.key === "seller" ? { ...i, label: "Exporter" } : i)) });
    const es = relabel(l, "es");
    const items = es.blocks.find((b) => b.kind === "parties")!.items!;
    expect(es.lang).toBe("es");
    expect(items.find((i) => i.key === "seller")!.label).toBe("Exporter");
    expect(items.find((i) => i.key === "buyer")!.label).toBe("Comprador");
  });
});

/** Every path a template source reads, with `{% for x in list %}` variables resolved to the list's first entry. */
function pathsRead(src: string): string[] {
  const out: string[] = [];
  const loops = new Map<string, string>();
  for (const m of src.matchAll(/\{\{\s*([^}]*?)\s*\}\}|\{%\s*([^%]*?)\s*%\}/g)) {
    const tag = m[2];
    const forM = tag && /^for\s+(\w+)\s+in\s+(\S+)$/.exec(tag);
    if (forM) {
      loops.set(forM[1], forM[2]);
      out.push(forM[2]);
      continue;
    }
    const raw = m[1] ?? (tag ? /^if\s+(?:not\s+)?(\S+)$/.exec(tag)?.[1] : undefined);
    if (!raw || raw.startsWith("loop.")) continue;
    const [head, ...rest] = raw.split(".");
    out.push(loops.has(head) ? [loops.get(head), ...rest].join(".") : raw);
  }
  return [...new Set(out)];
}

const resolve = (root: unknown, path: string): unknown => {
  let node = root;
  for (const seg of path.split(".")) {
    // `lines.0` style: the first entry of a list.
    if (Array.isArray(node)) node = node[0];
    if (node === null || typeof node !== "object" || !(seg in (node as object))) return undefined;
    node = (node as Record<string, unknown>)[seg];
  }
  return node;
};

describe("the backend's template view", () => {
  const everything = (type: ComposeDocType): Layout => {
    const l = defaultLayout(type, "en");
    return { ...l, blocks: l.blocks.map((b) => (b.items ? { ...b, items: b.items.map((i) => ({ ...i, on: true })) } : b)) };
  };
  const fullPage = BLOCK_KINDS.reduce((l, k) => (l.blocks.some((b) => b.kind === k) ? l : addBlock(l, k, l.blocks.length).layout), everything("CI"));

  it("AC1: every source a block reads exists in the backend view (fixture from build_view)", () => {
    const paths = pathsRead(layoutSource({ ...fullPage, blocks: fullPage.blocks.map((b) => (b.items ? { ...b, items: b.items.map((i) => ({ ...i, on: true })) } : b)) }));
    expect(paths.length).toBeGreaterThan(30);
    const missing = paths.filter((p) => resolve(backendView, p) === undefined);
    expect(missing).toEqual([]);
  });

  it("AC3: the mock's view is the backend's shape, so the same sources resolve against it", () => {
    const view = sample("CI");
    const paths = pathsRead(layoutSource(fullPage));
    expect(paths.filter((p) => resolve(view, p) === undefined)).toEqual([]);
    expect(Object.keys(view).sort()).toEqual(Object.keys(backendView).sort());
    for (const key of Object.keys(backendView) as (keyof typeof backendView)[]) {
      const real = backendView[key] as unknown;
      if (real && typeof real === "object" && !Array.isArray(real)) expect(Object.keys((view[key] ?? {}) as object).sort()).toEqual(Object.keys(real).sort());
    }
  });

  it.each(["CI", "PI", "PL", "QUOTATION", "COO", "SI", "VGM", "LC_COVER"] as ComposeDocType[])("AC3: the default %s layout parses and renders strictly in mock mode", (type) => {
    const src = layoutSource(defaultLayout(type, "en"));
    expect(() => parseTemplate(src)).not.toThrow();
    expect(() => renderTemplate(src, sample(type))).not.toThrow();
  });

  it("prints the values the backend's agreement check reads back, each in a data-field", () => {
    const src = layoutSource(defaultLayout("CI", "en"));
    for (const key of ["doc.number", "doc.date", "buyer.name", "buyer.address", "seller.name", "consignee.text", "notify.text", "incoterm", "transport.pol", "transport.pod", "invoice.currency", "invoice.amount", "lc.number", "goods.description"]) expect(src).toContain(`data-field="${key}"`);
    expect(src).toContain('data-field="lines.{{ loop.index0 }}.hs_code"');
    expect(layoutSource(defaultLayout("PL", "en"))).toContain('data-field="totals.packages"');
  });
});

describe("layouts saved before the blocks followed the backend's view", () => {
  it("AC4: opens as the layout, flagged so the next save writes the new names", () => {
    const l = defaultLayout("CI", "es");
    const old = legacyLayoutSource(l);
    expect(old).toContain("{{ doc_number }}");
    expect(old).toContain("{% for l in letterhead_lines %}");
    expect(old).not.toContain("letterhead.lines");
    expect(readLayout(old)).toEqual({ state: "layout", layout: l, legacy: true });
    // Saving writes the new names.
    const saved = layoutSource(l);
    expect(saved).toContain("letterhead.lines");
    expect(saved).not.toContain("letterhead_lines");
  });

  it("AC4: an old save that was hand-edited is still reported as edited", () => {
    const old = legacyLayoutSource(defaultLayout("CI", "en")).replace("</article>", "<p>extra</p></article>");
    expect(readLayout(old).state).toBe("edited");
  });

  it("AC4: every old name maps to a name of the backend's view, and the old page really used it", () => {
    const old = legacyLayoutSource(everythingOn());
    const now = layoutSource(everythingOn());
    for (const [from, to] of Object.entries(LEGACY_SOURCE_NAMES)) {
      if (from === "title" || from === "references.lc" || from === "route.voyage" || from === "currency") continue; // read only in some blocks; covered below
      expect(resolve(backendView, to.replace(/^line\./, "lines.")) !== undefined || to === "containers").toBe(true);
      expect(old.includes(from)).toBe(true);
      expect(now.includes(to)).toBe(true);
    }
    expect(old).toContain("{{ title }}");
    expect(old).toContain("{{ currency }}");
    expect(now).toContain("{{ doc.type }}");
  });
});

function everythingOn(): Layout {
  const l = defaultLayout("PL", "en");
  const all = (kind: BlockKind) => newBlock(kind, "en", "x", "CI");
  void all;
  let out: Layout = { ...l, blocks: [] };
  for (const k of BLOCK_KINDS) out = addBlock(out, k, out.blocks.length, "CI").layout;
  out = { ...out, blocks: out.blocks.map((b) => (b.items ? { ...b, items: b.items.map((i) => ({ ...i, on: true })) } : b)) };
  return updateBlock(out, out.blocks.find((b) => b.kind === "title")!.id, { text: "" });
}

describe("totals discount", () => {
  it("prints the discount, under its own data-field, only when there is one (PI and quotations must agree on it)", () => {
    const src = layoutSource(defaultLayout("PI", "en"));
    expect(src).toContain('{% if totals.discount %}');
    expect(src).toContain('data-field="totals.discount"');
    const pi = defaultLayout("PI", "en").blocks.find((b) => b.kind === "totals")!;
    expect(pi.items!.find((i) => i.key === "discount")).toMatchObject({ on: true, label: "Discount" });
    const view = { ...(sample("PI") as Record<string, unknown>) };
    const totals = { ...(view.totals as object), discount: "50.00" };
    expect(renderTemplate(src, { ...view, totals }).html).toContain('data-field="totals.discount">50.00<');
    expect(renderTemplate(src, view).html).not.toContain('data-field="totals.discount"');
  });
});

describe("titles follow the layout's language", () => {
  it.each([["es", "Factura comercial"], ["fr", "Facture commerciale"], ["ar", "فاتورة تجارية"], ["en", "Commercial invoice"], ["pt-BR", "Fatura comercial"]])("%s", (lang, title) => {
    expect(defaultLayout("CI", lang).blocks.find((b) => b.kind === "title")!.text).toBe(title);
  });

  it("re-words the title with the rest when the language changes", () => {
    const l = relabel(defaultLayout("CI", "en"), "fr");
    expect(l.blocks.find((b) => b.kind === "title")!.text).toBe("Facture commerciale");
  });
});

describe("a layout saved by origin/dev before #28 (captured fixture)", () => {
  const old = devLayout as unknown as { layout: Layout; source: string };

  it("is still recognised as an unedited old save, so the generator can't drift away from what was stored", () => {
    const layout = normalizeLayout(old.layout)!;
    expect(old.source).toContain("{{ doc_number }}");
    expect(legacyLayoutSource(layout).replace(/^<!--.*-->\n/, "")).toBe(old.source.replace(/^<!--.*-->\n/, ""));
    expect(readLayout(old.source)).toMatchObject({ state: "layout", legacy: true });
  });

  it("opens ready for the backend: route block, discount, translated title; saving passes the backend's names", () => {
    const read = readLayout(old.source, "CI");
    if (read.state !== "layout") throw new Error("expected a layout");
    expect(read.layout.blocks.map((b) => b.kind)).toContain("route");
    expect(read.layout.blocks.findIndex((b) => b.kind === "route")).toBe(read.layout.blocks.findIndex((b) => b.kind === "references") + 1);
    expect(read.layout.blocks.find((b) => b.kind === "title")!.text).toBe("Factura comercial");
    const src = layoutSource(read.layout);
    expect(src).toContain('data-field="transport.pol"');
    expect(src).not.toContain("letterhead_lines");
  });

  it("turns on the packing list's HS code and quantity columns, and adds the route", () => {
    const pl = defaultLayout("PL", "en");
    const lines = pl.blocks.find((b) => b.kind === "lines")!;
    let old = { ...pl, blocks: pl.blocks.filter((b) => b.kind !== "route").map((b) => (b.id === lines.id ? { ...b, items: b.items!.map((i) => (i.key === "hs_code" || i.key === "quantity" ? { ...i, on: false } : i)) } : b)) };
    old = { ...old, blocks: old.blocks.map((b) => (b.kind === "title" ? { ...b, text: "" } : b)) };
    const read = readLayout(legacyLayoutSource(old), "PL");
    if (read.state !== "layout") throw new Error("expected a layout");
    expect(read.layout.blocks.some((b) => b.kind === "route")).toBe(true);
    expect(read.layout.blocks.find((b) => b.kind === "lines")!.items!.filter((i) => i.on).map((i) => i.key)).toEqual(expect.arrayContaining(["hs_code", "quantity"]));
    expect(read.layout.blocks.find((b) => b.kind === "title")!.text).toBe("Packing list");
  });

  it("leaves a layout that already has what the backend needs alone", () => {
    const l = defaultLayout("CI", "en");
    expect(upgradeLegacyLayout(l, "CI")).toEqual(l);
  });
});
