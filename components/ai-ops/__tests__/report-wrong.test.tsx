import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import type { ReactNode } from "react";
import { ToastProvider } from "@/components/ui/toast";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import "@/components/ui/__tests__/helpers";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { APPROVAL_IDS, approvalsApi, httpApprovalsApi, resetApprovalsMockV2 } from "@/lib/api/approvals";
import { getApproval } from "@/lib/api/approvals/mock/state";
import { limitsFixture } from "@/lib/api/approvals/mock/fixtures";
import { getPolicyRow, resetAutonomyMock } from "@/lib/api/autonomy/mock/state";
import { POLICY_IDS } from "@/lib/api/autonomy/mock/fixtures";
import { ROLE_PERMISSIONS } from "@/lib/permissions-map";
import { ApprovalDetail } from "../approvals/approval-detail";
import { AutomationsScreen } from "../automations/automations-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/automations", useSearchParams: () => new URLSearchParams() }));

function renderDetail(id: string, role: keyof typeof ROLE_PERMISSIONS = "owner", qc?: QueryClient) {
  const Wrap = qc ? ({ children }: { children: ReactNode }) => <QueryClientProvider client={qc}><ToastProvider>{children}</ToastProvider></QueryClientProvider> : Providers;
  render(
    <Wrap>
      <ApprovalDetail
        approval={getApproval(id)}
        actor={{ id: null, role, permissions: ROLE_PERMISSIONS[role], limit: null }}
        limits={limitsFixture()}
        aiOn
        now={Date.now()}
        editing={false}
        draft={null}
        onDraft={vi.fn()}
        onToggleEdit={vi.fn()}
        allowSimilar={false}
        onAllowSimilar={vi.fn()}
        onApprove={vi.fn()}
        onReject={vi.fn()}
        personName={() => null}
      />
    </Wrap>,
  );
}

beforeEach(() => {
  resetAutonomyMock();
  resetApprovalsMockV2();
  setApiMode("mock");
});
afterEach(() => {
  setApiMode(null);
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const open = () => fireEvent.click(screen.getByRole("button", { name: "This was wrong" }));

describe("This was wrong (AI-02/AI-03)", () => {
  it("AC1: only on automatic items, for people who can decide", () => {
    renderDetail(APPROVAL_IDS.approvedPriya);
    expect(screen.queryByRole("button", { name: "This was wrong" })).toBeNull();
  });

  it("AC1: hidden from a viewer", () => {
    renderDetail(APPROVAL_IDS.autoSent, "viewer");
    expect(screen.queryByRole("button", { name: "This was wrong" })).toBeNull();
  });

  it("AC1: needs a reason; the dialog is a labelled radio group with a note", () => {
    renderDetail(APPROVAL_IDS.autoSent);
    open();
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(screen.getByRole("radio", { name: "Tone or wording" })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: /Report as wrong/ }));
    expect(screen.getByRole("alert")).toHaveTextContent("Choose what was wrong.");
  });

  it("AC2: a critical reason shows the warning, lowers the policy, toasts and refreshes", async () => {
    renderDetail(APPROVAL_IDS.autoSent);
    open();
    expect(screen.queryByText("This will set the automation to always ask")).toBeNull();
    fireEvent.click(screen.getByRole("radio", { name: "Wrong recipient" }));
    expect(screen.getByText("This will set the automation to always ask")).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(/Anything else/), { target: { value: "Minh left the company" } });
    fireEvent.click(screen.getByRole("button", { name: /Report as wrong/ }));
    await waitFor(() => expect(screen.getByText(/will now always ask before sending/)).toBeInTheDocument());
    expect(getPolicyRow(POLICY_IDS.remindersForwarders).level).toBe("always_ask");
    expect(getApproval(APPROVAL_IDS.autoSent).reject_reason_code).toBe("wrong_recipient");
    expect(screen.queryByRole("button", { name: "This was wrong" })).toBeNull();
  });

  it("AC2: refreshes the policies after a report", async () => {
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    const spy = vi.spyOn(qc, "invalidateQueries");
    renderDetail(APPROVAL_IDS.autoSent, "owner", qc);
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Wrong recipient" }));
    fireEvent.click(screen.getByRole("button", { name: /Report as wrong/ }));
    await waitFor(() => expect(spy).toHaveBeenCalledWith({ queryKey: ["automations"] }));
  });

  it("AC2: a non-critical reason reports without lowering the policy", async () => {
    renderDetail(APPROVAL_IDS.autoSent);
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Tone or wording" }));
    expect(screen.queryByText("This will set the automation to always ask")).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: /Report as wrong/ }));
    await waitFor(() => expect(screen.getByText("Thanks, reported as wrong.")).toBeInTheDocument());
    expect(getPolicyRow(POLICY_IDS.remindersForwarders).level).not.toBe("always_ask");
  });

  it("AC3: 409 not_automatic hides the action with no error toast", async () => {
    renderDetail(APPROVAL_IDS.autoSent);
    const spy = vi.spyOn(approvalsApi, "reportWrong").mockRejectedValue(mockError(409, "Only something that ran on its own can be reported here.", { code: "not_automatic" }, "Conflict"));
    open();
    fireEvent.click(screen.getByRole("radio", { name: "Already done" }));
    fireEvent.click(screen.getByRole("button", { name: /Report as wrong/ }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "This was wrong" })).toBeNull());
    expect(screen.queryByText(/Only something that ran on its own/)).toBeNull();
    expect(spy).toHaveBeenCalledTimes(1);
  });
});

describe("report-wrong mock and http adapter match the backend", () => {
  it("refuses a second report, a person-approved item and an over-long note", async () => {
    const auto = getApproval(APPROVAL_IDS.autoSent);
    await expect(approvalsApi.reportWrong(auto.outbox_item_id!, "tone", "x".repeat(2001))).rejects.toMatchObject({ status: 422 });
    await approvalsApi.reportWrong(auto.outbox_item_id!, "tone");
    await expect(approvalsApi.reportWrong(auto.outbox_item_id!, "tone")).rejects.toMatchObject({ status: 409, code: "already_reported" });
    const person = getApproval(APPROVAL_IDS.approvedPriya);
    await expect(approvalsApi.reportWrong(person.outbox_item_id!, "tone")).rejects.toMatchObject({ status: 409, code: "not_automatic" });
  });

  it("posts reason_code and note with an idempotency key", async () => {
    setApiMode("http");
    const calls: { url: string; init: RequestInit }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, init });
      return new Response(JSON.stringify({ outbox_item_id: "ob-1", approval_id: "a-1", reason_code: "tone", demoted: false, policy_id: null }), { status: 200, headers: { "Content-Type": "application/json" } });
    });
    await httpApprovalsApi.reportWrong("ob-1", "tone", "  too curt ", { idempotencyKey: "key-1" });
    expect(calls[0].url).toContain("/api/v1/outbox/ob-1/report-wrong");
    expect(calls[0].init.method).toBe("POST");
    expect(JSON.parse(String(calls[0].init.body))).toEqual({ reason_code: "tone", note: "too curt" });
    expect((calls[0].init.headers as Record<string, string>)["Idempotency-Key"]).toBe("key-1");
  });
});

describe("demotion badge in Automations", () => {
  it("shows when and why a policy was lowered", async () => {
    render(
      <Providers>
        <AutomationsScreen />
      </Providers>,
    );
    const badges = await screen.findAllByText(/Lowered to Always ask after a mistake/);
    expect(badges[0]).toHaveTextContent("Lowered after a mistake was reported");
  });
});
