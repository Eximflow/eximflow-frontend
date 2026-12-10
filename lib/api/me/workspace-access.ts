/**
 * ST-04 Workspace on hold (#268): `GET /workspace/access` says whether EximFlow has put this workspace on hold
 * (`pending_approval` sign-up under review, `suspended` paused, `declined` sign-up not approved) and gives the copy
 * to show and whom to contact (backend #714). `/me.workspace_hold` tells the shell a hold is set; this read fills the
 * screen. Works in mock mode (the demo hold, `?workspace=pending`) and http mode.
 */
import { useOp } from "@/lib/api/core/hooks";
import { defineMockOp } from "@/lib/api/core/ops";
import { mockResponse } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";

export type PlatformHold = Schema<"PlatformHold">;
export type WorkspaceAccess = Schema<"WorkspaceAccessRead">;

export const PLATFORM_HOLDS: readonly PlatformHold[] = ["pending_approval", "suspended", "declined"];

export function isPlatformHold(v: unknown): v is PlatformHold {
  return typeof v === "string" && (PLATFORM_HOLDS as readonly string[]).includes(v);
}

/** Who to write to when `/workspace/access` can't be read (the backend's default contact). */
export const SUPPORT_EMAIL = "hello@eximflow.online";

/** Query key prefix of `/workspace/access` (the 403 `workspace_*` handler invalidates it with `["me"]`). */
export const workspaceAccessKey = ["workspace", "get_workspace_access"] as const;

/** The hold and its copy. Only read while a hold is set (a held workspace answers every member). */
export function useWorkspaceAccess(options: { enabled?: boolean } = {}) {
  return useOp("get_workspace_access", undefined, { enabled: options.enabled, staleTime: 60_000, retry: false });
}

/* ---------------- mock ---------------- */

/** The backend's copy per hold (backend #714), so the demo reads like production. */
const MOCK_COPY: Record<PlatformHold, { title: string; message: string }> = {
  pending_approval: {
    title: "We're reviewing your sign-up",
    message: "Thanks for signing up. We'll email you as soon as your workspace is ready, usually within one working day.",
  },
  suspended: {
    title: "This workspace is paused",
    message: "EximFlow has paused this workspace. Nothing has been deleted. Write to us and we'll help you reopen it.",
  },
  declined: {
    title: "We couldn't approve this sign-up",
    message: "We couldn't approve this workspace. If you think this is a mistake, write to us and we'll take another look.",
  },
};

/** Where the mock reads the demo hold from (the shell's demo store registers it; tests may replace it). */
let mockHoldSource: () => PlatformHold | null = () => null;

export function setMockWorkspaceHoldSource(source: () => PlatformHold | null): void {
  mockHoldSource = source;
}

export function mockWorkspaceAccess(hold: PlatformHold | null): WorkspaceAccess {
  if (!hold) return { hold: null, title: "", message: "", since: null, contact_email: SUPPORT_EMAIL };
  return { hold, ...MOCK_COPY[hold], since: new Date(Date.now() - 2 * 3_600_000).toISOString(), contact_email: SUPPORT_EMAIL };
}

defineMockOp("get_workspace_access", () => mockResponse(mockWorkspaceAccess(mockHoldSource())));
