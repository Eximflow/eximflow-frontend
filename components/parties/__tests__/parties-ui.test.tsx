import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

const nav = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: nav.push, refresh: vi.fn() }),
  usePathname: () => "/parties",
}));
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ApiError, setApiMode } from "@/lib/api/core";
import { createTranslator } from "next-intl";
import en from "@/messages/en/parties.json";
import { setCurrentDemo } from "@/lib/auth/demo";
import { partiesApi, resetPartiesMock } from "@/lib/api/parties";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { communicationLog } from "@/lib/api/parties/mock/communication";
import { partyBodyFrom, partyCheck, remapServerErrors } from "../new-party-drawer";
import { OTHER_FIELD, shortType, taxField, taxIdsFromValues, valuesFromTaxIds } from "../registrations";
import { whenText, documentName } from "../party-documents";
import { toLinkedRow } from "../linked-records";
import { FormDrawer, RoleChips, issuesToErrors, type PartiesT } from "../shared";
import type { FieldSpec } from "@/components/patterns";

const t = createTranslator({ locale: "en", messages: { parties: en }, namespace: "parties" }) as unknown as PartiesT;

beforeEach(() => {
  setApiMode("mock");
  resetPartiesMock();
});
afterEach(() => {
  setCurrentDemo("demo_owner");
  setApiMode(null);
});

describe("catalogue", () => {
  it("every literal t() key used by the screens exists in parties.json", () => {
    const dir = join(process.cwd(), "components/parties");
    const files = readdirSync(dir).filter((f) => f.endsWith(".tsx") || f.endsWith(".ts"));
    const keys = new Set<string>();
    for (const f of files) for (const m of readFileSync(join(dir, f), "utf8").matchAll(/\bt\("([a-zA-Z0-9_.]+)"/g)) keys.add(m[1]);
    const has = (k: string) => k.split(".").reduce<unknown>((o, p) => (o && typeof o === "object" ? (o as Record<string, unknown>)[p] : undefined), en) !== undefined;
    expect([...keys].filter((k) => !has(k))).toEqual([]);
    expect(keys.size).toBeGreaterThan(300);
  });
});

describe("registrations (PackForm values)", () => {
  it("round-trips a party's ids through form values, unknown types going to Other", () => {
    const values = valuesFromTaxIds("DE", [
      { type: "VAT", value: "DE811204550" },
      { type: "EORI", value: "DE4471120098" },
      { type: "CNPJ", value: "12345678000195" },
    ]);
    expect(values[taxField("VAT")]).toBe("DE811204550");
    expect(values[OTHER_FIELD]).toBe("12345678000195");
    expect(taxIdsFromValues({ ...values, [taxField("EORI")]: " de 4471 120098 " })).toEqual([
      { type: "VAT", value: "DE811204550" },
      { type: "EORI", value: "DE4471120098" },
      { type: "OTHER", value: "12345678000195" },
    ]);
  });

  it("shortens long type codes for labels", () => {
    expect(shortType("VAT")).toBe("VAT");
    expect(shortType("GSTIN")).toBe("GSTIN");
    expect(shortType("CORPORATE_NUMBER")).toBe("Corporate number");
  });
});

describe("party form", () => {
  const fields: FieldSpec[] = [
    { name: "legal_name", label: "Legal name", type: "text" },
    { name: taxField("VAT"), label: "VAT", type: "text" },
    { name: taxField("EORI"), label: "EORI", type: "text" },
  ];

  it("builds the API body: roles, domains, ids from the current country's fields only", () => {
    const body = partyBodyFrom(
      { legal_name: "  Demo Harbour Lights GmbH ", roles: "customer,consignee", country: "de", [taxField("VAT")]: "DE811204550", "tax:GSTIN": "24AAKCG4821Q1Z6", email_domains: "@harbour.example, www.lights.example", payment_terms_days: "45" },
      fields,
    );
    expect(body.legal_name).toBe("Demo Harbour Lights GmbH");
    expect(body.roles).toEqual(["customer", "consignee"]);
    expect(body.country).toBe("DE");
    expect(body.tax_ids).toEqual([{ type: "VAT", value: "DE811204550" }]);
    expect(body.email_domains).toEqual(["harbour.example", "lights.example"]);
    expect(body.payment_terms_days).toBe(45);
  });

  it("puts a check-digit error on the VAT field and the pair rule on the credit limit", () => {
    const errs = partyCheck(t, { ...partyBodyFrom({ legal_name: "X", roles: "customer", country: "DE", [taxField("VAT")]: "DE136695988" }, fields), credit_limit_amount: "1000" }, "create");
    expect(errs[taxField("VAT")]).toMatch(/check digit/);
    expect(errs.credit_limit_amount).toBe("Set the credit limit amount and its currency together.");
  });

  it("maps a server 422 on tax_ids.N to that registration's field", () => {
    const body = partyBodyFrom({ legal_name: "X", roles: "customer", country: "DE", [taxField("EORI")]: "DE1" }, fields);
    const err = new ApiError({ title: "Unprocessable", status: 422, errors: [{ loc: ["body", "tax_ids", 0, "value"], msg: "Bad EORI" }] });
    const mapped = remapServerErrors(err, body) as ApiError;
    expect(mapped.fieldErrors).toEqual({ [taxField("EORI")]: "Bad EORI" });
  });
});

describe("document rules", () => {
  it("says when a conditional rule applies, in plain words", () => {
    expect(whenText(t, "mandatory", {})).toBe("Always");
    expect(whenText(t, "conditional", { incoterms: ["CIF", "CIP"], transport_modes: ["sea"], lc_present: true })).toBe("Only for CIF, CIP · Sea · under an LC");
    expect(whenText(t, "conditional", { product_flags_any: ["dangerous_goods"] })).toBe("Only for dangerous goods goods");
    expect(documentName(t, "CI")).toBe("Commercial invoice");
    expect(documentName(t, "CI", "Invoice per lot")).toBe("Invoice per lot");
  });
});

describe("linked records", () => {
  it("reads a reference, title, status, date and money from any list item", () => {
    expect(toLinkedRow({ id: "so1", number: "SO-0233", status: "confirmed", order_date: "2026-11-30", total: { amount: "1200.00", currency: "EUR" } })).toEqual({
      id: "so1",
      ref: "SO-0233",
      title: null,
      status: "confirmed",
      at: "2026-11-30",
      money: { amount: "1200.00", currency: "EUR" },
    });
    expect(toLinkedRow({ id: "abcdef123456", amount: "50", currency: "USD" }).money).toEqual({ amount: "50", currency: "USD" });
  });
});

describe("communication log stand-in", () => {
  it("builds the log from the party's own contacts, newest first", () => {
    const log = communicationLog(PARTY_IDS["rhein-chemie"]);
    expect(log.length).toBeGreaterThanOrEqual(3);
    expect(log.some((e) => e.channel === "whatsapp" && e.from_name === "Katrin Weiss")).toBe(true);
    expect([...log].sort((a, b) => b.at.localeCompare(a.at))).toEqual(log);
    expect(communicationLog("missing")).toEqual([]);
  });
});

describe("components", () => {
  it("RoleChips collapses past the limit", () => {
    render(
      <Providers>
        <RoleChips roles={["freight_forwarder", "customs_broker", "trucker"]} max={1} />
      </Providers>,
    );
    expect(screen.getByText("Freight forwarder")).toBeTruthy();
    expect(screen.getByText("+2")).toBeTruthy();
  });

  it("FormDrawer runs the logic check, shows field errors and only then submits", async () => {
    let submitted: unknown = null;
    render(
      <Providers>
        <FormDrawer
          open
          onClose={() => undefined}
          screen="PTY-TEST"
          title="Add contact"
          fields={[{ name: "name", label: "Name", type: "text", required: true }]}
          initial={{}}
          check={(v) => issuesToErrors(v.name === "x" ? [{ field: "name", code: "short" }] : [], () => "Too short")}
          submitLabel="Add contact"
          onSubmit={async (v) => {
            submitted = v;
          }}
        />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => expect(screen.getByText(/Name/, { selector: "[role=alert]" })).toBeTruthy());
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "x" } });
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => expect(screen.getByText("Too short")).toBeTruthy());
    expect(submitted).toBeNull();
    fireEvent.change(screen.getByLabelText(/^Name/), { target: { value: "Lena Vogt" } });
    fireEvent.click(screen.getByRole("button", { name: "Add contact" }));
    await waitFor(() => expect(submitted).toEqual({ name: "Lena Vogt" }));
  });
});

