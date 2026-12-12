"use client";

// W-11 Empty state · W-12 Loading skeleton · plan §5.10 system states (error, no access, rate limit, maintenance).
import Link from "next/link";
import { useEffect, useState, type ReactNode } from "react";
import { ApiError, isApiError } from "@/lib/api/core/errors";
import { cn } from "@/lib/cn";
import { IconAlert, IconPlus, IconUpload } from "@/components/ui/icons";
import { usePatternsT, type PatternsT } from "../i18n";
import { IconLock, IconRefresh, IconWrench } from "@/components/ui/icons";

export interface ActionLink {
  label: string;
  href?: string;
  onClick?: () => void;
  icon?: ReactNode;
}

const BTN_PRIMARY = "press inline-flex h-9 items-center justify-center gap-2 rounded-control bg-ink px-3.5 text-[13px] font-medium text-on-ink hover:bg-ink-2 hover:text-on-ink touch:h-11";
const BTN_SECONDARY = "press inline-flex h-9 items-center justify-center gap-2 rounded-control border border-control bg-panel px-3.5 text-[13px] text-ink-2 hover:bg-subtle hover:text-ink touch:h-11";

export function ActionButton({ action, variant = "secondary", className }: { action: ActionLink; variant?: "primary" | "secondary"; className?: string }) {
  const cls = cn(variant === "primary" ? BTN_PRIMARY : BTN_SECONDARY, className);
  return action.href ? (
    <Link href={action.href} className={cls}>
      {action.icon}
      {action.label}
    </Link>
  ) : (
    <button type="button" onClick={action.onClick} className={cls}>
      {action.icon}
      {action.label}
    </button>
  );
}

/** A small line drawing (ink-5) — the only illustration the product uses. */
function EmptyGlyph({ kind }: { kind: "list" | "search" | "lock" | "error" | "wrench" | "clock" }) {
  const common = { width: 44, height: 44, viewBox: "0 0 48 48", fill: "none", stroke: "currentColor", strokeWidth: 1.4, strokeLinecap: "round" as const, strokeLinejoin: "round" as const, "aria-hidden": true };
  return (
    <span className="flex size-16 items-center justify-center rounded-[18px] border border-line-soft bg-subtle text-ink-4">
      {kind === "list" && (
        <svg {...common}>
          <rect x="9" y="10" width="30" height="28" rx="4" />
          <path d="M15 18h18M15 24h12M15 30h15" />
        </svg>
      )}
      {kind === "search" && (
        <svg {...common}>
          <circle cx="21" cy="21" r="10" />
          <path d="m29 29 9 9M17 21h8" />
        </svg>
      )}
      {kind === "lock" && (
        <svg {...common}>
          <rect x="12" y="21" width="24" height="17" rx="3" />
          <path d="M17 21v-5a7 7 0 0 1 14 0v5M24 28v4" />
        </svg>
      )}
      {kind === "error" && (
        <svg {...common}>
          <path d="M24 9 6 39h36z" />
          <path d="M24 20v9M24 34h.01" />
        </svg>
      )}
      {kind === "wrench" && (
        <svg {...common}>
          <path d="M29 13a8 8 0 0 0 9 10l-16 16a4 4 0 0 1-6-6l16-16a8 8 0 0 0-3-4" />
        </svg>
      )}
      {kind === "clock" && (
        <svg {...common}>
          <circle cx="24" cy="24" r="14" />
          <path d="M24 16v8l6 4" />
        </svg>
      )}
    </span>
  );
}

/**
 * W-11. One line on what the list is for, the primary action, and "Import from Excel". When filters hide
 * everything, says so and offers to clear them instead.
 */
export function ListEmpty({ title, body, primary, importAction, filtered, onClearFilters, className }: { title: string; body?: string; primary?: ActionLink; importAction?: ActionLink; filtered?: boolean; onClearFilters?: () => void; className?: string }) {
  const t = usePatternsT();
  if (filtered)
    return (
      <div className={cn("flex flex-col items-center gap-3 px-6 py-16 text-center", className)}>
        <EmptyGlyph kind="search" />
        <div className="text-[15px] font-semibold">{t("states.noMatchesTitle")}</div>
        <p className="m-0 max-w-sm text-[13px] text-ink-4">{t("states.noMatchesBody")}</p>
        {onClearFilters && <ActionButton action={{ label: t("filter.clearAll"), onClick: onClearFilters }} />}
      </div>
    );
  return (
    <div className={cn("flex flex-col items-center gap-3 px-6 py-16 text-center", className)}>
      <EmptyGlyph kind="list" />
      <div className="text-[15px] font-semibold">{title}</div>
      {body && <p className="m-0 max-w-md text-[13px] leading-5 text-ink-4">{body}</p>}
      <div className="mt-1 flex flex-wrap items-center justify-center gap-2">
        {primary && <ActionButton variant="primary" action={{ icon: <IconPlus size={14} />, ...primary }} />}
        {importAction && <ActionButton action={{ icon: <IconUpload size={14} />, ...importAction }} />}
      </div>
    </div>
  );
}

