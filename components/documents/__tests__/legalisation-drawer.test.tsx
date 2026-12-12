import "@/components/ui/__tests__/helpers";
import { useState } from "react";
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { ApiError } from "@/lib/api/core/errors";
import { shipmentsApi } from "@/lib/api/shipments";
import { legalisationsApi, legalisationsMock, resetLegalisationsMock, type LegalisationJob } from "@/lib/api/legalisations";
import { addDays } from "@/lib/api/payments/dates";
import { todayIso } from "@/lib/api/legalisations";
import { LegalisationDrawer, NeededByLabel } from "../legalisation-drawer";
import { LegalisationsSection } from "../legalisations-section";

const SHIPMENT = "sh000000-0000-4000-8000-000000000017";
/** A date `days` from the workspace's today (the component counts in the workspace day, not UTC). */
const isoIn = (days: number) => addDays(todayIso(), days);

/** The shipment's documents as the documents tab lists them (the documents mock keeps its own world). */
const DOCS = [
  { id: "00000000-0000-4000-8000-0000000000d1", document_type_code: "CI", doc_number: "MER/0366/26", original_filename: "ci.pdf", is_current: true, archived_at: null },
  { id: "00000000-0000-4000-8000-0000000000d2", document_type_code: "COO", doc_number: "COO-77", original_filename: "coo.pdf", is_current: true, archived_at: null },
  { id: "00000000-0000-4000-8000-0000000000d3", document_type_code: "PL", doc_number: null, original_filename: "pl.pdf", is_current: true, archived_at: null },
];
const stubDocuments = () => vi.spyOn(shipmentsApi, "documents").mockResolvedValue({ items: DOCS, next_cursor: null } as never);

