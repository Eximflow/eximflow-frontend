/**
 * #119 AC1/AC3: every key of the pt-BR part C catalogues (shipments, shipment-ops, documents, reports, ai, purser,
 * portals, print) has the same key set and order as English, the same ICU structure (arguments and their types, plural
 * and select labels, `#` use, rich-text tags), resolves through the real provider and useT with no "[i18n]" warning, no
 * raw key path and no unfilled placeholder. Values equal to English are allow-listed per key only when they are codes,
 * brands, units, keyboard keys or words that are the same in Brazilian Portuguese. The shipment record tabs and the print
 * gallery render in Brazilian Portuguese, and LOADERS["pt-BR"] registers every part C namespace.
 */
import { cleanup, render, screen } from "@testing-library/react";
import { parse, TYPE, type MessageFormatElement } from "@formatjs/icu-messageformat-parser";
import { createElement, Suspense, type ComponentType, type ReactNode } from "react";
import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { PrintGalleryScreen } from "@/components/print/print-gallery-screen";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { mockShipmentsApi, resetShipmentsMock } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
import { LOADERS } from "@/lib/i18n/loaders.gen";
import type { Messages } from "@/lib/i18n/messages";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import enAi from "@/messages/en/ai.json";
import enDocuments from "@/messages/en/documents.json";
import enPortals from "@/messages/en/portals.json";
import enPrint from "@/messages/en/print.json";
import enPurser from "@/messages/en/purser.json";
import enReports from "@/messages/en/reports.json";
import enShipmentOps from "@/messages/en/shipment-ops.json";
import enShipments from "@/messages/en/shipments.json";
import ptAi from "@/messages/pt-BR/ai.json";
import ptDocuments from "@/messages/pt-BR/documents.json";
import ptPortals from "@/messages/pt-BR/portals.json";
import ptPrint from "@/messages/pt-BR/print.json";
import ptPurser from "@/messages/pt-BR/purser.json";
import ptReports from "@/messages/pt-BR/reports.json";
import ptShipmentOps from "@/messages/pt-BR/shipment-ops.json";
import ptShipments from "@/messages/pt-BR/shipments.json";

vi.mock("@/lib/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/permissions")>()),
  usePermission: () => true,
}));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/shipments",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

type Tree = { [key: string]: unknown };
type PartNs = "shipments" | "shipment-ops" | "documents" | "reports" | "ai" | "purser" | "portals" | "print";

const english: Record<PartNs, Tree> = {
  shipments: enShipments,
  "shipment-ops": enShipmentOps,
  documents: enDocuments,
  reports: enReports,
  ai: enAi,
  purser: enPurser,
  portals: enPortals,
  print: enPrint,
};

const portuguese: Record<PartNs, Tree> = {
  shipments: ptShipments,
  "shipment-ops": ptShipmentOps,
  documents: ptDocuments,
  reports: ptReports,
  ai: ptAi,
  purser: ptPurser,
  portals: ptPortals,
  print: ptPrint,
};

const NAMESPACES = Object.keys(english) as PartNs[];

/**
 * Keys whose pt-BR value is intentionally identical to English: codes (ETD, ETA, FCL, LCL, HS, VGM, IMO, BL, AWB, FOB,
 * TEU, SWIFT/BIC, CSV, PDF, XLSX), carrier and brand names (DHL Express, FedEx, UPS, Aramex, TNT, Blue Dart, RoDTEP,
 * RoSCTL, EPCG, Bangladesh, Sri Lanka), units and format strings (kg, m³, B to GB, "{value} kg"), paper sizes (A4,
 * Letter), pure placeholders ("{label}", "{ref}, {phase}") and words that Brazilian Portuguese uses unchanged (Total,
 * Volume, Final, Checklist, Courier, Proforma, Manual, Normal, Layout, Tokens, Prompt, Docs, Purser, Web, Hindi).
 */
