import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { APPROVAL_IDS, BANK_CHASE_INVOICE_ID } from "@/lib/api/approvals/mock/fixtures";
import { getApproval } from "@/lib/api/approvals/mock/state";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NextStepsPanel } from "../next-steps";

// #367 AC5: a next step that waits on the bank says so, and its approval link opens the proposal like any other.

vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiEnabled: () => ({ loading: false, enabled: true, reason: null }) }));

const json = (body: unknown) => new Response(JSON.stringify(body), { status: 200, headers: { "content-type": "application/json" } });
const item = (key: string, o: Record<string, unknown> = {}) => ({
  key, title: `Step ${key}`, state: "open", deadline: null, depends_on: [], desk: "collections", desk_name: "Collections desk", approval_id: null, task_id: null, scheduled_for: null, done_at: null, next_action: null,
  proposed_by_desk: false, decided_by_name: null, priority: 10, provenance: "deterministic", provenance_label: "Rule", state_label: "Open", waiting_on: null, ...o,
});
const stub = (items: unknown[]) =>
  vi.stubGlobal("fetch", vi.fn(async () => json({ subject_type: "invoice", subject_id: "i1", ai_planning: true, generated_at: "2026-12-11T10:00:00Z", items })));
const panel = (id = "i1") =>
  render(
    <Providers>
      <NextStepsPanel subjectType="invoice" subjectId={id} />
    </Providers>,
  );

beforeEach(() => setCurrentDemo("demo_owner"));
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("next steps waiting on the bank (#367)", () => {
  it("ac5_http_waiting_on_bank_reads_waiting_on_the_bank_and_links_the_proposal", async () => {
    setApiMode("http");
    stub([
      item("bank_advice_missing:p1:1", { title: "Inward remittance message (IRM) not received yet for USD 18,355.00 paid on 4 Dec 2026 against INV-26-0112", state: "waiting_for_you", waiting_on: "bank", approval_id: "ap-1" }),
      item("other", { waiting_on: "customs" }),
      item("pers", { waiting_on: "person" }),
      item("plain"),
    ]);
    panel();
    expect(await screen.findByText("Waiting on the bank")).toBeTruthy();
    // The title is the server's, unchanged.
    expect(screen.getByText(/Inward remittance message \(IRM\) not received yet for USD 18,355.00/)).toBeTruthy();
    expect(screen.getByRole("link", { name: /Open to decide/ }).getAttribute("href")).toBe("/approvals?id=ap-1");
    // B1: a labelled value (person) reads its own label; an unknown code and an item without one show no line.
    expect(screen.getByText("Waiting on a person")).toBeTruthy();
    expect(screen.queryByText(/customs/i)).toBeNull();
    expect(document.querySelector('[data-plan-item$="other"]')?.querySelector("[data-waiting-on]") ?? null).toBeNull();
    expect(document.querySelectorAll("[data-waiting-on]")).toHaveLength(2);
    expect(document.querySelector('[data-plan-item$="plain"]')?.querySelector("[data-waiting-on]") ?? null).toBeNull();
  });

  it("ac5_the_panel_is_the_invoice_next_steps_anchor", async () => {
    setApiMode("http");
    stub([item("a")]);
    panel();
    await waitFor(() => expect(document.getElementById("next-steps")).not.toBeNull());
  });

  it("ac5_mock_the_collections_fixture_waits_on_the_bank_and_its_proposal_exists", async () => {
    setApiMode("mock");
    panel(BANK_CHASE_INVOICE_ID);
    expect(await screen.findByText("Waiting on the bank")).toBeTruthy();
    expect(screen.getByText(/Inward remittance message \(IRM\) not received yet for USD 18,900.00 paid on \d{1,2} \w{3} \d{4} against INV-2026-0144/)).toBeTruthy();
    const link = screen.getByRole("link", { name: /Open to decide/ });
    expect(link.getAttribute("href")).toBe(`/approvals?id=${APPROVAL_IDS.bankAdvice}`);
    const approval = getApproval(APPROVAL_IDS.bankAdvice);
    expect(approval).toMatchObject({ action_type: "send_message", status: "pending" });
  });
});
