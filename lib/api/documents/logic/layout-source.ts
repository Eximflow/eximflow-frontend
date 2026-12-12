/**
 * The page a designer layout used to be written as, kept for two jobs only:
 *  - `readLayout` recognises a template saved by the old designer (layout hidden in a `<!-- eximflow-layout:v1 … -->`
 *    comment on line 1 of the source) so it can be converted to a stored `layout` (#154);
 *  - the mock server writes the source a layout would produce, as the backend does (`generateSource`).
 * The app never writes this source: it sends `layout` and the server generates the page.
 */
import type { ComposeDocType } from "../types";
import { escapeHtml } from "./templates";
import { NUMERIC_COLUMNS, PRICED, addBlock, layoutWords, normalizeLayout, updateBlock, type Align, type BlockKind, type Layout, type LayoutBlock, type LayoutCatalogue } from "./layout";

/* ---------------- source ---------------- */

/** Text a person typed, made safe for the page and for the template language (no `{{`, no `{%`). */
function text(s: string | undefined): string {
  return escapeHtml(s ?? "").replace(/\{/g, "&#123;").replace(/\}/g, "&#125;");
}

const paragraphs = (s: string | undefined) => text(s).split(/\n{2,}/).map((p) => p.replace(/\n/g, "<br>")).filter(Boolean);

const alignClass = (a: Align | undefined) => (a && a !== "start" ? ` a-${a}` : "");

const shown = (b: LayoutBlock) => (b.items ?? []).filter((i) => i.on);

/** A value the backend's agreement check reads back: `data-field` names it, the element holds exactly the value. */
const field = (key: string, path: string) => `<span class="f" data-field="${key}">{{ ${path} }}</span>`;
/** The same for a value that prints once per line of the table / container list (`lines.0.description`). */
const rowField = (list: "lines" | "containers", key: string, path: string) => `<span class="f" data-field="${list}.{{ loop.index0 }}.${key}">{{ ${path} }}</span>`;
/** A list of text lines printed with a break between them, as one agreed value. */
const textLines = (key: string, path: string) => `<span class="f" data-field="${key}">{% for l in ${path} %}{{ l }}{% if not loop.last %}<br>{% endif %}{% endfor %}</span>`;
const plainLines = (path: string) => `{% for l in ${path} %}{{ l }}{% if not loop.last %}<br>{% endif %}{% endfor %}`;

/** A label and a value that prints only when there is one. */
function optionalPair(label: string, path: string, value = field(path, path)): string {
  return `{% if ${path} %}<span class="kv"><b>${text(label)}</b>${value}</span>{% endif %}`;
}

const VALUE: Record<string, Record<string, string>> = {
  meta: { number: field("doc.number", "doc.number"), date: field("doc.date", "doc.date") },
  parties: {
    seller: `${field("seller.name", "seller.name")}<br>${plainLines("seller.address")}`,
    buyer: `${field("buyer.name", "buyer.name")}<br>${textLines("buyer.address", "buyer.address")}`,
    consignee: textLines("consignee.text", "consignee.lines"),
    notify: `{% if notify.text %}${textLines("notify.text", "notify.lines")}{% endif %}`,
  },
  totals: { goods: "totals.subtotal", discount: "totals.discount", freight: "totals.freight", insurance: "totals.insurance", total: "totals.amount" },
};

/** The cell of one table column: the line's own value, with the unit the backend prints beside it. */
function lineCell(key: string): string {
  const f = (k: string, path = `line.${k}`) => rowField("lines", k, path);
  switch (key) {
    case "quantity":
      return `${f("quantity")} ${f("unit")}`;
    case "packages_count":
      return `${f("packages")} ${f("package_type")}`;
    case "net_weight":
    case "gross_weight":
      return `${f(key)} ${f("weight_unit")}`;
    case "origin_country":
      return f("origin");
    default:
      return f(key);
  }
}

