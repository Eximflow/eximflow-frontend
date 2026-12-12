"use client";

/**
 * SH-01 credits banner (#264): under the top bar, at most one of "free during early access" (dismissible),
 * "AI credits are running low" (dismissible for the cycle) and "AI is paused" (not dismissible). Paused > low > early.
 * The status refetches every 60 s while the tab is visible, on focus, and at once when an AI call answers 409
 * an AI pause (lib/api/core/query-client.ts). Placement: Chrome wraps this and ConnectionBanner in one sticky block on desktop;
 * on a phone this banner scrolls away (it is persistent, so it must not pin over the page). Mock demo: `?credits=low|exhausted|exhausted_continues|ok|not_metered`.
 */
import Link from "next/link";
import { useQueryClient } from "@tanstack/react-query";
import { useCallback, useEffect, useState } from "react";
import { cn } from "@/lib/cn";
import { getApiMode } from "@/lib/api/core";
import { useOp } from "@/lib/api/core/hooks";
import { opKey } from "@/lib/api/core/ops";
import { useCreditStatus } from "@/lib/api/credits/hooks";
import { formatCredits, pausedReasonKey } from "@/lib/api/credits/logic";
import { setCreditsScenario, type CreditsScenario } from "@/lib/api/credits/mock";
import { RequestCreditsDialog } from "@/components/settings/credits/request-dialog";
import { ShellIcon } from "./nav-icons";
import { useT } from "./i18n";
import { useShellSession } from "./session";

export const EARLY_ACCESS_KEY = "ef.banner.early-access";
export const LOW_KEY = "ef.banner.low";
const REFETCH_MS = 60_000;

// Storage can be blocked or full: a failure only means the banner shows again.
function readKey(key: string): string | null {
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}
function writeKey(key: string, value: string): void {
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // shows again next time
  }
}

// The focused dismiss button unmounts with the banner: hand focus to the page so keyboard users keep their place.
const toMain = () => document.getElementById("main")?.focus();

const DEMO_SCENARIOS: readonly CreditsScenario[] = ["ok", "low", "exhausted", "exhausted_continues", "not_metered"];

/** Demo only (mock mode): `?credits=low|exhausted|exhausted_continues|ok|not_metered` switches the demo workspace's credit state. */
function useCreditsQueryParam(): void {
  const client = useQueryClient();
  useEffect(() => {
    if (getApiMode() !== "mock") return;
    const v = new URLSearchParams(window.location.search).get("credits");
    if (!v || !DEMO_SCENARIOS.includes(v as CreditsScenario)) return;
    setCreditsScenario(v as CreditsScenario);
    void client.invalidateQueries({ queryKey: opKey("get_credit_status") });
  }, [client]);
}

/** Keep the status fresh: every minute while visible, and when the window regains focus. */
function useStatusRefresh(enabled: boolean): void {
  const client = useQueryClient();
  useEffect(() => {
    if (!enabled) return;
    const refresh = () => {
      if (document.visibilityState === "visible") void client.invalidateQueries({ queryKey: opKey("get_credit_status") });
    };
    const id = window.setInterval(refresh, REFETCH_MS);
    window.addEventListener("focus", refresh);
    return () => {
      window.clearInterval(id);
      window.removeEventListener("focus", refresh);
    };
  }, [client, enabled]);
}

type Tone = "action" | "warn" | "block";
const TONE: Record<Tone, string> = {
  action: "bg-action-tint text-action shadow-[inset_0_-1px_0_var(--color-action-line)]",
  warn: "bg-warn-tint text-warn-ink shadow-[inset_0_-1px_0_var(--color-warn-line)]",
  block: "bg-block-tint text-block-ink shadow-[inset_0_-1px_0_var(--color-block-line)]",
};
const ACTION_CLASS = "inline-flex min-h-11 items-center rounded-control px-3 text-[12.5px] font-semibold underline underline-offset-2 hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-1";

