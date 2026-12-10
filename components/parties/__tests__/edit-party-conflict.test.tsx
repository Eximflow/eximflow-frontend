import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/parties",
}));
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { ToastProvider } from "@/components/ui/toast";
import "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core";
import { resetPartiesMock, useParty } from "@/lib/api/parties";
import { mockPartiesApi } from "@/lib/api/parties/mock/adapter";
import { PARTY_IDS } from "@/lib/api/parties/mock/fixtures";
import { EditPartyDrawer } from "../edit-party-drawer";

beforeEach(() => {
  setApiMode("mock");
  resetPartiesMock();
});
afterEach(() => setApiMode(null));

function Screen({ id }: { id: string }) {
  const party = useParty(id);
  const [open, setOpen] = useState(true);
  useEffect(() => void 0, []);
  return party.data && open ? <EditPartyDrawer party={party.data} open onClose={() => setOpen(false)} /> : null;
}

/** The real http adapter against a fake backend that behaves like app/core/http.py: PATCH needs a matching If-Match, else 412. */
function fakeBackend(seed: Record<string, unknown>) {
  const server = { rec: { ...seed } as Record<string, unknown> & { version: number } };
  vi.stubGlobal(
    "fetch",
    vi.fn(async (url: string, init: RequestInit) => {
      const u = new URL(url);
      const method = init.method ?? "GET";
      const json = (status: number, body: unknown) => new Response(JSON.stringify(body), { status, headers: { "Content-Type": "application/json" } });
      if (!u.pathname.endsWith(`/parties/${seed.id}`)) return json(200, /(countries|currencies|packs|languages|incoterms)/.test(u.pathname) ? [] : { items: [], next_cursor: null });
      if (method === "GET") return json(200, server.rec);
      const ifMatch = (init.headers as Record<string, string>)["If-Match"];
      if (ifMatch !== `W/"${server.rec.version}"`) return json(412, { title: "Precondition failed", status: 412, code: "precondition_failed", details: { current_version: server.rec.version } });
      server.rec = { ...server.rec, ...JSON.parse(init.body as string), version: server.rec.version + 1 };
      return json(200, server.rec);
    }),
  );
  return server;
}

describe("EditPartyDrawer 412 over http (#337)", () => {
  afterEach(() => vi.unstubAllGlobals());
  it("opens the conflict dialog when the backend answers 412, then saves with my choices", async () => {
    setApiMode("http");
    const loaded = await mockPartiesApi.get(PARTY_IDS["osaka"]);
    const server = fakeBackend({ ...loaded, addresses: [], contacts: [] });
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <Screen id={loaded.id} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    const short = await screen.findByLabelText(/Short name/i);
    server.rec = { ...server.rec, display_name: "Alpha", version: loaded.version + 1 }; // A saved first
    fireEvent.change(short, { target: { value: "Bravo" } });
    fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    const save = await screen.findByRole("button", { name: "Save with my choices" }, { timeout: 3000 });
    // The drawer must not stay modal under the dialog: a modal drawer sets body { pointer-events: none } (so the dialog
    // can't be clicked) and dismisses itself when focus moves into the dialog, which unmounts the dialog (#337).
    expect(document.body.style.pointerEvents).not.toBe("none");
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save with my choices" })).toBeNull());
    expect(server.rec).toMatchObject({ display_name: "Bravo", version: loaded.version + 2 });
  });
});

describe("EditPartyDrawer 412 (#337)", () => {
  it("opens the conflict dialog when someone saved first, then saves with my choices", async () => {
    const id = PARTY_IDS["osaka"];
    const qc = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={qc}>
        <ToastProvider>
          <Screen id={id} />
        </ToastProvider>
      </QueryClientProvider>,
    );
    const name = await screen.findByLabelText(/Legal name/i);
    const loaded = await mockPartiesApi.get(id);
    // A saves first.
    await mockPartiesApi.update(id, { legal_name: "Osaka by A" }, { ifMatch: `W/"${loaded.version}"` });
    fireEvent.change(name, { target: { value: "Osaka by B" } });
    fireEvent.click(screen.getByRole("button", { name: /^Save/ }));
    const save = await screen.findByRole("button", { name: "Save with my choices" }, { timeout: 3000 });
    fireEvent.click(save);
    await waitFor(() => expect(screen.queryByRole("button", { name: "Save with my choices" })).toBeNull());
    expect((await mockPartiesApi.get(id)).legal_name).toBe("Osaka by B");
  });
});
