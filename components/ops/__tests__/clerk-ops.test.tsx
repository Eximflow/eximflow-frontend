import "@/components/ui/__tests__/helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { resetOpsMock, setOpsMock } from "@/lib/api/ops/mock";
import { PREVIOUS_ORG_KEY, WORKSPACE_PICKER_PATH } from "@/lib/api/ops/staff-org";
import { setCurrentDemo } from "@/lib/auth/demo";
import type { ConsoleAuth } from "../operator-gate";

// Clerk, as the console sees it: the active org, setActive, and useReverification (the fetcher is captured).
const clerk = vi.hoisted(() => ({
  orgId: "org_customer" as string | null,
  setActive: vi.fn(async (_: { organization: string | null }) => undefined),
  fetcher: null as null | (() => Promise<unknown>),
}));
vi.mock("@clerk/nextjs", () => ({
  useAuth: () => ({ isLoaded: true, orgId: clerk.orgId }),
  useClerk: () => ({ setActive: clerk.setActive }),
  useReverification: (fn: () => Promise<unknown>) => {
    clerk.fetcher = fn;
    return fn;
  },
}));
vi.mock("@clerk/nextjs/errors", () => ({ isReverificationCancelledError: () => false }));
vi.mock("@/lib/api/ops/config", async (orig) => ({ ...(await orig<typeof import("@/lib/api/ops/config")>()), STAFF_ORG_ID: "org_staff" }));

import { ClerkStaffOrg, stepUpHint } from "../clerk-ops";

const assign = vi.fn();
let qc: QueryClient;

function Probe({ auth }: { auth: ConsoleAuth }) {
  const StepUp = auth.stepUp;
  return (
    <>
      <button type="button" onClick={() => void auth.leave()}>
        Leave
      </button>
      <StepUp onVerified={() => undefined} />
    </>
  );
}

function renderStaffOrg() {
  return render(
    <QueryClientProvider client={qc}>
      <ClerkStaffOrg>{(auth) => <Probe auth={auth} />}</ClerkStaffOrg>
    </QueryClientProvider>,
  );
}

const realLocation = window.location;
beforeEach(() => {
  clerk.orgId = "org_customer";
  clerk.setActive.mockClear();
  assign.mockClear();
  sessionStorage.clear();
  qc = new QueryClient();
  Object.defineProperty(window, "location", { configurable: true, value: { ...realLocation, assign } });
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  Object.defineProperty(window, "location", { configurable: true, value: realLocation });
  setApiMode(null);
  setCurrentDemo(null);
  resetOpsMock();
});

describe("Clerk staff organisation (#263 review fix 1)", () => {
  it("remembers the customer org, switches to staff, and open the app switches back and reloads", async () => {
    const view = renderStaffOrg();
    await waitFor(() => expect(clerk.setActive).toHaveBeenCalledWith({ organization: "org_staff" }));
    expect(sessionStorage.getItem(PREVIOUS_ORG_KEY)).toBe("org_customer");
    expect(screen.queryByRole("button", { name: "Leave" })).toBeNull(); // still switching

    // Clerk now reports the staff org: the console renders
    clerk.orgId = "org_staff";
    view.rerender(
      <QueryClientProvider client={qc}>
        <ClerkStaffOrg>{(auth) => <Probe auth={auth} />}</ClerkStaffOrg>
      </QueryClientProvider>,
    );
    qc.setQueryData(["ops", "me"], { role: "operator" });
    qc.setQueryData(["parties"], []);
    await userEvent.click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
    expect(clerk.setActive).toHaveBeenLastCalledWith({ organization: "org_customer" });
    expect(qc.getQueryCache().getAll()).toHaveLength(0);
    expect(sessionStorage.getItem(PREVIOUS_ORG_KEY)).toBeNull();
  });

  it("without a remembered org, open the app goes to the workspace picker", async () => {
    clerk.orgId = "org_staff"; // e.g. a new tab already in the staff org
    renderStaffOrg();
    await userEvent.click(await screen.findByRole("button", { name: "Leave" }));
    await waitFor(() => expect(assign).toHaveBeenCalledWith(WORKSPACE_PICKER_PATH));
    expect(clerk.setActive).toHaveBeenCalledWith({ organization: null });
  });

  it("re-verification uses the API's max age (review fix 2)", async () => {
    clerk.orgId = "org_staff";
    renderStaffOrg();
    await screen.findByRole("button", { name: "Confirm with your second factor" });
    setOpsMock({ me: "step_up" }); // the mock's 401 carries max_age_minutes: 15
    expect(await clerk.fetcher!()).toEqual(stepUpHint(15));
    setOpsMock({ me: "operator" });
    expect(await clerk.fetcher!()).toMatchObject({ role: "operator" });
  });
});
