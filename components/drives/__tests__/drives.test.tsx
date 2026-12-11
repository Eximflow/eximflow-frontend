import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { approveMockDriveSync, drivesApi, resetDrivesMock } from "@/lib/api/drives";
import { resetDocumentsMock } from "@/lib/api/documents";
import { mockRecordsApi } from "@/lib/api/documents/records";
import { IntegrationsScreen } from "@/components/integrations/integrations-screen";
import { UploadDialog } from "@/components/documents/upload-dialog";
import { SaveToDriveSection } from "../save-to-drive";

vi.mock("next/navigation", () => ({
  usePathname: () => "/integrations",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

const SHIPMENT = "sh000000-0000-4000-8000-000000000017";

beforeEach(() => {
  setApiMode("mock");
  process.env.NEXT_PUBLIC_MOCK_LATENCY_MS = "0";
  resetDrivesMock();
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A connected drive with its shipment folder chosen, set up through the adapter. */
async function connectedDrive() {
  await drivesApi().connect("google_drive");
  const c = (await drivesApi().list()).providers[0]!.connection!;
  return drivesApi().setRoot(c.id, { root_folder_id: "f-eximflow", root_folder_name: "EximFlow" }, `W/"${c.version}"`);
}

const tile = async (name: string) => within(await screen.findByTestId(`drive-${name}`));

describe("SET-13 drive tiles", () => {
  it("ac1_connect_opens_consent: connecting opens the provider's consent URL; the tile then shows Connected and lets the user choose a folder", async () => {
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    renderWithProviders(<IntegrationsScreen />);
    const google = await tile("google_drive");
    fireEvent.click(await google.findByRole("button", { name: "Connect Google Drive" }));
    await waitFor(() => expect(open).toHaveBeenCalledWith(expect.stringMatching(/^https:\/\/consent\.example\.test\/google_drive/), "_blank", "noopener"));
    await waitFor(async () => expect((await tile("google_drive")).getByText("Connected")).toBeTruthy());
    const t = await tile("google_drive");
    expect(t.getByText("No folder chosen yet")).toBeTruthy();

    fireEvent.click(t.getByRole("button", { name: "Choose folder" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "EximFlow" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: /Use "EximFlow"/ }));
    await waitFor(async () => expect((await tile("google_drive")).getByText("Folder: EximFlow")).toBeTruthy());
  });

  it("lists only what the backend lists: a provider that is not available has no connect button", async () => {
    renderWithProviders(<IntegrationsScreen />);
    const dropbox = await tile("dropbox");
    expect(dropbox.getByText("Not available yet")).toBeTruthy();
    expect(dropbox.queryByRole("button")).toBeNull();
  });

  it("ac4_disconnect_confirms: disconnecting asks first, then the tile goes back to Connect", async () => {
    await connectedDrive();
    renderWithProviders(<IntegrationsScreen />);
    const t = await tile("google_drive");
    fireEvent.click(await t.findByRole("button", { name: "Disconnect" }));
    const confirm = await screen.findByRole("dialog", { name: "Disconnect Google Drive?" });
    expect(within(confirm).getByText("Disconnect Google Drive?")).toBeTruthy();
    expect((await drivesApi().list()).providers[0]!.connection).not.toBeNull();
    fireEvent.click(within(confirm).getByRole("button", { name: "Disconnect" }));
    await waitFor(async () => expect((await tile("google_drive")).getByRole("button", { name: "Connect Google Drive" })).toBeTruthy());
    expect((await drivesApi().list()).providers[0]!.connection).toBeNull();
  });

  it("ac5_no_access: without integrations:manage the tiles are read-only", async () => {
    await connectedDrive();
    setCurrentDemo("demo_viewer");
    renderWithProviders(<IntegrationsScreen />);
    const t = await tile("google_drive");
    expect(await t.findByText("Connected")).toBeTruthy();
    expect(t.queryByRole("button")).toBeNull();
  });

  it("ac5_error_state: a failed list shows the error with a retry, not empty tiles", async () => {
    vi.spyOn(drivesApi(), "list").mockRejectedValue(new Error("boom"));
    renderWithProviders(<IntegrationsScreen />);
    expect(await screen.findByRole("button", { name: /try again|retry/i })).toBeTruthy();
    expect(screen.queryByTestId("drive-google_drive")).toBeNull();
  });
});

describe("SHP-03 save to drive", () => {
  it("shows nothing at all when the workspace has no drives to offer", async () => {
    vi.spyOn(drivesApi(), "list").mockResolvedValue({ providers: [] });
    const { container } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    await waitFor(() => expect(screen.queryByText("Cloud drive")).toBeNull());
    expect(container.textContent).toBe("");
  });

  it("with no drive connected it says so and links to integrations", async () => {
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    expect(await screen.findByText("No drive is connected yet.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open integrations" }).getAttribute("href")).toBe("/integrations");
    expect(screen.queryByRole("button", { name: "Save to drive" })).toBeNull();
  });

  it("ac2_approval_then_synced: the first save waits for approval (link to /approvals), then shows when it last synced; keep in sync persists", async () => {
    await connectedDrive();
    const { client } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByText(/Only final documents are saved/)).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("switch", { name: /Keep in sync/ }));
    fireEvent.click(within(dialog).getByRole("button", { name: "Save" }));

    expect(await screen.findByText("Waiting for approval")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open approvals" }).getAttribute("href")).toBe("/approvals");
    expect(screen.queryByRole("button", { name: "Save to drive" })).toBeNull();

    approveMockDriveSync(SHIPMENT);
    await client.invalidateQueries();
    expect(await screen.findByText(/Saved to Google Drive · synced/)).toBeTruthy();
    const keep = screen.getByRole("switch", { name: /Keep in sync/ });
    expect(keep.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(keep);
    await waitFor(() => expect(screen.getByRole("switch", { name: /Keep in sync/ }).getAttribute("aria-checked")).toBe("false"));
    expect((await drivesApi().getSync(SHIPMENT)).syncs[0]!.keep_in_sync).toBe(false);
  });

  it("asks to choose the shipment folder first when the drive has none", async () => {
    await drivesApi().connect("google_drive");
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Choose the folder for shipments in Integrations first/)).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
  });

  it("is read-only without write access to the shipment", async () => {
    await connectedDrive();
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite={false} />);
    expect(await screen.findByText("Nothing saved to a drive yet.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Save to drive" })).toBeNull();
  });
});

