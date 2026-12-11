import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetCorrectionNotes } from "@/lib/api/customs/correction-note";
import { PARTY, sid } from "@/lib/api/customs/directory";
import { jobPutBody } from "@/lib/api/customs/logic";
import { customsMock as api, resetCustomsDb } from "@/lib/api/customs/mock";
import "@/lib/api/customs/adapter";
import type { Checklist } from "@/lib/api/customs";
import { CorrectionNoteButton } from "../correction-note-button";

const perms = vi.hoisted(() => ({ value: ["trade:write"] as string[] }));
vi.mock("@/lib/permissions", async (orig) => ({ ...(await orig<typeof import("@/lib/permissions")>()), usePermission: (p: string) => perms.value.includes(p) }));

const SHIPMENT = sid("sh", 7);
const BROKER = PARTY["shah-cha"]!;

const checklist = (o: Partial<Checklist> = {}): Checklist => ({
  id: "cl1",
  version_no: 1,
  document_id: "d1",
  file_name: "checklist.pdf",
  note: null,
  status: "returned",
  corrections: [{ field: "FOB value", expected: "45200.00", found: "47000.00", note: null }],
  decided_at: null,
  decided_by: null,
  decision_note: null,
  created_at: "2026-12-01T00:00:00Z",
  created_by: null,
  ...o,
});

function show(props: Partial<Parameters<typeof CorrectionNoteButton>[0]> = {}) {
  return render(
    <Providers>
      <CorrectionNoteButton shipmentId={SHIPMENT} checklist={checklist()} isLatest readOnly={false} brokerId={BROKER} {...props} />
    </Providers>,
  );
}

beforeEach(() => {
  resetCustomsDb();
  resetCorrectionNotes();
  setApiMode("mock");
  setCurrentDemo(null);
  perms.value = ["trade:write"];
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

const returnV1 = () => api.decideChecklist(SHIPMENT, 1, { decision: "return", corrections: [{ field: "FOB value", expected: "45200.00", found: "47000.00" }] });
const press = async () => {
  fireEvent.click(await screen.findByRole("button", { name: "Draft note to broker" }));
  fireEvent.click(await screen.findByRole("button", { name: "Draft note" }));
};

describe("correction note button (#252)", () => {
  it("ac1_drafts_and_links_approval", async () => {
    await returnV1();
    show();
    await press();
    const link = await screen.findByRole("link", { name: "Open note in Approvals" });
    expect(link.getAttribute("href")).toMatch(/^\/approvals\?id=[0-9a-f-]{36}$/);
    expect(await screen.findByText("Correction note drafted for approval")).toBeTruthy();
    expect(screen.getByText("To the broker by email, after approval")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Draft note to broker" })).toBeNull();
  });

  it("ac1_loading_blocks_a_second_press", async () => {
    await returnV1();
    show();
    fireEvent.click(await screen.findByRole("button", { name: "Draft note to broker" }));
    const submit = await screen.findByRole("button", { name: "Draft note" });
    fireEvent.click(submit);
    await waitFor(() => expect((screen.getByRole("button", { name: "Draft note" }) as HTMLButtonElement).disabled).toBe(true));
    await screen.findByRole("link", { name: "Open note in Approvals" });
  });

  it("ac2_error_codes", async () => {
    // 409 checklist_not_returned: the server still has the version pending
    show();
    await press();
    expect((await screen.findByRole("alert")).textContent).toContain("Return the checklist first.");
  });

  it("ac2_error_codes: no broker on the job leads to the Job tab", async () => {
    const other = sid("sh", 8);
    const job = await api.job(other);
    await api.saveJob(other, { ...jobPutBody(job), broker_id: null }, job.version);
    await api.addChecklist(other, { document_id: (await api.job(other)).documents_sent[0]!.document_id });
    await api.decideChecklist(other, 1, { decision: "return", corrections: [{ field: "FOB value", expected: "1", found: "2" }] });
    show({ shipmentId: other, brokerId: null });
    await press();
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Add the customs broker on the Job tab first");
    expect(screen.getByRole("link", { name: "Go to the Job tab" }).getAttribute("href")).toBe(`/customs/jobs/${other}`);
  });

  it("ac2_error_codes: a broker without a contact links to the party; other errors say what to do", async () => {
    setApiMode("http");
    const problem = (status: number, code: string, detail: string) => new Response(JSON.stringify({ title: detail, status, detail, code }), { status, headers: { "content-type": "application/problem+json" } });
    let next = problem(422, "broker_contact_missing", "no contact");
    vi.stubGlobal("fetch", vi.fn(async () => next));
    show();
    await press();
    expect((await screen.findByRole("alert")).textContent).toContain("The broker has no email or WhatsApp contact. Add one on the broker's party record");
    expect(screen.getByRole("link", { name: "Open the broker's party record" }).getAttribute("href")).toBe(`/parties/${BROKER}/overview`);
    next = problem(500, "boom", "Something broke");
    fireEvent.click(screen.getByRole("button", { name: "Draft note" }));
    await waitFor(() => expect(screen.queryByRole("link", { name: "Open the broker's party record" })).toBeNull());
    expect(screen.getByRole("alert").textContent).not.toContain("broker has no email");
    expect(screen.getByRole("button", { name: "Draft note" })).toBeTruthy();
  });

  it("ac3_only_on_returned_latest", () => {
    for (const [status, latest] of [["pending", true], ["approved", true], ["superseded", true], ["returned", false]] as const) {
      const { unmount } = show({ checklist: checklist({ status }), isLatest: latest });
      expect(screen.queryByRole("button", { name: "Draft note to broker" }), `${status} latest=${latest}`).toBeNull();
      unmount();
    }
    show();
    expect(screen.getByRole("button", { name: "Draft note to broker" })).toBeTruthy();
  });

  it("ac3_hidden_without_permission", () => {
    perms.value = ["trade:read"];
    const { unmount } = show();
    expect(screen.queryByRole("button", { name: "Draft note to broker" })).toBeNull();
    unmount();
    perms.value = ["trade:write"];
    show({ readOnly: true });
    expect(screen.queryByRole("button", { name: "Draft note to broker" })).toBeNull();
  });
});
