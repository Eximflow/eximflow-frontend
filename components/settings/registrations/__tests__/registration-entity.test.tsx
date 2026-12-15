import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { ENTITY_HK, ENTITY_IN, REGISTRATIONS } from "@/lib/api/entities/fixtures";
import { entitiesTable } from "@/lib/api/entities/mock";
import { registrationsMock } from "@/lib/api/registrations";
import { registrationsTable } from "@/lib/api/registrations/mock";

const nav = vi.hoisted(() => ({ search: "", replace: vi.fn() }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: nav.replace }),
  useSearchParams: () => new URLSearchParams(nav.search),
  usePathname: () => "/settings/registrations",
}));

const { RegistrationsScreen } = await import("../registrations-screen");
const { EntityDetailDrawer } = await import("../../entities/entity-detail");

const REX_NAME = "Registered Exporter (REX) number";

beforeEach(() => {
  resetSetupMocks();
  nav.search = "";
  nav.replace.mockReset();
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

const pick = async (user: ReturnType<typeof userEvent.setup>, dialog: HTMLElement, name: RegExp, option: RegExp) => {
  await user.click(within(dialog).getByRole("combobox", { name }));
  await user.click(await screen.findByRole("option", { name: option }));
};

describe("registrations with a legal entity (#227)", () => {
  it("ac5_entity_field_and_prefill", async () => {
    const user = userEvent.setup();
    const create = vi.spyOn(registrationsMock, "create");
    render(
      <Providers>
        <RegistrationsScreen />
      </Providers>,
    );

    // two legal entities: the drawer asks which one, the list names it
    await user.click(await screen.findByRole("button", { name: "Add registration" }));
    const drawer = await screen.findByRole("dialog", { name: "Add registration" });
    await waitFor(() => expect(within(drawer).getByRole("combobox", { name: /Legal entity/ }).textContent).toContain("Synthetic Exports Pvt Ltd"));
    await pick(user, drawer, /^Type/, new RegExp(REX_NAME.replace(/[()]/g, "\\$&")));

    // the backend's refusal of the number shows on the number field
    await user.type(within(drawer).getByRole("textbox", { name: /Number/ }), "BAD1");
    await user.click(within(drawer).getByRole("button", { name: "Add registration" }));
    expect(await within(drawer).findByText("A REX number starts with IN, then letters and digits.")).toBeTruthy();
    expect(create).toHaveBeenCalledTimes(1);

    const number = within(drawer).getByRole("textbox", { name: /Number/ });
    await user.clear(number);
    await user.type(number, "inrex00000123");
    await user.click(within(drawer).getByRole("button", { name: "Add registration" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(2));
    expect(create.mock.calls[1][0]).toMatchObject({ type_code: "REX", number: "INREX00000123", entity_id: ENTITY_IN });
    expect(create.mock.calls[1][1]?.idempotencyKey).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("dialog", { name: "Add registration" })).toBeNull());
    expect(registrationsTable.all().find((r) => r.type_code === "REX")?.entity_id).toBe(ENTITY_IN);
    // the list shows the entity's code in its own column
    expect(await screen.findAllByText("SYN-IN")).not.toHaveLength(0);
    expect(screen.getAllByText("Legal entity").length).toBeGreaterThan(0);
  });

  it("ac5_entity_field_and_prefill: ?new=REX&entity= opens the drawer prefilled, and one entity hides the field and sends no entity_id", async () => {
    nav.search = `new=REX&entity=${ENTITY_IN}`;
    const create = vi.spyOn(registrationsMock, "create");
    const user = userEvent.setup();
    const first = render(
      <Providers>
        <RegistrationsScreen />
      </Providers>,
    );
    const drawer = await screen.findByRole("dialog", { name: "Add registration" });
    await waitFor(() => expect(within(drawer).getByRole("combobox", { name: /Legal entity/ }).textContent).toContain("Synthetic Exports Pvt Ltd"));
    expect(within(drawer).getByRole("combobox", { name: /^Type/ }).textContent).toContain(REX_NAME);
    await user.click(within(drawer).getByRole("button", { name: "Cancel" }));
    expect(nav.replace).toHaveBeenCalledWith("/settings/registrations");
    first.unmount();

    // a workspace with one legal entity
    entitiesTable.replaceAll(entitiesTable.all().filter((e) => e.id === ENTITY_IN));
    nav.search = "";
    render(
      <Providers>
        <RegistrationsScreen />
      </Providers>,
    );
    await user.click(await screen.findByRole("button", { name: "Add registration" }));
    const single = await screen.findByRole("dialog", { name: "Add registration" });
    expect(within(single).queryByRole("combobox", { name: /Legal entity/ })).toBeNull();
    await pick(user, single, /^Type/, new RegExp(REX_NAME.replace(/[()]/g, "\\$&")));
    await user.type(within(single).getByRole("textbox", { name: /Number/ }), "INREX00000456");
    await user.click(within(single).getByRole("button", { name: "Add registration" }));
    await waitFor(() => expect(create).toHaveBeenCalledTimes(1));
    expect(create.mock.calls[0][0]).not.toHaveProperty("entity_id");
    expect(ENTITY_HK).toBeTruthy();
  });

  it("ac6_entity_detail_rex_link", async () => {
    const entity = entitiesTable.find(ENTITY_IN);
    const view = () => (
      <Providers>
        <EntityDetailDrawer entity={entity} onClose={() => {}} onEdit={() => {}} />
      </Providers>
    );
    const first = render(view());
    const link = await screen.findByRole("link", { name: "Add REX number" });
    expect(link.getAttribute("href")).toBe(`/settings/registrations?new=REX&entity=${ENTITY_IN}`);
    first.unmount();

    // without settings:manage there is nothing to add
    setCurrentDemo("demo_viewer");
    const viewer = render(view());
    await screen.findByText("Importer-Exporter Code");
    expect(screen.queryByRole("link", { name: "Add REX number" })).toBeNull();
    viewer.unmount();
    setCurrentDemo("demo_owner");

    // an entity whose country pack has no REX
    const hk = render(
      <Providers>
        <EntityDetailDrawer entity={entitiesTable.find(ENTITY_HK)} onClose={() => {}} onEdit={() => {}} />
      </Providers>,
    );
    await screen.findByText("Business registration number");
    expect(screen.queryByRole("link", { name: "Add REX number" })).toBeNull();
    hk.unmount();

    // with a live REX registration it is listed like any other and the link is gone
    const base = REGISTRATIONS[ENTITY_IN];
    const rex = { ...base[0], id: "00000000-0000-4000-8000-000000000999", type_code: "REX", type_name: REX_NAME, number: "INREX00000123" };
    // an expired REX is not live: the link stays
    REGISTRATIONS[ENTITY_IN] = [...base, { ...rex, status: "expired" as const }];
    try {
      const expired = render(view());
      expect(await screen.findByRole("link", { name: "Add REX number" })).toBeTruthy();
      expired.unmount();
    } finally {
      REGISTRATIONS[ENTITY_IN] = base;
    }
    REGISTRATIONS[ENTITY_IN] = [...base, rex];
    try {
      render(view());
      expect(await screen.findByText("INREX00000123")).toBeTruthy();
      expect(screen.getByText(REX_NAME)).toBeTruthy();
      expect(screen.queryByRole("link", { name: "Add REX number" })).toBeNull();
    } finally {
      REGISTRATIONS[ENTITY_IN] = base;
    }
  });
  it("fix round: seeded registrations belong to the default entity, and the single-type rule is per entity", async () => {
    expect((await registrationsMock.list()).items.every((r) => r.entity_id === ENTITY_IN)).toBe(true);
    // the default entity already holds its one IEC (an omitted entity means the default one) ...
    await expect(registrationsMock.create({ type_code: "IEC", number: "AAACM5678C", country: "IN", print_on_documents: true })).rejects.toMatchObject({ code: "registration_single" });
    // ... another legal entity can hold its own
    const other = await registrationsMock.create({ type_code: "IEC", number: "AAACM5678C", country: "IN", entity_id: ENTITY_HK, print_on_documents: true });
    expect(other.entity_id).toBe(ENTITY_HK);
  });

  it("fix round: ?new=REX is ignored without settings:manage, and without an entity in the link the person picks it", async () => {
    nav.search = "new=REX";
    setCurrentDemo("demo_viewer");
    const viewer = render(
      <Providers>
        <RegistrationsScreen />
      </Providers>,
    );
    await screen.findByText("Owners and admins add and change registrations.");
    expect(screen.queryByRole("dialog", { name: "Add registration" })).toBeNull();
    viewer.unmount();

    setCurrentDemo("demo_owner");
    render(
      <Providers>
        <RegistrationsScreen />
      </Providers>,
    );
    const drawer = await screen.findByRole("dialog", { name: "Add registration" });
    expect(within(drawer).getByRole("combobox", { name: /Legal entity/ }).textContent).not.toContain("Synthetic");
    expect(within(drawer).getByRole("combobox", { name: /^Type/ }).textContent).toContain(REX_NAME);
  });
});

it("opens only the registration named by an alert without requesting an edit", async () => {
  const target = registrationsTable.all().find((r) => r.type_code === "IEC")!;
  nav.search = `id=${target.id}`;
  render(<Providers><RegistrationsScreen /></Providers>);
  expect(await screen.findByText(target.number)).toBeVisible();
  expect(screen.queryByText("27AAACM1234C1Z4")).toBeNull();
  expect(screen.queryByRole("dialog")).toBeNull();
  await userEvent.click(screen.getByRole("button", { name: "Back" }));
  expect(nav.replace).toHaveBeenCalledWith("/settings/registrations");
});

it("does not fall back to unrelated registrations when an alert target is missing", async () => {
  nav.search = "id=missing";
  render(<Providers><RegistrationsScreen /></Providers>);
  expect(await screen.findByText("This record doesn't exist or was removed.")).toBeVisible();
  expect(screen.queryByText("AAACM1234C")).toBeNull();
});