/** "Your role can't edit parties" — the missing permission in plain words. */
export function permissionText(t: PatternsT, permission?: string | null): string {
  if (!permission) return t("states.noAccessGeneric");
  const [resource, action] = permission.split(":");
  const what = resource.replace(/[_-]/g, " ");
  const verb = action === "read" ? t("states.verbSee") : action === "approve" ? t("states.verbApprove") : action === "delete" || action === "archive" ? t("states.verbArchive") : t("states.verbChange");
  return t("states.noAccessNamed", { verb, what });
}

export function NoAccess({ permission, reason, className, compact }: { permission?: string | null; /** Says why, in place of the missing permission: "costs" = this role can't see costs and margins. */ reason?: "costs"; className?: string; compact?: boolean }) {
  const t = usePatternsT();
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 text-center", compact ? "px-4 py-8" : "px-6 py-16", className)}>
      <EmptyGlyph kind="lock" />
      <div className="text-[15px] font-semibold">{t("states.noAccessTitle")}</div>
      <p className="m-0 max-w-sm text-[13px] text-ink-4">{reason === "costs" ? t("states.noAccessCosts") : permissionText(t, permission)}</p>
      <p className="m-0 max-w-sm text-[12.5px] text-ink-4">{t("states.askAdmin")}</p>
    </div>
  );
}

/** Any failed load: says what happened and what to do; 403 becomes NoAccess, 429 a countdown. */
export function ErrorPanel({ error, onRetry, className, compact }: { error: unknown; onRetry?: () => void; className?: string; compact?: boolean }) {
  const t = usePatternsT();
  if (isApiError(error, "forbidden")) {
    const p = (error.problem.details?.permission as string | undefined) ?? (error.problem.details?.required as string | undefined);
    return <NoAccess permission={p} className={className} compact={compact} />;
  }
  // A role that can't see costs and margins is a plain no-access, not a failed load (backend `costs_hidden`).
  if (isApiError(error, "costs_hidden")) return <NoAccess reason="costs" className={className} compact={compact} />;
  if (isApiError(error, "rate_limited")) return <RateLimitNotice error={error} onRetry={onRetry} className={className} />;
  const kind = error instanceof ApiError ? error.kind : "unknown";
  const title = kind === "not_found" ? t("states.notFoundTitle") : kind === "network" ? t("states.offlineTitle") : t("states.errorTitle");
  const body = error instanceof ApiError ? error.message : t("states.errorBody");
  const trace = error instanceof ApiError ? error.traceId : undefined;
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 text-center", compact ? "px-4 py-8" : "px-6 py-16", className)}>
      <EmptyGlyph kind="error" />
      <div className="text-[15px] font-semibold">{title}</div>
      <p className="m-0 max-w-md text-[13px] text-ink-4">{body}</p>
      {onRetry && kind !== "not_found" && <ActionButton action={{ label: t("common.tryAgain"), onClick: onRetry, icon: <IconRefresh size={14} /> }} />}
      {trace && <p className="mono m-0 text-[11px] text-ink-4">{t("states.reference", { id: trace })}</p>}
    </div>
  );
}

function retryAfterSeconds(error: ApiError): number {
  const v = error.problem.details?.retry_after;
  const n = typeof v === "number" ? v : typeof v === "string" ? Number.parseInt(v, 10) : NaN;
  return Number.isFinite(n) && n > 0 ? n : 30;
}

function Countdown({ seconds, onDone }: { seconds: number; onDone?: () => void }) {
  const [left, setLeft] = useState(seconds);
  useEffect(() => {
    if (left <= 0) {
      onDone?.();
      return;
    }
    const id = setTimeout(() => setLeft((l) => l - 1), 1000);
    return () => clearTimeout(id);
  }, [left, onDone]);
  return <span className="mono tabular-nums">{left}</span>;
}

