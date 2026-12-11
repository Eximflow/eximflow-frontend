import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { defineMockOp } from "@/lib/api/core/ops";
import { problem, resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { CLOSED_BATCH_ID, OPEN_BATCH_ID } from "@/lib/api/onboarding-import/fixtures";
import { registerOnboardingImportMockOps } from "@/lib/api/onboarding-import";

const h = vi.hoisted(() => ({ perms: ["master:write", "tenant:read"] as string[], push: vi.fn() }));

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ push: h.push, replace: vi.fn(), back: vi.fn() }),
  usePathname: () => "/settings/data/onboarding-import",
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermissions: () => ({ permissions: h.perms, role: "owner", ready: true }) };
});

const { BatchesScreen } = await import("../batches-screen");
const { BatchScreen } = await import("../batch-screen");
const { OnboardingImportEntry } = await import("../import-entry");

vi.setConfig({ testTimeout: 30_000 });

beforeEach(() => {
  resetSetupMocks();
  h.perms = ["master:write", "tenant:read"];
  h.push.mockReset();
});
afterEach(() => {
  cleanup();
  registerOnboardingImportMockOps();
});

describe("IMX-05 batches (AC1, AC2)", () => {
  it("ac1_list_states_and_create: loading skeleton, then batches newest first with files read, proposals and status", async () => {
    renderWithProviders(<BatchesScreen />);
    expect(document.querySelector("[aria-busy=true]")).toBeTruthy();
    const list = await screen.findByRole("list");
    const rows = within(list).getAllByRole("link");
    expect(rows).toHaveLength(2);
    expect(rows[0]).toHaveTextContent("Old Expodite documents");
    expect(rows[0]).toHaveTextContent("0 of 5 files read");
    expect(rows[0]).toHaveTextContent("Reading files");
    expect(rows[0]).toHaveAttribute("href", `/settings/data/onboarding-import/${OPEN_BATCH_ID}`);
    expect(rows[1]).toHaveTextContent("First import");
    expect(rows[1]).toHaveTextContent("9 to review");
    expect(rows[1]).toHaveTextContent("Finished");
    expect(rows[1]).toHaveAttribute("href", `/settings/data/onboarding-import/${CLOSED_BATCH_ID}`);
  });

  it("ac1_list_states_and_create: empty state tells what to upload; error panel retries", async () => {
    defineMockOp("list_onboarding_imports", () => ({ items: [], next_cursor: null }));
    const first = renderWithProviders(<BatchesScreen />);
    expect(await screen.findByText("No imports yet")).toBeInTheDocument();
    expect(screen.getByText("Upload your old invoices, lists or a Tally export and we'll propose your buyers, suppliers and products")).toBeInTheDocument();
    first.unmount();
    let fail = true;
    defineMockOp("list_onboarding_imports", () => {
      if (fail) throw problem(500, "Something broke on our side.");
      return { items: [], next_cursor: null };
    });
    renderWithProviders(<BatchesScreen />);
    const alert = await screen.findByRole("alert");
    expect(alert).toHaveTextContent("This didn't load");
    fail = false;
    fireEvent.click(within(alert).getByRole("button", { name: /try again/i }));
    expect(await screen.findByText("No imports yet")).toBeInTheDocument();
  });

  it("ac1_list_states_and_create: Start an import creates the batch with an Idempotency-Key and opens it", async () => {
    const seen: { name: unknown; key: unknown }[] = [];
    const real = (await import("@/lib/api/onboarding-import")).onboardingImportMock;
    defineMockOp("create_onboarding_import", ({ body, idempotencyKey }) => {
      seen.push({ name: body?.name, key: idempotencyKey });
      return real.create(body?.name, idempotencyKey);
    });
    renderWithProviders(<BatchesScreen />);
    await screen.findByRole("list");
    fireEvent.click(screen.getByRole("button", { name: "Start an import" }));
    await waitFor(() => expect(h.push).toHaveBeenCalledTimes(1));
    expect(h.push.mock.calls[0]![0]).toMatch(/^\/settings\/data\/onboarding-import\/[0-9a-f-]{36}$/);
    expect(seen).toHaveLength(1);
    expect(seen[0]!.name).toBeNull();
    expect(typeof seen[0]!.key).toBe("string");
    expect((seen[0]!.key as string).length).toBeGreaterThan(10);
  });

  it("ac2_no_master_write: both routes show the no-access state and make no calls; entries are hidden", async () => {
    h.perms = ["tenant:read"];
    const calls: string[] = [];
    for (const op of ["list_onboarding_imports", "create_onboarding_import", "get_onboarding_import", "list_onboarding_files", "upload_onboarding_files", "close_onboarding_import"] as const) {
      defineMockOp(op, (() => {
        calls.push(op);
        return {};
      }) as never);
    }
    const list = renderWithProviders(<BatchesScreen />);
    expect(await screen.findByText("Ask someone who can edit master data")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Start an import" })).toBeNull();
    list.unmount();
    renderWithProviders(<BatchScreen id={OPEN_BATCH_ID} />);
    expect(await screen.findByText("Ask someone who can edit master data")).toBeInTheDocument();
    cleanup();
    const entry = renderWithProviders(<OnboardingImportEntry />);
    expect(screen.queryByRole("link")).toBeNull();
    entry.unmount();
    renderWithProviders(<OnboardingImportEntry variant="link" />);
    expect(screen.queryByRole("link")).toBeNull();
    expect(calls).toEqual([]);
  });

  it("ac2_no_master_write: a 403 from the API shows the same state", async () => {
    defineMockOp("list_onboarding_imports", () => {
      throw problem(403, "You can't do this.", { code: "permission_denied" });
    });
    renderWithProviders(<BatchesScreen />);
    expect(await screen.findByText("Ask someone who can edit master data")).toBeInTheDocument();
    cleanup();
    defineMockOp("get_onboarding_import", () => {
      throw problem(403, "You can't do this.", { code: "permission_denied" });
    });
    renderWithProviders(<BatchScreen id={OPEN_BATCH_ID} />);
    expect(await screen.findByText("Ask someone who can edit master data")).toBeInTheDocument();
  });

  it("the batch screen has Files and Review tabs; Review lists what was found per kind, and the templates slot sits below", async () => {
    const { container } = renderWithProviders(<BatchScreen id={CLOSED_BATCH_ID} />);
    const tabs = await screen.findByRole("tablist", { name: "Import sections" });
    expect(within(tabs).getAllByRole("tab").map((t) => t.textContent)).toEqual(["Files2", "Review9"]);
    expect(await screen.findByText("tally-export-2026.xml")).toBeInTheDocument();
    fireEvent.click(within(tabs).getByRole("tab", { name: /Review/ }));
    expect(screen.getByText("Parties 6 to review")).toBeInTheDocument();
    expect(screen.getByText("Products 3 to review")).toBeInTheDocument();
    expect(screen.queryByText("Registrations 0 to review")).toBeNull();
    expect(container.querySelector("[data-slot=onboarding-import-templates]")).toBeTruthy();
  });

  it("the batch screen keeps both tabpanels mounted (so reading is followed on the Review tab); only the chosen one shows", async () => {
    renderWithProviders(<BatchScreen id={OPEN_BATCH_ID} />);
    const tabs = await screen.findByRole("tablist", { name: "Import sections" });
    const files = await screen.findByRole("tabpanel", { name: "Files" });
    const review = screen.getAllByRole("tabpanel", { hidden: true }).find((p) => p.getAttribute("aria-label") === "Review")!;
    expect(files).toBeVisible();
    expect(review).not.toBeVisible();
    fireEvent.click(within(tabs).getAllByRole("tab")[1]!);
    expect(review).toBeVisible();
    expect(files).not.toBeVisible();
    expect(within(files).getByText("INV-2025-118.pdf")).toBeInTheDocument();
  });

  it("an import that doesn't exist says so and links back to the list", async () => {
    defineMockOp("get_onboarding_import", () => {
      throw problem(404, "This import wasn't found.", { code: "onboarding_import_not_found" });
    });
    renderWithProviders(<BatchScreen id="00000000-0000-4000-8000-0000000000aa" />);
    const note = await screen.findByTestId("onboarding-import-not-found");
    expect(note).toHaveTextContent("This import doesn't exist");
    expect(within(note).getByRole("link", { name: "All imports" })).toHaveAttribute("href", "/settings/data/onboarding-import");
    expect(screen.queryByRole("button", { name: /try again/i })).toBeNull();
  });

  it("the no-access state is a status, not an alert that re-announces on every load", async () => {
    h.perms = ["tenant:read"];
    renderWithProviders(<BatchesScreen />);
    expect(await screen.findByTestId("onboarding-import-no-access")).toHaveAttribute("role", "status");
  });

  it("the Settings > Data entry is a 44 px target on phones", () => {
    renderWithProviders(<OnboardingImportEntry variant="link" />);
    expect(screen.getByRole("link", { name: "Bring your old documents" }).className).toContain("max-md:min-h-11");
  });

  it("with master:write the entries link to the batches page", () => {
    renderWithProviders(<OnboardingImportEntry />);
    expect(screen.getByRole("link", { name: /Bring your old documents/ })).toHaveAttribute("href", "/settings/data/onboarding-import");
  });
});
