import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { addMockFinalDocument, approveMockDriveSync, drivesApi, resetDrivesMock, setMockConsentDelay, setMockDriveAutoApprove, setMockDriveProviders, setMockFinalDocuments } from "@/lib/api/drives";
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
  setMockConsentDelay(0);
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
  it("ac1_connect_opens_consent: connecting shows a link to the provider's consent page (a popup after the request would be blocked); once back, the tile shows Connected and lets the user choose a folder", async () => {
    setMockConsentDelay(60_000); // the person is still on the consent page
    const open = vi.spyOn(window, "open").mockReturnValue(null);
    const { client } = renderWithProviders(<IntegrationsScreen />);
    const google = await tile("google_drive");
    fireEvent.click(await google.findByRole("button", { name: "Connect Google Drive" }));
    const link = await google.findByRole("link", { name: /Continue to Google Drive/ });
    expect(link.getAttribute("href")).toMatch(/^https:\/\/consent\.example\.test\/google_drive/);
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toContain("noopener");
    expect(open).not.toHaveBeenCalled();
    expect(google.queryByRole("button", { name: /Connect|sign-in/ })).toBeNull(); // no second connect

    setMockConsentDelay(0); // back from the consent page
    await client.invalidateQueries();
    await waitFor(async () => expect((await tile("google_drive")).getByText("Connected")).toBeTruthy());
    const t = await tile("google_drive");
    expect(t.queryByRole("link", { name: /Continue to/ })).toBeNull();
    expect(t.getByText("No folder chosen yet")).toBeTruthy();

    fireEvent.click(t.getByRole("button", { name: "Choose folder" }));
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "EximFlow" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: /Use "EximFlow"/ }));
    await waitFor(async () => expect((await tile("google_drive")).getByText("Folder: EximFlow")).toBeTruthy());
  });

  it("the folder dialog starts at the drive's top every time it opens", async () => {
    await connectedDrive();
    renderWithProviders(<IntegrationsScreen />);
    const t = await tile("google_drive");
    fireEvent.click(await t.findByRole("button", { name: "Change" }));
    let dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "EximFlow" }));
    expect(await within(dialog).findByRole("button", { name: "2026" })).toBeTruthy();
    fireEvent.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    fireEvent.click(await t.findByRole("button", { name: "Change" }));
    dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByRole("button", { name: "Customers" })).toBeTruthy();
    expect(within(dialog).getByRole("button", { name: /Choose a folder/ })).toBeTruthy();
  });

  it("lists only what the backend lists: a provider reported as not available has no connect button", async () => {
    setMockDriveProviders(["google_drive", "onedrive"]);
    const list = drivesApi().list.bind(drivesApi());
    vi.spyOn(drivesApi(), "list").mockImplementation(async () => {
      const r = await list();
      return { providers: r.providers.map((p) => (p.provider === "onedrive" ? { ...p, available: false } : p)) };
    });
    renderWithProviders(<IntegrationsScreen />);
    const onedrive = await tile("onedrive");
    expect(onedrive.getByText("Not available yet")).toBeTruthy();
    expect(onedrive.queryByRole("button")).toBeNull();
    expect(screen.queryByTestId("drive-dropbox")).toBeNull();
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

  it("shows nothing when no drive is connected and the shipment has no live record", async () => {
    const { container } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    await waitFor(() => expect(screen.queryByText("Cloud drive")).toBeNull());
    expect(container.textContent).toBe("");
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

  it("flipping the switch changes only the setting: a document that became final since is not proposed for saving (#484)", async () => {
    await connectedDrive();
    const { client } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save" }));
    await screen.findByText("Waiting for approval");
    approveMockDriveSync(SHIPMENT);
    addMockFinalDocument(SHIPMENT);
    await client.invalidateQueries();
    fireEvent.click(await screen.findByRole("switch", { name: /Keep in sync/ }));
    expect(await screen.findByText("Keeping in sync")).toBeTruthy();
    expect(screen.queryByText("Waiting for approval")).toBeNull();
    expect((await drivesApi().getSync(SHIPMENT)).syncs[0]!.pending_approval_ids).toEqual([]);
  });

  it("'Save again' saves new final documents with the same drive and the current switch; with none it says everything is on the drive", async () => {
    await connectedDrive();
    const { client } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save" }));
    await screen.findByText("Waiting for approval");
    approveMockDriveSync(SHIPMENT);
    await client.invalidateQueries();
    await screen.findByText(/Saved to Google Drive · synced/);
    fireEvent.click(screen.getByRole("button", { name: "Save again" }));
    expect(await screen.findByText("Everything final is already on your drive.")).toBeTruthy();
    addMockFinalDocument(SHIPMENT);
    fireEvent.click(screen.getByRole("button", { name: "Save again" }));
    expect(await screen.findByText("Waiting for approval before anything is saved")).toBeTruthy();
  });

  it("a save with no final documents reads 'No final documents to save yet', not 'Saving…'; an auto-approved one reads 'Saving to Google Drive'", async () => {
    await connectedDrive();
    setMockFinalDocuments(SHIPMENT, 0);
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("No final documents to save yet.")).toBeTruthy();
    expect(screen.queryByText(/^Saving to/)).toBeNull();
    setMockDriveAutoApprove(true);
    addMockFinalDocument(SHIPMENT);
    setMockFinalDocuments(SHIPMENT, 1);
    fireEvent.click(screen.getByRole("button", { name: "Save again" }));
    expect(await screen.findByText("Saving to Google Drive")).toBeTruthy();
  });

  it("after a disconnect and a new connection the old record is ignored: Save to drive is offered again and works on the new connection", async () => {
    const first = await connectedDrive();
    await drivesApi().startSync(SHIPMENT, { connection_id: first.id, keep_in_sync: true });
    approveMockDriveSync(SHIPMENT);
    await drivesApi().disconnect(first.id);
    await connectedDrive();
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    expect(await screen.findByText("Nothing saved to a drive yet.")).toBeTruthy();
    addMockFinalDocument(SHIPMENT);
    fireEvent.click(screen.getByRole("button", { name: "Save to drive" }));
    fireEvent.click(within(await screen.findByRole("dialog")).getByRole("button", { name: "Save" }));
    expect(await screen.findByText("Waiting for approval")).toBeTruthy();
    const syncs = (await drivesApi().getSync(SHIPMENT)).syncs;
    expect(syncs).toHaveLength(2);
    expect(syncs.find((s) => s.pending_approval_ids.length > 0)!.connection_id).not.toBe(first.id);
  });

  it("with several drives connected the dialog asks which one", async () => {
    setMockDriveProviders(["google_drive", "onedrive"]);
    for (const provider of ["google_drive", "onedrive"] as const) {
      await drivesApi().connect(provider);
      const c = (await drivesApi().list()).providers.find((p) => p.provider === provider)!.connection!;
      await drivesApi().setRoot(c.id, { root_folder_id: "f-eximflow", root_folder_name: "EximFlow" }, `W/"${c.version}"`);
    }
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    const dialog = await screen.findByRole("dialog");
    expect(within(dialog).getByRole("combobox", { name: "Drive" })).toBeTruthy();
  });

  it("asks to choose the shipment folder first when the drive has none; the link to integrations only for people who manage them", async () => {
    await drivesApi().connect("google_drive");
    const { unmount } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    const dialog = await screen.findByRole("dialog");
    expect(await within(dialog).findByText(/Choose the folder for shipments in Integrations first/)).toBeTruthy();
    expect(within(dialog).getByRole("link", { name: "Open integrations" })).toBeTruthy();
    expect((within(dialog).getByRole("button", { name: "Save" }) as HTMLButtonElement).disabled).toBe(true);
    unmount();
    cleanup();
    setCurrentDemo("demo_ops");
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await screen.findByRole("button", { name: "Save to drive" }));
    const again = await screen.findByRole("dialog");
    expect(await within(again).findByText(/Choose the folder for shipments in Integrations first/)).toBeTruthy();
    expect(within(again).queryByRole("link", { name: "Open integrations" })).toBeNull();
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

  it("is not offered when a drive is listed but none is connected", async () => {
    renderWithProviders(<UploadDialog open onClose={() => {}} />);
    await screen.findAllByText("Upload document");
    await waitFor(() => expect(screen.queryByRole("tab", { name: "From drive" })).toBeNull());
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
    expect(spy.mock.calls[0]![0]).toMatchObject({ file_id: "file-po", file_name: "Meridian_PO_4471.pdf", doc_number: "PO-4471", shipment_id: expect.any(String) });
    // The document is stored under the drive file's name (the backend would otherwise call it document.pdf).
    await waitFor(async () => expect((await spy.mock.results[0]!.value).document.original_filename).toBe("Meridian_PO_4471.pdf"));
    await waitFor(() => expect(onClose).toHaveBeenCalled());
  });

  it("ac3_errors_on_the_file: a virus-flagged file shows the refusal on the file and stays picked", async () => {
    await connectedDrive();
    const { onClose } = await openFromDrive();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Customers" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load more" }));
    await within(dialog).findByRole("button", { name: /Loading_video/ });
    fireEvent.click(await within(dialog).findByRole("button", { name: /Supplier_quote_infected/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /^(Upload|Add document|Upload document)$/ }).at(-1)!);
    const err = await screen.findByTestId("drive-file-error");
    expect(err.textContent).toBe("This file was blocked by the virus scan.");
    expect(onClose).not.toHaveBeenCalled();
    expect(screen.getByText("Supplier_quote_infected.pdf")).toBeTruthy();
  });

  it("ac3_errors_on_the_file: a file of an unsupported type, or too large, shows the server's sentence on the file", async () => {
    await connectedDrive();
    await openFromDrive();
    const dialog = await screen.findByRole("dialog");
    fireEvent.click(await within(dialog).findByRole("button", { name: "Customers" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load more" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: /Loading_video/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /^(Upload|Add document|Upload document)$/ }).at(-1)!);
    expect((await screen.findByTestId("drive-file-error")).textContent).toBe("Upload a PDF, PNG, JPEG or TIFF file.");
    fireEvent.click(screen.getByRole("button", { name: /Remove/ }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Customers" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: "Load more" }));
    fireEvent.click(await within(dialog).findByRole("button", { name: /Full_shipment_scan/ }));
    fireEvent.click(screen.getAllByRole("button", { name: /^(Upload|Add document|Upload document)$/ }).at(-1)!);
    expect((await screen.findByTestId("drive-file-error")).textContent).toMatch(/larger than 25 MB/);
  });
});
