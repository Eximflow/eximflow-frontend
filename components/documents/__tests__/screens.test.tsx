import "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock, type DocumentFields } from "@/lib/api/documents";
import { mockRecordsApi } from "@/lib/api/documents/records";
import { resolveLegacyDocumentId } from "@/lib/api/documents/legacy-aliases";
import { allFields, fieldId, reviewQueue } from "@/lib/api/documents/logic";
import { __test as editor } from "../document-editor";
import { FieldReview } from "../field-review";
import { FindingsList } from "../findings";

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});

describe("record lookups (labels and pickers)", () => {
  it("lists the demo shipments with their buyer and finds one by id or reference", async () => {
    const all = await mockRecordsApi.records("shipment");
    expect(all.map((r) => r.ref)).toContain("EXP-0409");
    const byRef = await mockRecordsApi.record("shipment", "EXP-0418");
    expect(byRef?.party_name).toBe("Paulista Química Ltda");
    expect(byRef?.party_language).toBe("pt-BR");
    const byId = await mockRecordsApi.record("shipment", byRef!.id);
    expect(byId?.ref).toBe("EXP-0418");
  });

  it("knows what a letter of credit asks for, and an import's party is the seller", async () => {
    expect((await mockRecordsApi.record("shipment", "EXP-0409"))?.lc_required).toEqual(["CI", "PL", "BL", "COO", "INS", "COA", "DRAFT"]);
    expect((await mockRecordsApi.record("shipment", "EXP-0415"))?.lc_required).toBeNull();
    expect((await mockRecordsApi.record("shipment", "IMP-0107"))?.party_name).toBe("Kansai Resin Co., Ltd.");
  });

  it("searches parties (banks included, once each) and gives every party a primary contact", async () => {
    const parties = await mockRecordsApi.parties({ q: "bank" });
    expect(parties.map((p) => p.name)).toEqual(expect.arrayContaining(["Nordbank AG"]));
    expect(new Set(parties.map((p) => p.id)).size).toBe(parties.length);
    const [rhein] = await mockRecordsApi.parties({ q: "Rhein" });
    const contacts = await mockRecordsApi.contacts(rhein.id);
    expect(contacts.filter((c) => c.is_primary)).toHaveLength(1);
    expect(contacts.every((c) => c.email?.endsWith(".example"))).toBe(true);
  });

  it("orders and sales orders carry their party", async () => {
    const orders = await mockRecordsApi.records("sales_order", { q: "Andes" });
    expect(orders[0]?.party_country).toBe("PE");
    const pos = await mockRecordsApi.records("purchase_order");
    expect(pos[0]?.party_name).toBe("Gujarat Minerals & Oxides Pvt Ltd");
  });
});

describe("legacy document ids", () => {
  it("redirect old demo ids to the contract documents, and leave real ids alone", () => {
    expect(resolveLegacyDocumentId("doc-bl-0409")).toBe(ids.document("0409-bl-draft"));
    expect(resolveLegacyDocumentId(ids.document("0409-ci"))).toBeNull();
  });
});

describe("document editor helpers (DOC-04)", () => {
  it("turns typed text back into the value's own type", () => {
    expect(editor.parse("lines", "TO THE ORDER OF\nNORDBANK AG", ["x"])).toEqual(["TO THE ORDER OF", "NORDBANK AG"]);
    expect(editor.parse("number", "740", 736)).toBe(740);
    expect(editor.parse("number", "", 736)).toBe(736);
    expect(editor.parse("text", "  PO-77 ", "PO-1")).toBe("PO-77");
    expect(editor.display(["a", "b"])).toBe("a\nb");
    expect(editor.display(null)).toBe("");
  });

  it("builds sections only from the data the document has, lines included", async () => {
    const data = await documentsApi.data(ids.document("0409-ci"));
    const t = ((k: string, v?: Record<string, unknown>) => (v?.n ? `${k}:${v.n}` : k)) as never;
    const sections = editor.buildSections(t, data.base as never);
    const paths = sections.flatMap((s) => s.fields.map((f) => f.path));
    expect(paths).toContain("master.consignee_lines");
    expect(paths).toContain("master.lines.0.hs_code");
    expect(paths).toContain("master.lc.lc_number");
    expect(sections.map((s) => s.id)).toEqual(expect.arrayContaining(["parties", "goods", "lc", "bank"]));
  });

  it("maps every finding key to a path the editor shows", async () => {
    const data = await documentsApi.data(ids.document("0409-ci"));
    for (const f of data.findings) {
      const path = editor.FINDING_PATH[f.field_key];
      if (path) expect(path.startsWith("master.") || path === "goods_description").toBe(true);
    }
  });
});