const IDENTICAL_OK = new Set<string>([
  "shipments.tracks.short.documents", "shipments.tracks.short.regulatory", "shipments.mode.multimodal",
  "shipments.load.fcl", "shipments.load.lcl", "shipments.deadline.kind.cutoff", "shipments.route.etd",
  "shipments.route.eta", "shipments.record.facts.etd", "shipments.record.facts.eta",
  "shipments.record.actions.next", "shipments.parties.incoterm", "shipments.parties.etd",
  "shipments.parties.eta", "shipments.cargo.inKg", "shipments.cargo.col.no", "shipments.cargo.col.volume",
  "shipments.cargo.totals.volume", "shipments.milestones.editTitle", "shipments.trip.permitLabel.IN",
  "shipments.plan.cutoffs.title", "shipments.customs.checklist", "shipments.customs.checklistFile",
  "shipments.freight.lane", "shipments.money.col.total", "shipments.money.kind.proforma",
  "shipments.tasks.priority.normal", "shipments.messages.whatsapp", "shipments.list.col.etd",
  "shipments.list.col.eta", "shipments.list.timeline.row", "shipments.list.timeline.cutoff",
  "shipments.list.calendar.kind.cutoff", "shipments.splitMerge.field.incoterm",
  "shipment-ops.transportDocument.releaseMethod.sea_waybill",
  "shipment-ops.transportDocument.blForm.sea_waybill", "shipment-ops.si.vgm", "shipment-ops.si.whatsapp",
  "shipment-ops.si.hs", "shipment-ops.si.paperVgm", "shipment-ops.cutoffs.title",
  "shipment-ops.cutoffs.dialogTitle", "shipment-ops.booking.etd", "shipment-ops.booking.eta",
  "shipment-ops.booking.imo", "shipment-ops.rollover.cutoff", "shipment-ops.td.bl", "shipment-ops.td.awb",
  "shipment-ops.containers.reeferAt", "shipment-ops.containers.volume", "shipment-ops.allocate.linePackages",
  "shipment-ops.containerForm.reefer", "shipment-ops.containerForm.numberPlaceholder",
  "shipment-ops.packingList.state.final", "shipment-ops.packingForm.m3",
  "shipment-ops.packingForm.suggestion", "shipment-ops.packingForm.col.m3", "shipment-ops.packingForm.volume",
  "shipment-ops.dgForm.final", "shipment-ops.dgForm.finalTitle", "shipment-ops.dgForm.finalShort",
  "shipment-ops.dgForm.ems", "shipment-ops.loadPlan.volume", "documents.editor.fields.incoterm",
  "documents.editor.fields.total", "documents.editor.fields.swift", "documents.sets.screen.final",
  "documents.courier.names.dhl", "documents.courier.names.fedex", "documents.courier.names.ups",
  "documents.courier.names.aramex", "documents.courier.names.tnt", "documents.courier.names.bluedart",
  "documents.list.size.B", "documents.list.size.KB", "documents.list.size.MB", "documents.list.size.GB",
  "documents.required.description", "documents.dispatch.titleExisting", "documents.dispatch.courier",
  "documents.strip.couriers", "documents.versions.final", "documents.versions.diffTitle",
  "documents.templates.copyName", "documents.templates.sourceHint", "documents.variants.layout",
  "documents.origin.row.issuedOn", "documents.signatures.fingerprint",
  "reports.columns.shipment-register.etd", "reports.columns.shipment-register.eta",
  "reports.columns.pending-documents.etd", "reports.columns.ageing.total",
  "reports.columns.ageing.total_base", "reports.columns.export-register.fob",
  "reports.columns.export-register.fob_base", "reports.columns.margin.etd", "reports.columns.freight.teu",
  "reports.columns.freight.etd", "reports.filters.shipment-register.etd", "reports.filters.margin.etd",
  "reports.filters.freight.etd", "reports.schemes.rodtep", "reports.schemes.rosctl",
  "reports.licenceTypes.advance_authorisation", "reports.licenceTypes.epcg", "reports.viewer.total",
  "reports.viewer.subtotal", "reports.viewer.rateItem", "reports.export.format.xlsx",
  "reports.export.format.csv", "reports.export.format.pdf", "reports.packs.BD", "reports.packs.LK",
  "reports.rates.manual", "ai.automationNames.purser", "ai.desks.nextStepsManual", "ai.desks.modeSet",
  "ai.desks.caseHeading", "ai.approvals.moreRisks", "ai.approvals.decidedByAt", "ai.runs.prompt",
  "ai.runs.totals.tokens", "ai.runs.duration.ms", "ai.runs.duration.s", "ai.runs.duration.min",
  "ai.runs.tokens", "ai.runs.callStatuses.succeeded", "ai.channels.whatsapp", "ai.channels.portal",
  "ai.readiness.minutesValue", "purser.page.title", "purser.voice.origin.web", "purser.voice.origin.app",
  "purser.voice.origin.owner_whatsapp", "purser.external.logStatus.ok", "purser.external.ms",
  "purser.exceptions.eta", "purser.exceptions.etd", "purser.switches.group.assistant",
  "purser.usage.unit.minute", "portals.portal.uploadKind.checklist", "portals.portal.shipments.dates",
  "portals.portal.shipments.etd", "portals.portal.shipments.eta", "portals.portal.po.total",
  "portals.people.lang.hi", "print.ui.gallery.count", "print.ui.preview.zoom", "print.ui.paperSize.A4",
  "print.ui.paperSize.Letter", "print.doc.unit.kg", "print.doc.label.incoterm", "print.doc.label.etd",
  "print.doc.label.eta", "print.doc.total.subtotal", "print.doc.total.total", "print.doc.sign.placeDate",
  "print.doc.si.bl.seaway",
]);

