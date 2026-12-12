import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { ReactNode } from "react";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { documentsApi, resetDocumentsMock } from "@/lib/api/documents";
import { usePermissions } from "@/lib/permissions";
import { TemplateTypeScreen } from "../template-screen";

let query = "";
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/settings/templates/CI", useSearchParams: () => new URLSearchParams(query) }));

beforeEach(() => {
  setApiMode("mock");
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
  query = "";
});
afterEach(() => vi.restoreAllMocks());

function Ready({ children }: { children: ReactNode }) {
  const { ready } = usePermissions();
  return (
    <>
      {ready && <span data-testid="permissions-ready" />}
      {children}
    </>
  );
}

const show = () =>
  render(
    <Providers>
      <Ready>
        <TemplateTypeScreen type="CI" />
      </Ready>
    </Providers>,
  );

describe("buyer variants list on the template screen", () => {
  it("shows Add buyer to someone who can manage settings", async () => {
    setCurrentDemo("demo_owner");
    show();
    await screen.findByTestId("permissions-ready");
    expect(await screen.findByRole("button", { name: /Add buyer/ })).toBeTruthy();
  });

  it("hides Add buyer from a viewer, who still sees the list", async () => {
    setCurrentDemo("demo_viewer");
    show();
    await screen.findByTestId("permissions-ready");
    expect(await screen.findByText("Buyer variants")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /Add buyer/ })).toBeNull();
  });
});

describe("a designed template (#333): saved by its layout, its source is the server's", () => {
  const designed = async () => (await documentsApi.templates("CI")).items.find((x) => x.name === "Meridian invoice")!;
  const open = async () => {
    setCurrentDemo("demo_owner");
    const t = await designed();
    query = `template=${t.id}`;
    show();
    await screen.findByTestId("permissions-ready");
    await screen.findByLabelText("Footer", { exact: true });
    return t;
  };
  const save = () => screen.getByRole("button", { name: "Save template" });

  it("AC1: the template picker says which templates are designed", async () => {
    await open();
    fireEvent.click(await screen.findByRole("combobox", { name: /Template/ }));
    const option = (await screen.findAllByRole("option")).find((o) => /Meridian invoice/.test(o.textContent ?? ""))!;
    expect(option.textContent).toMatch(/Designed/);
    const plain = (await screen.findAllByRole("option")).find((o) => /Invoice with bank details/.test(o.textContent ?? ""))!;
    expect(plain.textContent).not.toMatch(/Designed/);
  });

  it("saving only the name sends neither the source nor the layout, so the layout stays", async () => {
    const t = await open();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    fireEvent.change(screen.getByLabelText("Name"), { target: { value: "Meridian invoice 2" } });
    fireEvent.click(save());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(Object.keys(update.mock.calls[0][1]).sort()).toEqual(["description", "is_active", "is_default", "letterhead_lines", "name"]);
    await screen.findByText(/Saved Meridian invoice 2/);
    expect((await documentsApi.template(t.id)).layout).not.toBeNull();
  });

  it("wording changed here is saved as the layout (new shape), never with a source", async () => {
    const t = await open();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    fireEvent.change(screen.getByLabelText("Footer", { exact: true }), { target: { value: "New footer line" } });
    fireEvent.click(save());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0][1];
    expect(body).not.toHaveProperty("source");
    expect(body.layout).toMatchObject({ version: 1 });
    expect(body.layout!.blocks.find((b) => b.kind === "footer")!.options).toEqual({ text: "New footer line" });
    await screen.findByText(/Saved Meridian invoice/);
    const stored = await documentsApi.template(t.id);
    expect(stored.source).toContain("New footer line");
    expect(stored.layout).not.toBeNull();
    // What was saved is what the editor shows: nothing left to save.
    await waitFor(() => expect((save() as HTMLButtonElement).disabled).toBe(true));
  });

  it("AC: a hand-edited source asks before it discards the layout, then sends the source alone", async () => {
    const t = await open();
    const update = vi.spyOn(documentsApi, "updateTemplate");
    const source = document.getElementById("template-source") as HTMLTextAreaElement;
    fireEvent.change(source, { target: { value: `${source.value}\n<p>by hand</p>` } });
    expect(await screen.findByText(/written by hand|edited by hand/)).toBeTruthy();
    fireEvent.click(save());
    const dialog = await screen.findByRole("dialog", { name: "Replace the designed layout with your edits?" });
    expect(update).not.toHaveBeenCalled();
    fireEvent.click(within(dialog).getByRole("button", { name: "Save and discard the layout" }));
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    const body = update.mock.calls[0][1];
    expect(body.source).toContain("by hand");
    expect(body).not.toHaveProperty("layout");
    await screen.findByText(/Saved Meridian invoice/);
    expect(await documentsApi.template(t.id)).toMatchObject({ layout: null, source_generated: false });
  });

  it("a hand-written template saves its source as before, with no warning", async () => {
    setCurrentDemo("demo_owner");
    const hand = (await documentsApi.templates("CI")).items.find((x) => x.name === "Invoice with bank details")!;
    query = `template=${hand.id}`;
    show();
    await screen.findByTestId("permissions-ready");
    const update = vi.spyOn(documentsApi, "updateTemplate");
    await waitFor(() => expect(document.getElementById("template-source")).not.toBeNull());
    const source = document.getElementById("template-source") as HTMLTextAreaElement;
    fireEvent.change(source, { target: { value: `${source.value}\n<p>x</p>` } });
    fireEvent.click(save());
    await waitFor(() => expect(update).toHaveBeenCalledTimes(1));
    expect(screen.queryByRole("dialog", { name: "Replace the designed layout with your edits?" })).toBeNull();
    expect(update.mock.calls[0][1].source).toContain("<p>x</p>");
  });
});
