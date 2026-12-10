import "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { mockError } from "@/lib/api/core/mock";
import { resetSigningMock, setMockSigningCertificate, signingApi, type SigningCertificate } from "@/lib/api/signing";
import { tenantFixture } from "@/lib/api/workspace/fixtures";
import { setCurrentDemo, type DemoSubject } from "@/lib/auth/demo";
import { FinalizeDialog } from "../lifecycle-dialogs";

const push = vi.hoisted(() => vi.fn());
vi.mock("next/navigation", () => ({ useRouter: () => ({ push, replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/documents/d1", useSearchParams: () => new URLSearchParams() }));

const [ASHA, PRIYA] = tenantFixture().signatories!;
const DOC = { id: "doc-ci-1", version: 1, shipment_id: null, sales_order_id: null, purchase_order_id: null, quotation_id: null, source: "generated", doc_number: "CI-0409" } as const;

const cert = (signatoryId: string, over: Partial<SigningCertificate> = {}): SigningCertificate => ({
  signatory_id: signatoryId,
  subject: "CN=Synthetic Signer",
  issuer: "CN=Synthetic CA",
  serial: "1F3A",
  not_before: new Date(Date.now() - 86_400_000).toISOString(),
  not_after: new Date(Date.now() + 86_400_000 * 300).toISOString(),
  fingerprint_sha256: "1f3a".padEnd(64, "0"),
  uploaded_at: new Date().toISOString(),
  expired: false,
  ...over,
});

function open(as: DemoSubject) {
  setCurrentDemo(as);
  return render(
    <Providers>
      <FinalizeDialog doc={DOC as never} title="Commercial invoice" guard={{ ok: true }} onClose={() => {}} />
    </Providers>,
  );
}

/** Wait until the dialog has settled its lookups (me, workspace, members, certificates). */
async function settled() {
  await screen.findByRole("dialog");
  await act(async () => {
    await new Promise((r) => setTimeout(r, 20));
  });
}

const option = (name: string) => screen.queryByRole("checkbox", { name: `Sign digitally as ${name}` });

beforeEach(() => {
  setApiMode("mock");
  resetSigningMock();
});
afterEach(() => {
  push.mockReset();
  setCurrentDemo(null);
  setApiMode(null);
  vi.restoreAllMocks();
});

describe("finalise: sign digitally (DOC-06)", () => {
  it("ac3_sign_option_visibility", async () => {
    // Owner, default signatory with a valid certificate: offered.
    let view = open("demo_owner");
    await waitFor(() => expect(option(ASHA.name)).not.toBeNull());
    view.unmount();

    // A member linked to a signatory without a certificate: hidden.
    view = open("demo_ops");
    await settled();
    expect(screen.queryByRole("checkbox", { name: /Sign digitally/ })).toBeNull();
    view.unmount();

    // The same member once their signatory holds a certificate: offered as them (not as Asha, not theirs).
    setMockSigningCertificate(PRIYA.id, cert(PRIYA.id));
    view = open("demo_ops");
    await waitFor(() => expect(option(PRIYA.name)).not.toBeNull());
    expect(option(ASHA.name)).toBeNull();
    view.unmount();

    // A member who isn't a signatory (and isn't an owner): hidden although certificates exist.
    view = open("demo_admin");
    await settled();
    expect(screen.queryByRole("checkbox", { name: /Sign digitally/ })).toBeNull();
    view.unmount();

    // An expired certificate is never offered.
    setMockSigningCertificate(PRIYA.id, cert(PRIYA.id, { not_after: new Date(Date.now() - 60_000).toISOString() }));
    view = open("demo_ops");
    await settled();
    expect(screen.queryByRole("checkbox", { name: /Sign digitally/ })).toBeNull();
    view.unmount();

    // A refused finalise offers no signing either.
    setCurrentDemo("demo_owner");
    view = render(
      <Providers>
        <FinalizeDialog doc={DOC as never} title="Commercial invoice" guard={{ ok: false, reason: "locked" }} onClose={() => {}} />
      </Providers>,
    );
    await settled();
    expect(screen.queryByRole("checkbox", { name: /Sign digitally/ })).toBeNull();
  });

  it("sends sign in the finalise body, and maps signing errors to messages", async () => {
    const finalizeSigned = vi.spyOn(signingApi, "finalizeSigned").mockRejectedValueOnce(mockError(403, "Forbidden", { code: "not_signatory" }, "Forbidden"));
    open("demo_owner");
    const box = await waitFor(() => {
      const el = option(ASHA.name);
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.click(box);
    expect(await screen.findByText(/signed with Asha Mehta's certificate/)).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Reason/), { target: { value: " Commercial invoice " } });
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Finalise|Finalize/ }));
    });
    expect(finalizeSigned).toHaveBeenCalledWith(DOC.id, { signatory_id: ASHA.id, reason: "Commercial invoice" }, expect.objectContaining({ idempotencyKey: expect.any(String) }));
    expect(await screen.findByText("Only this signatory or an owner can sign as them.")).toBeTruthy();

    finalizeSigned.mockRejectedValueOnce(mockError(409, "No certificate", { code: "no_certificate" }));
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Finalise|Finalize/ }));
    });
    expect(await screen.findByText("This signatory has no signing certificate.")).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("opens the signed version (a new document) after signing, and leaves the old detail cache alone", async () => {
    const onDone = vi.fn();
    const onClose = vi.fn();
    vi.spyOn(signingApi, "finalizeSigned").mockResolvedValueOnce({ document: { id: "doc-ci-2", version: 2, shipment_id: null, signed: true } as never, closed_approval_ids: [] });
    setCurrentDemo("demo_owner");
    render(
      <Providers>
        <FinalizeDialog doc={DOC as never} title="Commercial invoice" guard={{ ok: true }} onClose={onClose} onDone={onDone} />
      </Providers>,
    );
    const box = await waitFor(() => {
      const el = option(ASHA.name);
      expect(el).not.toBeNull();
      return el!;
    });
    fireEvent.click(box);
    expect((screen.getByLabelText(/Reason/) as HTMLInputElement).maxLength).toBe(120);
    await act(async () => {
      fireEvent.click(screen.getByRole("button", { name: /Finalise|Finalize/ }));
    });
    await waitFor(() => expect(push).toHaveBeenCalledWith("/documents/doc-ci-2"));
    expect(onDone).not.toHaveBeenCalled();
    expect(onClose).toHaveBeenCalled();
  });
});
