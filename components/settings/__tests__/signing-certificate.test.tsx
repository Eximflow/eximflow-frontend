import "@/components/ui/__tests__/helpers";
import { QueryClientProvider, type QueryClient } from "@tanstack/react-query";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { setApiMode } from "@/lib/api/core";
import { MOCK_WRONG_PASSWORD, resetSigningMock, setMockSigningCertificate } from "@/lib/api/signing";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { setCurrentDemo } from "@/lib/auth/demo";
import { SigningCertificateSection, SigningCertificateSummary } from "../company/signing-certificate";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/company", useSearchParams: () => new URLSearchParams() }));

const [WITH_CERT, WITHOUT_CERT] = tenantFixture().signatories!;

let client: QueryClient;
function renderSection(signatoryId: string | null, name = "Asha Mehta") {
  client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<SigningCertificateSection signatoryId={signatoryId} name={name} />, { wrapper: Wrapper });
}

/** Everything a cache or store could still hold, as text. */
function everywhere(): string {
  const queries = client.getQueryCache().getAll().map((q) => ({ key: q.queryKey, data: q.state.data, error: String(q.state.error ?? "") }));
  const mutations = client.getMutationCache().getAll().map((m) => ({ data: m.state.data, vars: m.state.variables, error: String(m.state.error ?? "") }));
  const storage: string[] = [];
  for (const s of [window.localStorage, window.sessionStorage]) for (let i = 0; i < s.length; i++) storage.push(`${s.key(i)}=${s.getItem(s.key(i)!)}`);
  return JSON.stringify({ queries, mutations, storage, url: window.location.href, cookie: document.cookie });
}

const p12 = (name = "signer.p12") => new File([new Uint8Array([0x30, 0x82, 0x01, 0x0a])], name, { type: "application/x-pkcs12" });

function chooseFile(container: HTMLElement, file: File) {
  const input = container.querySelector('input[type="file"]') as HTMLInputElement;
  fireEvent.change(input, { target: { files: [file] } });
}

