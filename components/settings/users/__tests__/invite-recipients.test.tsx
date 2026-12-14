import "@/components/ui/__tests__/helpers";
import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Providers } from "@/components/ui/__tests__/helpers";
import { setApiMode } from "@/lib/api/core/config";
import { setCurrentDemo } from "@/lib/auth/demo";
import { resetSetupMocks } from "@/lib/api/setup/mock-kit";
import { membersMock } from "@/lib/api/members";
import { InviteForm } from "../users-screen";

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
  usePathname: () => "/settings/users",
}));

afterEach(() => {
  resetSetupMocks();
  setApiMode(null);
  setCurrentDemo(null);
  vi.restoreAllMocks();
});

it("sends two unique invitations through the fake provider and blocks invalid-only input", async () => {
  setApiMode("mock");
  setCurrentDemo("demo_owner");
  resetSetupMocks();
  const invite = vi.spyOn(membersMock, "invite");
  const done = vi.fn();
  render(<Providers><InviteForm onDone={done} /></Providers>);
  const input = screen.getByRole("textbox", { name: /Email addresses/ });
  fireEvent.change(input, { target: { value: "tester@@bad" } });
  expect(screen.getByRole("button", { name: "Send invitations" })).toBeDisabled();
  fireEvent.change(input, { target: { value: "a@test.example b@test.example A@test.example tester@@bad" } });
  expect(screen.getByText(/Duplicates ignored \(1\): a@test.example/)).toBeInTheDocument();
  expect(screen.getByText(/Not email addresses: tester@@bad/)).toBeInTheDocument();
  fireEvent.click(screen.getByRole("button", { name: "Send 2 invitations" }));
  await waitFor(() => expect(done).toHaveBeenCalledOnce());
  expect(invite.mock.calls.map(([body]) => body.email)).toEqual(["a@test.example", "b@test.example"]);
});