function blockHtml(b: LayoutBlock): string {
  const at = ` data-block="${b.id}"`;
  switch (b.kind) {
    case "letterhead":
      return `<header class="letterhead${alignClass(b.align)}"${at}>{% for l in letterhead.lines %}<div class="lh">{{ l }}</div>{% endfor %}</header>`;
    case "title":
      return `<h1 class="title${alignClass(b.align)}"${at}>${b.text?.trim() ? text(b.text.trim()) : "{{ doc.type }}"}</h1>`;
    case "meta":
      return `<p class="meta row"${at}>${shown(b).map((i) => `<span class="kv"><b>${text(i.label)}</b>${VALUE.meta[i.key]}</span>`).join("")}</p>`;
    case "parties":
      return `<section class="parties c${b.columns ?? 2}"${at}>${shown(b).map((i) => `<div><h3>${text(i.label)}</h3><p>${VALUE.parties[i.key]}</p></div>`).join("")}</section>`;
    case "references":
      return `<p class="references row"${at}>${shown(b)
        .map((i) => {
          if (i.key === "lc") return `{% if lc %}<span class="kv"><b>${text(i.label)}</b>${field("lc.number", "lc.number")}</span>{% endif %}`;
          const path = { shipment: "refs.shipment", order: "refs.sales_order", pi: "refs.pi_number", buyer_po: "refs.customer_po" }[i.key] ?? "refs.shipment";
          return optionalPair(i.label, path, `{{ ${path} }}`);
        })
        .join("")}</p>`;
    case "route":
      return `<p class="route row"${at}>${shown(b)
        .map((i) => {
          if (i.key === "vessel") return optionalPair(i.label, "transport.vessel", "{{ transport.vessel }} {{ transport.voyage }}");
          const k = i.key === "pol" ? "pol" : "pod";
          return optionalPair(i.label, `transport.${k}`, `${field(`transport.${k}`, `transport.${k}`)} {{ transport.${k}_name }}`);
        })
        .join("")}</p>`;
    case "terms":
      return `<p class="terms row"${at}>${shown(b)
        .map((i) =>
          i.key === "incoterm"
            ? optionalPair(i.label, "terms.incoterm", `${field("incoterm", "terms.incoterm")}{% if terms.incoterm_place %} ${field("incoterm.place", "terms.incoterm_place")}{% endif %}`)
            : optionalPair(i.label, "terms.payment_terms", "{{ terms.payment_terms }}"),
        )
        .join("")}</p>`;
    case "goods":
      return `{% if goods.description %}<section class="goods"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}<p>${field("goods.description", "goods.description")}</p></section>{% endif %}`;
    case "lines": {
      const cols = shown(b);
      const head = cols.map((c) => `<th${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${text(c.label)}</th>`).join("");
      const row = cols.map((c) => `<td${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${lineCell(c.key)}</td>`).join("");
      return `<table class="lines"${at}><thead><tr>${head}</tr></thead><tbody>{% for line in lines %}<tr>${row}</tr>{% endfor %}</tbody></table>`;
    }
    case "totals":
      return `<table class="totals"${at}><tbody>${shown(b)
        .map((i) => {
          const path = VALUE.totals[i.key];
          const value = i.key === "total" ? `${field("invoice.currency", "terms.currency")} ${field("invoice.amount", path)}` : `{{ terms.currency }} ${field(path, path)}`;
          const tr = `<tr${i.key === "total" ? ' class="grand"' : ""}><th>${text(i.label)}</th><td class="n">${value}</td></tr>`;
          return i.key === "total" ? tr : `{% if ${path} %}${tr}{% endif %}`;
        })
        .join("")}</tbody></table>`;
    case "packing":
      return `<p class="packing row"${at}>${shown(b)
        .map((i) => {
          if (i.key === "packages") return `<span class="kv"><b>${text(i.label)}</b>${field("totals.packages", "totals.packages")}</span>`;
          if (i.key === "containers")
            return `{% if containers %}<span class="kv"><b>${text(i.label)}</b>{% for c in containers %}${rowField("containers", "number", "c.number")} ${rowField("containers", "size_type", "c.size_type")} ${rowField("containers", "seals", "c.seals")}{% if not loop.last %}, {% endif %}{% endfor %}</span>{% endif %}`;
          const path = i.key === "net" ? "totals.net_weight_kg" : "totals.gross_weight_kg";
          return optionalPair(i.label, path);
        })
        .join("")}</p>`;
    case "declaration":
    case "note": {
      const body = paragraphs(b.text);
      return `<section class="${b.kind === "declaration" ? "decl" : "note"}"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}${body.map((p) => `<p>${p}</p>`).join("")}</section>`;
    }
    case "signature":
      return `<footer class="sign${alignClass(b.align)}"${at}>${b.heading?.trim() ? `${text(b.heading)} ` : ""}{{ seller.name }}${b.stamp ? '<div class="stamp"></div>' : "<br>"}{% if signatory %}{{ signatory.name }}{% if signatory.designation %}, {{ signatory.designation }}{% endif %}{% endif %}</footer>`;
    case "footer":
      return `<footer class="foot${alignClass(b.align)}"${at}>${paragraphs(b.text).join("<br>")}</footer>`;
  }
}