let consoleSpies: ReturnType<typeof vi.spyOn>[];
beforeEach(() => {
  setApiMode("mock");
  resetSigningMock();
  setCurrentDemo("demo_owner");
  consoleSpies = (["log", "info", "debug", "warn", "error"] as const).map((m) => vi.spyOn(console, m));
});
afterEach(() => {
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

describe("signing certificate (E08, SET-02 signatories)", () => {
  it("ac1_metadata_and_permissions", async () => {
    const view = renderSection(WITH_CERT.id);
    expect(view.container.querySelector('[aria-busy="true"]')).not.toBeNull();
    const section = await screen.findByRole("region", { name: "Signing certificate" });
    await within(section).findByText("CN=Asha Mehta, O=Meridian Exports Private Limited, C=IN");
    expect(within(section).getByText("CN=Synthetic Demo Signing CA, O=EximFlow Demo")).toBeTruthy();
    expect(within(section).getByText("Subject")).toBeTruthy();
    expect(within(section).getByText("Issuer")).toBeTruthy();
    expect(within(section).getByText("SHA-256 fingerprint")).toBeTruthy();
    expect(within(section).getByText(/^([0-9A-F]{2}:){31}[0-9A-F]{2}$/)).toBeTruthy();
    expect(within(section).getByText(/ to /)).toBeTruthy();
    expect(within(section).getAllByText("Valid").length).toBeGreaterThan(0);

    // Remove archives it: confirm, then the section says there is none and offers the upload.
    fireEvent.click(within(section).getByRole("button", { name: "Remove Asha Mehta's signing certificate" }));
    const dialog = await screen.findByRole("dialog", { name: "Remove Asha Mehta's signing certificate?" });
    await act(async () => {
      fireEvent.click(within(dialog).getByRole("button", { name: "Remove certificate" }));
    });
    await within(section).findByText("No signing certificate");
    expect(within(section).getByRole("button", { name: "Upload certificate" })).toBeTruthy();
    view.unmount();

    // Without settings:manage: facts only, no upload, replace or remove.
    setCurrentDemo("demo_viewer");
    resetSigningMock();
    renderSection(WITH_CERT.id);
    const ro = await screen.findByRole("region", { name: "Signing certificate" });
    await within(ro).findByText("CN=Asha Mehta, O=Meridian Exports Private Limited, C=IN");
    expect(within(ro).getByText("Only people who manage settings can change signing certificates.")).toBeTruthy();
    expect(within(ro).queryByRole("button")).toBeNull();
    expect(ro.querySelector('input[type="password"]')).toBeNull();
  });

  it("uploads a PKCS#12 and shows its facts; a new signatory must be saved first", async () => {
    const view = renderSection(WITHOUT_CERT.id, WITHOUT_CERT.name);
    const section = await screen.findByRole("region", { name: "Signing certificate" });
    await within(section).findByText("No signing certificate");
    fireEvent.click(within(section).getByRole("button", { name: "Upload certificate" }));
    expect(await within(section).findByText("Choose a .p12 or .pfx file.")).toBeTruthy();
    chooseFile(view.container, p12());
    expect(within(section).getByText("Chosen: signer.p12")).toBeTruthy();
    fireEvent.change(within(section).getByLabelText(/Certificate password/), { target: { value: "right-one" } });
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "Upload certificate" }));
    });
    await within(section).findByText("CN=Synthetic Signer, O=Meridian Exports Private Limited, C=IN");
    expect(within(section).getByRole("button", { name: "Replace certificate" })).toBeTruthy();
    view.unmount();

    renderSection(null, "New signatory");
    expect(await screen.findByText("Save this signatory first, then add a signing certificate.")).toBeTruthy();
  });

  it("ac2_password_never_stored_or_logged", async () => {
    const setItem = vi.spyOn(Storage.prototype, "setItem");
    const view = renderSection(WITHOUT_CERT.id, WITHOUT_CERT.name);
    const section = await screen.findByRole("region", { name: "Signing certificate" });
    await within(section).findByText("No signing certificate");
    const field = within(section).getByLabelText(/Certificate password/) as HTMLInputElement;
    expect(field.type).toBe("password");
    expect(field.getAttribute("autocomplete")).toBe("off");

    // A wrong password: the mapped message, and the field is already empty.
    chooseFile(view.container, p12());
    fireEvent.change(field, { target: { value: MOCK_WRONG_PASSWORD } });
    await act(async () => {
      fireEvent.click(within(section).getByRole("button", { name: "Upload certificate" }));
    });
    expect(await within(section).findByText("Couldn't open this certificate - check the file and password")).toBeTruthy();
    expect(field.value).toBe("");

    // The right one, submitted with Enter (which must not submit an enclosing form).
    const SECRET = "Pkcs12-S3cret-Phrase!";
    fireEvent.change(field, { target: { value: SECRET } });
    await act(async () => {
      fireEvent.keyDown(field, { key: "Enter" });
    });
    await within(section).findByText("CN=Synthetic Signer, O=Meridian Exports Private Limited, C=IN");
    await waitFor(() => expect(section.querySelector('input[type="password"]')).toBeNull());

    for (const secret of [SECRET, MOCK_WRONG_PASSWORD]) {
      expect(everywhere()).not.toContain(secret);
      for (const spy of [...consoleSpies, setItem]) expect(JSON.stringify(spy.mock.calls)).not.toContain(secret);
    }
    expect(document.body.innerHTML).not.toContain(SECRET);
  });

  it("ac1_summary_read_only_in_company_list (holder, valid until in UTC, status)", async () => {
    setCurrentDemo("demo_viewer");
    setMockSigningCertificate(WITHOUT_CERT.id, {
      signatory_id: WITHOUT_CERT.id,
      subject: "CN=Priya Nair, O=Meridian Exports Private Limited, C=IN",
      issuer: "CN=Synthetic CA",
      serial: "AB12",
      not_before: "2026-01-01T00:30:00Z",
      // Late on 30 Nov in UTC: still 30 Nov when shown, whatever the viewer's zone.
      not_after: "2027-11-30T23:30:00Z",
      fingerprint_sha256: "ab".repeat(32),
      uploaded_at: "2026-01-02T00:00:00Z",
      expired: false,
    });
    client = makeQueryClient();
    const Wrapper = ({ children }: { children: ReactNode }) => (
      <QueryClientProvider client={client}>
        <ToastProvider>{children}</ToastProvider>
      </QueryClientProvider>
    );
    const view = render(
      <>
        <SigningCertificateSummary signatoryId={WITHOUT_CERT.id} />
        <SigningCertificateSummary signatoryId={"00000003-0000-4000-8000-000000000098"} />
      </>,
      { wrapper: Wrapper },
    );
    const line = await screen.findByTestId("signing-certificate-summary");
    expect(line.textContent).toMatch(/Signing certificate: Priya Nair · valid until 30 Nov 2027/);
    expect(within(line).getByText("Valid")).toBeTruthy();
    expect(await screen.findByText("No signing certificate")).toBeTruthy();
    expect(view.container.querySelector("button")).toBeNull();
  });
});
