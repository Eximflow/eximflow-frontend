import { describe, expect, it, vi } from "vitest";
import { fireEvent, render, screen, within } from "@testing-library/react";
import "@/components/ui/__tests__/helpers";
import { Providers } from "@/components/ui/__tests__/helpers";
import { APPROVAL_IDS } from "@/lib/api/approvals";
import { getApproval } from "@/lib/api/approvals/mock/state";
import { limitsFixture } from "@/lib/api/approvals/mock/fixtures";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { ApprovalDetail, type Actor } from "../approvals/approval-detail";
import { RejectDialog } from "../approvals/dialogs";
import { subjectFromPath } from "../activity/activity-feed";

const actor = (role: keyof typeof ROLE_PERMISSIONS): Actor => ({ id: null, role, permissions: ROLE_PERMISSIONS[role], limit: null });

function renderDetail(id: string, a: Actor, extra: Partial<Parameters<typeof ApprovalDetail>[0]> = {}) {
  const approval = getApproval(id);
  const props = {
    approval,
    actor: a,
    limits: limitsFixture(),
    aiOn: true,
    now: Date.now(),
    editing: false,
    draft: null,
    onDraft: vi.fn(),
    onToggleEdit: vi.fn(),
    allowSimilar: false,
    onAllowSimilar: vi.fn(),
    onApprove: vi.fn(),
    onReject: vi.fn(),
    personName: () => null,
    ...extra,
  };
  render(
    <Providers>
      <ApprovalDetail {...props} />
    </Providers>,
  );
  return props;
}

describe("AI-03 approval detail", () => {
  it("shows what will happen, why, and approves with the verb that names the outcome", () => {
    const p = renderDetail(APPROVAL_IDS.blCorrection, actor("owner"));
    expect(screen.getByRole("heading", { name: /Request BL corrections for EXP-0418/ })).toBeInTheDocument();
    expect(screen.getByText("If you approve")).toBeInTheDocument();
    expect(screen.getByText(/Suggested by AI · Documentation desk/)).toBeInTheDocument();
    fireEvent.click(screen.getByTestId("approve"));
    expect(p.onApprove).toHaveBeenCalled();
  });

  it("keeps the LC amendment from an operations person above their limit, and lets finance approve it", () => {
    renderDetail(APPROVAL_IDS.lcAmendment, actor("operations"));
    expect(screen.getAllByText(/Above your approval limit/).length).toBeGreaterThan(0);
    expect(screen.queryByTestId("approve")).toBeNull();
  });

  it("lets finance approve the LC amendment within its limit", () => {
    renderDetail(APPROVAL_IDS.lcAmendment, actor("finance"));
    expect(screen.getByTestId("approve")).toBeInTheDocument();
  });

  it("blocks the Osaka reply until the link is edited out", () => {
    renderDetail(APPROVAL_IDS.osakaLink, actor("owner"));
    expect(screen.queryByTestId("approve")).toBeNull();
    expect(screen.getAllByText(/Edit the message first|outbound check/i).length).toBeGreaterThan(0);
  });

  it("is read-only for a viewer", () => {
    renderDetail(APPROVAL_IDS.blCorrection, actor("viewer"));
    expect(screen.queryByTestId("approve")).toBeNull();
    expect(screen.queryByRole("button", { name: /Reject/ })).toBeNull();
  });

  it("offers Allow similar only to owners and admins, on items that can run on their own", () => {
    renderDetail(APPROVAL_IDS.vgmWhatsapp, actor("owner"));
    expect(screen.getByLabelText(/Allow similar to run on its own/)).toBeInTheDocument();
  });

  it("hides AI badges and Allow similar with AI off", () => {
    renderDetail(APPROVAL_IDS.vgmWhatsapp, actor("owner"), { aiOn: false });
    expect(screen.queryByLabelText(/Allow similar/)).toBeNull();
    expect(screen.queryByText(/Suggested by AI/)).toBeNull();
  });
});

describe("AI-03 report wrong (action placement)", () => {
  it("offers 'This was wrong' on an automatic item", () => {
    renderDetail(APPROVAL_IDS.autoSent, actor("owner"));
    expect(screen.getByRole("button", { name: "This was wrong" })).toBeInTheDocument();
  });

  it("does not offer it on an item a person approved", () => {
    renderDetail(APPROVAL_IDS.approvedPriya, actor("owner"));
    expect(screen.queryByRole("button", { name: "This was wrong" })).toBeNull();
  });

  it("does not offer it on a pending one", () => {
    renderDetail(APPROVAL_IDS.blCorrection, actor("owner"));
    expect(getApproval(APPROVAL_IDS.blCorrection).status).toBe("pending");
    expect(screen.queryByRole("button", { name: "This was wrong" })).toBeNull();
  });
});

describe("AI-04 reject dialog", () => {
  it("needs a reason and explains what a critical reason code does", () => {
    const onReject = vi.fn();
    render(
      <Providers>
        <RejectDialog approval={getApproval(APPROVAL_IDS.paymentReminder)} open onClose={() => {}} onReject={onReject} />
      </Providers>,
    );
    fireEvent.click(screen.getByRole("button", { name: /Reject suggestion/ }));
    expect(onReject).not.toHaveBeenCalled();
    expect(screen.getByText("Say why, in a few words.")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "A fact is wrong" }));
    expect(screen.getByText(/This lowers similar actions to Always ask/)).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Why are you rejecting it/), { target: { value: "Already paid on Friday" } });
    fireEvent.click(screen.getByRole("button", { name: /Reject suggestion/ }));
    expect(onReject).toHaveBeenCalledWith("Already paid on Friday", "wrong_fact");
  });
});

describe("AI activity in the assist panel", () => {
  it("finds the record from the route", () => {
    expect(subjectFromPath("/shipments/EXP-0418")).toEqual({ type: "shipment", id: "EXP-0418" });
    expect(subjectFromPath("/payments/invoices/inv_1/edit")).toEqual({ type: "invoice", id: "inv_1" });
    expect(subjectFromPath("/sales/quotations/new")).toBeNull();
    expect(subjectFromPath("/approvals")).toBeNull();
  });
});

describe("#551 out-of-date attachments in the approval preview", () => {
  it("marks the seeded stale attachment and only that one", () => {
    renderDetail(APPROVAL_IDS.invoiceGerman, actor("owner"));
    const stale = screen.getByText("PL_EXP-0409.pdf").closest("li") as HTMLElement;
    const fresh = screen.getByText("CI_EXP-0409.pdf").closest("li") as HTMLElement;
    expect(within(stale).getByText("Out of date")).toBeInTheDocument();
    expect(within(fresh).queryByText("Out of date")).toBeNull();
  });
});
