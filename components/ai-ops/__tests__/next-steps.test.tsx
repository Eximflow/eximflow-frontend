import "@/components/ui/__tests__/helpers";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { NextStepsPanel } from "../next-steps";

vi.mock("@/lib/api/me", async (orig) => ({ ...(await orig<typeof import("@/lib/api/me")>()), useAiEnabled: () => ({ loading: false, enabled: false, reason: "off" }) }));

const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { "content-type": status >= 400 ? "application/problem+json" : "application/json" } });
const item = (key: string, desk: string, o: Record<string, unknown> = {}) => ({ key, title: `Step ${key}`, state: "open", deadline: null, depends_on: [], desk, desk_name: desk, approval_id: null, task_id: null, scheduled_for: null, done_at: null, next_action: null, proposed_by_desk: false, decided_by_name: null, ...o });
const body = (ai: boolean, items: unknown[]) => ({ subject_type: "shipment", subject_id: "s1", ai_planning: ai, generated_at: "2026-12-08T10:00:00Z", items });
function stub(res: () => Response) {
  vi.stubGlobal("fetch", vi.fn(async () => res()));
}
const panel = () => render(<Providers><NextStepsPanel subjectType="shipment" subjectId="s1" /></Providers>);

beforeEach(() => {
  setApiMode("http");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("Next steps panel (#47)", () => {
  it("ac6_manual_checklist_title", async () => {
    stub(() => json(body(false, [item("a", "documentation")])));
    panel();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: /Checklist/ })).toBeTruthy());
    expect(document.querySelector('[data-next-steps="manual"]')).not.toBeNull();
    expect(document.querySelector("[data-next-steps] [data-ai-mark]")).toBeNull();
    expect(screen.getByText("Step a")).toBeTruthy();
  });

  it("ac6_planned_by_one_desk", async () => {
    stub(() => json(body(true, [item("a", "documentation"), item("b", "documentation")])));
    panel();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: /Planned by Documentation desk/ })).toBeTruthy());
    expect(document.querySelector('[data-next-steps="ai"]')).not.toBeNull();
    expect(document.querySelector("[data-next-steps] [data-ai-mark]")).not.toBeNull();
  });

  it("ac6_planned_by_several_desks", async () => {
    stub(() => json(body(true, [item("a", "documentation"), item("a", "logistics")])));
    panel();
    await waitFor(() => expect(screen.getByRole("heading", { level: 2, name: /Planned by the desks/ })).toBeTruthy());
    expect(screen.getAllByText(/Step a/)).toHaveLength(2);
  });

  it("ac6_empty_and_error", async () => {
    stub(() => json(body(true, [])));
    const { unmount } = panel();
    await waitFor(() => expect(screen.getByText("Nothing to do next.")).toBeTruthy());
    expect(screen.getByRole("heading", { level: 2, name: /Planned by the desks/ })).toBeTruthy();
    unmount();
    stub(() => json({ title: "x", status: 404, detail: "gone", code: "not_found" }, 404));
    panel();
    await waitFor(() => expect(screen.getByText("Couldn't load this.", { exact: false })).toBeTruthy());
  });

  it("ac7_record_screens_mount_the_panel", () => {
    const root = join(__dirname, "../../..");
    const read = (p: string) => readFileSync(join(root, p), "utf8");
    expect(read("components/shipments/tabs/plan-tab.tsx")).toMatch(/NextStepsPanel subjectType="shipment"/);
    expect(read("components/money/invoices/invoice-screen.tsx")).toMatch(/NextStepsPanel subjectType="invoice"/);
    expect(read("components/sales/enquiries/enquiry-screen.tsx")).toMatch(/NextStepsPanel subjectType="requirement"/);
  });
});