/**
 * Cognates that appear in both languages. A pt-BR value that differs from English and contains one of these words is
 * listed here with the word; a listed key must contain the word, and every value containing the word must be listed.
 */
const SHARED_WORDS = ["Cut-off", "Manual", "Total", "Final", "Volume", "Tokens"];
const SHARED_WORD_KEYS: Record<string, string[]> = {
  "shipments.cutoff.si": ["Cut-off"],
  "shipments.cutoff.vgm": ["Cut-off"],
  "shipments.cutoff.dg": ["Cut-off"],
  "shipments.cutoff.cy": ["Cut-off"],
  "shipments.cutoff.doc": ["Cut-off"],
  "shipments.tracking.source.manual": ["Manual"],
  "shipments.tracking.kind.missed_cutoff": ["Cut-off"],
  "shipments.money.totalsBase": ["Total"],
  "shipments.tasks.source.manual": ["Manual"],
  "shipment-ops.cutoff.si": ["Cut-off"],
  "shipment-ops.cutoff.vgm": ["Cut-off"],
  "shipment-ops.cutoff.dg": ["Cut-off"],
  "shipment-ops.cutoff.cy": ["Cut-off"],
  "shipment-ops.cutoff.doc": ["Cut-off"],
  "shipment-ops.cutoffAir.doc": ["Cut-off"],
  "shipment-ops.packingList.finalRev": ["Final"],
  "shipment-ops.packingForm.finalTitle": ["Final"],
  "shipment-ops.labels.perPackage": ["Volume"],
  "shipment-ops.loadPlan.volumeUnknown": ["Volume"],
  "ai.runs.totals.cacheSub": ["Tokens"],
  "purser.exceptions.kind.missed_cutoff": ["Cut-off"],
  "print.doc.labels.package": ["Volume"],
};

/** Words from European Portuguese, or from the Indian and Brazilian customs codes this product does not use. */
const EUROPEAN_PT = /\b(registado|registados|registada|contatem|entreguem|ecrã|ecrãs|utilizador|utilizadores|ficheiro|ficheiros|equipa|actualizar|actualize|facto|Código SH|Romaneio de carga|146\.º|N\.º)\b/;
const BANNED_CODES = /\b(NCM|DU-E)\b/;
const MARKERS = /TODO|FIXME|TBD/;

function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

/**
 * The ICU structure of a message, read with the real parser: each argument with its type, each plural and select with
 * its option labels, whether `#` is used, and the rich-text tags. Two messages with the same shape bind the same values.
 */
function shape(msg: string): { args: string[]; options: string[]; pound: boolean; tags: string[] } {
  const args: string[] = [];
  const options: string[] = [];
  const tags: string[] = [];
  let pound = false;
  const walk = (els: MessageFormatElement[]) => {
    for (const el of els) {
      if (el.type === TYPE.literal) continue;
      if (el.type === TYPE.pound) pound = true;
      else if (el.type === TYPE.tag) {
        tags.push(el.value);
        walk(el.children);
      } else {
        const kind = ["argument", "number", "date", "time", "select", "plural"][el.type === TYPE.argument ? 0 : el.type === TYPE.number ? 1 : el.type === TYPE.date ? 2 : el.type === TYPE.time ? 3 : el.type === TYPE.select ? 4 : 5];
        args.push(`${el.value}:${kind}`);
        if (el.type === TYPE.select || el.type === TYPE.plural) {
          for (const [label, option] of Object.entries(el.options)) {
            options.push(`${el.value}.${label}`);
            walk(option.value);
          }
        }
      }
    }
  };
  walk(parse(msg, { ignoreTag: false }));
  return { args: args.sort(), options: options.sort(), pound, tags: [...new Set(tags)].sort() };
}