describe("FieldReview (DOC-13 / DOC-05)", () => {
  async function load(): Promise<{ id: string; fields: DocumentFields }> {
    const id = ids.document("0415-coo");
    return { id, fields: await documentsApi.fields(id) };
  }

  it("explains why Other has no manual entry with reading off", async () => {
    const { id, fields } = await load();
    const other = { ...fields, document_type_code: "OTHER", groups: [], missing: [] };
    render(
      <Providers>
        <FieldReview documentId={id} fields={other} readOnlyReason={null} ai={false} mode="viewer" activeId={null} onActive={() => {}} />
      </Providers>,
    );
    expect(screen.getByText("This document type has no key fields for manual entry.")).toBeVisible();
  });

  it("puts the fields to check first and confirms the active one with Enter", async () => {
    const { id, fields } = await load();
    const queue = reviewQueue(allFields(fields));
    const first = queue[0];
    expect(first.status).toBe("needs_review");
    let active: string | null = fieldId(first);
    const view = render(
      <Providers>
        <FieldReview documentId={id} fields={fields} readOnlyReason={null} ai mode="review" activeId={active} onActive={(x) => (active = x)} />
      </Providers>,
    );
    expect(screen.getByRole("group", { name: "Key fields" })).toBeTruthy();
    expect(screen.getAllByText(/to check/i)[0]).toBeTruthy();
    act(() => {
      fireEvent.keyDown(window, { key: "Enter" });
    });
    await waitFor(async () => {
      const after = await documentsApi.fields(id);
      expect(allFields(after).find((f) => f.key === first.key)?.status).toBe("confirmed");
    });
    view.unmount();
  });

  it("moves with J and K, and corrects with E", async () => {
    const { id, fields } = await load();
    const queue = reviewQueue(allFields(fields));
    let active: string | null = fieldId(queue[0]);
    const view = render(
      <Providers>
        <FieldReview documentId={id} fields={fields} readOnlyReason={null} ai mode="review" activeId={active} onActive={(x) => (active = x)} />
      </Providers>,
    );
    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });
    expect(active).toBe(fieldId(queue[1]));
    view.rerender(
      <Providers>
        <FieldReview documentId={id} fields={fields} readOnlyReason={null} ai mode="review" activeId={active} onActive={(x) => (active = x)} />
      </Providers>,
    );
    act(() => {
      fireEvent.keyDown(window, { key: "k" });
    });
    expect(active).toBe(fieldId(queue[0]));
    view.unmount();
  });

  it("is read-only with the reason when the document can't change, and hides AI provenance when reading is off", async () => {
    const { id, fields } = await load();
    render(
      <Providers>
        <FieldReview documentId={id} fields={fields} readOnlyReason="This document is finalised." ai={false} mode="viewer" activeId={null} onActive={() => {}} />
      </Providers>,
    );
    expect(screen.getByText("This document is finalised.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /^Confirm / })).toBeNull();
    expect(screen.queryByText("Read by AI")).toBeNull();
  });
});

describe("FindingsList", () => {
  it("lists blocking findings first and says when everything is clear", () => {
    const { rerender } = render(
      <FindingsList
        findings={[
          { rule_key: "a", rule_name: "Weights agree", field_key: "goods.gross_weight", severity: "warning", explanation: "w", subject_source: null, suggested_fix: null },
          { rule_key: "b", rule_name: "Consignee as the LC requires", field_key: "consignee.text", severity: "blocking", explanation: "b", subject_source: "CI", suggested_fix: "Change it" },
        ]}
      />,
    );
    const items = screen.getAllByRole("listitem");
    expect(items[0].textContent).toContain("Consignee as the LC requires");
    expect(items[0].textContent).toContain("Suggested fix: Change it");
    rerender(<FindingsList findings={[]} />);
    expect(screen.getByText("The document check found nothing to fix.")).toBeTruthy();
  });
});

describe("document HTML on paper", () => {
  it("keeps the layout and styles but nothing that runs", async () => {
    const { cleanDocumentHtml } = await import("../shared");
    const out = cleanDocumentHtml(
      `<!doctype html><html lang="ar" dir="rtl"><head><style>body{font:13px serif}h1{color:red}</style><script>alert(1)</script></head><body><h1 onclick="x()">Fatura</h1><a href="javascript:alert(2)">x</a><img src="x" onerror="y()"><iframe src="https://example.com"></iframe></body></html>`,
    );
    expect(out).toContain("<h1>Fatura</h1>");
    expect(out).toContain(".paper-body{font:13px serif}");
    expect(out).toContain('dir="rtl"');
    expect(out).not.toMatch(/script|onclick|onerror|javascript:|iframe/i);
  });
});