/** Print styles for designer layouts (on top of the renderer's base styles). Single braces only. */
const LAYOUT_STYLE =
  "<style>" +
  ".efl .a-center{text-align:center}.efl .a-end{text-align:end}" +
  ".efl .row{display:flex;flex-wrap:wrap;gap:4px 20px;margin:6px 0}" +
  ".efl .kv b{font-weight:600;font-size:10.5px;letter-spacing:.05em;text-transform:uppercase;color:#6b6b63;margin-inline-end:6px}" +
  ".efl .parties.c4{grid-template-columns:repeat(4,minmax(0,1fr))}" +
  ".efl .goods{margin:12px 0}.efl .goods p{margin:0}" +
  ".efl th.n,.efl td.n{text-align:end}" +
  ".efl table.totals{width:auto;min-width:45%;margin:10px 0 0 auto}.efl table.totals th{font-weight:400;color:#55554f}.efl table.totals tr.grand th,.efl table.totals tr.grand td{font-weight:600;border-bottom:0}" +
  ".efl .decl,.efl .note{margin:14px 0;font-size:11.5px}.efl .decl{border:1px solid #e4e4de;border-radius:3px;padding:8px 10px}.efl .decl p,.efl .note p{margin:4px 0 0}" +
  ".efl .sign{margin-top:28px}.efl .stamp{width:132px;height:64px;margin:8px 0 6px;border:1px dashed #b8b8b0;border-radius:4px;display:inline-block}.efl .sign.a-end .stamp,.efl .sign.a-center .stamp{display:block;margin-inline-start:auto}.efl .sign.a-center .stamp{margin-inline-end:auto}" +
  ".efl .foot{margin-top:24px;padding-top:8px;border-top:1px solid #e4e4de;font-size:10.5px;color:#6b6b63}" +
  "</style>";

/* ---------------- layouts saved before the blocks followed the backend's view ---------------- */

/** The page the designer wrote against the mock's invented view (see `LEGACY_SOURCE_NAMES` in template-view.ts), kept only to recognise an unedited old save. */
const LEGACY_VALUE: Record<string, Record<string, string>> = {
  meta: { number: "{{ doc_number }}", date: "{{ doc_date }}" },
  parties: { seller: "{{ seller.name }}<br>{{ seller.address }}", buyer: "{{ buyer.name }}<br>{{ buyer.address }}", consignee: "{{ consignee_lines }}", notify: "{{ notify_lines }}" },
  references: { shipment: "references.shipment", order: "references.order", pi: "references.pi", buyer_po: "references.buyer_po", lc: "references.lc" },
  route: { pol: "route.pol", pod: "route.pod", vessel: "route.vessel" },
  totals: { goods: "totals.goods", freight: "totals.freight", insurance: "totals.insurance", total: "totals.total" },
  packing: { packages: "packing.packages", net: "packing.net", gross: "packing.gross", containers: "packing.containers" },
  terms: { incoterm: "terms.incoterm", payment: "terms.payment" },
};

function legacyPair(label: string, path: string, value = `{{ ${path} }}`): string {
  return `{% if ${path} %}<span class="kv"><b>${text(label)}</b>${value}</span>{% endif %}`;
}