describe("audit pass additions", () => {
  it("a party's Files and History mocks are party-shaped: KYC documents and real party fields", async () => {
    const { partyFiles, partyAudit } = await import("@/lib/api/parties/mock/subject-seeds");
    const subject = { type: "party" as const, id: PARTY_IDS["rhein-chemie"] };
    const files = partyFiles(subject, (name, mime, size, ago, extra) => ({ original_filename: name, mime_type: mime, size_bytes: size, ago, ...extra }) as never)!;
    const labels = files.map((f) => f.label);
    expect(labels).toContain("KYC form (signed)");
    expect(labels).toContain("VAT registration certificate");
    expect(files.find((f) => f.label === "VAT registration certificate")?.doc_number).toMatch(/^DE\d{9}$/);
    const trail = partyAudit(subject, (ago, actor, actor_type, action, summary, changes) => ({ ago, actor, actor_type, action, summary, diffs: changes }) as never)!;
    const fields = trail.flatMap((e) => e.diffs.map((d) => d.field));
    expect(fields).toContain("payment_terms_days");
    expect(fields).toContain("default_incoterm");
    // Bank numbers never appear in full in the history: only the masked tail.
    const bank = trail.flatMap((e) => e.diffs).find((d) => d.field.endsWith(".iban"));
    expect(String(bank?.new)).toMatch(/^••••\S{4}$/);
    expect(partyFiles({ type: "party", id: "nope" }, (() => ({})) as never)).toBeNull();
  });

  it("linked records skip an operation with no demo data: count and a link, no loading state", async () => {
    const { LinkedRecords } = await import("../linked-records");
    render(
      <Providers>
        <LinkedRecords title="Sales orders" count={3} op="list_sales_orders" init={{ query: { customer_id: "p1" } }} listHref="/sales/orders?customer_id=p1" hrefOf={(r) => `/sales/orders/${r.id}`} emptyText="No sales orders" />
      </Providers>,
    );
    const link = screen.getByRole("link", { name: /3 open: see the list/ });
    expect(link.getAttribute("href")).toBe("/sales/orders?customer_id=p1");
    expect(document.querySelector("[data-slot=skeleton], .animate-pulse")).toBeNull();
  });

  it("merge offers the likely duplicate of this record and picks it on click", async () => {
    const { MergeDialog } = await import("../merge-dialog");
    render(
      <Providers>
        <MergeDialog open onClose={() => undefined} survivorId={PARTY_IDS["rhein-chemie"]} />
      </Providers>,
    );
    const pick = await screen.findByRole("button", { name: /Demo-Chemie Handels GmbH.*Same registration number/ }, { timeout: 4000 });
    fireEvent.click(pick);
    await waitFor(() => expect(screen.getByRole("button", { name: /^Merge Demo-Chemie Handels GmbH into Demo Chemie$/ })).toBeTruthy(), { timeout: 4000 });
  });

  it("PTY-09 previews what moves, then merges and opens the surviving party", async () => {
    const { MergeDialog } = await import("../merge-dialog");
    nav.push.mockClear();
    render(
      <Providers>
        <MergeDialog open onClose={() => undefined} survivorId={PARTY_IDS["rhein-chemie"]} duplicateId={PARTY_IDS["dup-rhein"]} />
      </Providers>,
    );
    const moves = await screen.findByTestId("merge-moves", undefined, { timeout: 4000 });
    expect(moves.textContent).toMatch(/Contacts/);
    const go = await screen.findByRole("button", { name: /^Merge .* into Demo Chemie$/ });
    await waitFor(() => expect((go as HTMLButtonElement).disabled).toBe(false), { timeout: 4000 });
    fireEvent.click(go);
    await waitFor(() => expect(nav.push).toHaveBeenCalledWith(`/parties/${PARTY_IDS["rhein-chemie"]}`), { timeout: 4000 });
  });

  it("PTY-11 the credit section shows the backend's exposure, the limits, and archives a limit", async () => {
    const { PartyTerms } = await import("../party-terms");
    setCurrentDemo("demo_finance");
    const party = await partiesApi.get(PARTY_IDS.savannah);
    render(
      <Providers>
        <PartyTerms party={party} readOnly={false} />
      </Providers>,
    );
    expect(await screen.findByText("Over the limit", undefined, { timeout: 4000 })).toBeTruthy();
    expect(screen.getByText("Shipped, not invoiced")).toBeTruthy();
    expect(await screen.findByText(/National export credit agency/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: /^Archive the \$250,000\.00 limit$/ }));
    fireEvent.click(await screen.findByRole("button", { name: /^Archive$/ }, { timeout: 4000 }));
    await waitFor(() => expect(screen.queryByText(/National export credit agency/)).toBeNull(), { timeout: 4000 });
  });

  it("PTY-11 editing a limit PATCHes without `source` (CreditLimitUpdate has none) and an overlap says what to do", async () => {
    const { PartyTerms } = await import("../party-terms");
    setCurrentDemo("demo_finance");
    const spy = vi.spyOn(partiesApi, "updateCreditLimit");
    const party = await partiesApi.get(PARTY_IDS.savannah);
    render(
      <Providers>
        <PartyTerms party={party} readOnly={false} />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: /^Change the \$250,000\.00 limit$/ }, { timeout: 4000 }));
    fireEvent.click(await screen.findByRole("button", { name: /^Save changes$/ }));
    await waitFor(() => expect(spy).toHaveBeenCalled(), { timeout: 4000 });
    expect(spy.mock.calls[0][2]).not.toHaveProperty("source");
    expect(spy.mock.calls[0][2]).toMatchObject({ amount: "250000.00", currency: "USD" });
    spy.mockRestore();
    // A new limit from the same source for dates the live one covers: refused with a plain next step.
    fireEvent.click(screen.getByRole("button", { name: /^Set credit limit$/ }));
    const dialog = await screen.findByRole("dialog", { name: "Set credit limit" });
    fireEvent.change(within(dialog).getByRole("textbox", { name: /^Amount/ }), { target: { value: "400000" } });
    fireEvent.change(within(dialog).getByLabelText(/^Set by/), { target: { value: "credit_insurer" } });
    fireEvent.change(await within(dialog).findByLabelText(/^Insurer/), { target: { value: "Some insurer" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Set credit limit" }));
    expect(await within(dialog).findByText(/End the current limit first/, undefined, { timeout: 4000 })).toBeTruthy();
  });
});
