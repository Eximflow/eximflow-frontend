import "@/components/ui/__tests__/helpers";
import { fireEvent, render, renderHook, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { apiErrorFrom } from "@/lib/api/core/errors";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mockRiskApi, resetRiskMock, riskApi, setRiskMockActor, type InsuranceDeclaration, type InsurancePolicy } from "@/lib/api/risk";
import { DeclarationDrawer } from "../insurance/declaration-drawer";
import { DeclarationForm } from "../insurance/declaration-form";
import { INSURANCE_ERROR_CODES, useInsuranceError } from "../insurance/errors";
import { InsuranceScreen } from "../insurance/insurance-screen";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/insurance", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  setApiMode("mock");
  resetRiskMock();
  resetMockGates();
  setRiskMockActor(null);
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  setRiskMockActor(null);
  vi.restoreAllMocks();
});

async function fixtures() {
  const policies = (await riskApi.listPolicies({})).items;
  const decls = (await riskApi.listDeclarations({})).items;
  return { policies, draft: decls.find((d) => d.status === "draft")!, declared: decls.find((d) => d.status === "declared")!, certified: decls.find((d) => d.status === "certified")! };
}

const problem = (status: number, code: string) => apiErrorFrom({ title: "x", status, detail: "raw server text", code, details: { code } });

function Harness({ policies, declaration }: { policies: InsurancePolicy[]; declaration: InsuranceDeclaration }) {
  const [open, setOpen] = useState(true);
  const [shown, setShown] = useState<string | null>(null);
  return (
    <>
      <DeclarationForm open={open} onClose={() => setOpen(false)} declaration={declaration} policies={policies} onSaved={(d) => setShown(d.id)} />
      <DeclarationDrawer id={shown} onClose={() => setShown(null)} onEdit={() => {}} policies={policies} canWrite />
    </>
  );
}

