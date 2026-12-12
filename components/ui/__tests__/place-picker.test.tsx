import "@/components/ui/__tests__/helpers";
import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { defineMockOp, mockResponse, setApiMode } from "@/lib/api/core";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { masterListsMock } from "@/lib/api/master-lists/mock";
import { searchPlacesMock } from "@/lib/api/places/mock";
import { PlaceCodeName, PlacePicker, PortCodeName } from "../pickers";

let calls: { q?: string | null; limit?: number }[] = [];
let failing = false;
let release: (() => void) | null = null;
let hold = false;
let restore: () => void = () => {};

beforeEach(() => {
  resetSetupMocks();
  setMockActor(null);
  setApiMode("mock");
  calls = [];
  failing = false;
  hold = false;
  release = null;
  restore = defineMockOp("search_places", async ({ query }) => {
    calls.push({ q: query?.q, limit: query?.limit });
    if (hold) await new Promise<void>((r) => (release = r));
    if (failing) throw new Error("boom");
    return mockResponse(await searchPlacesMock(query ?? {}));
  });
});
afterEach(() => {
  restore();
  setApiMode(null);
});

function Harness({ initial = "", onValue }: { initial?: string; onValue?: (v: string) => void }) {
  const [v, setV] = useState(initial);
  return (
    <Providers>
      <PlacePicker
        label="Place of receipt"
        value={v}
        onChange={(x) => {
          setV(x);
          onValue?.(x);
        }}
      />
      <output data-testid="value">{v}</output>
    </Providers>
  );
}
const value = () => screen.getByTestId("value").textContent;

describe("place picker", () => {
  it("ac4_search_and_store_code", async () => {
    await masterListsMock.create("ports", { code: "INVDA", name: "Vadodara ICD", country_code: "IN", place_kind: "icd", nearest_port: "INMUN" });
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Place of receipt" });
    await userEvent.type(input, "vado");
    await waitFor(() => expect(calls.some((c) => c.q === "vado")).toBe(true));
    // debounced: typing four letters did not send four searches
    expect(calls.filter((c) => c.q && c.q !== "vado").length).toBe(0);
    expect(calls.find((c) => c.q === "vado")?.limit).toBe(20);
    const own = await screen.findByRole("option", { name: /Vadodara ICD/ });
    expect(screen.getByText("Your places")).toBeInTheDocument();
    expect(own).toHaveTextContent("Inland container depot");
    // custom places come first
    const options = screen.getAllByRole("option");
    expect(options[0]).toBe(own);
    await userEvent.click(own);
    expect(value()).toBe("INVDA");
    expect((input as HTMLInputElement).value).toBe("Vadodara ICD");
  });

  it("ac4_free_text_still_works", async () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Place of receipt" });
    await userEvent.type(input, "Zzqx yard 7");
    const use = await screen.findByRole("option", { name: /Use "Zzqx yard 7"/ });
    await userEvent.click(use);
    expect(value()).toBe("Zzqx yard 7");
    expect((input as HTMLInputElement).value).toBe("Zzqx yard 7");
  });

  it("ac4_existing_free_text_shown", async () => {
    render(<Harness initial="Old godown, Surat" />);
    expect((screen.getByRole("combobox", { name: "Place of receipt" }) as HTMLInputElement).value).toBe("Old godown, Surat");
  });

  it("ac1_reopened_picker_and_label_show_the_name", async () => {
    await masterListsMock.create("ports", { code: "INVDA", name: "Vadodara ICD", country_code: "IN", place_kind: "icd", nearest_port: "INMUN" });
    render(
      <Providers>
        <PlacePicker label="Place of receipt" value="INVDA" onChange={() => {}} />
        <PlaceCodeName value="INVDA" />
        <PlaceCodeName value="Old godown, Surat" />
      </Providers>,
    );
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Place of receipt" }) as HTMLInputElement).value).toBe("Vadodara ICD"));
    expect(await screen.findByText(/· Vadodara ICD/)).toHaveTextContent("INVDA · Vadodara ICD");
    // free text and unknown codes stay as stored; the lookup is one search by the code
    expect(screen.getByText("Old godown, Surat")).toBeInTheDocument();
    expect(calls.some((c) => c.q === "INVDA" && c.limit === 20)).toBe(true);
    expect(calls.some((c) => c.q === "Old godown, Surat")).toBe(false);
  });

  it("ac1_port_code_resolves_even_when_an_own_place_matches_first", async () => {
    await masterListsMock.create("ports", { code: "INXYZ", name: "Inmun yard", country_code: "IN", place_kind: "cfs", nearest_port: "INMUN" });
    render(
      <Providers>
        <PlaceCodeName value="INMUN" />
        <PlacePicker label="Place of receipt" value="INMUN" onChange={() => {}} />
      </Providers>,
    );
    expect(await screen.findByText(/· Mundra$/)).toHaveTextContent("INMUN · Mundra");
    await waitFor(() => expect((screen.getByRole("combobox", { name: "Place of receipt" }) as HTMLInputElement).value).toBe("Mundra"));
    expect(calls.find((c) => c.q === "INMUN")?.limit).toBe(20);
  });

  it("ac1_unknown_code_without_spaces_keeps_the_stored_text", async () => {
    render(
      <Providers>
        <PlaceCodeName value="ZZQX9" />
        <PortCodeName value="ZZQX9" />
        <PortCodeName value="INMUN" />
      </Providers>,
    );
    await waitFor(() => expect(calls.some((c) => c.q === "ZZQX9")).toBe(true));
    expect(await screen.findByText(/· Mundra$/)).toHaveTextContent("INMUN · Mundra");
    expect(screen.getAllByText("ZZQX9")).toHaveLength(2);
  });

  it("ac7_states_and_errors", async () => {
    render(<Harness />);
    const input = screen.getByRole("combobox", { name: "Place of receipt" });
    // loading: the list is marked busy while the search is out, and typing is not blocked
    hold = true;
    await userEvent.type(input, "mumb");
    await waitFor(() => expect(screen.getByRole("listbox")).toHaveAttribute("aria-busy", "true"));
    expect((input as HTMLInputElement).value).toBe("mumb");
    hold = false;
    release?.();
    await userEvent.clear(input);
    await userEvent.type(input, "qqqqzzzz");
    expect(await screen.findByRole("option", { name: "No place found" })).toHaveAttribute("aria-disabled", "true");
    await userEvent.clear(input);
    failing = true;
    await userEvent.type(input, "kolk");
    expect(await screen.findByText("Couldn't search places. You can still type the place.")).toBeInTheDocument();
    // typing stays possible: the text can still be used as typed
    await userEvent.click(await screen.findByRole("option", { name: /Use "kolk"/ }));
    expect(value()).toBe("kolk");
  });
});