beforeEach(() => {
  stubDocuments();
  resetLegalisationsMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => vi.restoreAllMocks());

const docIds = async (n: number) => DOCS.slice(0, n).map((d) => d.id);

async function seed(over: { needed_by?: string; destination_country?: string } = {}): Promise<LegalisationJob> {
  return legalisationsApi().create(SHIPMENT, { document_ids: await docIds(2), destination_country: over.destination_country ?? "AE", needed_by: over.needed_by ?? isoIn(10) });
}

function Harness({ initial = null, canWrite = true }: { initial?: string | null; canWrite?: boolean }) {
  const [jobId, setJobId] = useState<string | null>(initial);
  return <LegalisationDrawer open onClose={() => {}} shipmentId={SHIPMENT} jobId={jobId} canWrite={canWrite} onCreated={setJobId} />;
}

const renderDrawer = (initial: string | null = null, canWrite = true) =>
  render(
    <Providers>
      <Harness initial={initial} canWrite={canWrite} />
    </Providers>,
  );

describe("DOC-15 legalisation drawer", () => {
  it("ac1_default_steps_editable: creating shows the server's steps, which can be reordered, added and removed before progress", async () => {
    renderDrawer();
    const picks = await screen.findAllByRole("checkbox");
    fireEvent.click(picks[0]);
    fireEvent.click(picks[1]);
    fireEvent.change(screen.getByLabelText(/Destination country/), { target: { value: "ae" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));

    // The steps the server filled in, in order.
    const list = await screen.findByRole("list", { name: "Documents to legalise" });
    expect(within(list).getAllByRole("listitem")).toHaveLength(2);
    const steps = (await screen.findAllByRole("listitem")).filter((li) => li.hasAttribute("data-step-status"));
    expect(steps.map((li) => li.textContent)).toEqual([expect.stringContaining("Chamber of commerce"), expect.stringContaining("Foreign ministry"), expect.stringContaining("Embassy")]);

    // Reorder, add, remove: nothing is saved until "Save steps".
    expect(screen.queryByRole("button", { name: "Save steps" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Move Chamber of commerce down" }));
    fireEvent.click(screen.getByRole("button", { name: "Add a step" }));
    fireEvent.click(screen.getByRole("button", { name: "Remove Embassy" }));
    fireEvent.click(screen.getByRole("button", { name: "Save steps" }));
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save steps" })).toBeNull());
    const [job] = await legalisationsApi().list(SHIPMENT);
    expect(job.steps.map((s) => s.kind)).toEqual(["ministry_of_foreign_affairs", "chamber_of_commerce", "other"]);
    expect(job.version).toBe(2);
  });

  it("ac2_next_step_only: only the first step that isn't done can be recorded; done asks for the date, reject for a reason, and the status follows", async () => {
    const job = await seed();
    renderDrawer(job.id);
    // Pending steps can only be submitted; done and reject come after.
    expect(await screen.findByRole("button", { name: "Mark submitted" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Mark submitted" })).toHaveLength(1);
    expect(screen.queryByRole("button", { name: "Mark done" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Reject" })).toBeNull();
    fireEvent.click(screen.getByRole("button", { name: "Mark submitted" }));
    expect(await screen.findByRole("button", { name: "Mark done" })).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark submitted" })).toBeNull();

    // Done: the date is today; reference and fee are optional.
    fireEvent.click(screen.getByRole("button", { name: "Mark done" }));
    fireEvent.change(screen.getByLabelText(/Reference/), { target: { value: "COC-7781" } });
    fireEvent.click(screen.getByRole("button", { name: "Save as done" }));
    await waitFor(() => expect(screen.getByText(/COC-7781/)).toBeTruthy());
    expect(screen.getByText("In progress")).toBeTruthy();
    // The next step is now the only actionable one, and it starts with Submit.
    const second = screen.getAllByRole("listitem").filter((li) => li.hasAttribute("data-step-status"))[1];
    expect(within(second).getByRole("button", { name: "Mark submitted" })).toBeTruthy();
    expect(screen.getAllByRole("button", { name: "Mark submitted" })).toHaveLength(1);
    fireEvent.click(screen.getByRole("button", { name: "Mark submitted" }));
    await screen.findByRole("button", { name: "Reject" });

    // Reject needs a reason.
    fireEvent.click(screen.getByRole("button", { name: "Reject" }));
    fireEvent.click(screen.getByRole("button", { name: "Record rejection" }));
    expect(await screen.findByText("Say why it was rejected.")).toBeTruthy();
    fireEvent.change(screen.getByLabelText(/Why was it rejected/), { target: { value: "Wrong signatory" } });
    fireEvent.click(screen.getByRole("button", { name: "Record rejection" }));
    await waitFor(() => expect(screen.getByText("Blocked")).toBeTruthy());
    expect(screen.getByText(/Rejected: Wrong signatory/)).toBeTruthy();
  });

  it("ac2: a person who can't write sees the job and no actions", async () => {
    const job = await seed();
    renderDrawer(job.id, false);
    expect(await screen.findByText("You can view this job but not change it.")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Mark submitted" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Add a step" })).toBeNull();
  });

  it("ac3_needed_by_tone: warn within 3 days while not done, block once past, plain otherwise", () => {
    const tone = (days: number, status: LegalisationJob["status"]) => {
      const { container, unmount } = render(<NeededByLabel job={{ needed_by: isoIn(days), status }} />);
      const el = container.querySelector("[data-tone]");
      const out = [el?.getAttribute("data-tone"), el?.textContent];
      unmount();
      return out;
    };
    expect(tone(3, "in_progress")).toEqual(["warn", expect.stringContaining("in 3 days")]);
    expect(tone(0, "pending")[0]).toBe("warn");
    expect(tone(0, "pending")[1]).toContain("today");
    expect(tone(4, "pending")[0]).toBe("neutral");
    expect(tone(-2, "in_progress")).toEqual(["block", expect.stringContaining("2 days overdue")]);
    expect(tone(2, "done")[0]).toBe("neutral");
    expect(render(<NeededByLabel job={{ needed_by: null, status: "pending" }} />).container.textContent).toBe("");
  });

  it("ac4_errors: the codes become messages; a stale version offers a reload that shows the newer job", async () => {
    const job = await seed();
    renderDrawer(job.id);
    await screen.findByRole("button", { name: "Mark submitted" });

    const spy = vi.spyOn(legalisationsMock, "updateStep");
    const problem = (status: number, code: string) => new ApiError({ title: "x", status, detail: "raw server text", details: { code } });
    for (const [code, text] of [
      ["step_transition_invalid", /can't move that way/],
      ["steps_locked", /can't change once one has started/],
      ["reason_required", /Say why it was rejected/],
    ] as const) {
      spy.mockRejectedValueOnce(problem(409, code));
      fireEvent.click(screen.getByRole("button", { name: "Mark submitted" }));
      expect((await screen.findByRole("alert")).textContent).toMatch(text);
      expect(screen.queryByRole("button", { name: "Reload" })).toBeNull();
    }

    // Someone else saved first: 412, then Reload fetches their version.
    spy.mockRestore();
    await legalisationsApi().update(SHIPMENT, job.id, { note: "changed elsewhere" }, 'W/"1"');
    fireEvent.click(screen.getByRole("button", { name: "Mark submitted" }));
    expect((await screen.findByRole("alert")).textContent).toMatch(/Someone changed this job/);
    fireEvent.click(screen.getByRole("button", { name: "Reload" }));
    expect(await screen.findByDisplayValue("changed elsewhere")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    // With the new version the same action goes through.
    fireEvent.click(screen.getByRole("button", { name: "Mark submitted" }));
    await waitFor(() => expect(screen.getByText("In progress")).toBeTruthy());
  });

  it("ac5_states: loading, empty, error and no-access in the section; a job row opens the drawer", async () => {
    const { unmount } = render(
      <Providers>
        <LegalisationsSection shipmentId={SHIPMENT} canWrite />
      </Providers>,
    );
    expect(document.querySelector(".skeleton")).not.toBeNull();
    expect(await screen.findByText("No legalisation yet")).toBeTruthy();
    expect(await screen.findByRole("button", { name: "Start legalisation" })).toBeTruthy();
    unmount();

    // Read-only people don't get the start button.
    const ro = render(
      <Providers>
        <LegalisationsSection shipmentId={SHIPMENT} canWrite={false} />
      </Providers>,
    );
    await screen.findByText("No legalisation yet");
    expect(screen.queryByRole("button", { name: "Start legalisation" })).toBeNull();
    ro.unmount();

    // Load error with a retry.
    vi.spyOn(legalisationsMock, "list").mockRejectedValueOnce(new ApiError({ title: "Server", status: 500, detail: "boom" }));
    const err = render(
      <Providers>
        <LegalisationsSection shipmentId={SHIPMENT} canWrite />
      </Providers>,
    );
    expect(await screen.findByRole("alert")).toBeTruthy();
    err.unmount();

    // No access.
    vi.spyOn(legalisationsMock, "list").mockRejectedValueOnce(new ApiError({ title: "Forbidden", status: 403, detail: "no", details: { permission: "trade:read" } }));
    const denied = render(
      <Providers>
        <LegalisationsSection shipmentId={SHIPMENT} canWrite />
      </Providers>,
    );
    expect((await screen.findByText(/access/i)).textContent).toBeTruthy();
    denied.unmount();

    // A job lists with its progress, status and countdown; opening it shows the drawer.
    vi.restoreAllMocks();
    stubDocuments();
    await seed({ needed_by: isoIn(2) });
    render(
      <Providers>
        <LegalisationsSection shipmentId={SHIPMENT} canWrite />
      </Providers>,
    );
    const row = await screen.findByRole("button", { name: "Open Legalisation · AE" });
    expect(row.textContent).toContain("0 of 3 steps done");
    expect(row.textContent).toContain("in 2 days");
    await act(async () => {
      fireEvent.click(row);
    });
    expect(await screen.findByRole("button", { name: "Mark submitted" })).toBeTruthy();
  });

  it("not found: a loaded list without the job says so", async () => {
    renderDrawer("00000000-0000-4000-8000-00000000ffff");
    expect(await screen.findByText(/no longer on the shipment/)).toBeTruthy();
  });

  it("steps required: no buyer rule asks for steps, then the job starts with them", async () => {
    renderDrawer();
    fireEvent.click((await screen.findAllByRole("checkbox"))[0]);
    fireEvent.change(screen.getByLabelText(/Destination country/), { target: { value: "ZZ" } });
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect((await screen.findAllByText(/add the steps yourself/)).length).toBeGreaterThan(0);
    expect(screen.getByRole("button", { name: "Add a step" })).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Steps")).toBeTruthy();
    await waitFor(async () => expect((await legalisationsApi().list(SHIPMENT))[0]?.steps.map((s) => s.kind)).toEqual(["chamber_of_commerce"]));
  });

  it("create: a shipment with no documents says so instead of an empty list", async () => {
    stubDocuments().mockResolvedValueOnce({ items: [], next_cursor: null } as never);
    renderDrawer();
    expect(await screen.findByText(/no documents yet/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Start" }));
    expect(await screen.findByText("Choose at least one document.")).toBeTruthy();
  });
});
