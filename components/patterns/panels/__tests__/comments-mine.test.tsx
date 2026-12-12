import { beforeEach, describe, expect, it, vi } from "vitest";
import { render, screen } from "@testing-library/react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";

const person = vi.hoisted(() => ({ current: null as { id: string; name: string; initials: string; timeZone: string } | null }));
vi.mock("@/lib/auth/use-current-person", () => ({ useCurrentPerson: () => person.current }));

vi.mock("next/navigation", () => ({ useRouter: () => ({ push: () => {}, replace: () => {}, prefetch: () => {} }), usePathname: () => "/x", useSearchParams: () => new URLSearchParams() }));

const comment = (id: string, author: string) => ({
  id,
  author_id: author,
  body: `note ${id}`,
  created_at: new Date(Date.now() - 3_600_000).toISOString(),
  edited_at: null,
  edited_by: null,
  version: 1,
  mentioned_user_ids: [],
  subject_type: "shipment",
  subject_id: "s1",
  archived_at: null,
});

vi.mock("@/lib/api/comments", async (orig) => {
  const actual = await orig<typeof import("@/lib/api/comments")>();
  return {
    ...actual,
    useComments: () => ({ items: [comment("c1", "u_123"), comment("c2", "usr_demo_priya")], query: { error: null, isLoading: false, refetch: () => {} } }),
    useMembers: () => ({
      data: [
        { user_id: "u_123", full_name: "Ana Souza" },
        { user_id: "usr_demo_priya", full_name: "Priya Kapoor" },
      ],
    }),
  };
});

import { CommentsPanel } from "../comments";

function renderPanel() {
  const client = new QueryClient();
  return render(
    <QueryClientProvider client={client}>
      <CommentsPanel subject={{ type: "shipment", id: "s1" }} />
    </QueryClientProvider>,
  );
}

describe("comments mark the signed-in person's own", () => {
  beforeEach(() => {
    person.current = null;
  });

  it("ac3_only_the_signed_in_persons_comments_get_mine_styling", () => {
    person.current = { id: "u_123", name: "Ana Souza", initials: "AS", timeZone: "UTC" };
    renderPanel();
    expect(screen.getByText(/Ana Souza \(/)).toBeInTheDocument();
    expect(screen.getByText("Priya Kapoor")).toBeInTheDocument();
    expect(screen.queryByText(/Priya Kapoor \(/)).toBeNull();
  });

  it("ac5_while_me_is_loading_no_comment_is_mine", () => {
    renderPanel();
    expect(screen.getByText("Ana Souza")).toBeInTheDocument();
    expect(screen.queryByText(/Ana Souza \(/)).toBeNull();
  });
});