function RateLimitNotice({ error, onRetry, className }: { error: ApiError; onRetry?: () => void; className?: string }) {
  const t = usePatternsT();
  const [ready, setReady] = useState(false);
  return (
    <div role="alert" className={cn("flex flex-col items-center gap-3 px-6 py-16 text-center", className)}>
      <EmptyGlyph kind="clock" />
      <div className="text-[15px] font-semibold">{t("states.rateLimitTitle")}</div>
      <p className="m-0 max-w-md text-[13px] text-ink-4">
        {ready ? t("states.rateLimitReady") : t.rich("states.rateLimitBody", { seconds: () => <Countdown seconds={retryAfterSeconds(error)} onDone={() => setReady(true)} /> })}
      </p>
      {onRetry && <ActionButton action={{ label: t("common.tryAgain"), onClick: onRetry }} variant={ready ? "primary" : "secondary"} />}
    </div>
  );
}

/** Full-page rate-limit state (route-level 429). */
export function RateLimitPage({ retryAfter = 30, onRetry }: { retryAfter?: number; onRetry?: () => void }) {
  const t = usePatternsT();
  const [ready, setReady] = useState(false);
  return (
    <main className="flex min-h-[calc(var(--dvh)*0.7)] flex-col items-center justify-center gap-4 px-6 text-center">
      <EmptyGlyph kind="clock" />
      <h1 className="m-0 text-[20px] font-semibold">{t("states.rateLimitTitle")}</h1>
      <p className="m-0 max-w-md text-[14px] leading-6 text-ink-3">
        {ready ? t("states.rateLimitReady") : t.rich("states.rateLimitBody", { seconds: () => <Countdown seconds={retryAfter} onDone={() => setReady(true)} /> })}
      </p>
      <p className="m-0 max-w-md text-[13px] text-ink-4">{t("states.rateLimitWhy")}</p>
      <ActionButton variant={ready ? "primary" : "secondary"} action={{ label: t("common.tryAgain"), onClick: onRetry ?? (() => window.location.reload()) }} />
    </main>
  );
}

/** Full-page maintenance state (503 with `maintenance` code, or a planned window). */
export function MaintenancePage({ until, statusHref }: { until?: string | null; statusHref?: string }) {
  const t = usePatternsT();
  const when = until ? new Intl.DateTimeFormat(undefined, { hour: "2-digit", minute: "2-digit", day: "numeric", month: "short" }).format(new Date(until)) : null;
  return (
    <main className="flex min-h-[calc(var(--dvh)*0.7)] flex-col items-center justify-center gap-4 px-6 text-center">
      <EmptyGlyph kind="wrench" />
      <h1 className="m-0 text-[20px] font-semibold">{t("states.maintenanceTitle")}</h1>
      <p className="m-0 max-w-md text-[14px] leading-6 text-ink-3">{when ? t("states.maintenanceUntil", { when }) : t("states.maintenanceBody")}</p>
      <p className="m-0 max-w-md text-[13px] text-ink-4">{t("states.maintenanceSafe")}</p>
      <div className="flex gap-2">
        <ActionButton variant="primary" action={{ label: t("common.tryAgain"), onClick: () => window.location.reload(), icon: <IconRefresh size={14} /> }} />
        {statusHref && <ActionButton action={{ label: t("states.statusPage"), href: statusHref }} />}
      </div>
    </main>
  );
}

/** Page-level banner (archived, read-only, AI off…). */
export function Banner({ tone = "neutral", icon, children, action, className }: { tone?: "neutral" | "warn" | "block" | "info"; icon?: ReactNode; children: ReactNode; action?: ReactNode; className?: string }) {
  const tones = {
    neutral: "border-line bg-subtle text-ink-2",
    warn: "border-warn-line bg-warn-tint text-warn-ink",
    block: "border-block-line bg-block-tint text-block-ink",
    info: "border-action/25 bg-action-tint text-ink-2",
  };
  return (
    <div role="status" className={cn("flex flex-wrap items-center gap-x-3 gap-y-2 rounded-card border px-3.5 py-2.5 text-[13px]", tones[tone], className)}>
      {icon ?? (tone === "warn" || tone === "block" ? <IconAlert size={15} /> : null)}
      <div className="min-w-0 flex-1">{children}</div>
      {action}
    </div>
  );
}

export { IconLock as BannerLockIcon, IconWrench };

// ---------- skeletons that match the final layout (no spinners on pages) ----------

function Bar({ className, style }: { className?: string; style?: React.CSSProperties }) {
  return <span aria-hidden="true" style={style} className={cn("block animate-pulse rounded-[6px] bg-canvas", className)} />;
}

