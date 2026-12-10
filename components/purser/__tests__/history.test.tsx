import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { resetAiAdminMock } from "@/lib/api/ai-admin";
import { resetMockGates } from "@/lib/api/me";
import { mockConversations, resetPurserMock } from "@/lib/api/purser";
import { setCurrentDemo } from "@/lib/auth/demo";
import { HistoryPanel } from "../history";

vi.mock("next/link", () => ({ default: ({ href, children, ...rest }: { href: string; children: React.ReactNode }) => <a href={href} {...rest}>{children}</a> }));

beforeEach(() => {
  setApiMode("mock");
  resetPurserMock();
  resetAiAdminMock();
  resetMockGates();
  setCurrentDemo("demo_owner");
});
afterEach(() => {
  setApiMode(null);
  setCurrentDemo(null);
});

describe("Purser history: archived (AC2)", () => {
  it("hides archived conversations until Show archived is switched on", async () => {
    const archivedTitle = mockConversations().find((c) => c.status === "archived")!.title!;
    render(
      <Providers>
        <HistoryPanel activeId={null} />
      </Providers>,
    );
    await waitFor(() => expect(document.querySelectorAll("[data-history-item]").length).toBeGreaterThan(0));
    expect(screen.queryByText(archivedTitle)).toBeNull();
    fireEvent.click(screen.getByRole("switch", { name: "Show archived" }));
    await waitFor(() => expect(screen.getByText(archivedTitle)).toBeTruthy());
    const heading = screen.getByRole("heading", { name: "Archived" });
    expect(heading.textContent).not.toMatch(/\d/);
    fireEvent.click(screen.getByRole("switch", { name: "Show archived" }));
    await waitFor(() => expect(screen.queryByText(archivedTitle)).toBeNull());
  });
});