function legacyBlockHtml(b: LayoutBlock): string {
  const at = ` data-block="${b.id}"`;
  switch (b.kind) {
    case "letterhead":
      return `<header class="letterhead${alignClass(b.align)}"${at}>{% for l in letterhead_lines %}<div class="lh">{{ l }}</div>{% endfor %}</header>`;
    case "title":
      return `<h1 class="title${alignClass(b.align)}"${at}>${b.text?.trim() ? text(b.text.trim()) : "{{ title }}"}</h1>`;
    case "meta":
      return `<p class="meta row"${at}>${shown(b).map((i) => `<span class="kv"><b>${text(i.label)}</b>${LEGACY_VALUE.meta[i.key]}</span>`).join("")}</p>`;
    case "parties":
      return `<section class="parties c${b.columns ?? 2}"${at}>${shown(b).map((i) => `<div><h3>${text(i.label)}</h3><p>${LEGACY_VALUE.parties[i.key]}</p></div>`).join("")}</section>`;
    case "references":
    case "route":
    case "terms":
      return `<p class="${b.kind} row"${at}>${shown(b)
        .map((i) => (b.kind === "route" && i.key === "vessel" ? legacyPair(i.label, "route.vessel", "{{ route.vessel }} {{ route.voyage }}") : legacyPair(i.label, LEGACY_VALUE[b.kind][i.key])))
        .join("")}</p>`;
    case "goods":
      return `{% if goods_description %}<section class="goods"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}<p>{{ goods_description }}</p></section>{% endif %}`;
    case "lines": {
      const cols = shown(b);
      const cell = (k: string) => (k === "quantity" ? "{{ line.quantity }} {{ line.unit }}" : `{{ line.${k} }}`);
      const head = cols.map((c) => `<th${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${text(c.label)}</th>`).join("");
      const row = cols.map((c) => `<td${NUMERIC_COLUMNS.has(c.key) ? ' class="n"' : ""}>${cell(c.key)}</td>`).join("");
      return `<table class="lines"${at}><thead><tr>${head}</tr></thead><tbody>{% for line in lines %}<tr>${row}</tr>{% endfor %}</tbody></table>`;
    }
    case "totals":
      return `<table class="totals"${at}><tbody>${shown(b)
        .map((i) => {
          const path = LEGACY_VALUE.totals[i.key];
          const tr = `<tr${i.key === "total" ? ' class="grand"' : ""}><th>${text(i.label)}</th><td class="n">{{ currency }} {{ ${path} }}</td></tr>`;
          return i.key === "total" ? tr : `{% if ${path} %}${tr}{% endif %}`;
        })
        .join("")}</tbody></table>`;
    case "packing":
      return `<p class="packing row"${at}>${shown(b)
        .map((i) => (i.key === "packages" ? `<span class="kv"><b>${text(i.label)}</b>{{ packing.packages }}</span>` : legacyPair(i.label, LEGACY_VALUE.packing[i.key])))
        .join("")}</p>`;
    case "declaration":
    case "note": {
      const body = paragraphs(b.text);
      return `<section class="${b.kind === "declaration" ? "decl" : "note"}"${at}>${b.heading?.trim() ? `<h3>${text(b.heading)}</h3>` : ""}${body.map((p) => `<p>${p}</p>`).join("")}</section>`;
    }
    case "signature":
      return `<footer class="sign${alignClass(b.align)}"${at}>${b.heading?.trim() ? `${text(b.heading)} ` : ""}{{ seller.name }}${b.stamp ? '<div class="stamp"></div>' : "<br>"}{{ signatory.name }}{% if signatory.designation %}, {{ signatory.designation }}{% endif %}</footer>`;
    case "footer":
      return `<footer class="foot${alignClass(b.align)}"${at}>${paragraphs(b.text).join("<br>")}</footer>`;
  }
}

const MARKER = /^<!-- eximflow-layout:v1 ([A-Za-z0-9+/=]+) -->\n/;

function toBase64(s: string): string {
  const bytes = new TextEncoder().encode(s);
  let bin = "";
  for (const b of bytes) bin += String.fromCharCode(b);
  return btoa(bin);
}

