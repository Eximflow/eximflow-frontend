import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me";
import { exceptionsFixture, resetExceptionPlannerMock } from "@/lib/api/exception-planner";
import { setCurrentDemo } from "@/lib/auth/demo";
import { RecoveryPlan } from "../recovery/recovery-plan";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  usePathname: () => "/ai/recovery",
}));

beforeEach(() => {
  setApiMode("mock");
  resetExceptionPlannerMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.unstubAllGlobals();
});

describe("recovery plan AI mark (AIA-07)", () => {
  it("shows the AI mark only when the options are worded by AI", async () => {
    const rows = exceptionsFixture();
    const ai = rows.find((r) => r.wording === "ai" && r.status === "open")!;
    const template = rows.find((r) => r.wording === "template" && r.status === "open")!;

    const first = render(
      <Providers>
        <RecoveryPlan shipmentId={ai.shipment_id} exceptionId={ai.id} />
      </Providers>,
    );
    await waitFor(() => expect(screen.getAllByRole("radio").length).toBeGreaterThan(0));
    expect(document.querySelector("[data-ai-mark]")).not.toBeNull();
    first.unmount();

    render(
      <Providers>
        <RecoveryPlan shipmentId={template.shipment_id} exceptionId={template.id} />
      </Providers>,
    );
    await waitFor(() => expect(screen.getAllByRole("radio").length).toBeGreaterThan(0));
    expect(document.querySelector("[data-ai-mark]")).toBeNull();
  });
});
