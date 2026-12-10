import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { conflict } from "@/lib/api/ai-admin/mock-gates";
import { AskError } from "../thread";

describe("asking in an archived conversation (AC3)", () => {
  it("409 conversation_archived shows the restore prompt and a Restore action", () => {
    const onRestore = vi.fn();
    const chat = { error: conflict("conversation_archived", "archived"), failedQuestion: "Hello", retry: vi.fn() } as unknown as Parameters<typeof AskError>[0]["chat"];
    render(
      <Providers>
        <AskError chat={chat} onRestore={onRestore} />
      </Providers>,
    );
    expect(screen.getByText("Restore this conversation to continue.")).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Restore conversation" }));
    expect(onRestore).toHaveBeenCalled();
  });
});
