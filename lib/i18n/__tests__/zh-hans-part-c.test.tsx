/**
 * #82 AC1/AC2/AC3: the eight Simplified Chinese part C catalogues (shipments, shipment-ops, documents, reports, ai,
 * purser, portals, print) mirror the English keys in English order and the English ICU structure (plural =N and select
 * keys, argument names), resolve through the real provider and useT with Simplified text (no "[i18n]" warning, no raw
 * key path, no unfilled placeholder), use no Latin words outside a short list of codes and names, use no Traditional-only
 * characters, and use 文件 wording for documents (单证, never 单据) in every UI string. The shipment record renders its
 * Simplified tab labels, and the commercial invoice and shipping instructions print in Chinese with lang="zh".
 */
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { PrintDocument } from "@/components/print/print-document";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { ALL_SAMPLES, findSample } from "@/lib/print/samples";
import type { CommercialInvoiceData } from "@/lib/print/types";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import zhAi from "@/messages/zh-Hans/ai.json";
import zhDocuments from "@/messages/zh-Hans/documents.json";
import zhPortals from "@/messages/zh-Hans/portals.json";
import zhPrint from "@/messages/zh-Hans/print.json";
import zhPurser from "@/messages/zh-Hans/purser.json";
import zhReports from "@/messages/zh-Hans/reports.json";
import zhShipmentOps from "@/messages/zh-Hans/shipment-ops.json";
import zhShipments from "@/messages/zh-Hans/shipments.json";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type PartCNs = "shipments" | "shipment-ops" | "documents" | "reports" | "ai" | "purser" | "portals" | "print";

const english: Record<PartCNs, Tree> = {
  shipments: enShipments,
  "shipment-ops": enShipmentOps,
  documents: enDocuments,
  reports: enReports,
  ai: enAi,
  purser: enPurser,
  portals: enPortals,
  print: enPrint,
};

const simplified: Record<PartCNs, Tree> = {
  shipments: zhShipments,
  "shipment-ops": zhShipmentOps,
  documents: zhDocuments,
  reports: zhReports,
  ai: zhAi,
  purser: zhPurser,
  portals: zhPortals,
  print: zhPrint,
};

const NAMESPACES = Object.keys(english) as PartCNs[];

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/* ---------------------------------------------------------------------------------------------------------------------
 * A small ICU MessageFormat parser for the subset the catalogues use: literals, {arg}, {arg, number|date|time},
 * {arg, plural|selectordinal|select, selector {...} ...} and rich-text tags <x>...</x>. It builds an AST so the tests
 * compare structure, not text.
 * ------------------------------------------------------------------------------------------------------------------ */
type IcuNode =
  | { type: "literal"; value: string }
  | { type: "argument"; name: string; argType?: string }
  | { type: "plural" | "selectordinal" | "select"; name: string; options: Record<string, IcuNode[]> }
  | { type: "tag"; name: string; children: IcuNode[] };

