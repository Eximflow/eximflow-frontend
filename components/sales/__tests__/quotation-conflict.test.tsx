import { useState } from "react";
import { act, fireEvent, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { renderWithProviders } from "@/components/patterns/__tests__/utils";
import { useShortcutListener } from "@/components/shell/shortcuts";
import { quotationsApi } from "@/lib/api/quotations";
import { resetSalesMock, salesDb, type Quotation } from "@/lib/api/sales";
import { setCurrentDemo } from "@/lib/auth/demo";
import { mergeEditor } from "../quotations/merge-editor";
import type { SalesT } from "../shared";
import { QuoteEditor, editorStateFrom } from "../quotations/quote-editor";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }), usePathname: () => "/sales/quotations/x", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  resetSalesMock();
  setCurrentDemo("demo_owner");
});
afterEach(() => setCurrentDemo(null));

function Host({ q }: { q: Quotation }) {
  useShortcutListener();
  const [state, setState] = useState(() => editorStateFrom(q));
  return <QuoteEditor q={q} editable costsVisible state={state} setState={setState} onStatus={() => {}} autosavePaused onResumeAutosave={() => {}} />;
}

async function staleEdit(remoteNotes?: string) {
  const q = await quotationsApi.get(salesDb().quotations.all().find((x) => x.status === "draft" && x.lines.length > 0)!.id);
  renderWithProviders(<Host q={q} />);
  fireEvent.change(screen.getByLabelText("Notes"), { target: { value: "Local note" } });
  const remote = await quotationsApi.update(q.id, { payment_terms: "Other tab terms", ...(remoteNotes && { notes: remoteNotes }) }, q.version);
  await act(async () => {
    window.dispatchEvent(new KeyboardEvent("keydown", { key: "s", ctrlKey: true, bubbles: true, cancelable: true }));
  });
  await screen.findByRole("button", { name: "Keep my changes" });
  return remote;
}

it("keeps independent edits after a version conflict and refreshes the editor", async () => {
  const remote = await staleEdit();
  fireEvent.click(screen.getByRole("button", { name: "Keep my changes" }));
  await waitFor(async () => expect((await quotationsApi.get(remote.id)).version).toBe(remote.version + 1));
  expect(await quotationsApi.get(remote.id)).toMatchObject({ notes: "Local note", payment_terms: "Other tab terms" });
  expect(screen.getByLabelText("Payment terms")).toHaveValue("Other tab terms");
});

it("shows competing values and loads the saved version without another write", async () => {
  const remote = await staleEdit("Remote note");
  expect(screen.getByRole("cell", { name: "Remote note" })).toBeVisible();
  expect(screen.getByRole("cell", { name: "Local note" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Load theirs" }));
  expect(screen.getByLabelText("Notes")).toHaveValue("Remote note");
  expect(await quotationsApi.get(remote.id)).toEqual(remote);
});

it("rechecks the version if another tab saves again while the conflict is open", async () => {
  const remote = await staleEdit();
  const newer = await quotationsApi.update(remote.id, { payment_terms: "Latest terms", notes: "Latest note" }, remote.version);
  fireEvent.click(screen.getByRole("button", { name: "Keep my changes" }));
  expect(await screen.findByRole("cell", { name: "Latest note" })).toBeVisible();
  fireEvent.click(screen.getByRole("button", { name: "Keep my changes" }));
  await waitFor(async () => expect(await quotationsApi.get(newer.id)).toMatchObject({
    version: newer.version + 1, payment_terms: "Latest terms", notes: "Local note",
  }));
});

it("retains a separate line edit and an added row when a save regenerates line ids", () => {
  const q = salesDb().quotations.all().find((x) => x.status === "draft" && x.lines.length > 0)!;
  const base = editorStateFrom(q);
  const mine = editorStateFrom(q);
  const theirs = editorStateFrom(q);
  mine.rows[0].quantity = "254";
  theirs.rows[0].unit_price = "10";
  theirs.rows[0].key = "replacement";
  theirs.rows.push({ ...theirs.rows[0], key: "new", description: "New row" });
  const result = mergeEditor(base, mine, theirs, ((key: string) => key) as SalesT, true);
  expect(result.state.rows).toHaveLength(base.rows.length + 1);
  expect(result.state.rows[0]).toMatchObject({ quantity: "254", unit_price: "10" });
  expect(result.state.rows.at(-1)?.description).toBe("New row");
  expect(result.differences).toEqual([]);
});
