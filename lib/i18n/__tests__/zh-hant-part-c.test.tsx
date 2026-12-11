/**
 * #77 AC1/AC3: every key of the zh-Hant part C catalogues (shipments, shipment-ops, documents, reports, ai, purser,
 * portals, print) resolves through the real provider and useT with Traditional Chinese text: no "[i18n]" warning, no
 * raw key path, no empty string, no unfilled placeholder. The commercial invoice print layout and the shipment record
 * header renders in Traditional Chinese (print preview accepts only DOC_LANGS, so it is not rendered here). Values with no CJK text are allow-listed only when they are brands, codes or
 * format strings (docs/i18n/TRANSLATION_GUIDE.md §3).
 */
import { cleanup, render, screen } from "@testing-library/react";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ShipmentRecord } from "@/components/shipments/record/shipment-record";
import { PrintDocument } from "@/components/print/print-document";
import { findSample } from "@/lib/print/samples";
import { mockShipmentsApi } from "@/lib/api/shipments";
import { shipmentId } from "@/lib/api/shipments/mock/ids";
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
import zhAi from "@/messages/zh-Hant/ai.json";
import zhDocuments from "@/messages/zh-Hant/documents.json";
import zhPortals from "@/messages/zh-Hant/portals.json";
import zhPrint from "@/messages/zh-Hant/print.json";
import zhPurser from "@/messages/zh-Hant/purser.json";
import zhReports from "@/messages/zh-Hant/reports.json";
import zhShipmentOps from "@/messages/zh-Hant/shipment-ops.json";
import zhShipments from "@/messages/zh-Hant/shipments.json";

vi.mock("@/lib/permissions", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/permissions")>()),
  usePermission: () => true,
}));

vi.mock("@/messages/zh-Hans/print.json", async () => await import("@/messages/zh-Hant/print.json"));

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

const traditional: Record<PartNs, Tree> = {
  shipments: zhShipments,
  "shipment-ops": zhShipmentOps,
  documents: zhDocuments,
  reports: zhReports,
  ai: zhAi,
  purser: zhPurser,
  portals: zhPortals,
  print: zhPrint,
};

/**
 * Keys whose Traditional Chinese value is intentionally Latin-only: brand and product names, document and format codes,
 * and pure placeholder formats. Every other rendered value must contain CJK text.
 */
const ALLOWED_NON_CJK = new Set<string>([
  "shipments.record.actions.next",
  "shipments.cargo.col.no",
  "shipments.milestones.editTitle",
  "shipments.parties.incoterm",
  "shipments.splitMerge.field.incoterm",
  "shipments.freight.lane",
  "shipments.messages.whatsapp",
  "shipments.list.timeline.row",
  "shipment-ops.si.whatsapp",
  "shipment-ops.si.vgm",
  "shipment-ops.si.paperVgm",
  "shipment-ops.vgmForm.vgm",
  "documents.editor.fields.incoterm",
  "print.doc.label.incoterm",
  "reports.documents.vgm",
  "shipment-ops.si.hs",
  "shipment-ops.booking.imo",
  "shipment-ops.allocate.linePackages",
  "shipment-ops.containerForm.numberPlaceholder",
  "shipment-ops.packingForm.suggestion",
  "shipment-ops.dgForm.ems",
  "shipment-ops.loadPlan.of",
  "documents.editor.fields.swift",
  "documents.courier.names.dhl",
  "documents.courier.names.fedex",
  "documents.courier.names.ups",
  "documents.courier.names.aramex",
  "documents.courier.names.tnt",
  "documents.courier.names.bluedart",
  "documents.list.size.B",
  "documents.list.size.KB",
  "documents.list.size.MB",
  "documents.list.size.GB",
  "documents.required.description",
  "documents.dispatch.titleExisting",
  "documents.versions.diffTitle",
  "documents.templates.copyName",
  "documents.templates.sourceHint",
  "documents.origin.row.issuedOn",
  "documents.signatures.fingerprint",
  "reports.columns.export-register.fob",
  "reports.columns.freight.teu",
  "reports.schemes.rodtep",
  "reports.schemes.rosctl",
  "reports.licenceTypes.epcg",
  "reports.viewer.rateItem",
  "reports.export.format.xlsx",
  "reports.export.format.csv",
  "reports.export.format.pdf",
  "reports.schedule.cadence.weekly",
  "ai.automationNames.purser",
  "ai.desks.modeSet",
  "ai.desks.caseHeading",
  "ai.desks.turnsOf",
  "ai.approvals.decidedBy",
  "ai.approvals.moreRisks",
  "ai.approvals.decidedByAt",
  "ai.channels.whatsapp",
  "purser.page.title",
  "purser.composer.counter",
  "purser.voice.origin.owner_whatsapp",
  "purser.switches.group.assistant",
  "print.ui.paperSize.A4",
  "print.ui.paperSize.Letter",
  "print.doc.sign.placeDate",
]);