export function CreditBanner() {
  const t = useT("shell");
  const session = useShellSession();
  const live = session.signedIn && session.ready && !session.workspace.hold;
  // The same query as `useMe` (one cache entry), read through core so no other domain's barrel is imported.
  const me = useOp("me", undefined, { staleTime: 5 * 60_000, enabled: live });
  const status = useCreditStatus({ enabled: live });
  const [requesting, setRequesting] = useState(false);
  // Read from storage after mount (SSR renders nothing); `loaded` keeps the first paint free of a flash.
  const [stored, setStored] = useState<{ early: boolean; low: string | null } | null>(null);
  useEffect(() => {
    const id = window.setTimeout(() => setStored({ early: readKey(EARLY_ACCESS_KEY) === "1", low: readKey(LOW_KEY) }), 0);
    return () => window.clearTimeout(id);
  }, []);
  useCreditsQueryParam();
  useStatusRefresh(live);
  const dismissEarly = useCallback(() => {
    toMain();
    writeKey(EARLY_ACCESS_KEY, "1");
    setStored((s) => ({ low: s?.low ?? null, early: true }));
  }, []);
  const dismissLow = useCallback((cycle: string) => {
    toMain();
    writeKey(LOW_KEY, cycle);
    setStored((s) => ({ early: s?.early ?? false, low: cycle }));
  }, []);

  if (!live || !stored) return null;
  const data = status.data;
  const manage = session.can("settings:manage");
  // Owner decision: customer banners for the balance only show when the workspace pauses at zero.
  // A missing field means "does not pause" (the backend default): stay quiet.
  const pauses = data?.pauses_at_zero === true;
  const cycle = data?.cycle_started_at ?? "";

  let tone: Tone;
  let text: string;
  let action: React.ReactNode = null;
  let onDismiss: (() => void) | null = null;
  // The runaway cap stops AI whatever the at-zero policy says, so a credit pause reason shows the banner in any state.
  const creditPause = data?.paused_reason === "credits_cap_reached" || data?.paused_reason === "credits_exhausted";
  if (data && ((data.state === "exhausted" && pauses) || creditPause)) {
    tone = "block";
    text = t(pausedReasonKey(data.paused_reason) ?? "credits.paused");
    action = data.open_request ? (
      <span className="px-3 text-[12.5px] font-semibold">{t("credits.requestSent")}</span>
    ) : (
      <button type="button" className={ACTION_CLASS} onClick={() => setRequesting(true)}>
        {t("credits.requestMore")}
      </button>
    );
  } else if (data?.state === "low" && pauses && stored.low !== cycle) {
    tone = "warn";
    text = t("credits.low", { amount: formatCredits(data.balance) });
    action = manage ? (
      <Link href="/settings/billing" className={ACTION_CLASS}>
        {t("credits.seeUsage")}
      </Link>
    ) : (
      <button type="button" className={ACTION_CLASS} onClick={() => setRequesting(true)}>
        {t("credits.askMore")}
      </button>
    );
    onDismiss = () => dismissLow(cycle);
  } else if (me.data?.early_access && !stored.early) {
    tone = "action";
    text = t("credits.earlyAccess");
    onDismiss = dismissEarly;
  } else {
    return null;
  }

  return (
    <>
      <div
        role="status"
        aria-live="polite"
        data-testid="credit-banner"
        className={cn(
          "flex flex-wrap items-center justify-center gap-x-2 gap-y-0 px-4 py-1 text-[12.5px] font-medium motion-safe:animate-[banner-in_220ms_var(--ease-out-expo)]",
          TONE[tone],
        )}
      >
        <span className="py-1 text-center">{text}</span>
        {action}
        {onDismiss && (
          <button type="button" aria-label={t("credits.dismiss")} onClick={onDismiss} className="inline-flex size-11 items-center justify-center rounded-control hover:bg-black/5 focus-visible:outline-2 focus-visible:outline-offset-1">
            <ShellIcon name="close" size={14} />
          </button>
        )}
      </div>
      <RequestCreditsDialog open={requesting} onClose={() => setRequesting(false)} />
    </>
  );
}
