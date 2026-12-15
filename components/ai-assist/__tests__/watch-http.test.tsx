import "@/components/ui/__tests__/helpers";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { setApiMode } from "@/lib/api/core/config";
import { RegulatoryWatchScreen } from "../regulatory-watch/regulatory-watch-screen";

vi.mock("@/lib/api/me", () => ({ useAiEnabled: () => ({ loading: false, enabled: true }) }));
vi.mock("../shared", () => ({
  useParam: (key: string) => [key === "view" ? "sources" : key === "id" ? "p1" : null, vi.fn()],
  CardsSkeleton: () => null,
  ScrollRail: () => null,
}));
vi.mock("../regulatory-watch/proposal-drawer", () => ({ ProposalDrawer: () => <div>drawer</div> }));
vi.mock("@/components/shell/panel", () => ({ PageHeader: () => null, PageBody: ({ children }: React.PropsWithChildren) => children }));
afterEach(() => { setApiMode("mock"); vi.unstubAllGlobals(); });

it("keeps unsupported tenant reads and deep-linked decisions offline even with AI enabled", () => {
  setApiMode("http");
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  const client = new QueryClient();
  render(<QueryClientProvider client={client}><RegulatoryWatchScreen /></QueryClientProvider>);
  expect(client.getQueryCache().getAll()).toHaveLength(0);
  expect(fetch).not.toHaveBeenCalled();
  expect(screen.queryByText("drawer")).toBeNull();
  expect(screen.getByRole("status").textContent).toBeTruthy();
});