describe("DOC-02 upload dialog: From drive", () => {
  async function openFromDrive() {
    const ship = await mockRecordsApi.record("shipment", "EXP-0418");
    const onClose = vi.fn();
    renderWithProviders(<UploadDialog open onClose={onClose} shipmentId={ship!.id} />);
    fireEvent.click(await screen.findByRole("tab", { name: "From drive" }));
    return { onClose };
  }

  async function pick(folder: string, file: string) {
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: folder }));
    fireEvent.click(await within(dialog).findByRole("button", { name: new RegExp(file) }));
  }

  it("is not offered when the workspace has no drives", async () => {
    vi.spyOn(drivesApi(), "list").mockResolvedValue({ providers: [] });
    renderWithProviders(<UploadDialog open onClose={() => {}} />);
    await screen.findAllByText("Upload document");
    await waitFor(() => expect(screen.queryByRole("tab", { name: "From drive" })).toBeNull());
  });

  it("with no drive connected the tab says so", async () => {
    await openFromDrive();
    expect(await screen.findByText(/No drive is connected yet/)).toBeTruthy();
  });

  it("ac3_browse_and_import: browses folders, picks a file, imports it with the form's metadata and closes", async () => {
    await connectedDrive();
    const spy = vi.spyOn(drivesApi(), "importFile");
    const { onClose } = await openFromDrive();
    await pick("Customers", "Meridian_PO_4471.pdf");
    expect(await screen.findByText("Meridian_PO_4471.pdf")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Number|number/), { target: { value: "PO-4471" } });
    await waitFor(() => expect((screen.getByRole("button", { name: /Upload|Add/ }) as HTMLButtonElement).disabled).toBe(false));
    fireEvent.click(screen.getAllByRole("button", { name: /^(Upload|Add document|Upload document)$/ }).at(-1)!);
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0]![0]).toMatchObject({ file_id: "file-po", doc_number: "PO-4471", shipment_id: expect.any(String) });
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("ac3_errors_on_the_file: a virus-flagged file shows the refusal on the file and stays picked", async () => {
    await connectedDrive();
    const { onClose } = await openFromDrive();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Customers" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load more" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: /Supplier_quote_infected/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /^(Upload|Add document|Upload document)$/ }).at(-1)!);
    const err = await screen.findByTestId("drive-file-error");
    expect(err.textContent).toMatch(/virus/i);
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Supplier_quote_infected.pdf")).toBeTruthy();
  });
});