function parseIcu(src: string): IcuNode[] {
  let i = 0;
  const parseSeq = (closing: string | null): IcuNode[] => {
    const out: IcuNode[] = [];
    let buf = "";
    const flush = () => {
      if (buf) out.push({ type: "literal", value: buf });
      buf = "";
    };
    while (i < src.length) {
      const c = src[i];
      if (closing && src.startsWith(closing, i) && closing === "}") break;
      if (c === "}") throw new Error(`unexpected } at ${i} in ${src}`);
      if (c === "'") {
        // ICU apostrophes: '' is a quote, and '...' quotes the text up to the next apostrophe.
        if (src[i + 1] === "'") {
          buf += "'";
          i += 2;
        } else if (/[{}#|]/.test(src[i + 1] ?? "")) {
          const end = src.indexOf("'", i + 1);
          if (end < 0) throw new Error(`unclosed quote at ${i} in ${src}`);
          buf += src.slice(i + 1, end);
          i = end + 1;
        } else {
          buf += "'";
          i += 1;
        }
        continue;
      }
      if (c === "{") {
        flush();
        out.push(parseArgument());
        continue;
      }
      const tag = /^<\/?([A-Za-z][\w-]*)>/.exec(src.slice(i));
      if (tag && !tag[0].startsWith("</")) {
        flush();
        i += tag[0].length;
        const children = parseSeq("</" + tag[1] + ">");
        if (!src.startsWith(`</${tag[1]}>`, i)) throw new Error(`unclosed <${tag[1]}> in ${src}`);
        i += `</${tag[1]}>`.length;
        out.push({ type: "tag", name: tag[1], children });
        continue;
      }
      buf += c;
      i += 1;
    }
    flush();
    return out;
  };
  const parseArgument = (): IcuNode => {
    i += 1; // {
    const start = i;
    while (i < src.length && src[i] !== "," && src[i] !== "}") i += 1;
    const name = src.slice(start, i).trim();
    if (src[i] === "}") {
      i += 1;
      return { type: "argument", name };
    }
    i += 1; // ,
    const typeStart = i;
    while (i < src.length && src[i] !== "," && src[i] !== "}") i += 1;
    const argType = src.slice(typeStart, i).trim();
    if (src[i] === "}") {
      i += 1;
      return { type: "argument", name, argType };
    }
    if (argType !== "plural" && argType !== "select" && argType !== "selectordinal") {
      // number, date or time: the style follows; the structure is the argument itself.
      while (i < src.length && src[i] !== "}") i += 1;
      i += 1;
      return { type: "argument", name, argType };
    }
    i += 1; // ,
    const options: Record<string, IcuNode[]> = {};
    for (;;) {
      while (i < src.length && /\s/.test(src[i])) i += 1;
      if (src[i] === "}") {
        i += 1;
        break;
      }
      const selStart = i;
      while (i < src.length && src[i] !== "{") i += 1;
      const selector = src.slice(selStart, i).trim();
      i += 1; // {
      options[selector] = parseSeq("}");
      i += 1; // }
    }
    return { type: argType, name, options } as IcuNode;
  };
  const nodes = parseSeq(null);
  if (i < src.length) throw new Error(`trailing input in ${src}`);
  return nodes;
}

/** Literal text of a value; a value that is not ICU (a template sample) keeps its words with its braces removed. */
function literalOf(value: string): string {
  try {
    return plainText(parseIcu(value));
  } catch {
    let s = value;
    while (/\{[^{}]*\}/.test(s)) s = s.replace(/\{[^{}]*\}/g, "");
    return s;
  }
}

/** Literal text only: arguments and selectors removed, every branch's words kept. */
function plainText(nodes: IcuNode[]): string {
  return nodes
    .map((n) => {
      if (n.type === "literal") return n.value;
      if (n.type === "tag") return plainText(n.children);
      if (n.type === "argument") return "";
      return Object.values(n.options).map(plainText).join(" ");
    })
    .join("");
}

/**
 * The structure the translation must keep, as a sorted set: every argument name, every select key, and every =N choice
 * of a plural. Chinese has no one/other plural split, so the one/other branches are not compared; a plural without =N
 * choices counts as its argument.
 */
function structure(nodes: IcuNode[]): string[] {
  const out = new Set<string>();
  const walkNodes = (list: IcuNode[]) => {
    for (const n of list) {
      if (n.type === "literal") continue;
      if (n.type === "argument") {
        out.add(`arg:${n.name}`);
        continue;
      }
      if (n.type === "tag") {
        out.add(`tag:${n.name}`);
        walkNodes(n.children);
        continue;
      }
      out.add(`arg:${n.name}`);
      const keys = Object.keys(n.options).filter((k) => n.type === "select" || k.startsWith("="));
      if (keys.length) out.add(`${n.type}:${n.name}:${keys.sort().join(",")}`);
      Object.values(n.options).forEach(walkNodes);
    }
  };
  walkNodes(nodes);
  return [...out].sort();
}

/* ---------------------------------------------------------------------------------------------------------------------
 * Latin words: every Latin word of two or more letters left in a Simplified value must be a code, a brand or a name
 * on this list. Single letters (B/L, m³, F-E) and template-syntax samples are not checked. Each entry is a code,
 * brand, format or scheme name that the Chinese text carries as written.
 * ------------------------------------------------------------------------------------------------------------------ */
const LATIN_ALLOWED = new Set([
  // Shipping and trade codes
  "AI", "AWB", "BIC", "BL", "CBM", "CIM", "CIF", "CMR", "CSC", "CY", "DG", "DGD", "EC", "EmS", "ETA", "ETD", "FCL",
  "FOB", "HC", "HS", "IGST", "IMDG", "IMO", "IRM", "EDPMS", "ISO", "ISPM", "KRA", "LCL", "LR", "PIN", "PRN", "PG", "SDS", "SI",
  "SOLAS", "TEU", "UN", "VGM", "ARN", "CAS", "ADR", "IPI", "PIS", "COFINS", "ICMS", "MST", "RoDTEP", "RoSCTL",
  "EPCG", "EOU", "SEZ", "II", "III", "Incoterm", "Incoterms", "KYC", "ABCU", "Advance", "Authorisation", "Duty", "drawback",
  "Apostille", "MCP", "REX", "Rheinwerk", "E-way", "way", "bill", "VI", "R1", "G1",
  // Products, brands and carriers
  "EximFlow", "Purser", "WhatsApp", "DHL", "Express", "FedEx", "UPS", "Aramex", "TNT", "Blue", "Dart", "SWIFT",
  "Excel", "Word", "Google",
  // Formats, units and file types
  "A4", "Letter", "CSV", "PDF", "pdf", "PNG", "JPEG", "TIFF", "WebM", "WAV", "OGG", "MP3", "M4A", "AAC", "AMR",
  "https", "kg", "lb", "mm", "KB", "MB", "GB", "SHA", "Alt", "Delete", "Shift", "Enter", "Esc", "Token",
]);

/* ---------------------------------------------------------------------------------------------------------------------
 * Traditional-only characters: forms a copied or machine-converted string carries where the Simplified form differs.
 * ------------------------------------------------------------------------------------------------------------------ */
const TRADITIONAL_ONLY = [...new Set([
  ..."們這個與為對於會從來時後說還檔設資訊裡麼價單據號碼帳戶",
  ..."貨運關發證費額輸報幣聯絡讓審門戶櫃艙匯稅簽",
  ..."機場點網線體實項與為對員場條歸將嗎紅紙級盡組義滿處隊壓專業東車轉邊釋錄錯節鐵鎖長陸陳陰階雖順須預頭題顯風飛驗鹽齊補倉僅劃協圖團圍壽夠導廣廢彈彙愛慣態憑戰擔擇擬數極標樣橋歡殘氣決況測環現異疊監盤礎禮紀納紐約結絕續總織聽肅脅腳舉艦莊華蓋蘇術衛裝複見規覺視觀記許訂試詞誠誰調課謝譯豐貝貴賣買質賬購贈跡蹤躍軟較載輛辦農遷遞選遲郵鄉醫針錢鏡鑑間陽隱際雙離電靈頻顧館驅驚魚鳥黃齒龍",
  ..."國當臺萬無響應開製務動進過達認誤請話議讀寫頁點準種應嘗圖讓場緊廠號辦學師傳備夢網與關車",
])].filter((ch) => /[一-鿿]/.test(ch));

/** The Latin words of a value's literal text; arguments and selectors are not text, so they never count. */
function latinWords(value: string): string[] {
  return literalOf(value).match(/[A-Za-z][A-Za-z0-9]*/g)?.filter((w) => w.length >= 2) ?? [];
}

const zhMessages = Object.fromEntries(
  (Object.keys(simplified) as PartCNs[]).map((ns) => [ns, simplified[ns]]),
) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hans"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Simplified message formats the way the screen
 * formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed instant, and every
 * other argument gets a short placeholder.
 */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of source.matchAll(/\{\s*([A-Za-z_][\w]*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) {
    values[m[1]] = (chunks: unknown) => chunks;
  }
  return values;
}

/** Renders each key through the real useT path, with sample values for its arguments. */
function Probe({ ns, keys, out }: { ns: PartCNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: PartCNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "zh-Hans", messages: zhMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

/** Keys where a document may be called 单据: the printed legal text, which stays as it is. */
function isPrintedLegalText(ns: PartCNs, key: string) {
  return ns === "print" && (key.startsWith("doc.") || key.startsWith("decl."));
}

afterEach(() => cleanup());

describe("AC1 the eight zh-Hans part C files mirror the English keys and order", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same leaf keys in the same order as messages/en/${ns}.json`, () => {
      const enKeys = leaves(english[ns]).map(([k]) => k);
      const zhKeys = leaves(simplified[ns]).map(([k]) => k);
      expect(zhKeys).toEqual(enKeys);
    });
  }
});

describe("AC1 the ICU structure of every value matches English: argument names, =N choices and select keys", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every message parses and keeps its arguments, plural =N and select choices`, () => {
      const enLeaves = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(simplified[ns])) {
        const enValue = enLeaves.get(key) ?? "";
        if (enValue === "") continue;
        let enAst: IcuNode[];
        try {
          enAst = parseIcu(enValue);
        } catch {
          continue; // not an ICU message in English either (a template sample)
        }
        expect(structure(parseIcu(value)), key).toEqual(structure(enAst));
      }
    });
  }
});

