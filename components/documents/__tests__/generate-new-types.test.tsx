import "@/components/ui/__tests__/helpers";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { ApiError, setApiMode } from "@/lib/api/core";
import { resetMockGates } from "@/lib/api/me/mock";
import { workspaceMock } from "@/lib/api/workspace";
import { setCurrentDemo } from "@/lib/auth/demo";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock } from "@/lib/api/documents";
import { GenerateDialog } from "../generate-dialog";
import { DocumentsScreen } from "../documents-screen";

let search = "";
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(search),
  useRouter: () => ({ replace: vi.fn(), push, refresh: vi.fn() }),
  usePathname: () => "/documents",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

const ship = ids.shipment("EXP-0409");
const fail = (status: number, details: Record<string, unknown>) => new ApiError({ title: "Request failed", status, details, detail: "server words" });
const NEW_NAMES = ["Customs invoice", "Shipper's letter of instruction", "Non-hazardous cargo declaration", "Wood packaging declaration", "Export value declaration", "Letter of authority to the customs broker", "Letter to the AD bank"];
const IN_ONLY_NAMES = ["Export value declaration", "Letter of authority to the customs broker", "Letter to the AD bank"];

beforeEach(async () => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
  await workspaceMock.update({ country: "IN" });
  push.mockClear();
  vi.restoreAllMocks();
});
afterEach(async () => {
  cleanup();
  search = "";
  setCurrentDemo("demo_owner");
  await workspaceMock.update({ country: "IN" });
});

it.each(["SI", "CI", "VGM"])("keeps shipment and %s from checklist in preview and draft", async (type) => {
  const ship = ids.shipment("EXP-0430");
  search = `generate=${type}&shipment_id=${ship}`;
  const preview = vi.spyOn(documentsApi, "preview");
  const generate = vi.spyOn(documentsApi, "generate");
  render(<Providers><DocumentsScreen /></Providers>);
  const dialog = await screen.findByRole("dialog", { name: "Generate document" });
  await waitFor(() => expect(preview.mock.calls.at(-1)?.[0]).toMatchObject({ type, shipment_id: ship }));
  fireEvent.click(within(dialog).getByRole("button", { name: /draft/i }));
  await waitFor(() => expect(generate.mock.calls.at(-1)?.[0]).toMatchObject({ type, shipment_id: ship }));
});

it.each(["demo_ops", "demo_owner"] as const)("drafts SI with the automatic template and respects template access for %s", async (subject) => {
  setCurrentDemo(subject);
  const shipment = ids.shipment("EXP-0430");
  const templates = vi.spyOn(documentsApi, "templates");
  const builtins = vi.spyOn(documentsApi, "builtinTemplates");
  const generate = vi.spyOn(documentsApi, "generate");
  const preview = vi.spyOn(documentsApi, "preview");
  render(<Providers><GenerateDialog open onClose={() => {}} initial={{ type: "SI", recordId: shipment }} /></Providers>);
  const dialog = await screen.findByRole("dialog", { name: "Generate document" });
  const request = { type: "SI", shipment_id: shipment, template_id: null };
  await waitFor(() => expect(preview.mock.calls.at(-1)?.[0]).toMatchObject(request));
  const picker = () => within(dialog).queryByRole("combobox", { name: /^Template/ });
  if (subject === "demo_owner") {
    await waitFor(() => expect(picker()).toBeVisible());
    expect(templates).toHaveBeenCalled();
    expect(builtins).toHaveBeenCalled();
  } else {
    expect(picker()).toBeNull();
    expect(templates).not.toHaveBeenCalled();
    expect(builtins).not.toHaveBeenCalled();
  }
  fireEvent.click(within(dialog).getByRole("button", { name: /^Draft / }));
  await waitFor(() => expect(push).toHaveBeenCalledWith(expect.stringMatching(/^\/documents\/[^/]+\/edit$/)));
  expect(generate.mock.calls.at(-1)?.[0]).toMatchObject(request);
});

async function open() {
  render(
    <Providers>
      <GenerateDialog open onClose={() => {}} initial={{ type: "CI", kind: "shipment", recordId: ship }} />
    </Providers>,
  );
  return await screen.findByRole("dialog", { name: "Generate document" });
}

