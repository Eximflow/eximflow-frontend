"use client";

/**
 * Clerk-only half of the operator gate, loaded lazily so the demo build never ships Clerk's client.
 * 1. Staff organisation: the ops API accepts only a token whose active organisation is the staff organisation
 *    (`NEXT_PUBLIC_STAFF_ORG_ID`). On /ops a session in another organisation remembers it (`rememberPreviousOrg`) and
 *    switches with `setActive({ organization })`; if the person isn't a member the switch fails and the gate's 403
 *    shows ST-01. "Open the app" switches back (`leaveConsole`): see lib/api/ops/staff-org.ts.
 * 2. Step-up: `useReverification` opens Clerk's re-verification modal when the ops API answers 401
 *    `step_up_required` (translated to Clerk's reverification hint, with the API's `max_age_minutes`), then
 *    retries `/ops/v1/me`.
 */
import { useAuth, useClerk, useReverification } from "@clerk/nextjs";
import { isReverificationCancelledError } from "@clerk/nextjs/errors";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useMemo, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { STAFF_ORG_ID } from "@/lib/api/ops/config";
import { isStepUpRequired, stepUpMaxAge } from "@/lib/api/ops/http";
import { opsApi } from "@/lib/api/ops/insights";
import { leaveConsole, rememberPreviousOrg } from "@/lib/api/ops/staff-org";
import { useT } from "@/lib/i18n";
import { GateLoading, type ConsoleAuth } from "./operator-gate";

/** Clerk's "reverification needed" hint (what `reverificationError()` returns on a Clerk backend). */
export function stepUpHint(afterMinutes: number) {
  return { clerk_error: { type: "forbidden", reason: "reverification-error", metadata: { reverification: { level: "second_factor", afterMinutes } } } } as const;
}

export function ClerkStaffOrg({ children }: { children: (auth: ConsoleAuth) => ReactNode }) {
  const { isLoaded, orgId } = useAuth();
  const clerk = useClerk();
  const qc = useQueryClient();
  const [failed, setFailed] = useState(false);
  const needsSwitch = isLoaded && !!STAFF_ORG_ID && orgId !== STAFF_ORG_ID && !failed;

  useEffect(() => {
    if (!needsSwitch) return;
    rememberPreviousOrg(orgId, STAFF_ORG_ID);
    clerk.setActive({ organization: STAFF_ORG_ID }).catch(() => setFailed(true));
  }, [needsSwitch, orgId, clerk]);

  const leave = useCallback(
    () =>
      leaveConsole({
        setActiveOrg: (organization) => clerk.setActive({ organization }),
        clearCache: () => qc.clear(),
        navigate: (url) => window.location.assign(url),
      }),
    [clerk, qc],
  );
  const auth = useMemo<ConsoleAuth>(() => ({ stepUp: ClerkStepUp, leave }), [leave]);

  if (!isLoaded || needsSwitch) return <GateLoading />;
  return <>{children(auth)}</>;
}

function ClerkStepUp({ onVerified }: { onVerified: () => void }) {
  const t = useT("ops");
  const [busy, setBusy] = useState(false);
  const verify = useReverification(async () => {
    try {
      return await opsApi().me({ quiet401: true });
    } catch (err) {
      if (isStepUpRequired(err)) return stepUpHint(stepUpMaxAge(err));
      throw err;
    }
  });
  return (
    <Button
      variant="primary"
      loading={busy}
      onClick={async () => {
        setBusy(true);
        try {
          await verify();
          onVerified();
        } catch (err) {
          if (!isReverificationCancelledError(err)) onVerified(); // re-check: the gate shows what the API says now
        } finally {
          setBusy(false);
        }
      }}
    >
      {t("gate.stepUp.confirm")}
    </Button>
  );
}