function fromBase64(s: string): string {
  const bin = atob(s);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  return new TextDecoder().decode(bytes);
}

/** The template source a layout writes: the layout itself on line 1, then the page. */
export function layoutSource(layout: Layout): string {
  return writeSource(layout, blockHtml);
}

/** The page a layout produces, without the layout comment: what the mock server stores as a generated template's source. */
export function generateSource(layout: Layout): string {
  return layoutSource(layout).replace(MARKER, "");
}

/** The source the designer wrote before it followed the backend's view (see `LEGACY_SOURCE_NAMES` in template-view.ts). */
export function legacyLayoutSource(layout: Layout): string {
  return writeSource(layout, legacyBlockHtml);
}

function writeSource(layout: Layout, block: (b: LayoutBlock) => string): string {
  const lang = layout.lang || "en";
  const dir = lang.slice(0, 2) === "ar" ? ' dir="rtl"' : "";
  return [
    `<!-- eximflow-layout:v1 ${toBase64(JSON.stringify(layout))} -->`,
    LAYOUT_STYLE,
    `<article class="doc efl"${dir} lang="${text(lang)}">`,
    ...layout.blocks.map(block),
    `</article>`,
  ].join("\n");
}


export type LayoutRead =
  /** The source is exactly what this layout writes. `legacy`: what the designer wrote before it followed the backend's view; saving writes the new names. */
  | { state: "layout"; layout: Layout; legacy?: true }
  /** Made in the designer, then edited by hand: opening the layout would drop the hand edits. */
  | { state: "edited"; layout: Layout }
  /** Written by hand (or the EximFlow standard): no layout in it. */
  | { state: "none" };

/**
 * An old save made ready for the backend: the route block (ports are agreed values on CI, PI and PL), the packing
 * list's HS code and quantity columns, the totals' discount and the document's title. Saving it then passes the
 * backend's agreement check. Only done for a layout that was written the old way and not edited since.
 */
export function upgradeLegacyLayout(layout: Layout, type: ComposeDocType): Layout {
  let out = layout;
  if ((type === "CI" || type === "PI" || type === "PL") && !out.blocks.some((b) => b.kind === "route")) {
    const after = Math.max(out.blocks.findIndex((b) => b.kind === "references"), out.blocks.findIndex((b) => b.kind === "parties"));
    out = addBlock(out, "route", after + 1, type).layout;
  }
  const on = (kind: BlockKind, keys: string[]) => {
    const block = out.blocks.find((b) => b.kind === kind);
    if (block?.items) out = updateBlock(out, block.id, { items: block.items.map((i) => (keys.includes(i.key) ? { ...i, on: true } : i)) });
  };
  if (!PRICED(type)) {
    if (type === "PL") on("lines", ["hs_code", "quantity"]);
  } else on("totals", ["discount"]);
  const title = out.blocks.find((b) => b.kind === "title");
  const named = layoutWords(out.lang)[`title_${type}`];
  if (title && !title.text?.trim() && named) out = updateBlock(out, title.id, { text: named });
  return out;
}

export function readLayout(source: string, type?: ComposeDocType, cat?: LayoutCatalogue): LayoutRead {
  const m = MARKER.exec(source);
  if (!m) return { state: "none" };
  let layout: Layout | null = null;
  try {
    layout = normalizeLayout(JSON.parse(fromBase64(m[1])), { cat });
  } catch {
    layout = null;
  }
  if (!layout) return { state: "none" };
  // The page, not the stored layout line: a save from before an item existed lacks it in the JSON (it is read back switched off).
  const page = (src: string) => src.replace(MARKER, "");
  // A value the schema no longer lists can't be written by this module: compare the page without it.
  const known: Layout = { ...layout, blocks: layout.blocks.map((b) => (b.items ? { ...b, items: b.items.filter((i) => !i.unknown) } : b)) };
  if (page(layoutSource(known)) === page(source)) return { state: "layout", layout };
  if (page(legacyLayoutSource(known)) === page(source)) return { state: "layout", layout: type ? upgradeLegacyLayout(layout, type) : layout, legacy: true };
  return { state: "edited", layout };
}
