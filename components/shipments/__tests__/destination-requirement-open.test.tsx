import { QueryClient, QueryClientProvider, useMutation } from "@tanstack/react-query";
import { act, render, screen, waitFor } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { ApiError } from "@/lib/api/core/errors";
import { useDestinationRequirementOpen } from "@/lib/api/shipments/requirements-reference";

function Probe({ code, spy }: { code: string; spy: (e: unknown) => void }) {
  useDestinationRequirementOpen(spy);
  const m = useMutation({ mutationFn: () => Promise.reject(new ApiError({ title: "Conflict", status: 409, detail: "x", details: { code } })) });
  return <button onClick={() => m.mutate()}>go</button>;
}

function run(code: string) {
  const spy = vi.fn();
  const qc = new QueryClient({ defaultOptions: { mutations: { retry: false } } });
  render(
    <QueryClientProvider client={qc}>
      <Probe code={code} spy={spy} />
    </QueryClientProvider>,
  );
  act(() => screen.getByText("go").click());
  return spy;
}

describe("useDestinationRequirementOpen", () => {
  it("AC4: calls back when a mutation fails with 409 destination_requirement_open", async () => {
    const spy = run("destination_requirement_open");
    await waitFor(() => expect(spy).toHaveBeenCalledTimes(1));
  });

  it("AC4: ignores a 409 with another code", async () => {
    const spy = run("conflict");
    await new Promise((r) => setTimeout(r, 50));
    expect(spy).not.toHaveBeenCalled();
  });
});
