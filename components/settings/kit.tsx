"use client";

/**
 * Shared frame and building blocks for every settings page (SET-*, TPL-*, MSG-02, FX-01) and the setup
 * screens under /rule-packs and /integrations. Importing this registers the setup domains' mock operations
 * and live-update rules once (`registerSetupDomains`).
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useCallback, useMemo, type ReactNode } from "react";
import { registerSetupDomains } from "@/lib/api/setup";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermissions } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import { apiErrorFrom } from "@/lib/api/core/errors";
import type { FormValues } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { ErrorPanel, FormSkeleton, StatusText } from "@/components/patterns";
import { timeZoneOptions } from "@/components/ui/date-input";
import { IconLock } from "@/components/ui/icons";
import { groupSections, visibleSections, type SettingsSection } from "./sections";
import type { Permission } from "@/lib/api/roles/logic";

registerSetupDomains();

export type Tx = (key: string, values?: Record<string, string | number | Date | null | undefined>) => string;

/** The settings translator, plus `tx` for keys built at run time (enum labels: `tx(\`perm.${p}\`)`). */
export function useSettingsT() {
  const t = useT("settings");
  return { t, tx: t as unknown as Tx };
}

/** A domain enum label from the catalogue, falling back to the given English label. */
export function useLabel(ns: "settings" | "onboarding" | "data" = "settings") {
  const t = useT(ns) as unknown as Tx & { has?: (k: string) => boolean };
  return useCallback(
    (prefix: string, key: string | null | undefined, fallback?: string) => {
      if (!key) return fallback ?? "";
      const k = `${prefix}.${key}`;
      try {
        if (typeof t.has === "function" && !t.has(k)) return fallback ?? key;
      } catch {
        /* older translators have no has() */
      }
      return t(k);
    },
    [t],
  );
}

export { useRun } from "./use-run";

export function useHas() {
  const { permissions } = usePermissions();
  return useCallback((p: Permission | readonly Permission[]) => (Array.isArray(p) ? (p as Permission[]).every((x) => permissions.includes(x)) : permissions.includes(p as Permission)), [permissions]);
}

/* ---------------------------------------------------------------- frame */

export function SettingsPage({
  screen,
  title,
  description,
  actions,
  children,
  rail = true,
  width = "wide",
  banner,
}: {
  screen: string;
  title: string;
  description?: ReactNode;
  actions?: ReactNode;
  children: ReactNode;
  rail?: boolean;
  width?: "wide" | "narrow" | "full";
  banner?: ReactNode;
}) {
  const { t } = useSettingsT();
  return (
    <div data-screen={screen} className="flex min-w-0 flex-col">
      <PageHeader title={title} crumbs={[{ label: t("home.title"), href: "/settings" }, { label: title }]} actions={actions} />
      {banner}
      <PageBody width={width}>
        <div className={cn("grid min-w-0 gap-8", rail && "ultra:grid-cols-[208px_minmax(0,1fr)]")}>
          {rail && <SettingsRail />}
          <div className="flex min-w-0 flex-col gap-6">
            {description && <p className="m-0 max-w-[68ch] text-[13.5px] leading-[21px] text-ink-3">{description}</p>}
            {children}
          </div>
        </div>
      </PageBody>
    </div>
  );
}

function SettingsRail() {
  const { t } = useSettingsT();
  const label = useLabel();
  const { permissions } = usePermissions();
  const path = usePathname() ?? "";
  const groups = useMemo(() => groupSections(visibleSections(permissions)), [permissions]);
  const active = (s: SettingsSection) => path === s.href || path.startsWith(`${s.href}/`);
  return (
    <nav aria-label={t("home.rail")} className="sticky top-[72px] hidden max-h-[calc(100dvh-96px)] self-start overflow-y-auto pe-2 ultra:block">
      {groups.map((g) => (
        <div key={g.group} className="mb-4">
          <div className="eyebrow mb-1 px-2 text-ink-4">{label("groups", g.group, g.label)}</div>
          <ul className="m-0 flex list-none flex-col gap-px p-0">
            {g.items.map((s) => (
              <li key={s.key}>
                <Link
                  href={s.href}
                  aria-current={active(s) ? "page" : undefined}
                  className={cn(
                    "flex h-8 items-center rounded-control px-2 text-[13px] text-ink-3 transition-colors duration-150 hover:bg-subtle hover:text-ink",
                    active(s) && "bg-subtle font-medium text-ink",
                  )}
                >
                  {label("sections", `${s.key}.label`, s.label)}
                </Link>
              </li>
            ))}
          </ul>
        </div>
      ))}
    </nav>
  );
}

/* ---------------------------------------------------------------- blocks */

