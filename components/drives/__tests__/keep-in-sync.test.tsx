import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { setApiMode } from "@/lib/api/core/config";
import { resetMockGates } from "@/lib/api/me/mock";
import { setCurrentDemo } from "@/lib/auth/demo";
import { approveMockDriveSync, drivesApi, resetDrivesMock, setMockConsentDelay } from "@/lib/api/drives";
import { SaveToDriveSection } from "../save-to-drive";

vi.mock("next/navigation", () => ({
  usePathname: () => "/shipments",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
}));

const SHIPMENT = "sh000000-0000-4000-8000-000000000017";

beforeEach(() => {
  setApiMode("mock");
  process.env.NEXT_PUBLIC_MOCK_LATENCY_MS = "0";
  resetDrivesMock();
  setMockConsentDelay(0);
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

/** A saved shipment: a connected drive with a folder, a first save approved. */
async function savedShipment(keep = true) {
  await drivesApi().connect("google_drive");
  const c = (await drivesApi().list()).providers[0]!.connection!;
  const root = await drivesApi().setRoot(c.id, { root_folder_id: "f-eximflow", root_folder_name: "EximFlow" }, `W/"${c.version}"`);
  const started = await drivesApi().startSync(SHIPMENT, { connection_id: root.id, keep_in_sync: keep });
  approveMockDriveSync(SHIPMENT);
  return { connection: root, sync: started.sync };
}

const keepSwitch = () => screen.findByRole("switch", { name: /Keep in sync/ });

describe("SHP-03 keep in sync", () => {
  it("ac1_switch_patches_without_starting_a_save: calls update_shipment_drive_sync with If-Match and never starts a save", async () => {
    const { sync } = await savedShipment(true);
    const update = vi.spyOn(drivesApi(), "updateSync");
    const start = vi.spyOn(drivesApi(), "startSync");
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    const sw = await keepSwitch();
    expect(sw.getAttribute("aria-checked")).toBe("true");
    fireEvent.click(sw);
    await waitFor(() => expect(update).toHaveBeenCalledWith(SHIPMENT, sync.id, { keep_in_sync: false }, `W/"${sync.version}"`));
    await waitFor(async () => expect((await keepSwitch()).getAttribute("aria-checked")).toBe("false"));
    expect(await screen.findByText("Sync turned off")).toBeTruthy();
    expect(start).not.toHaveBeenCalled();
    expect(screen.queryByText("Waiting for approval before anything is saved")).toBeNull();
    expect(screen.queryByText("Waiting for approval")).toBeNull();
    expect((await drivesApi().getSync(SHIPMENT)).syncs[0]).toMatchObject({ keep_in_sync: false, version: sync.version + 1 });
  });

  it("ac2_412_refetches_and_explains: a stale version refetches, the switch shows the server value, nothing is retried", async () => {
    const { sync } = await savedShipment(true);
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    expect((await keepSwitch()).getAttribute("aria-checked")).toBe("true");
    // Someone else (another tab, or "Save again") flipped it off after this tab loaded.
    await drivesApi().updateSync(SHIPMENT, sync.id, { keep_in_sync: false }, `W/"${sync.version}"`);
    const update = vi.spyOn(drivesApi(), "updateSync");
    const get = vi.spyOn(drivesApi(), "getSync");
    fireEvent.click(screen.getByRole("switch", { name: /Keep in sync/ })); // the tab still shows "on"; the click asks for "off"
    expect(await screen.findByText("This changed somewhere else. The tab now shows the current setting.")).toBeTruthy();
    await waitFor(() => expect(get).toHaveBeenCalled());
    await waitFor(async () => expect((await keepSwitch()).getAttribute("aria-checked")).toBe("false"));
    expect(update).toHaveBeenCalledTimes(1);
  });

  it("ac3_not_connected_on_turning_on: the switch stays off and the sentence with the Integrations link shows; turning off is allowed", async () => {
    const { connection, sync } = await savedShipment(false);
    // The drive is gone but this tab still shows the record as live.
    const stale = { ...(await drivesApi().getSync(SHIPMENT)).syncs[0]! };
    vi.spyOn(drivesApi(), "getSync").mockResolvedValue({ syncs: [stale] });
    await drivesApi().disconnect(connection.id);
    const update = vi.spyOn(drivesApi(), "updateSync");
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    const sw = await keepSwitch();
    expect(sw.getAttribute("aria-checked")).toBe("false");
    fireEvent.click(sw);
    expect(await screen.findByText(/This drive is no longer connected\. Connect it again in Integrations, then save this shipment again\./)).toBeTruthy();
    expect(screen.getByRole("link", { name: "Open integrations" }).getAttribute("href")).toBe("/integrations");
    expect(update).toHaveBeenCalledWith(SHIPMENT, sync.id, { keep_in_sync: true }, `W/"${sync.version}"`);
    expect(screen.getByRole("switch", { name: /Keep in sync/ }).getAttribute("aria-checked")).toBe("false");
    // Turning an archived record off is allowed on the server.
    await expect(drivesApi().updateSync(SHIPMENT, sync.id, { keep_in_sync: false }, `W/"${sync.version}"`)).resolves.toMatchObject({ keep_in_sync: false });
  });

  it("ac4_archived_only_shows_note: only a record on a disconnected drive reads 'that drive was disconnected' with no switch and no Save again", async () => {
    const { connection } = await savedShipment(true);
    await drivesApi().disconnect(connection.id);
    renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    expect(await screen.findByText("Saved to Google Drive · that drive was disconnected")).toBeTruthy();
    expect(screen.queryByText("Nothing saved to a drive yet.")).toBeNull();
    expect(screen.queryByRole("switch")).toBeNull();
    expect(screen.queryByRole("button", { name: "Save again" })).toBeNull();
    expect(screen.queryByText(/synced/)).toBeNull();
  });

  it("ac5_permission_and_states: no documents:write disables the switch; loading, error and nothing-to-offer are unchanged", async () => {
    await savedShipment(true);
    setCurrentDemo("demo_viewer");
    const { unmount } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    expect(((await keepSwitch()) as HTMLButtonElement).disabled).toBe(true);
    expect(screen.queryByRole("button", { name: "Save again" })).toBeNull();
    unmount();

    // The switch is disabled while its PATCH runs.
    setCurrentDemo("demo_owner");
    let finish!: () => void;
    const pending = new Promise<never>((_, reject) => (finish = () => reject(new Error("stop"))));
    vi.spyOn(drivesApi(), "updateSync").mockReturnValue(pending);
    const busy = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    fireEvent.click(await keepSwitch());
    await waitFor(() => expect((screen.getByRole("switch", { name: /Keep in sync/ }) as HTMLButtonElement).disabled).toBe(true));
    finish();
    await waitFor(() => expect((screen.getByRole("switch", { name: /Keep in sync/ }) as HTMLButtonElement).disabled).toBe(false));
    busy.unmount();
    vi.restoreAllMocks();

    setCurrentDemo("demo_owner");
    vi.spyOn(drivesApi(), "getSync").mockRejectedValue(new Error("boom"));
    const broken = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    expect(await screen.findByRole("button", { name: /Try again/ })).toBeTruthy();
    expect(screen.queryByRole("switch")).toBeNull();
    broken.unmount();
    vi.restoreAllMocks();

    resetDrivesMock();
    const { container } = renderWithProviders(<SaveToDriveSection shipmentId={SHIPMENT} canWrite />);
    await waitFor(() => expect(screen.queryByText("Cloud drive")).toBeNull());
    expect(container.textContent).toBe("");
    expect(within(container).queryByRole("switch")).toBeNull();
  });
});
