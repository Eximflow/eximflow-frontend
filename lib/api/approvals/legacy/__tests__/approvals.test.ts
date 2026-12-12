import { beforeEach, describe, expect, it } from "vitest";
import { ApiError } from "@/lib/api/core";
import { approvalsApi } from "@/lib/api/approvals/legacy";
import { autonomyEligibility, matchesFilter, nextAfter } from "@/lib/api/approvals/legacy/policy";
import { approveMock, autonomyPoliciesMock, createCorrectionRequestMock, getApprovalMock, listApprovalsMock, rejectMock, resetApprovalsMock } from "@/lib/api/approvals/legacy/mock-state";
import type { CorrectionRequestInput } from "@/lib/api/approvals/legacy/types";

beforeEach(() => resetApprovalsMock());

describe("approvals mock", () => {
  it("serves the five pending suggestions from the design, BL corrections first", async () => {
    const q = await approvalsApi.list();
    expect(q.items.map((a) => a.title)).toEqual([
      "Request BL corrections",
      "Chase DG declaration",
      "Chase COA + certificate of origin",
      "Choose freight for Savannah",
      "Balance payment reminder",
    ]);
    expect(q.auto_approved_today).toBe(41);
  });

  it("approve removes the item from the pending queue and stores the edits", () => {
    approveMock("apr-dg-0418", { edits: { body: "Hi Ravi, please confirm the DG declaration today." } });
    expect(listApprovalsMock().items.some((a) => a.id === "apr-dg-0418")).toBe(false);
    const a = getApprovalMock("apr-dg-0418");
    expect(a.status).toBe("approved");
    expect(a.edits).toEqual({ body: "Hi Ravi, please confirm the DG declaration today." });
    expect(a.payload).toMatchObject({ kind: "message", body: "Hi Ravi, please confirm the DG declaration today." });
  });

  it("cannot approve twice", () => {
    approveMock("apr-bl-0409");
    expect(() => approveMock("apr-bl-0409")).toThrow(ApiError);
  });

  it("rejects an invalid quote choice", () => {
    expect(() => approveMock("apr-frt-0421", { edits: { option_index: 7 } })).toThrow(/not part of this approval/);
    approveMock("apr-frt-0421", { edits: { option_index: 1 } });
    expect(getApprovalMock("apr-frt-0421").edits).toEqual({ option_index: 1 });
  });

  it("allow_similar creates a policy, but never for money", () => {
    approveMock("apr-bl-0409", { allow_similar: true });
    expect(autonomyPoliciesMock()).toHaveLength(1);
    expect(() => approveMock("apr-pay-0384", { allow_similar: true })).toThrow(/money/);
    expect(getApprovalMock("apr-pay-0384").status).toBe("pending");
  });

  it("reject needs a reason", () => {
    expect(() => rejectMock("apr-coa-0415", "  ")).toThrow(/Say why/);
    const a = rejectMock("apr-coa-0415", "Supplier already confirmed by phone");
    expect(a.status).toBe("rejected");
    expect(a.reject_reason).toBe("Supplier already confirmed by phone");
  });

  it("unknown id is a 404", async () => {
    await expect(approvalsApi.get("apr-nope")).rejects.toMatchObject({ status: 404 });
  });

  it("a correction request from Document review replaces the pending draft for the same document", () => {
    const input: CorrectionRequestInput = {
      document_id: "doc-bl-0409",
      document_title: "BL draft v2",
      document_reference: "EGLV 0904 1187 2215",
      next_version_label: "v3",
      shipment_ref: "EXP-0409",
      recipient: { name: "Demo BlueWave Logistics", short_name: "Demo BlueWave Logistics", recipient_class: "forwarder" },
      source_line: "BL draft v2 arrived from Evergreen via BlueWave at 09:12.",
      corrections: ["Consignee: DEMO TEXTILE CO., LTD.", "HS code: 5205.23 (not 5205.24)"],
      accepted: ["Notify party: HANJIN CUSTOMS SERVICE, BUSAN"],
      dismissed: [],
      confidence: 0.98,
      sender_name: "Priya",
      company_name: "Demo Exports",
    };
    const a = createCorrectionRequestMock(input);
    const items = listApprovalsMock().items;
    expect(items[0].id).toBe(a.id);
    expect(items.filter((x) => x.document_id === "doc-bl-0409")).toHaveLength(1);
    expect(items).toHaveLength(5);
    expect(a.title).toBe("Request 2 corrections");
    expect(a.payload).toMatchObject({ kind: "message", subject: "EXP-0409 · BL draft v2 · 2 corrections" });
    if (a.payload.kind === "message") {
      expect(a.payload.body).toContain("1. Consignee: DEMO TEXTILE CO., LTD.\n2. HS code: 5205.23 (not 5205.24)");
      expect(a.payload.body).not.toContain("HANJIN");
    }
    expect(a.reasoning.reasoning).toBe("You reviewed the findings: 2 to correct, 1 accepted as is.");
  });
});

describe("approval policy", () => {
  const msg = { action_type: "send_message" as const, risk_flags: [] };

  it("owners and admins can allow routine messages", () => {
    expect(autonomyEligibility(msg, "owner")).toEqual({ allowed: true });
    expect(autonomyEligibility(msg, "admin")).toEqual({ allowed: true });
    expect(autonomyEligibility(msg, "ops")).toMatchObject({ allowed: false, reason: expect.stringMatching(/owner or admin/) });
  });

  it("never offers money, bank details, first contact or government filings", () => {
    expect(autonomyEligibility({ action_type: "payment_reminder", risk_flags: [] }, "owner").allowed).toBe(false);
    expect(autonomyEligibility({ action_type: "book_freight", risk_flags: [] }, "owner").allowed).toBe(false);
    expect(autonomyEligibility({ action_type: "bank_detail_change", risk_flags: [] }, "owner")).toMatchObject({ reason: expect.stringMatching(/Bank detail/) });
    expect(autonomyEligibility({ action_type: "government_filing", risk_flags: [] }, "owner")).toMatchObject({ reason: expect.stringMatching(/Government/) });
    expect(autonomyEligibility({ action_type: "send_message", risk_flags: ["first_contact"] }, "owner")).toMatchObject({ reason: expect.stringMatching(/new recipient/) });
  });

  it("filters and next selection", () => {
    const items = listApprovalsMock().items;
    expect(items.filter((a) => matchesFilter(a, "deadline"))).toHaveLength(3);
    expect(items.filter((a) => matchesFilter(a, "money")).map((a) => a.id)).toEqual(["apr-pay-0384"]);
    expect(items.filter((a) => matchesFilter(a, "decision")).map((a) => a.id)).toEqual(["apr-frt-0421"]);
    expect(nextAfter(items, "apr-bl-0409")).toBe("apr-dg-0418");
    expect(nextAfter(items, "apr-pay-0384")).toBe("apr-frt-0421");
    expect(nextAfter(items.slice(0, 1), "apr-bl-0409")).toBeNull();
  });
});
