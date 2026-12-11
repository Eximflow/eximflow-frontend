"use client";

/**
 * The platform console's gate (OPS-01/OPS-02): `GET /ops/v1/me` decides what renders.
 * - 200 → the console, with the operator in context (role drives operator-only actions);
 * - 401 `step_up_required` → "Confirm it's you" (Clerk re-verification, or sign out and in again);
 * - 403 `operator_only`, any other 401/403/404 → the app's not-found page (ST-01), so non-staff learn nothing;
 * - anything else (network, 5xx) → an error with retry.
 * Nothing else under /ops renders (or requests data) until the gate passes.
 *
 * With Clerk, the staff organisation is made active first (`components/ops/clerk-ops.tsx`, loaded only with Clerk).
 */
import { useQueryClient } from "@tanstack/react-query";
import dynamic from "next/dynamic";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createContext, useContext, useEffect, type ComponentType, type ReactNode } from "react";
import { ApiError } from "@/lib/api/core/errors";
import { isStepUpRequired, onStepUpRequired } from "@/lib/api/ops/http";
import { opsKeys, useOpsMe } from "@/lib/api/ops/insights";
import type { OpsOperator } from "@/lib/api/ops/types";
import { authKind, signInUrl } from "@/lib/auth/config";
import { useSession } from "@/lib/auth/session-context";
import { useT } from "@/lib/i18n";
import { Button, Skeleton } from "@/components/ui";
import { LogoMark, Wordmark } from "@/components/shell/logo";
import { useT as useShellT } from "@/components/shell/i18n";
import { StateScreen, primaryBtn, secondaryBtn } from "@/components/shell/states";

const OperatorContext = createContext<OpsOperator | null>(null);
const LeaveContext = createContext<(() => Promise<void>) | null>(null);

/** The signed-in operator (inside the gate only). */
export function useOperator(): OpsOperator {
  const me = useContext(OperatorContext);
  if (!me) throw new Error("useOperator() outside <OperatorGate>");
  return me;
}

/** The Clerk button that starts re-verification; absent without Clerk. */
export type StepUpAction = ComponentType<{ onVerified: () => void }>;

/** What the Clerk half adds: re-verification, and leaving the console back to the person's own workspace. */
export interface ConsoleAuth {
  stepUp: StepUpAction;
  leave: () => Promise<void>;
}

/** "Open the app" with Clerk: restore the previous organisation and reload (null without Clerk: a plain link to /). */
export function useLeaveConsole(): (() => Promise<void>) | null {
  return useContext(LeaveContext);
}

const ClerkStaffOrg = dynamic(() => import("./clerk-ops").then((m) => m.ClerkStaffOrg), { ssr: false, loading: () => <GateLoading /> });

export function OperatorGate({ children }: { children: ReactNode }) {
  if (authKind === "clerk")
    return (
      <ClerkStaffOrg>
        {(auth: ConsoleAuth) => (
          <LeaveContext.Provider value={auth.leave}>
            <Gate stepUp={auth.stepUp}>{children}</Gate>
          </LeaveContext.Provider>
        )}
      </ClerkStaffOrg>
    );
  return <Gate>{children}</Gate>;
}

function Gate({ children, stepUp }: { children: ReactNode; stepUp?: StepUpAction }) {
  const me = useOpsMe();
  const qc = useQueryClient();
  // The second factor got too old mid-session (any ops call says 401 step_up_required): re-check /me, so the
  // gate shows "Confirm it's you" again instead of a broken screen.
  useEffect(() => onStepUpRequired(() => void qc.invalidateQueries({ queryKey: opsKeys.me })), [qc]);
  if (me.isPending) return <GateLoading />;
  if (me.error) {
    if (isStepUpRequired(me.error)) return <StepUpScreen action={stepUp} onVerified={() => qc.invalidateQueries({ queryKey: opsKeys.me })} />;
    if (me.error instanceof ApiError && [401, 403, 404].includes(me.error.status)) return <OpsNotFound />;
    return <GateError onRetry={() => me.refetch()} />;
  }
  return <OperatorContext.Provider value={me.data}>{children}</OperatorContext.Provider>;
}

export function GateLoading() {
  return (
    <div className="flex min-h-dvh flex-col items-center justify-center gap-3 bg-canvas" aria-busy="true" data-testid="ops-gate-loading">
      <LogoMark id="ops-gate" />
      <Skeleton className="h-2 w-28" rounded="full" />
    </div>
  );
}

/** ST-01 exactly as the app shows it outside the shell (app/not-found.tsx): nothing says /ops exists. */
export function OpsNotFound() {
  const t = useShellT();
  return (
    <main className="flex min-h-dvh flex-col items-center justify-center gap-5 bg-canvas px-6 text-center" data-testid="ops-not-found">
      <Link href="/" aria-label={t("brand.home")} className="flex items-center gap-2">
        <LogoMark id="ops-nf" />
        <Wordmark />
      </Link>
      <div className="flex flex-col items-center gap-2">
        <p className="m-0 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-4">{t("states.notFound.eyebrow")}</p>
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em]">{t("states.notFound.title")}</h1>
        <p className="m-0 max-w-sm text-[14px] text-ink-3">{t("states.notFound.body")}</p>
      </div>
      <Link href="/" className="press inline-flex h-10 items-center rounded-[9px] bg-ink px-4 text-[13.5px] font-medium text-white hover:bg-navy hover:text-white">
        {t("states.backHome")}
      </Link>
    </main>
  );
}

function StepUpScreen({ action: Action, onVerified }: { action?: StepUpAction; onVerified: () => void }) {
  const t = useT("ops");
  const { signOut } = useSession();
  const router = useRouter();
  const signOutAndBack = async () => {
    await signOut();
    router.replace(signInUrl("/ops"));
  };
  return (
    <main className="flex min-h-dvh items-center bg-canvas" data-testid="ops-step-up">
      <StateScreen
        icon="lock"
        tone="action"
        eyebrow={t("console.title")}
        title={t("gate.stepUp.title")}
        actions={
          Action ? (
            <>
              <Action onVerified={onVerified} />
              <button type="button" className={secondaryBtn} onClick={signOutAndBack}>
                {t("gate.stepUp.signOut")}
              </button>
            </>
          ) : (
            <button type="button" className={primaryBtn} onClick={signOutAndBack}>
              {t("gate.stepUp.signOut")}
            </button>
          )
        }
      >
        <p className="m-0">{t("gate.stepUp.body")}</p>
        {!Action && <p className="m-0 mt-1">{t("gate.stepUp.fallback")}</p>}
      </StateScreen>
    </main>
  );
}

function GateError({ onRetry }: { onRetry: () => void }) {
  const t = useT("ops");
  return (
    <main className="flex min-h-dvh items-center bg-canvas">
      <StateScreen
        icon="wifiOff"
        tone="warn"
        title={t("gate.error.title")}
        actions={
          <Button variant="primary" onClick={onRetry}>
            {t("gate.error.retry")}
          </Button>
        }
      />
    </main>
  );
}