/** Sample values for the ICU arguments of an English message, so each message formats the way the screen formats it. */
function sampleValues(source: string): Record<string, unknown> {
  const values: Record<string, unknown> = {};
  for (const m of source.matchAll(/\{\s*([A-Za-z_]\w*)\s*(?:,\s*(plural|selectordinal|select|number|date|time)\b)?/g)) {
    const [, name, type] = m;
    if (name in values) continue;
    if (type === "select") values[name] = "other";
    else if (type === "plural" || type === "selectordinal" || type === "number") values[name] = 1;
    else if (type === "date" || type === "time") values[name] = new Date("2026-01-01T00:00:00Z");
    else values[name] = "X";
  }
  for (const m of source.matchAll(/<([A-Za-z_][\w-]*)>/g)) values[m[1]] = (chunks: unknown) => chunks;
  return values;
}

const ptMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, portuguese[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "pt-BR"; messages: Messages; children?: ReactNode }>;

function Probe({ ns, keys, out }: { ns: PartNs; keys: string[]; out: Map<string, string> }) {
  const t = useT(ns) as unknown as (key: string, values?: Record<string, unknown>) => string;
  for (const key of keys) {
    const source = key.split(".").reduce<unknown>((o, k) => (o as Tree)?.[k], english[ns] as Tree);
    out.set(key, t(key, sampleValues(String(source))));
  }
  return null;
}

function resolveAll(ns: PartNs, keys: string[]) {
  const out = new Map<string, string>();
  const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
  try {
    render(createElement(Provide, { locale: "pt-BR", messages: ptMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

beforeAll(() => setApiMode("mock"));
afterAll(() => setApiMode(null));
afterEach(() => {
  cleanup();
  resetShipmentsMock();
});

describe("AC1 parity: the pt-BR part C catalogues match English", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same keys in the same order`, () => {
      const en = leaves(english[ns]);
      const pt = leaves(portuguese[ns]);
      expect(pt.map(([k]) => k)).toEqual(en.map(([k]) => k));
      expect(pt.filter(([, v]) => v.trim() === ""), "empty values").toEqual([]);
    });
  }
});

describe("AC1 ICU structure per key", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: same arguments and types, plural and select labels, # use and tags as English`, () => {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        const source = enMap.get(key) ?? "";
        const ptShape = shape(value);
        const enShape = shape(source);
        expect(ptShape.args, `${ns}.${key} arguments`).toEqual(enShape.args);
        expect(ptShape.options, `${ns}.${key} plural and select labels`).toEqual(enShape.options);
        expect(ptShape.pound, `${ns}.${key} # use`).toBe(enShape.pound);
        expect(ptShape.tags, `${ns}.${key} tags`).toEqual(enShape.tags);
      }
    });
  }
});

describe("AC2 identical-to-English values are allow-listed per key", () => {
  it("every value equal to English is in IDENTICAL_OK, and every IDENTICAL_OK key is equal to English", () => {
    const equal: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        if (enMap.get(key) === value) equal.push(`${ns}.${key}`);
      }
    }
    expect(equal.filter((k) => !IDENTICAL_OK.has(k))).toEqual([]);
    expect([...IDENTICAL_OK].filter((k) => !equal.includes(k))).toEqual([]);
  });

  it("every other value differs from English", () => {
    const same: string[] = [];
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        if (enMap.get(key) === value && !IDENTICAL_OK.has(`${ns}.${key}`)) same.push(`${ns}.${key}`);
      }
    }
    expect(same).toEqual([]);
  });
});

