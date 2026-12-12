/**
 * The money demo workspace, built by running the mock's own operations (as the system, with past dates) so every
 * balance, allocation, realisation stage and claim status is consistent by construction. Dates are relative to
 * today, so ageing buckets, countdowns and deadlines stay live.
 */
import { dayFromNow } from "@/lib/api/core/mock";
import { commissionAccrualFixtures, REP2_PARTY_ID } from "@/lib/api/commissions/fixtures";
import { addDays, dayKey } from "@/lib/dates";
import * as D from "../decimal";
import { INVOICE_NOTE_KIND_LABELS, INVOICE_NOTE_STATUS_LABELS } from "../copy";
import {
  allocatePayment,
  allocateIrm,
  asSystem,
  createIncentive,
  createInvoice,
  createIrm,
  createNote,
  db,
  draftReminder,
  emptyState,
  recordPayment,
  recordStage,
  setMoneySeeder,
  transitionInvoice,
  updateIncentive,
  withState,
  type MoneyState,
} from "./db";
import { BROKER_ID, KIND, SALES_ORDERS, SHIPMENTS, uid } from "./directory";

const day = (n: number) => dayFromNow(n);
const at = (n: number) => `${day(n)}T09:30:00.000Z`;

export function buildMoneySeed(): MoneyState {
  const s = emptyState();
  return withState(s, () =>
    asSystem(() => {
      const order = (n: number) => SALES_ORDERS[n - 1].id;
      const ship = (n: number) => SHIPMENTS[n - 1].id;
      const invoice = (o: number, opts: { issue: number; terms?: number; ship?: number; kind?: "commercial" | "proforma"; amount?: string; draft?: boolean; buyerRef?: string }) =>
        createInvoice(
          {
            sales_order_id: order(o),
            shipment_id: opts.ship ? ship(opts.ship) : null,
            kind: opts.kind ?? "commercial",
            amount: opts.amount ?? null,
            issue_date: day(opts.issue),
            payment_terms_days: opts.terms ?? null,
            buyer_reference: opts.buyerRef ?? null,
            draft: opts.draft ?? false,
          },
          { created_at: at(opts.issue) },
        );

      // ---------------------------------------------------------------- invoices
      const i141 = invoice(1, { issue: -75, terms: 45, ship: 1, buyerRef: "PO 4500-1187" }); // EUR, paid
      const i142 = invoice(2, { issue: -50, terms: 30, ship: 2, buyerRef: "ANT/PO/2611" }); // USD, part paid
      const i143 = invoice(3, { issue: -100, terms: 60, ship: 3 }); // USD, 31-60 late
      const i144 = invoice(4, { issue: -140, terms: 30, ship: 4 }); // USD, 90+ late
      const pi31 = invoice(5, { issue: -30, terms: 0, kind: "proforma", amount: "8000.00" }); // advance, paid
      invoice(5, { issue: -20, terms: 30, ship: 5, amount: "27780.00" }); // USD, LC-secured, current
      const i146 = invoice(6, { issue: -35, terms: 30, ship: 6, amount: "64000.00" }); // USD, paid with bank charges
      invoice(7, { issue: -10, terms: 60, ship: 7 }); // GBP, current
      invoice(8, { issue: -70, terms: 5, ship: 8 }); // JPY, 61-90 late, no reminder contact
      const i149 = invoice(9, { issue: -40, terms: 30, ship: 9 }); // EUR, credit note
      const i150 = invoice(6, { issue: -34, terms: 30, amount: "9500.00" }); // cancelled duplicate
      invoice(11, { issue: -2, terms: 3, ship: 10 }); // USD, due tomorrow: courtesy reminder
      const i152 = invoice(12, { issue: -200, terms: 30, ship: 11 }); // GBP, realised and certified
      invoice(10, { issue: 0, draft: true, buyerRef: "ANT/PO/2644" }); // AED draft

      transitionInvoice(i150.id, { to: "cancelled", reason: "Duplicate of INV-2026-0146" }, i150.version);
      createNote(i149.id, { kind: "credit", amount: "1200.00", tax_amount: null, reason: "Quality claim: 3 drums short-filled", note_date: day(-20) }, at(-20));
      createNote(i142.id, { kind: "debit", amount: "350.00", tax_amount: null, reason: "Courier charges for original documents", note_date: day(-30) }, at(-30));

      // ---------------------------------------------------------------- receipts and allocations
      const p1 = recordPayment(
        { amount: "48600.00", currency: "EUR", value_date: day(-28), payer_party_id: i141.customer_id, bank_reference: "SWIFT 2611RCH4471", remitter_text: "DEMO CHEMIE HANDEL GMBH INV-2026-0141", source: "manual" },
        at(-28),
      );
      allocatePayment(p1.id, { confidence: "0.99", lines: [{ invoice_id: i141.id, amount: "48600.00", bank_charges: "0" }] }, null, at(-28));

      const p2 = recordPayment(
        { amount: "20000.00", currency: "USD", value_date: day(-12), payer_party_id: i142.customer_id, bank_reference: "FT26318AN0921", remitter_text: "DEMO NOOR TRADING LLC PART PAYMENT", source: "advice_email" },
        at(-12),
      );
      allocatePayment(p2.id, { lines: [{ invoice_id: i142.id, amount: "20000.00", bank_charges: "0" }] }, null, at(-12));

      const p3 = recordPayment(
        {
          amount: "63955.00",
          currency: "USD",
          value_date: day(-3),
          payer_party_id: i146.customer_id,
          bank_reference: "CHIPS 0336-7781",
          remitter_text: "GREAT LAKES INDUSTRIAL SUPPLY INV 2026-0146",
          bank_charges: "45.00",
          converted_amount: D.convert("63955.00", "84.0100", "INR"),
          converted_currency: "INR",
          fx_rate: "84.0100",
          fx_rate_date: day(-8),
          source: "manual",
        },
        at(-3),
      );
      allocatePayment(p3.id, { confidence: "0.97", lines: [{ invoice_id: i146.id, amount: "63955.00", bank_charges: "45.00" }] }, null, at(-3));

      recordPayment(
        { amount: "18900.00", currency: "USD", value_date: day(-1), bank_reference: "UTR 26113300918", remitter_text: "SAVANNAH AGRO SUPPLIES LTD INV 0144", source: "statement_line" },
        at(-1),
      );

      const p5 = recordPayment(
        { amount: "8000.00", currency: "USD", value_date: day(-28), payer_party_id: pi31.customer_id, bank_reference: "MT103 VCB2611088", remitter_text: "MEKONG TEXTILES JSC ADVANCE PI", source: "manual" },
        at(-28),
      );
      allocatePayment(p5.id, { lines: [{ invoice_id: pi31.id, amount: "8000.00", bank_charges: "0" }] }, null, at(-28));

      recordPayment(
        { amount: "5000.00", currency: "EUR", value_date: day(-2), payer_party_id: uid(KIND.customer, 7), bank_reference: "BARC 26-55120", remitter_text: "THAMES VALLEY FOODS LTD ON ACCOUNT", source: "manual" },
        at(-2),
      );

      const p8 = recordPayment(
        {
          amount: "15000.00",
          currency: "GBP",
          value_date: day(-170),
          payer_party_id: i152.customer_id,
          bank_reference: "BARC 26-11873",
          remitter_text: "THAMES VALLEY FOODS INV 2026-0152",
          converted_amount: D.convert("15000.00", "105.6000", "INR"),
          converted_currency: "INR",
          fx_rate: "105.6000",
          fx_rate_date: day(-170),
          source: "manual",
        },
        at(-170),
      );
      allocatePayment(p8.id, { lines: [{ invoice_id: i152.id, amount: "15000.00", bank_charges: "0" }] }, null, at(-170));

      // ---------------------------------------------------------------- realisation stages
      const realisationOf = (invoiceId: string) => db().realisations.find((r) => r.invoice_id === invoiceId)!;
      recordStage(realisationOf(i141.id).id, { stage: "bank_advice", reference: "IRM0026118871", occurred_on: day(-20) });
      const r152 = realisationOf(i152.id).id;
      recordStage(r152, { stage: "bank_advice", reference: "IRM0026051220", occurred_on: day(-165) });
      recordStage(r152, { stage: "ebrc_filed", reference: "EBRC-FILE-0412", occurred_on: day(-160) });
      recordStage(r152, { stage: "ebrc_issued", reference: "EBRC26HDFC000412", occurred_on: day(-150) });

      // ---------------------------------------------------------------- inward remittances
      const irm1 = createIrm(
        { reference: "IRM0026118871", amount: "48600.00", currency: "EUR", remittance_date: day(-27), bank_code: "HDFC0000060", branch_code: "0510005", purpose_code: "P0102", remitter_name: "Demo Chemie Handel GmbH", remitter_country: "DE", payment_id: p1.id },
        at(-27),
      );
      allocateIrm(irm1.id, { lines: [{ invoice_id: i141.id, amount: "48600.00" }] }, undefined, at(-26));
      createIrm(
        { reference: "IRM0026133104", amount: "63955.00", currency: "USD", remittance_date: day(-2), bank_code: "HDFC0000060", branch_code: "0510005", purpose_code: "P0102", remitter_name: "Demo Great Lakes Industrial Supply Inc.", remitter_country: "US", payment_id: p3.id },
        at(-2),
      );
      const irm3 = createIrm(
        { reference: "IRM0026051220", amount: "15000.00", currency: "GBP", remittance_date: day(-168), bank_code: "ICIC0000104", branch_code: "6390007", purpose_code: "P0102", remitter_name: "Demo Thames Valley Foods Ltd", remitter_country: "GB", payment_id: p8.id },
        at(-168),
      );
      allocateIrm(irm3.id, { lines: [{ invoice_id: i152.id, amount: "15000.00" }] }, undefined, at(-166));
      const irm4 = createIrm(
        { reference: "IRM0026129977", amount: "20000.00", currency: "USD", remittance_date: day(-11), bank_code: "HDFC0000060", branch_code: "0510005", purpose_code: "P0102", remitter_name: "Demo Noor Trading LLC", remitter_country: "AE", payment_id: p2.id },
        at(-11),
      );
      allocateIrm(irm4.id, { lines: [{ invoice_id: i142.id, amount: "12000.00" }] }, undefined, at(-10));

      // ---------------------------------------------------------------- certificates
      db().certificates.push(
        {
          id: uid(KIND.certificate, 1),
          name: "e-BRC",
          number: "EBRC26HDFC000412",
          issued_on: day(-150),
          declaration_ref: SHIPMENTS[10].declaration_ref,
          declaration_date: SHIPMENTS[10].declaration_date,
          port_code: SHIPMENTS[10].port_code,
          bill_ref: "INV-2026-0152",
          currency: "GBP",
          realised_amount: "15000.00",
          realised_on: day(-170),
          source: "manual",
          status: "active",
          status_label: "Active",
          match_status: "matched",
          match_label: "Matched",
          match_note: null,
          match_note_label: null,
          realisation_ids: [r152],
          pack_code: "IN",
          utilisation: null,
          created_at: at(-150),
        },
        {
          id: uid(KIND.certificate, 2),
          name: "e-BRC",
          number: "EBRC26ICIC000977",
          issued_on: day(-6),
          declaration_ref: "7338599",
          declaration_date: day(-120),
          port_code: "INNSA1",
          bill_ref: "INV-2025-0977",
          currency: "USD",
          realised_amount: "9870.00",
          realised_on: day(-9),
          source: "import",
          status: "active",
          status_label: "Active",
          match_status: "unmatched",
          match_label: "Not matched yet",
          match_note: "no_record",
          match_note_label: "No open realisation has this shipping bill or invoice number in USD.",
          realisation_ids: [],
          pack_code: "IN",
          utilisation: null,
          created_at: at(-6),
        },
      );

      // ---------------------------------------------------------------- reminders (approved in the past; one waiting)
      draftReminder(i143.id, day(-30));
      draftReminder(i144.id, day(-100));
      draftReminder(i144.id, day(-85));
      draftReminder(i144.id, day(-60));
      const waiting = draftReminder(i142.id, day(-5));
      const rec = db().reminders.find((r) => r.approval_id === waiting.approval_id)!;
      rec.approval_status = "pending";

      // ---------------------------------------------------------------- incentive claims (India pack programmes)
      createIncentive({ programme_code: "RODTEP", shipment_id: ship(1), currency: "INR", expected_amount: "87480.00", claim_deadline: day(290) }, at(-70));
      createIncentive({ programme_code: "DBK", shipment_id: ship(1), currency: "INR", expected_amount: "41310.00", broker_party_id: BROKER_ID }, at(-70));
      createIncentive({ programme_code: "IGST_REFUND", shipment_id: ship(3), currency: "INR", expected_amount: "62880.00" }, at(-95));
      const c6 = createIncentive({ programme_code: "RODTEP", shipment_id: ship(6), currency: "INR", expected_amount: "115200.00", claim_deadline: day(330) }, at(-30));
      updateIncentive(c6.id, { status: "claimed", claimed_amount: "115200.00" }, c6.version);
      // One claim whose amount the backend copied from the recorded shipping bill (#703): source "declaration".
      const c6rec = db().incentives.find((x) => x.id === c6.id)!;
      c6rec.claimed_amount_source = "declaration";
      c6rec.declaration_ref ??= "4821937";
      c6rec.declaration_date ??= day(-28);
      const c11 = createIncentive({ programme_code: "RODTEP", shipment_id: ship(11), currency: "INR", expected_amount: "27000.00" }, at(-190));
      const c11a = updateIncentive(c11.id, { status: "claimed", claimed_amount: "27000.00" }, c11.version);
      const c11b = updateIncentive(c11.id, { status: "sanctioned", scrip_ref: "RODTEP-SCRIP-2026-000814" }, c11a.version);
      updateIncentive(c11.id, { status: "received", received_amount: "26850.00" }, c11b.version);
      const d11 = createIncentive({ programme_code: "DBK", shipment_id: ship(11), currency: "INR", expected_amount: "19800.00" }, at(-190));
      const d11a = updateIncentive(d11.id, { status: "claimed", claimed_amount: "19800.00" }, d11.version);
      updateIncentive(d11.id, { status: "sanctioned" }, d11a.version);
      createIncentive({ programme_code: "RODTEP", shipment_id: ship(8), currency: "INR", expected_amount: "18400.00" }, at(-65));

      seedCommissionInvoices();

      return s;
    }),
  );
}