describe("INS-01 declarations", () => {
  it("ac2_server_values_replace_estimate", async () => {
    const { policies, draft } = await fixtures();
    const server: InsuranceDeclaration = {
      ...draft,
      cif_value: { amount: "104000.00", currency: "USD" },
      insured_value: { amount: "114400.00", currency: "USD" },
      premium: { amount: "85.80", currency: "USD" },
      uplift_pct: "10.00",
      version: draft.version + 1,
    };
    const update = vi.spyOn(mockRiskApi, "updateDeclaration").mockResolvedValue(server);
    vi.spyOn(mockRiskApi, "getDeclaration").mockResolvedValue(server);

    render(
      <Providers>
        <Harness policies={policies} declaration={draft} />
      </Providers>,
    );
    // The form's own figures are an estimate, and say so.
    await screen.findByText("Estimate");
    expect(screen.getByText(/replace it when you save/i)).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    await waitFor(() => expect(update).toHaveBeenCalled());
    // After the save the drawer shows the server's premium and no estimate label.
    await waitFor(() => expect(screen.getAllByText(/85\.80/).length).toBeGreaterThan(0));
    expect(screen.queryByText("Estimate")).toBeNull();
    expect(screen.getAllByText(/114,400\.00/).length).toBeGreaterThan(0);
  });

  it("ac3_transitions", async () => {
    const { policies, draft, declared, certified } = await fixtures();
    const transition = vi.spyOn(mockRiskApi, "transitionDeclaration").mockImplementation(async (_id, body) => ({ ...declared, status: body.to === "cancelled" ? "cancelled" : "certified" }) as InsuranceDeclaration);

    // Draft: only Declare (plus edit/delete); no certificate or cancel yet.
    const d1 = render(
      <Providers>
        <DeclarationDrawer id={draft.id} onClose={() => {}} onEdit={() => {}} policies={policies} canWrite />
      </Providers>,
    );
    await screen.findByRole("button", { name: "Declare to insurer" });
    expect(screen.queryByRole("button", { name: "Record certificate" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Cancel declaration" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Declare to insurer" }));
    await waitFor(() => expect(transition).toHaveBeenCalledWith(draft.id, { to: "declared" }, expect.anything()));
    d1.unmount();

    // Declared: Record certificate and Cancel, not Declare. The certificate number is asked for.
    transition.mockClear();
    const d2 = render(
      <Providers>
        <DeclarationDrawer id={declared.id} onClose={() => {}} onEdit={() => {}} policies={policies} canWrite />
      </Providers>,
    );
    await screen.findByRole("button", { name: "Record certificate" });
    expect(screen.queryByRole("button", { name: "Declare to insurer" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Record certificate" }));
    const certDialog = await screen.findByRole("dialog", { name: /Record certificate/ });
    fireEvent.click(within(certDialog).getByRole("button", { name: "Record certificate" }));
    expect(transition).not.toHaveBeenCalled();
    fireEvent.change(within(certDialog).getByLabelText(/Certificate/i), { target: { value: " HMI-C-26-777 " } });
    fireEvent.click(within(certDialog).getByRole("button", { name: "Record certificate" }));
    await waitFor(() => expect(transition).toHaveBeenCalledWith(declared.id, { to: "certified", certificate_no: "HMI-C-26-777" }, expect.anything()));

    // Cancel asks for a reason.
    transition.mockClear();
    fireEvent.click(screen.getByRole("button", { name: "Cancel declaration" }));
    const reasonDialog = await screen.findByRole("dialog", { name: /Cancel declaration/ });
    fireEvent.change(within(reasonDialog).getByRole("textbox"), { target: { value: "Buyer cancelled the order." } });
    fireEvent.click(within(reasonDialog).getAllByRole("button", { name: "Cancel declaration" }).at(-1)!);
    await waitFor(() => expect(transition).toHaveBeenCalledWith(declared.id, { to: "cancelled", reason: "Buyer cancelled the order." }, expect.anything()));
    d2.unmount();
    expect(certified.status).toBe("certified");
  });

  it("ac4_errors_and_permissions", async () => {
    // Every code has its own sentence, not the server's raw text and not a missing-key string.
    const { result } = renderHook(() => useInsuranceError(), { wrapper: Providers });
    const seen = new Set<string>();
    for (const code of INSURANCE_ERROR_CODES) {
      const text = result.current.text(problem(409, code));
      expect(text).not.toBe("raw server text");
      expect(text).not.toContain("insurance.errors");
      expect(text.length).toBeGreaterThan(10);
      seen.add(text);
    }
    expect(INSURANCE_ERROR_CODES).toHaveLength(11);
    expect(seen.size).toBeGreaterThanOrEqual(10);
    expect(result.current.stale(problem(412, "x"))).toBe(true);

    // A refused transition shows its specific message; a 412 offers a reload.
    const { policies, declared } = await fixtures();
    const transition = vi.spyOn(mockRiskApi, "transitionDeclaration").mockRejectedValueOnce(problem(409, "certificate_no_required"));
    render(
      <Providers>
        <DeclarationDrawer id={declared.id} onClose={() => {}} onEdit={() => {}} policies={policies} canWrite />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("button", { name: "Record certificate" }));
    const dialog = await screen.findByRole("dialog", { name: /Record certificate/ });
    fireEvent.change(within(dialog).getByLabelText(/Certificate/i), { target: { value: "HMI-C-1" } });
    fireEvent.click(within(dialog).getByRole("button", { name: "Record certificate" }));
    await within(dialog).findByText("Enter the certificate number the insurer issued.");

    transition.mockRejectedValueOnce(problem(412, "precondition_failed"));
    fireEvent.click(within(dialog).getByRole("button", { name: "Record certificate" }));
    await screen.findByRole("button", { name: "Reload" });
  });

  it("ac4_no_finance_permission_renders_hidden_for_your_role", async () => {
    setCurrentDemo("demo_viewer");
    render(
      <Providers>
        <InsuranceScreen />
      </Providers>,
    );
    await screen.findByText("Hidden for your role");
    expect(screen.queryByRole("button", { name: "Add policy" })).toBeNull();
  });

  it("restore is offered to people with records:archived (admin), not to finance", async () => {
    const archived = (await riskApi.listPolicies({})).items.find((p) => p.kind === "credit")!;
    await riskApi.archivePolicy(archived.id, { ifMatch: `W/"${archived.version}"` });
    const restore = vi.spyOn(mockRiskApi, "restorePolicy");

    // Finance holds finance:read but not records:archived: no archived list, no Restore.
    setCurrentDemo("demo_finance");
    const first = render(
      <Providers>
        <InsuranceScreen />
      </Providers>,
    );
    await screen.findAllByRole("article");
    expect(screen.queryByRole("switch", { name: "Show archived" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Restore policy/ })).toBeNull();
    first.unmount();

    setCurrentDemo("demo_admin");
    render(
      <Providers>
        <InsuranceScreen />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("switch", { name: "Show archived" }));
    fireEvent.click(await screen.findByRole("button", { name: `Restore policy ${archived.policy_no}` }));
    await waitFor(() => expect(restore).toHaveBeenCalledWith(archived.id));
  });

  it("a 412 on restore or archive offers Reload", async () => {
    const policies = (await riskApi.listPolicies({})).items;
    const archived = policies.find((p) => p.kind === "credit")!;
    await riskApi.archivePolicy(archived.id, { ifMatch: `W/"${archived.version}"` });
    vi.spyOn(mockRiskApi, "restorePolicy").mockRejectedValueOnce(problem(412, "precondition_failed"));
    render(
      <Providers>
        <InsuranceScreen />
      </Providers>,
    );
    fireEvent.click(await screen.findByRole("switch", { name: "Show archived" }));
    fireEvent.click(await screen.findByRole("button", { name: `Restore policy ${archived.policy_no}` }));
    const reload = await screen.findByRole("button", { name: "Reload" });
    fireEvent.click(reload);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Reload" })).toBeNull());

    // Archive: the dialog closes and the same reload is offered.
    const open = policies.find((p) => p.kind === "marine_single") ?? policies.find((p) => p.kind === "marine_open")!;
    vi.spyOn(mockRiskApi, "archivePolicy").mockRejectedValueOnce(problem(412, "precondition_failed"));
    const user = userEvent.setup();
    await user.click(await screen.findByRole("button", { name: `Actions for ${open.policy_no}` }));
    await user.click(await screen.findByRole("menuitem", { name: "Archive policy" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(within(dialog).getAllByRole("button", { name: /^Archive/ }).at(-1)!);
    await screen.findByRole("button", { name: "Reload" });
  });

  it("an over-limit declaration is saved and flagged, not refused", async () => {
    const { policies, draft } = await fixtures();
    const flagged: InsuranceDeclaration = { ...draft, over_limit: true, over_limit_kind: "annual" };
    vi.spyOn(mockRiskApi, "getDeclaration").mockResolvedValue(flagged);
    render(
      <Providers>
        <DeclarationDrawer id={draft.id} onClose={() => {}} onEdit={() => {}} policies={policies} canWrite />
      </Providers>,
    );
    await screen.findByText("Over the annual limit");
  });
});

it("requires open cover and explains the missing estimate before accepting a declaration", async () => {
  render(
    <Providers>
      <DeclarationForm open onClose={() => {}} declaration={null} policies={[]} />
    </Providers>,
  );
  await screen.findByText("Estimate");
  expect(screen.queryByText(/Enter the invoice value to see/i)).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Save draft" }));
  expect(await screen.findByText("3 fields need attention")).toBeTruthy();
  expect(screen.getAllByText("Declarations are made under an open marine cover.")).toHaveLength(2);
});