describe("AC2 shared words", () => {
  it("a value that differs from English and contains a shared word is listed with that word, and every listed key contains it", () => {
    const unlisted: string[] = [];
    const wrongListing: string[] = [];
    const seen = new Set<string>();
    for (const ns of NAMESPACES) {
      const enMap = new Map(leaves(english[ns]));
      for (const [key, value] of leaves(portuguese[ns])) {
        const full = `${ns}.${key}`;
        if (enMap.get(key) === value) continue;
        const words = SHARED_WORDS.filter((w) => new RegExp(`(^|[^\\p{L}])${w}($|[^\\p{L}])`, "u").test(value));
        const listed = SHARED_WORD_KEYS[full] ?? [];
        if (words.length && !listed.length) unlisted.push(full);
        for (const word of listed) {
          seen.add(full);
          if (!words.includes(word)) wrongListing.push(`${full}: ${word}`);
        }
      }
    }
    expect(unlisted).toEqual([]);
    expect(wrongListing).toEqual([]);
    expect(Object.keys(SHARED_WORD_KEYS).filter((k) => !seen.has(k))).toEqual([]);
  });
});

describe("AC2 bans", () => {
  it("no value contains TODO, FIXME or TBD", () => {
    const hits = NAMESPACES.flatMap((ns) => leaves(portuguese[ns]).filter(([, v]) => MARKERS.test(v)).map(([k]) => `${ns}.${k}`));
    expect(hits).toEqual([]);
  });

  it("no value uses European Portuguese forms or the Brazilian NCM and DU-E codes", () => {
    const hits = NAMESPACES.flatMap((ns) =>
      leaves(portuguese[ns])
        .filter(([, v]) => EUROPEAN_PT.test(v) || BANNED_CODES.test(v))
        .map(([k, v]) => `${ns}.${k}: ${v}`),
    );
    expect(hits).toEqual([]);
  });

  it('the AI namespace never says "agente" for AI (AI is "IA"); "agente de carga" is the freight forwarder', () => {
    const hits = leaves(portuguese.ai)
      .filter(([, v]) => /agente/i.test(v.replace(/agentes? de carga/gi, "")))
      .map(([k]) => `ai.${k}`);
    expect(hits).toEqual([]);
  });
});

describe("AC3 every pt-BR part C key resolves through the real provider and useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf resolves to its Portuguese text with no [i18n] warnings, raw keys or placeholders`, () => {
      const pairs = leaves(portuguese[ns]);
      const { out, warnings } = resolveAll(ns, pairs.map(([k]) => k));
      expect(warnings).toEqual([]);
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
      }
    });
  }
});

describe("AC3 the shipment record tabs render in Brazilian Portuguese", () => {
  it("renders the record with pt-BR messages, no [i18n] warnings and no English labels", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      const { container } = renderWithProviders(
        <Providers>
          <Provide locale="pt-BR" messages={ptMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect((await screen.findAllByText("Alterar situação")).length).toBeGreaterThan(0);
      const text = container.textContent ?? "";
      for (const label of ["Partes", "Carga", "Tarefas", "Mensagens", "Comprador"]) expect(text, label).toContain(label);
      for (const english of ["Change status", "Parties", "Tasks", "Messages", "Share", "Buyer"]) {
        expect(text, english).not.toContain(english);
      }
      expect(text).not.toMatch(/\b(record|kinds|print|ui|shipments)\.[a-zA-Z]+\.[a-zA-Z]+/);
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the print gallery renders in Brazilian Portuguese", () => {
  it("the heading is Layouts de impressão, the commercial invoice card is Fatura comercial, and no English gallery label is left", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const Gallery = PrintGalleryScreen as unknown as ComponentType;
    try {
      const { container } = renderWithProviders(
        createElement(Provide, { locale: "pt-BR", messages: ptMessages }, createElement(Suspense, { fallback: null }, createElement(Gallery))),
      );
      expect(await screen.findByRole("heading", { level: 1, name: "Layouts de impressão" })).toBeTruthy();
      expect(screen.getAllByText("Fatura comercial").length).toBeGreaterThan(0);
      const text = container.textContent ?? "";
      expect(text).not.toContain("Commercial invoice");
      expect(text).not.toContain("Print layouts");
      const i18nWarnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]") && /print/.test(m));
      expect(i18nWarnings).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC4 the pt-BR loaders register every part C namespace", () => {
  it("LOADERS['pt-BR'] contains each part C namespace", () => {
    const registered = Object.keys(LOADERS["pt-BR"] ?? {});
    for (const ns of NAMESPACES) expect(registered).toContain(ns);
  });
});
