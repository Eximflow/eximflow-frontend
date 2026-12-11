"use client";

/**
 * The platform console frame (OPS-01/OPS-02): its own header and nav, outside the customer shell (no sidebar,
 * top bar or customer banners). The operator gate wraps it, so nothing here renders for non-staff.
 * Nav items appear as their screens land (credits #265, sign-ups #266, workspaces #267).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { Pill } from "@/components/ui";
import { LogoMark } from "@/components/shell/logo";
import { opsKeys } from "@/lib/api/ops/insights";
import { usePendingSignups } from "@/lib/api/ops/signups";
import { OperatorGate, useLeaveConsole, useOperator } from "./operator-gate";

type NavKey = "insights" | "credits" | "signups" | "workspaces";

/** Console sections, in nav order. Add a row when its screen lands. */
export const OPS_NAV: readonly { key: NavKey; href: string }[] = [
  { key: "insights", href: "/ops/insights" },
  { key: "credits", href: "/ops/credits" },
  { key: "signups", href: "/ops/signups" },
  { key: "workspaces", href: "/ops/workspaces" }, // #267
];

export function OpsConsole({ children }: { children: ReactNode }) {
  const qc = useQueryClient();
  // Leaving /ops (the ops layout unmounts): no staff data stays in the cache.
  useEffect(() => () => qc.removeQueries({ queryKey: opsKeys.all }), [qc]);
  return (
    <OperatorGate>
      <ConsoleFrame>{children}</ConsoleFrame>
    </OperatorGate>
  );
}

function ConsoleFrame({ children }: { children: ReactNode }) {
  const t = useT("ops");
  const me = useOperator();
  const pathname = usePathname() ?? "";
  return (
    <div className="min-h-dvh bg-canvas" data-console="ops">
      <header className="sticky top-0 z-30 border-b border-hairline bg-panel">
        <div className="mx-auto flex max-w-[1320px] flex-wrap items-center gap-x-6 gap-y-2 px-4 py-2.5 shell:px-8">
          <Link href="/ops/insights" className="flex min-h-11 items-center gap-2 text-ink hover:text-ink shell:min-h-0">
            <LogoMark id="ops-logo" width={28} height={19} />
            <span className="text-[14.5px] font-semibold tracking-[-0.01em]">{t("console.title")}</span>
          </Link>
          <nav aria-label={t("console.nav.label")} className="order-last flex w-full min-w-0 gap-1 overflow-x-auto shell:order-none shell:w-auto">
            {OPS_NAV.map((item) => {
              const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
              return (
                <Link
                  key={item.key}
                  href={item.href}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "inline-flex h-11 shrink-0 items-center rounded-control px-3 text-[13.5px] font-medium shell:h-8",
                    active ? "bg-subtle text-ink" : "text-ink-3 hover:bg-subtle hover:text-ink",
                  )}
                >
                  {t(`console.nav.${item.key}`)}
                  {item.key === "signups" && <PendingBadge />}
                </Link>
              );
            })}
          </nav>
          <div className="ms-auto flex min-w-0 items-center gap-3 text-[13px]">
            <span className="truncate text-ink-2 max-md:hidden">{me.full_name}</span>
            <Pill tone={me.role === "operator" ? "info" : "neutral"}>{t(`console.role.${me.role}`)}</Pill>
            <OpenApp />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1320px] px-4 py-6 shell:px-8">{children}</main>
    </div>
  );
}

/** Pending sign-ups waiting for a decision (nothing while loading, failed or zero). */
function PendingBadge() {
  const t = useT("ops");
  const pending = usePendingSignups();
  const n = pending.data?.length ?? 0;
  if (n === 0) return null;
  return (
    <span data-testid="ops-signups-badge" className="ms-1.5 inline-flex min-w-5 items-center justify-center rounded-full bg-warn-tint px-1.5 text-[11.5px] font-semibold tabular-nums text-warn-ink">
      <span aria-hidden="true">{n}</span>
      <span className="sr-only">{t("console.nav.signupsPending", { count: n })}</span>
    </span>
  );
}

const openAppClass = "inline-flex h-11 items-center whitespace-nowrap text-action-hover hover:underline shell:h-auto";

/** Back to the customer app. With Clerk this restores the organisation /ops switched away from (see staff-org.ts). */
function OpenApp() {
  const t = useT("ops");
  const leave = useLeaveConsole();
  const [busy, setBusy] = useState(false);
  if (!leave)
    return (
      <Link href="/" className={openAppClass}>
        {t("console.openApp")}
      </Link>
    );
  return (
    <button
      type="button"
      className={openAppClass}
      aria-busy={busy || undefined}
      disabled={busy}
      onClick={() => {
        setBusy(true);
        void leave();
      }}
    >
      {t("console.openApp")}
    </button>
  );
}
