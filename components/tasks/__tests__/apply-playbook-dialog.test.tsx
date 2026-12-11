import "@/components/ui/__tests__/helpers";
import { QueryClientProvider } from "@tanstack/react-query";
import { cleanup, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import type { ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { ToastProvider } from "@/components/ui/toast";
import { apiErrorFrom, etagFor } from "@/lib/api/core";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { operationsMock, resetOperationsMock } from "@/lib/api/operations";
import { uid } from "@/lib/api/operations/mock-kit";
import { setCurrentDemo } from "@/lib/auth/demo";
import { ApplyPlaybookDialog } from "../apply-playbook-dialog";

const FCL = uid("pbk", 1);
const EXP_0421 = uid("shp", 421); // only its SI cut-off is known

function renderDialog(shipmentId = EXP_0421) {
  const client = makeQueryClient();
  const Wrapper = ({ children }: { children: ReactNode }) => (
    <QueryClientProvider client={client}>
      <ToastProvider>{children}</ToastProvider>
    </QueryClientProvider>
  );
  return render(<ApplyPlaybookDialog shipmentId={shipmentId} onClose={vi.fn()} />, { wrapper: Wrapper });
}

async function applyFcl() {
  renderDialog();
  const d = await screen.findByRole("dialog", { name: "Apply a playbook" });
  fireEvent.click(await within(d).findByRole("radio", { name: /^FCL export, sea/ }));
  fireEvent.click(await within(d).findByRole("button", { name: /^Create \d+ tasks?$/ }));
  return d;
}

beforeEach(() => {
  resetOperationsMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  setCurrentDemo(null);
});

describe("apply playbook result (AC4)", () => {
  it("ac4_shows_how_many_tasks_were_added_and_each_skipped_step_with_its_reason", async () => {
    const d = await applyFcl();
    expect(await within(d).findByText(/^\d+ tasks? added$/)).toHaveTextContent("1 task added");
    expect(within(d).getByText("Skipped steps")).toBeInTheDocument();
    expect(within(d).getByText("Declare VGM waits for its date (VGM cut-off isn't known yet)")).toBeInTheDocument();
    // Focus moves to Done so keyboard and screen-reader users land on the result, not on a removed button.
    await waitFor(() => expect(within(d).getByRole("button", { name: "Done" })).toHaveFocus());
  });

  it("ac4_a_second_apply_lists_the_already_applied_step", async () => {
    await operationsMock.applyPlaybook(EXP_0421, FCL, {});
    const d = await applyFcl();
    expect(await within(d).findByText("No new tasks added")).toBeInTheDocument();
    expect(within(d).getByText("Send SI to forwarder: already applied to this shipment")).toBeInTheDocument();
  });
});

describe("apply errors", () => {
  it("a 404 for an archived playbook shows the archived message and drops it from the list", async () => {
    renderDialog();
    const d = await screen.findByRole("dialog", { name: "Apply a playbook" });
    fireEvent.click(await within(d).findByRole("radio", { name: /^FCL export, sea/ }));
    const create = await within(d).findByRole("button", { name: /^Create \d+ tasks?$/ });
    await operationsMock.archivePlaybook(FCL, etagFor(2));
    fireEvent.click(create);
    expect(await within(d).findByText("This playbook is archived, so it can't be applied.")).toBeInTheDocument();
    await waitFor(() => expect(within(d).queryByRole("radio", { name: /^FCL export, sea/ })).toBeNull());
  });

  it("a 404 for a missing shipment is not reported as an archived playbook", async () => {
    renderDialog();
    const d = await screen.findByRole("dialog", { name: "Apply a playbook" });
    fireEvent.click(await within(d).findByRole("radio", { name: /^FCL export, sea/ }));
    const create = await within(d).findByRole("button", { name: /^Create \d+ tasks?$/ });
    vi.spyOn(operationsMock, "applyPlaybook").mockRejectedValueOnce(apiErrorFrom({ title: "Not found", status: 404, detail: "We couldn't find that shipment.", details: null }));
    fireEvent.click(create);
    expect(await within(d).findByText("We couldn't find that shipment.")).toBeInTheDocument();
    expect(within(d).queryByText("This playbook is archived, so it can't be applied.")).toBeNull();
    expect(within(d).getByRole("radio", { name: /^FCL export, sea/ })).toBeInTheDocument();
  });

  it("the error clears when another playbook is picked", async () => {
    renderDialog();
    const d = await screen.findByRole("dialog", { name: "Apply a playbook" });
    fireEvent.click(await within(d).findByRole("radio", { name: /^FCL export, sea/ }));
    const create = await within(d).findByRole("button", { name: /^Create \d+ tasks?$/ });
    vi.spyOn(operationsMock, "applyPlaybook").mockRejectedValueOnce(apiErrorFrom({ title: "Not found", status: 404, detail: "We couldn't find that shipment.", details: null }));
    fireEvent.click(create);
    await within(d).findByText("We couldn't find that shipment.");
    fireEvent.click(within(d).getByRole("radio", { name: /^Dangerous goods add-on/ }));
    expect(within(d).queryByText("We couldn't find that shipment.")).toBeNull();
  });

  it("a skipped step the playbook no longer has is still reported, without a made-up name or date", async () => {
    renderDialog();
    const d = await screen.findByRole("dialog", { name: "Apply a playbook" });
    fireEvent.click(await within(d).findByRole("radio", { name: /^FCL export, sea/ }));
    const create = await within(d).findByRole("button", { name: /^Create \d+ tasks?$/ });
    vi.spyOn(operationsMock, "applyPlaybook").mockResolvedValueOnce({ created: [], skipped: [{ step_id: uid("pbs", 777), reason: "anchor_unknown" }] });
    fireEvent.click(create);
    expect(await within(d).findByText("1 waits for its date.")).toBeInTheDocument();
  });
});
