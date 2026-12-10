import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import * as mockDb from "@/lib/api/payments/mock/db";
import { resetAllMoneyMocks } from "@/lib/api/payments/mock";
import { AgeingScreen } from "../ageing/ageing-screen";

vi.mock("@/lib/api/payments/mock/db", async (orig) => {
  const m = await orig<typeof import("@/lib/api/payments/mock/db")>();
  return { ...m, ageing: vi.fn(m.ageing) };
});

let search = "";
vi.mock("next/navigation", () => ({
  usePathname: () => "/payments/ageing",
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(search),
}));

function renderScreen() {
  const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  return render(
    <QueryClientProvider client={qc}>
      <AgeingScreen />
    </QueryClientProvider>,
  );
}

beforeEach(() => {
  search = "";
  setApiMode("mock");
  resetAllMoneyMocks();
});
afterEach(() => {
  setApiMode(null);
  vi.mocked(mockDb.ageing).mockClear();
});

describe("AgeingScreen currency (#335)", () => {
  it("does not send the base currency as a filter by default, so every invoice currency shows", async () => {
    const spy = vi.mocked(mockDb.ageing);
    renderScreen();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0]?.currency).toBeUndefined();
    await waitFor(() => expect(screen.getAllByText(/USD/).length).toBeGreaterThan(0));
  });

  it("sends currency only when the person picks one", async () => {
    search = "currency=USD";
    const spy = vi.mocked(mockDb.ageing);
    renderScreen();
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(spy.mock.calls[0][0]?.currency).toBe("USD");
  });
});