/** A titled block: label and one line on the left, content on the right (stacked on phones). */
export function Section({ id, title, body, aside, children, className }: { id?: string; title: ReactNode; body?: ReactNode; aside?: ReactNode; children: ReactNode; className?: string }) {
  const hid = id ? `${id}-h` : undefined;
  return (
    <section id={id} aria-labelledby={hid} className={cn("grid scroll-mt-24 gap-4 border-b border-line-soft pb-7 last:border-0 lg:grid-cols-[minmax(0,260px)_minmax(0,1fr)] lg:gap-10", className)}>
      <div className="min-w-0">
        <h2 id={hid} className="m-0 text-[14.5px] font-semibold text-ink">
          {title}
        </h2>
        {body && <p className="m-0 mt-1 text-[13px] leading-[19px] text-ink-4">{body}</p>}
        {aside && <div className="mt-3">{aside}</div>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

/** A quiet card. */
export function Panel({
  children,
  className,
  as: As = "div",
  ...rest
}: {
  children: ReactNode;
  className?: string;
  as?: "div" | "section" | "article" | "li";
} & Record<string, unknown>) {
  return (
    <As className={cn("rounded-card border border-hairline bg-panel shadow-raise", className)} {...rest}>
      {children}
    </As>
  );
}

/** Heading row inside a panel. */
export function PanelHead({ title, meta, actions, className }: { title: ReactNode; meta?: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <div className={cn("flex flex-wrap items-center justify-between gap-3 border-b border-line-soft px-4 py-3", className)}>
      <div className="min-w-0">
        <h2 className="m-0 truncate text-[14px] font-semibold text-ink">{title}</h2>
        {meta && <div className="mt-0.5 text-[12.5px] text-ink-4">{meta}</div>}
      </div>
      {actions && <div className="flex shrink-0 flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

/** Loading → skeleton, error → ErrorPanel (403 names the permission), else the content. */
export function QueryGate({
  query,
  children,
  skeleton,
  fields = 5,
}: {
  query: { isPending: boolean; error: unknown; refetch: () => unknown };
  children: () => ReactNode;
  skeleton?: ReactNode;
  fields?: number;
}) {
  if (query.error) return <ErrorPanel error={query.error} onRetry={() => query.refetch()} />;
  if (query.isPending) return <div aria-busy="true">{skeleton ?? <FormSkeleton fields={fields} />}</div>;
  return <>{children()}</>;
}

/** Read-only note for roles that can see but not change. */
export function ReadOnlyNote({ children }: { children: ReactNode }) {
  return (
    <p className="m-0 inline-flex items-center gap-2 rounded-control bg-subtle px-3 py-2 text-[12.5px] text-ink-3">
      <IconLock size={13} />
      {children}
    </p>
  );
}

/** Usage meter (billing, quotas). Tone follows `usageTone`. */
export function Meter({ value, max, tone = "neutral", label }: { value: number; max: number; tone?: "neutral" | "warn" | "block" | "ok"; label: string }) {
  const pct = max ? Math.min(100, Math.round((value / max) * 100)) : 0;
  const fill = {
    neutral: "bg-ink-3",
    ok: "bg-ok",
    warn: "bg-warn",
    block: "bg-block",
  }[tone];
  return (
    <div role="meter" aria-label={label} aria-valuemin={0} aria-valuemax={max} aria-valuenow={value} className="h-1.5 w-full overflow-hidden rounded-full bg-line">
      <div className={cn("h-full rounded-full transition-[width] duration-300 ease-out", fill)} style={{ width: `${pct}%` }} />
    </div>
  );
}

/** Small uppercase label above a group of rows. */
export function Eyebrow({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("eyebrow text-ink-4", className)}>{children}</div>;
}

/** Copy for an API error, for inline use (forms show field errors themselves). */
export function useErrorLine() {
  return useErrorText();
}

/* ---------------------------------------------------------------- form helpers */

export function str(v: FormValues[string]): string {
  return typeof v === "string" ? v.trim() : "";
}

/** A 422 that lands on one field of a drawer's form (client-side checks that need the whole form). */
export function fieldError(field: string, message: string) {
  return apiErrorFrom({
    title: message,
    status: 422,
    detail: message,
    errors: [{ loc: ["body", ...field.split(".")], msg: message, type: "value_error" }],
  });
}

/** Rethrow a 422 with a nested object's prefix removed, so `registered_address.city` lands on `city`. */
export function flattenErrors(prefix: string) {
  return (err: unknown): never => {
    const e = err as {
      problem?: { errors?: { loc: (string | number)[] }[] | null };
    };
    for (const issue of e.problem?.errors ?? []) issue.loc = issue.loc.filter((x) => x !== prefix);
    throw err;
  };
}

/** Raise the logic layer's `{field: message}` map as a 422 for the drawer's form. */
export function throwIfErrors(errors: Record<string, string>) {
  const entries = Object.entries(errors);
  if (!entries.length) return;
  throw apiErrorFrom({
    title: entries[0][1],
    status: 422,
    detail: entries[0][1],
    errors: entries.map(([k, msg]) => ({
      loc: ["body", ...k.split(".")],
      msg,
      type: "value_error",
    })),
  });
}

/** A calendar date with the year ("21 Dec 2026"), for validity periods that span years. */
export const DATE_Y: Intl.DateTimeFormatOptions = {
  day: "numeric",
  month: "short",
  year: "numeric",
};

/** Padding for content inside a ui `Drawer` (the drawer itself adds none). */
export function DrawerBody({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cn("px-5 py-4", className)}>{children}</div>;
}

/** Status in tables and panels: dot in the status colour, label in the readable `-ink` tone (≥ 4.5:1 in both themes). */
export function StatusLabel({ tone, children, className, live }: { tone: "ok" | "warn" | "block" | "neutral" | "info"; children: ReactNode; className?: string; live?: boolean }) {
  return (
    <StatusText tone={tone} className={cn(live && "[&>span:first-child]:animate-live", className)}>
      {children}
    </StatusText>
  );
}

/** Time-zone options that always include the saved value (browsers list some zones under older names, e.g. Asia/Calcutta). */
export function zoneOptions(value: string | null | undefined) {
  const all = timeZoneOptions();
  return value && !all.some((o) => o.value === value) ? [{ value, label: value.replace(/_/g, " ") }, ...all] : all;
}