export function ListPageSkeleton({ rows = 10, columns = 6 }: { rows?: number; columns?: number }) {
  const t = usePatternsT();
  return (
    <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-4">
      <div className="flex items-center gap-2">
        <Bar className="h-8 w-[260px] max-md:w-full" />
        <Bar className="h-8 w-20 rounded-full max-md:hidden" />
        <Bar className="h-8 w-24 rounded-full max-md:hidden" />
        <Bar className="h-8 w-20 rounded-full max-md:hidden" />
      </div>
      <div className="overflow-hidden rounded-card border border-hairline bg-panel max-md:hidden">
        <div className="flex h-[38px] items-center gap-6 border-b border-line bg-subtle px-3">
          {Array.from({ length: columns }, (_, i) => (
            <Bar key={i} className="h-2.5" style={{ width: 60 + ((i * 23) % 50) }} />
          ))}
        </div>
        {Array.from({ length: rows }, (_, r) => (
          <div key={r} className="flex h-11 items-center gap-6 border-b border-line-soft px-3">
            {Array.from({ length: columns }, (_, i) => (
              <Bar key={i} className="h-3" style={{ width: 50 + ((r * 7 + i * 31) % 90), animationDelay: `${r * 40}ms` }} />
            ))}
          </div>
        ))}
      </div>
      <div className="flex flex-col gap-2 md:hidden">
        {Array.from({ length: 5 }, (_, i) => (
          <div key={i} className="flex flex-col gap-2.5 rounded-card border border-hairline bg-panel p-3.5">
            <Bar className="h-3.5 w-2/5" />
            <Bar className="h-3 w-3/5" />
          </div>
        ))}
      </div>
    </div>
  );
}

export function RecordPageSkeleton() {
  const t = usePatternsT();
  return (
    <div role="status" aria-label={t("common.loading")} className="flex flex-col gap-5">
      <div className="flex flex-col gap-3">
        <div className="flex items-center gap-2">
          <Bar className="h-6 w-24" />
          <Bar className="h-5 w-20 rounded-full" />
        </div>
        <Bar className="h-7 w-2/5 max-md:w-4/5" />
        <div className="flex flex-wrap gap-6">
          {Array.from({ length: 4 }, (_, i) => (
            <span key={i} className="flex flex-col gap-1.5">
              <Bar className="h-2.5 w-14" />
              <Bar className="h-4 w-24" />
            </span>
          ))}
        </div>
      </div>
      <div className="flex gap-5 border-b border-line-soft pb-2">
        {Array.from({ length: 5 }, (_, i) => (
          <Bar key={i} className="h-4 w-16" />
        ))}
      </div>
      <div className="grid gap-5 xl:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-3 rounded-card border border-hairline p-5">
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className="grid grid-cols-[140px_1fr] gap-4">
              <Bar className="h-3" />
              <Bar className="h-3" style={{ width: `${40 + ((i * 17) % 50)}%` }} />
            </div>
          ))}
        </div>
        <div className="flex flex-col gap-3 rounded-card border border-hairline p-4 max-xl:hidden">
          <Bar className="h-3 w-24" />
          <Bar className="h-10" />
          <Bar className="h-10" />
        </div>
      </div>
    </div>
  );
}

export function GridSkeleton({ rows = 6, columns = 6 }: { rows?: number; columns?: number }) {
  const t = usePatternsT();
  return (
    <div role="status" aria-label={t("common.loading")} className="overflow-hidden rounded-card border border-hairline">
      {Array.from({ length: rows + 1 }, (_, r) => (
        <div key={r} className={cn("grid border-b border-line-soft", r === 0 && "bg-subtle")} style={{ gridTemplateColumns: `40px repeat(${columns}, minmax(0,1fr))` }}>
          {Array.from({ length: columns + 1 }, (_, i) => (
            <span key={i} className="flex h-9 items-center border-e border-line-soft px-2">
              <Bar className="h-2.5 w-3/4" />
            </span>
          ))}
        </div>
      ))}
    </div>
  );
}

export function FormSkeleton({ fields = 6 }: { fields?: number }) {
  return (
    <div aria-hidden="true" className="flex flex-col gap-4">
      {Array.from({ length: fields }, (_, i) => (
        <span key={i} className="flex flex-col gap-1.5">
          <Bar className="h-3 w-28" />
          <Bar className="h-9" />
        </span>
      ))}
    </div>
  );
}
