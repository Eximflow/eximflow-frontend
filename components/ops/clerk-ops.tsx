"use client";

/**
 * Clerk-only half of the operator gate, loaded lazily so the demo build never ships Clerk's client.
 * 1. Staff organisation: the ops API accepts only a token whose active organisation is the staff organisation
 *    (`NEXT_PUBLIC_STAFF_ORG_ID`). On /ops a session in another organisation switches to it with
 *    `setActive({ organization })`; if the person isn't a member the switch fails and the gate's 403 shows ST-01.
 * 2. Step-up: `useReverification` opens Clerk's re-verification modal when the ops API answers 401
 *    `step_up_required` (translated to Clerk's reverification hint), then retries `/ops/v1/me`.
 */
import { useAuth, useClerk, useReverification } from "@clerk/nextjs";
import { isReverificationCancelledError } from "@clerk/nextjs/errors";
import { useEffect, useState, type ReactNode } from "react";
import { Button } from "@/components/ui";
import { STAFF_ORG_ID } from "@/lib/api/ops/config";
import { isStepUpRequired } from "@/lib/api/ops/http";
import { opsApi } from "@/lib/api/ops/insights";
import { useT } from "@/lib/i18n";
import { GateLoading, type StepUpAction } from "./operator-gate";

/** Clerk's "reverification needed" hint (what `reverificationError()` returns on a Clerk backend). */
const STEP_UP_HINT = {
  clerk_error: { type: "forbidden", reason: "reverification-error", metadata: { reverification: { level: "second_factor", afterMinutes: 10 } } },
} as const;

export function ClerkStaffOrg({ children }: { children: (stepUp: StepUpAction) => ReactNode }) {
  const { isLoaded, orgId } = useAuth();
  const clerk = useClerk();
  const [failed, setFailed] = useState(false);
  const needsSwitch = isLoaded && !!STAFF_ORG_ID && orgId !== STAFF_ORG_ID && !failed;

  useEffect(() => {
    if (!needsSwitch) return;
    clerk.setActive({ organization: STAFF_ORG_ID }).catch(() => setFailed(true));
  }, [needsSwitch, clerk]);

  if (!isLoaded || needsSwitch) return <GateLoading />;
  return <>{children(ClerkStepUp)}</>;
}

function ClerkStepUp({ onVerified }: { onVerified: () => void }) {
  const t = useT("ops");
  const [busy, setBusy] = useState(false);
  const verify = useReverification(async () => {
    try {
      return await opsApi().me({ quiet401: true });
    } catch (err) {
      if (isStepUpRequired(err)) return STEP_UP_HINT;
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