const NAMESPACES = Object.keys(english) as PartNs[];

/** Every leaf path of a catalogue tree, as dotted keys, with its value. */
function leaves(tree: Tree, prefix = ""): [string, string][] {
  return Object.entries(tree).flatMap(([k, v]) => {
    const path = prefix ? `${prefix}.${k}` : k;
    return v && typeof v === "object" ? leaves(v as Tree, path) : [[path, String(v)] as [string, string]];
  });
}

const zhMessages = Object.fromEntries(NAMESPACES.map((ns) => [ns, traditional[ns]])) as unknown as Messages;
const Provide = I18nProvider as unknown as ComponentType<{ locale: "zh-Hant"; messages: Messages; children?: ReactNode }>;

/**
 * Sample values for the ICU arguments of an English message, so each Traditional Chinese message can be formatted the
 * way the screen formats it: plural and number arguments get 1, select arguments get "other", dates get a fixed
 * instant, and every other argument gets a short placeholder.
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
    render(createElement(Provide, { locale: "zh-Hant", messages: zhMessages }, createElement(Probe, { ns, keys, out })));
    const warnings = warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));
    return { out, warnings };
  } finally {
    warn.mockRestore();
  }
}

afterEach(() => cleanup());

describe("AC1 every zh-Hant part C key renders Traditional Chinese through useT", () => {
  for (const ns of NAMESPACES) {
    it(`${ns}: every leaf key resolves to its Traditional Chinese text, no [i18n] warnings, no raw keys`, () => {
      const pairs = leaves(traditional[ns]);
      const keys = pairs.map(([k]) => k);
      const { out, warnings } = resolveAll(ns, keys);
      expect(warnings).toEqual([]);
      const enPairs = new Map(leaves(english[ns]));
      for (const [key] of pairs) {
        const rendered = out.get(key);
        expect(rendered, key).toBeTypeOf("string");
        if (enPairs.get(key) !== "") expect(rendered, key).not.toBe("");
        expect(rendered, key).not.toBe(key);
        expect(rendered, key).not.toMatch(/\{[A-Za-z_]\w*\}/);
        if (enPairs.get(key) !== "" && !ALLOWED_NON_CJK.has(`${ns}.${key}`)) expect(rendered, key).toMatch(/[一-鿿]/);
      }
      // Every English key exists in the Traditional Chinese file, so no key falls back to English.
      const enKeys = new Set(enPairs.keys());
      const zhKeys = new Set(keys);
      expect([...enKeys].filter((k) => !zhKeys.has(k))).toEqual([]);
    });
  }
});

describe("AC3 the shipment record header renders Traditional Chinese", () => {
  it("renders the header with zh-Hant messages, no [i18n] warnings and no raw keys", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    try {
      const detail = await mockShipmentsApi.get(shipmentId(2));
      const { container } = render(
        <Providers>
          <Provide locale="zh-Hant" messages={zhMessages}>
            <ShipmentRecord routeKey={detail.ref}>
              <div />
            </ShipmentRecord>
          </Provide>
        </Providers>,
      );
      expect((await screen.findAllByText("更改狀態")).length).toBeGreaterThan(0);
      expect(screen.getAllByText("客戶及夥伴").length).toBeGreaterThan(0);
      expect(screen.getAllByText("更改狀態").length).toBeGreaterThan(0);
      expect(container.textContent).toMatch(/[\u4e00-\u9fff]/);
      expect(container.textContent).not.toMatch(/\b(record|kinds|print|ui|shipments)\.[a-zA-Z]+\.[a-zA-Z]+/);
      expect(warn.mock.calls.filter((call) => String(call[0]).includes("[i18n]"))).toEqual([]);
    } finally {
      warn.mockRestore();
    }
  });
});

describe("AC3 the commercial invoice renders in Traditional Chinese", () => {
  it("renders ci-in-sa-0047 in zh with the zh-Hant print catalogue and no English labels", () => {
    const sample = findSample("commercial-invoice", "ci-in-sa-0047");
    if (!sample) throw new Error("sample ci-in-sa-0047 is missing");
    const { container } = render(<PrintDocument data={sample.data} lang="zh" paper="A4" id="ci-in-sa-0047" />);
    expect(container.querySelector("h1")).toHaveTextContent("商業發票");
    const text = container.textContent ?? "";
    for (const label of ["買方", "收貨人", "通知人"]) expect(text, label).toContain(label);
    for (const english of ["Shipper", "Consignee", "Notify party", "Bill of lading", "Marks and numbers", "Commercial invoice"]) {
      expect(text, english).not.toContain(english);
    }
  });
});