describe("AC1 every part C key resolves to Simplified Chinese through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: Simplified text, no [i18n] warnings, no raw keys, no unfilled placeholder`, () => {
      const pairs = leaves(simplified[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      for (const [key, value] of pairs) {
        const englishSource = leaves(english[ns]).find(([k]) => k === key)?.[1] ?? "";
        if (englishSource === "") {
          expect(value, key).toBe("");
          continue;
        }
        expect(value, key).not.toBe("");
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

/** Words allowed in one key only. */
const KEYED_LATIN: Record<string, string[]> = {
  // India-only document name kept, TRANSLATION_GUIDE §7
  "documents.errors.shipping_bill_required": ["Shipping", "Bill"],
  // the file extensions of the accepted Word and Excel files, shown as written
  "documents.fromSample.dropHint": ["docx", "xlsx"],
  "documents.fromSample.errors.sample_format_unsupported": ["docx", "xlsx"],
};

describe("AC1 no Latin word outside the allow-list in any Simplified value", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every Latin word of two or more letters is a code, brand or allowed name`, () => {
      for (const [key, value] of leaves(simplified[ns])) {
        // A template-syntax sample ({{ value }}, {% if %}) is code, not prose: it is shown as written.
        if (/\{\{|\{%/.test(value)) continue;
        const stray = latinWords(value).filter((w) => !LATIN_ALLOWED.has(w) && !KEYED_LATIN[`${ns}.${key}`]?.includes(w));
        expect(stray, `${key}: "${value}"`).toEqual([]);
      }
    });
  }
});

describe("AC2 no Traditional-only characters in the zh-Hans part C files", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no Traditional-only character (${TRADITIONAL_ONLY.length} forms checked)`, () => {
      for (const [key, value] of leaves(simplified[ns])) {
        const hit = TRADITIONAL_ONLY.find((ch) => value.includes(ch));
        expect(hit, `${key}: "${value}" contains Traditional "${hit}"`).toBeUndefined();
      }
    });
  }
});

describe("AC1 documents are 单证, never 单据, in the UI strings of part C", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: no 单据 outside the printed legal text (print doc.* and decl.*)`, () => {
      for (const [key, value] of leaves(simplified[ns])) {
        if (isPrintedLegalText(ns, key)) continue;
        expect(value.includes("单据"), `${key}: "${value}"`).toBe(false);
      }
    });
  }
});

describe("AC3 the shipment record renders Simplified Chinese tab labels", () => {
  it("shows 往来单位 and 单证 tabs, no English tab label text, and no [i18n] warnings", async () => {
    const detail = await mockShipmentsApi.get(shipmentId(2));
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const { container } = render(
        <Providers>
          <Provide locale="zh-Hans" messages={zhMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      await waitFor(() => expect(container.textContent).toContain("往来单位"));
      expect(container.textContent).toContain("单证");
      // The English tab labels from messages/en/shipments.json, as whole words.
      const englishTabs = Object.values(enShipments.record.tabs as Record<string, string>);
      const english = new RegExp(`\\b(${englishTabs.map((l) => l.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\b`);
      expect(container.textContent ?? "").not.toMatch(english);
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the commercial invoice and shipping instructions print in Chinese", () => {
  it("renders the 商业发票 heading with the buyer, consignee and B/L number labels in lang=zh", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047")!;
    const data = sample.data as CommercialInvoiceData;
    const { container } = render(
      <Provide locale="zh-Hans" messages={zhMessages}>
        <PrintDocument data={data} lang="zh" paper="A4" id={sample.id} />
      </Provide>,
    );
    expect(container.querySelector("h1")).toHaveTextContent("商业发票");
    const sheet = container.querySelector("article.pr-sheet");
    expect(sheet?.getAttribute("lang")).toBe("zh");
    const text = container.textContent ?? "";
    // The commercial invoice lays out its exporter block without a label, so 发货人 is checked on the shipping
    // instructions below; here the buyer, consignee and bill of lading labels must be present.
    expect(text).toContain("买方");
    expect(text).toContain("收货人");
    expect(text).toContain("提单号");
  });

  it("renders the shipper label 发货人 on the shipping instructions in lang=zh", () => {
    const sample = ALL_SAMPLES.find((s) => s.data.kind === "shipping-instructions")!;
    const { container } = render(
      <Provide locale="zh-Hans" messages={zhMessages}>
        <PrintDocument data={sample.data} lang="zh" paper="A4" id={sample.id} />
      </Provide>,
    );
    expect(container.querySelector("h1")).toHaveTextContent("托运单");
    expect(container.textContent).toContain("发货人");
    expect(container.textContent).toContain("收货人");
  });
});
