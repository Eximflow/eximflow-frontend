import "@/components/ui/__tests__/helpers";
import { act, cleanup, fireEvent, renderHook, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { PackForm } from "../form/pack-form";
import { useForm, type FieldSpec } from "../form/form";
import { renderWithProviders } from "./utils";

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn(), replace: vi.fn(), refresh: vi.fn() }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

beforeEach(() => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  cleanup();
  setApiMode(null);
  setCurrentDemo(null);
});

const fields: FieldSpec[] = [{ name: "a", label: "A", type: "text" }];

describe("useForm.markSaved", () => {
  it("makes the sent values the baseline and keeps what was typed since as unsaved", () => {
    const { result } = renderHook(() => useForm(fields, { a: "" }));
    act(() => result.current.setValue("a", "sent"));
    const sent = result.current.values;
    expect(result.current.dirty).toBe(true);
    act(() => result.current.setValue("a", "typed after"));
    act(() => result.current.markSaved(sent));
    expect(result.current.values.a).toBe("typed after");
    expect(result.current.dirty).toBe(true);
    act(() => result.current.setValue("a", "sent"));
    expect(result.current.dirty).toBe(false);
  });
});

describe("PackForm: a field edited while the save is still settling", () => {
  it("stays unsaved; a plain save leaves nothing unsaved", async () => {
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    const onSave = vi.fn(async () => gate);
    renderWithProviders(<PackForm country="IN" section="registrations" onSave={onSave} />);
    const first = (await screen.findAllByRole("textbox"))[0] as HTMLInputElement;
    const saveBtn = () => screen.getByRole("button", { name: /^Save/ }) as HTMLButtonElement;
    fireEvent.change(first, { target: { value: "ABCDE12345" } });
    await waitFor(() => expect(saveBtn().disabled).toBe(false));
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(1));
    fireEvent.change(first, { target: { value: "ABCDE99999" } });
    await act(async () => release());
    await waitFor(() => expect(screen.queryByText("Saving…")).toBeNull());
    expect(first.value).toBe("ABCDE99999");
    expect(saveBtn().disabled).toBe(false);
    // Saving again with nothing typed meanwhile leaves the form clean.
    fireEvent.click(saveBtn());
    await waitFor(() => expect(onSave).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(saveBtn().disabled).toBe(true));
  });
});
