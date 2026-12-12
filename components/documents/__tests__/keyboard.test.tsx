import "@/components/ui/__tests__/helpers";
import { act, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetMockGates } from "@/lib/api/me/mock";
import { DOCUMENTS_MOCK_IDS as ids, documentsApi, resetDocumentsMock, type DocumentFields } from "@/lib/api/documents";
import { allFields, fieldId, reviewQueue } from "@/lib/api/documents/logic";
import { FieldReview } from "../field-review";

beforeEach(() => {
  resetDocumentsMock();
  resetMockGates();
  setCurrentDemo(null);
});

async function setup() {
  const id = ids.document("0415-coo");
  const fields: DocumentFields = await documentsApi.fields(id);
  const queue = reviewQueue(allFields(fields));
  const state = { active: fieldId(queue[0]) as string | null };
  const ui = () => (
    <Providers>
      <FieldReview documentId={id} fields={fields} readOnlyReason={null} ai mode="review" activeId={state.active} onActive={(x) => (state.active = x)} />
    </Providers>
  );
  const view = render(ui());
  return { state, queue, view, rerender: () => view.rerender(ui()) };
}

describe("AC3 document review shortcuts", () => {
  it("ignore J, K, E and Enter while typing in an input, textarea or select", async () => {
    const { state, queue, rerender } = await setup();
    const first = fieldId(queue[0]);
    const confirmField = vi.spyOn(documentsApi, "confirmField");
    for (const tag of ["input", "textarea", "select"] as const) {
      const el = document.createElement(tag);
      document.body.appendChild(el);
      el.focus();
      for (const key of ["j", "k", "e", "Enter", "ArrowDown"]) fireEvent.keyDown(el, { key });
      rerender();
      expect(state.active).toBe(first);
      // Enter typed into the field confirms nothing.
      expect(confirmField).not.toHaveBeenCalled();
      // No correction form opened by the E typed into the field.
      expect(screen.queryByRole("textbox", { name: /Value of/ })).toBeNull();
      el.remove();
    }
    // A contenteditable region counts as typing too.
    const ce = document.createElement("div");
    ce.contentEditable = "true";
    Object.defineProperty(ce, "isContentEditable", { value: true });
    document.body.appendChild(ce);
    fireEvent.keyDown(ce, { key: "j" });
    expect(state.active).toBe(first);
    ce.remove();
    // The same key outside a field still works.
    act(() => {
      fireEvent.keyDown(window, { key: "j" });
    });
    expect(state.active).toBe(fieldId(queue[1]));
  });

  it("Enter outside a field confirms the active finding (the control for the typing check)", async () => {
    const { queue } = await setup();
    const confirmField = vi.spyOn(documentsApi, "confirmField");
    const row = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(fieldId(queue[0]))}"]`)!;
    row.focus();
    await act(async () => {
      fireEvent.keyDown(window, { key: "Enter" });
    });
    await waitFor(() => expect(confirmField).toHaveBeenCalledTimes(1));
  });

  it("Esc closes the correction and puts focus back on the finding", async () => {
    const { queue } = await setup();
    const row = document.querySelector<HTMLElement>(`[data-field="${CSS.escape(fieldId(queue[0]))}"]`)!;
    act(() => {
      fireEvent.keyDown(window, { key: "e" });
    });
    const input = await screen.findByRole("textbox", { name: /Value of/ });
    await waitFor(() => expect(document.activeElement).toBe(input));
    expect(row.contains(input)).toBe(true);
    fireEvent.keyDown(input, { key: "Escape" });
    await waitFor(() => expect(screen.queryByRole("textbox", { name: /Value of/ })).toBeNull());
    await waitFor(() => expect(row.contains(document.activeElement) && document.activeElement?.tagName === "BUTTON").toBe(true));
  });
});