const typePicker = (dialog: HTMLElement) => within(dialog).getByRole("combobox", { name: /^Document/ });

async function menu(dialog: HTMLElement): Promise<string[]> {
  fireEvent.click(typePicker(dialog));
  const names = within(await screen.findByRole("listbox")).getAllByRole("option").map((o) => o.textContent ?? "");
  fireEvent.keyDown(typePicker(dialog), { key: "Escape" });
  return names;
}

async function choose(dialog: HTMLElement, name: string | RegExp) {
  fireEvent.click(typePicker(dialog));
  const list = await screen.findByRole("listbox");
  fireEvent.click(within(list).getByRole("option", { name }));
}

describe("generate dialog: the seven new documents", () => {
  it("ac1_menu_per_home_country: an Indian company is offered all seven, a German one the four for every country", async () => {
    const dialog = await open();
    await waitFor(async () => expect((await menu(dialog)).some((n) => n.startsWith("Letter to the AD bank"))).toBe(true));
    const india = await menu(dialog);
    for (const name of NEW_NAMES) expect(india.some((n) => n.startsWith(name))).toBe(true);
    // after the existing ones: the dangerous goods declaration comes before the first new document
    expect(india.findIndex((n) => n.startsWith("Customs invoice"))).toBeGreaterThan(india.findIndex((n) => n.startsWith("Dangerous goods declaration")));
    cleanup();

    await workspaceMock.update({ country: "DE" });
    const de = await open();
    await waitFor(async () => expect((await menu(de)).some((n) => n.startsWith("Customs invoice"))).toBe(true));
    const german = await menu(de);
    for (const name of ["Customs invoice", "Shipper's letter of instruction", "Non-hazardous cargo declaration", "Wood packaging declaration"]) expect(german.some((n) => n.startsWith(name))).toBe(true);
    for (const name of IN_ONLY_NAMES) expect(german.some((n) => n.startsWith(name))).toBe(false);
  });

  it("ac2_purpose_field: a letter to the AD bank asks for a purpose, sends it, and drops it for another type", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    const preview = vi.spyOn(documentsApi, "preview");
    const dialog = await open();
    expect(within(dialog).queryByRole("combobox", { name: /Purpose/ })).toBeNull();
    await waitFor(async () => expect((await menu(dialog)).some((n) => n.startsWith("Letter to the AD bank"))).toBe(true));
    await choose(dialog, /^Letter to the AD bank/);

    const field = await within(dialog).findByRole("combobox", { name: /Purpose/ });
    // required: nothing is drafted or previewed until it is chosen
    const draft = (await within(dialog).findByRole("button", { name: /^Draft Letter to the AD bank/ })) as HTMLButtonElement;
    expect(draft.disabled).toBe(true);
    fireEvent.click(field);
    const options = within(await screen.findByRole("listbox")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Bill submission", "IRM realisation", "EDPMS closure"]);
    fireEvent.click(within(screen.getByRole("listbox")).getByRole("option", { name: "IRM realisation" }));

    await waitFor(() => expect(preview.mock.calls.at(-1)?.[0]).toMatchObject({ type: "AD_LETTER", shipment_id: ship, purpose: "irm_realisation" }));
    await waitFor(() => expect(draft.disabled).toBe(false));
    fireEvent.click(draft);
    await waitFor(() => expect(generate).toHaveBeenCalledTimes(1));
    expect(generate.mock.calls[0][0]).toMatchObject({ type: "AD_LETTER", purpose: "irm_realisation" });
    await waitFor(() => expect(push).toHaveBeenCalled());

    // another type: the field goes and the request carries no purpose
    await choose(dialog, /^Customs invoice/);
    expect(within(dialog).queryByRole("combobox", { name: /Purpose/ })).toBeNull();
    await waitFor(() => expect(preview.mock.calls.at(-1)?.[0]).toMatchObject({ type: "CUSTOMS_INV" }));
    expect(preview.mock.calls.at(-1)?.[0]).not.toHaveProperty("purpose");
  });

  it("ac2_purpose_field: a refused purpose rebuilds the options from the API's list and marks the field", async () => {
    vi.spyOn(documentsApi, "generate").mockRejectedValueOnce(fail(422, { code: "purpose_unknown", purposes: ["bill_submission", "edpms_closure"] }));
    const dialog = await open();
    await waitFor(async () => expect((await menu(dialog)).some((n) => n.startsWith("Letter to the AD bank"))).toBe(true));
    await choose(dialog, /^Letter to the AD bank/);
    fireEvent.click(await within(dialog).findByRole("combobox", { name: /Purpose/ }));
    fireEvent.click(within(await screen.findByRole("listbox")).getByRole("option", { name: "IRM realisation" }));
    const draft = (await within(dialog).findByRole("button", { name: /^Draft Letter to the AD bank/ })) as HTMLButtonElement;
    await waitFor(() => expect(draft.disabled).toBe(false));
    fireEvent.click(draft);

    const field = await within(dialog).findByRole("combobox", { name: /Purpose/ });
    await waitFor(() => expect(field.getAttribute("aria-invalid")).toBe("true"));
    expect(within(dialog).getByText("That purpose isn't available. Choose one from the list.")).toBeTruthy();
    fireEvent.click(field);
    const options = within(await screen.findByRole("listbox")).getAllByRole("option").map((o) => o.textContent);
    expect(options).toEqual(["Bill submission", "EDPMS closure"]);
    expect(push).not.toHaveBeenCalled();
  });

  it("ac3_error_sentences_and_links: each refusal reads as a sentence with its fix link, and the dialog stays open", async () => {
    const table: [number, string, RegExp, string | null, string | null][] = [
      [409, "forwarder_required", /neither a forwarder nor a booked carrier/, "Open the shipment's parties", `/shipments/${ship}/parties`],
      [409, "unvalued_lines", /A line has no amount, so this document can't be drafted/, "Open the shipment's cargo", `/shipments/${ship}/cargo`],
      [409, "packing_material_required", /packing material isn't set/, "Open the shipment's parties", `/shipments/${ship}/parties`],
      [409, "dangerous_goods_present", /Draft the dangerous goods declaration instead/, "Open the dangerous goods declaration", `/shipments/${ship}/dg-declaration`],
      [409, "customs_broker_required", /no customs broker/, "Open the shipment's parties", `/shipments/${ship}/parties`],
      [409, "shipping_bill_required", /no shipping bill number yet/, "Open the shipment's customs", `/shipments/${ship}/customs`],
      [409, "no_remittance_allocated", /No inward remittance is allocated/, "Open inward remittances", "/payments/realisation/irm"],
      [422, "doc_type_not_offered", /offered only for companies in some countries/, null, null],
    ];
    const generate = vi.spyOn(documentsApi, "generate");
    const dialog = await open();
    const draft = (await within(dialog).findByRole("button", { name: /^Draft Commercial invoice/ })) as HTMLButtonElement;
    await waitFor(() => expect(draft.disabled).toBe(false));
    for (const [status, code, sentence, linkName, href] of table) {
      generate.mockRejectedValueOnce(fail(status, { code }));
      fireEvent.click(draft);
      const alert = await within(dialog).findByText(sentence);
      const box = alert.closest('[role="alert"]') as HTMLElement;
      expect(box).toBeTruthy();
      if (linkName && href) {
        const link = within(box).getByRole("link", { name: linkName });
        expect(link.getAttribute("href")).toBe(href);
      } else {
        // no screen fixes it: the shipment link stays
        expect(within(box).getByRole("link", { name: "Open the shipment" })).toBeTruthy();
      }
      // the server's words never replace the sentence
      expect(within(box).queryByText("server words")).toBeNull();
    }
    expect(push).not.toHaveBeenCalled();
    expect(screen.queryByText(/^Drafted .* v\d+$/)).toBeNull();
    expect(screen.getByRole("dialog", { name: "Generate document" })).toBeTruthy();
  });

  it("ac3_error_sentences_and_links: an unvalued line without a code from the API shows the server's own sentence", async () => {
    vi.spyOn(documentsApi, "generate").mockRejectedValueOnce(fail(409, {}));
    const dialog = await open();
    const draft = (await within(dialog).findByRole("button", { name: /^Draft Commercial invoice/ })) as HTMLButtonElement;
    await waitFor(() => expect(draft.disabled).toBe(false));
    fireEvent.click(draft);
    const alert = (await within(dialog).findByText("server words")).closest('[role="alert"]') as HTMLElement;
    // no code: the generic link to the shipment, not a specific fix
    expect(within(alert).getByRole("link", { name: "Open the shipment" })).toBeTruthy();
    expect(push).not.toHaveBeenCalled();
  });

  it("ac3_error_sentences_and_links: a preview refusal from a shipment that lacks something shows the same sentence", async () => {
    render(
      <Providers>
        <GenerateDialog open onClose={() => {}} initial={{ type: "SLI", kind: "shipment", recordId: ids.shipment("EXP-0430") }} />
      </Providers>,
    );
    const dialog = await screen.findByRole("dialog", { name: "Generate document" });
    const alert = await within(dialog).findByText(/neither a forwarder nor a booked carrier/, undefined, { timeout: 5000 });
    expect(within(alert.closest('[role="alert"]') as HTMLElement).getByRole("link", { name: "Open the shipment's parties" }).getAttribute("href")).toBe(`/shipments/${ids.shipment("EXP-0430")}/parties`);
  });

  it("ac4_states_and_permissions: built-ins loading or failing leave only the existing types, and drafting still works", async () => {
    const generate = vi.spyOn(documentsApi, "generate");
    vi.spyOn(documentsApi, "builtinTemplates").mockImplementation(() => new Promise(() => {}));
    const dialog = await open();
    const loading = await menu(dialog);
    for (const name of NEW_NAMES) expect(loading.some((n) => n.startsWith(name))).toBe(false);
    expect(loading.some((n) => n.startsWith("Commercial invoice"))).toBe(true);
    cleanup();

    vi.spyOn(documentsApi, "builtinTemplates").mockRejectedValue(fail(500, { code: "server" }));
    const failed = await open();
    await waitFor(async () => expect((await menu(failed)).length).toBeGreaterThan(0));
    for (const name of NEW_NAMES) expect((await menu(failed)).some((n) => n.startsWith(name))).toBe(false);
    const draft = (await within(failed).findByRole("button", { name: /^Draft Commercial invoice/ })) as HTMLButtonElement;
    await waitFor(() => expect(draft.disabled).toBe(false));
    fireEvent.click(draft);
    await waitFor(() => expect(generate).toHaveBeenCalledWith(expect.objectContaining({ type: "CI", shipment_id: ship }), expect.anything()));
    await waitFor(() => expect(push).toHaveBeenCalled());
  });

  it("ac4_states_and_permissions: a role without documents:write has no generate action", async () => {
    const shown = async (demo: "demo_owner" | "demo_viewer") => {
      cleanup();
      setCurrentDemo(demo);
      render(
        <Providers>
          <DocumentsScreen />
        </Providers>,
      );
      await screen.findByRole("heading", { level: 1, name: "Documents" }, { timeout: 8000 });
      await screen.findByRole("button", { name: "More actions" }, { timeout: 8000 });
      await userEvent.click(screen.getByRole("button", { name: "More actions" }));
      await screen.findByRole("menuitem", { name: /Show archived/ });
      return { upload: screen.queryAllByRole("button", { name: "Upload document" }).length, generate: screen.queryAllByRole("menuitem", { name: "Generate document" }).length };
    };
    const owner = await shown("demo_owner");
    expect(owner).toEqual({ upload: 1, generate: 1 });
    const viewer = await shown("demo_viewer");
    expect(viewer).toEqual({ upload: 0, generate: 0 });
  });
});

it.each(["shipment", "shipment_id", "record"])("HTTP-066 resolves %s before the first SI preview", async (key) => {
  search = `generate=1&type=SI&${key}=EXP-0430`;
  const preview = vi.spyOn(documentsApi, "preview");
  render(<Providers><DocumentsScreen /></Providers>);
  await waitFor(() => expect(preview).toHaveBeenCalled());
  expect(preview.mock.calls.map(([body]) => body.shipment_id)).toEqual([ids.shipment("EXP-0430")]);
});
