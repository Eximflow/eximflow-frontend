import { expect, it, vi } from "vitest";
import { httpPrintApi } from "../api";
import { ALL_SAMPLES } from "../samples";
import { PRINT_KINDS } from "../types";

it("renders every gallery sample locally even with the HTTP adapter", async () => {
  const network = vi.spyOn(globalThis, "fetch");
  try {
    expect(new Set(ALL_SAMPLES.map(({ data }) => data.kind))).toEqual(new Set(PRINT_KINDS));
    for (const { data, id } of ALL_SAMPLES) {
      expect(await httpPrintApi.getDocument(data.kind, id)).toEqual(data);
    }
    expect(network).not.toHaveBeenCalled();
  } finally {
    network.mockRestore();
  }
});
