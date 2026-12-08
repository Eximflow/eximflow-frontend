import { DAY, fromNow, HOUR, MIN } from "@/lib/api/core/mock";
import { act, audit, fixtureId, mockTable, onMockReset, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { SecurityApi, SecurityPolicy, SessionInfo } from "./api";

const SSO_TEXT = "Single sign-on (SAML or OIDC) is set up for your company's email domain by EximFlow support in the sign-in provider; contact support to connect your identity provider.";

let requireTwoFactor = false;
/** Whether the mock caller's own session has a verified second factor (`session_two_factor`). */
let sessionTwoFactor = true;
onMockReset(() => {
  requireTwoFactor = false;
  sessionTwoFactor = true;
});

/** Test and demo setter: the mock caller's session has (or lacks) a second factor. Reset by `resetSetupMocks`. */
export function setMockSessionTwoFactor(on: boolean): void {
  sessionTwoFactor = on;
}

const policy = (): SecurityPolicy => ({ require_two_factor: requireTwoFactor, session_two_factor: sessionTwoFactor, sso: SSO_TEXT });

const sessionsTable = mockTable<SessionInfo>(
  () => [
    { id: fixtureId(58, 1), device: "MacBook Pro", browser: "Chrome 142", location: "Mumbai, India", ip_masked: "103.21.•••.•••", last_active_at: fromNow(-1 * MIN), current: true },
    { id: fixtureId(58, 2), device: "iPhone 16", browser: "EximFlow app", location: "Mumbai, India", ip_masked: "49.36.•••.•••", last_active_at: fromNow(-3 * HOUR), current: false },
    { id: fixtureId(58, 3), device: "Windows PC", browser: "Edge 141", location: "Dubai, UAE", ip_masked: "94.200.•••.•••", last_active_at: fromNow(-6 * DAY), current: false },
  ],
  "Session",
);

export const securityMock: SecurityApi = {
  policy: () => respond(policy()),
  savePolicy: (body) =>
    act(() => {
      requirePermission("settings:manage");
      const next = body.require_two_factor;
      if (next && !requireTwoFactor && !sessionTwoFactor) throw problem(409, "Set up two-step sign-in on your own account before requiring it for everyone.", { code: "two_factor_enable_first" });
      if (next !== requireTwoFactor) {
        requireTwoFactor = next;
        audit({ subject_type: "tenant", subject_id: null, action: "update", summary: next ? "Two-step sign-in is now required" : "Two-step sign-in is no longer required" });
      }
      return policy();
    }),
  sessions: () => respond(sessionsTable.all()),
  revokeSession: (id) =>
    act(() => {
      const s = sessionsTable.find(id);
      if (s.current) throw problem(409, "That's this device. Sign out instead.", { code: "current_session" });
      sessionsTable.remove(id);
    }),
};