/**
 * The invoices (and the credit note) that the commissions fixtures link to (#539), so "Reversed by credit note
 * CN-26-0004" opens a real invoice in mock and demo mode. Rows earned on a payment (`payment_allocated`) are paid by
 * one receipt each, issued 30 days before the accrual; rows earned on the invoice (`invoice_finalised`) stay open.
 * The invoice's amount is the accrual's basis amount, and the credit note is the reversing row's basis amount.
 * They carry no sales order: the demo's orders are fully invoiced already, so linking one would over-invoice it.
 */
function seedCommissionInvoices(): void {
  const rows = commissionAccrualFixtures();
  const seen = new Set<string>();
  for (const r of rows) {
    if (r.source_event === "credit_note" || seen.has(r.invoice_id)) continue;
    seen.add(r.invoice_id);
    const paid = r.source_event === "payment_allocated";
    const customerId = uid(KIND.customer, r.agent_id === REP2_PARTY_ID ? 1 : 2);
    const total = D.roundMoney(r.basis_amount ?? "0", r.currency);
    const accrued = dayKey(r.created_at);
    const issue = paid ? addDays(accrued, -30) : accrued;
    const reversal = rows.find((x) => x.invoice_id === r.invoice_id && x.reversed_by_note_id);
    const credited = reversal ? D.roundMoney(D.sub("0", reversal.basis_amount ?? "0"), r.currency) : "0";
    const issuedAt = `${issue}T09:30:00.000Z`;
    db().invoices.push({
      id: r.invoice_id,
      ref: r.invoice_number,
      kind: "commercial",
      status: "open",
      customer_id: customerId,
      sales_order_id: null,
      shipment_id: null,
      currency: r.currency,
      total,
      credited,
      debited: "0",
      settled: "0",
      issue_date: issue,
      due_date: addDays(issue, 30),
      payment_terms_days: 30,
      buyer_reference: null,
      pi_number: null,
      notes: null,
      finalized_at: issuedAt,
      cancel_reason: null,
      settled_on: null,
      expected_payment_date: null,
      created_at: issuedAt,
      version: 1,
    });
    if (reversal?.reversed_by_note_id) {
      db().notes.push({
        id: reversal.reversed_by_note_id,
        invoice_id: r.invoice_id,
        kind: "credit",
        kind_label: INVOICE_NOTE_KIND_LABELS.credit,
        ref: reversal.reversed_by_note_number!,
        status: "issued",
        status_label: INVOICE_NOTE_STATUS_LABELS.issued,
        note_date: dayKey(reversal.created_at),
        currency: r.currency,
        amount: credited,
        tax_amount: null,
        reason: "Quality claim: short shipment",
        cancel_reason: null,
        cancelled_at: null,
        created_at: reversal.created_at,
        version: 1,
      });
    }
    if (paid) {
      const received = D.sub(total, credited);
      const pay = recordPayment(
        { amount: received, currency: r.currency, value_date: accrued, payer_party_id: customerId, bank_reference: `COMM-${r.invoice_number}`, remitter_text: r.invoice_number, source: "manual" },
        r.created_at,
      );
      allocatePayment(pay.id, { lines: [{ invoice_id: r.invoice_id, amount: received, bank_charges: "0" }] }, null, r.created_at);
    }
  }
}

setMoneySeeder(buildMoneySeed);
