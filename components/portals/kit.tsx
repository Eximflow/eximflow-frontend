"use client";

/**
 * Pieces the outside-facing pages share (POR-01 share link, POR-02…06 portals): the slim header with the sending
 * company and a language switch, the journey timeline, the documents list, calm full-page states and the footer.
 * Built on the F0 primitives and tokens; the (public) layout gives only a bare canvas.
 */
import type { ReactNode } from "react";
import { cn } from "@/lib/cn";
import { Flag, Select, formatBytes } from "@/components/ui";
import { IconCheck, IconDoc, IconDownload } from "@/components/ui/icons";
import { LOCALE_NAMES, PICKER_LOCALES, isMachineTranslated, isOffered, useLocale, useSetLocale, useT, type Locale } from "@/lib/i18n";
import { formatDate, formatDateTime } from "@/lib/format";
import type { MilestoneCode } from "@/lib/api/share-links/types";
import type { TimelineStep } from "@/lib/api/share-links/logic";
import { getLocaleContext, setLocaleContext } from "@/lib/locale-context";
import { viewerFormatLocale } from "@/lib/api/portals/logic";

/**
 * Outside pages format numbers, money and dates for the viewer, not the sending workspace: the outside person's
 * portal language (or the browser's) and the browser's time zone. Called while rendering so it also wins over a
 * workspace session's /me sync in the same tab. Server renders of these pages show skeletons (no formatted data).
 */
export function useViewerFormat(language?: string | null): void {
  const uiLocale = useLocale();
  if (typeof window === "undefined") return;
  const formatLocale = viewerFormatLocale(uiLocale, language, navigator.language);
  const timeZone = Intl.DateTimeFormat().resolvedOptions().timeZone;
  const cur = getLocaleContext();
  if (cur.formatLocale !== formatLocale || cur.timeZone !== timeZone) setLocaleContext({ formatLocale, timeZone });
}

export function LanguageSwitch({ className }: { className?: string }) {
  const t = useT("portals");
  const tShell = useT("shell");
  const locale = useLocale();
  const setLocale = useSetLocale();
  return (
    <Select
      label={t("common.language")}
      labelHidden
      size="sm"
      value={locale}
      onChange={(v) => setLocale(v as Locale)}
      options={PICKER_LOCALES.map((l) => ({ value: l, label: LOCALE_NAMES[l], description: isMachineTranslated(l) ? tShell("language.machineTranslated") : undefined }))}
      // A current locale the switch doesn't offer (cookie, Accept-Language) names itself on the button, so picking English is a change.
      placeholder={isOffered(locale) ? undefined : LOCALE_NAMES[locale]}
      className={cn("w-36", className)}
    />
  );
}

/** The sending company as a monogram (no logo uploaded) or its logo. */
export function CompanyMark({ name, logo }: { name: string; logo?: string | null }) {
  if (logo)
    // eslint-disable-next-line @next/next/no-img-element -- tenant logo from the API, any host
    return <img src={logo} alt="" className="size-8 rounded-control object-contain" />;
  const initials = name
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((w) => w[0]?.toUpperCase())
    .join("");
  return (
    <span aria-hidden="true" className="flex size-8 shrink-0 items-center justify-center rounded-control bg-ink text-[12px] font-semibold tracking-wide text-on-ink">
      {initials}
    </span>
  );
}

export function PublicHeader({ company, country, logo, subtitle, children, narrow }: { company: string; country?: string | null; logo?: string | null; subtitle?: ReactNode; children?: ReactNode; narrow?: boolean }) {
  return (
    <header className="glass sticky top-0 z-20 border-b border-hairline">
      <div className={cn("mx-auto flex h-14 w-full items-center gap-3 px-4 md:px-6", narrow ? "max-w-[960px]" : "max-w-[1080px]")}>
        <CompanyMark name={company} logo={logo} />
        <div className="flex min-w-0 flex-1 flex-col leading-tight">
          <span className="flex items-center gap-1.5 truncate text-[14px] font-semibold text-ink">
            {company}
            {country && <Flag country={country} size={13} />}
          </span>
          {subtitle && <span className="truncate text-[12px] text-ink-3">{subtitle}</span>}
        </div>
        <div className="flex shrink-0 items-center gap-2">{children}</div>
      </div>
    </header>
  );
}

export function PoweredBy({ children }: { children?: ReactNode }) {
  const t = useT("portals");
  return (
    <footer className="mx-auto flex w-full max-w-[1080px] flex-col items-center gap-1.5 px-4 pb-10 pt-6 text-center text-[12px] text-ink-3 md:px-6">
      {children}
      <span>{t("common.poweredBy")}</span>
    </footer>
  );
}

/** "Expired", "Turned off", "Not found", "Access paused": a calm page with no data. */
export function GoneState({ title, body, icon, inline }: { title: string; body?: ReactNode; icon?: ReactNode; inline?: boolean }) {
  const Tag = inline ? "div" : "main";
  return (
    <Tag className="mx-auto flex min-h-[70dvh] w-full max-w-[560px] flex-col items-center justify-center gap-3 px-6 py-16 text-center">
      <span className="flex size-12 items-center justify-center rounded-full border border-line bg-panel text-ink-4 shadow-raise">{icon ?? <IconDoc size={20} />}</span>
      <h1 className="m-0 text-[20px] font-semibold tracking-[-0.01em] text-ink">{title}</h1>
      {body && <p className="m-0 max-w-md text-[14px] leading-6 text-ink-3">{body}</p>}
    </Tag>
  );
}

export function useMilestoneLabel() {
  const t = useT("portals");
  return (code: MilestoneCode) => t(`milestone.${code}`);
}

/** Vertical journey: done (check), current (ring), upcoming (hollow); planned vs actual; "Later than planned". */
export function JourneyTimeline({ steps, label }: { steps: (TimelineStep & { recorded_by?: string | null; note?: string | null })[]; label: string }) {
  const t = useT("portals");
  const name = useMilestoneLabel();
  return (
    <ol aria-label={label} className="m-0 flex list-none flex-col p-0">
      {steps.map((s, i) => {
        const last = i === steps.length - 1;
        return (
          <li key={s.code} className="relative flex gap-3 pb-4 last:pb-0" aria-current={s.state === "current" ? "step" : undefined}>
            {!last && <span aria-hidden="true" className={cn("absolute start-[11px] top-6 h-[calc(100%-16px)] w-px", s.state === "done" ? "bg-ink-4" : "bg-line")} />}
            <span
              aria-hidden="true"
              className={cn(
                "relative z-[1] mt-0.5 flex size-[23px] shrink-0 items-center justify-center rounded-full border",
                s.state === "done" ? (s.late ? "border-warn-line bg-warn-tint text-warn-ink" : "border-ok-line bg-ok-tint text-ok-ink") : s.state === "current" ? "border-action bg-panel" : "border-dashed border-line bg-panel",
              )}
            >
              {s.state === "done" ? <IconCheck size={12} /> : s.state === "current" ? <span className="size-2 rounded-full bg-action" /> : null}
            </span>
            <div className="flex min-w-0 flex-1 flex-col gap-0.5">
              <div className="flex flex-wrap items-baseline justify-between gap-x-3 gap-y-0.5">
                <span className={cn("text-[14px]", s.state === "upcoming" ? "text-ink-3" : "font-medium text-ink")}>{name(s.code)}</span>
                <span className="tabular text-[12.5px] text-ink-3">
                  {s.actual_at ? formatDateTime(s.actual_at) : s.planned_at ? t("common.planned", { when: formatDateTime(s.planned_at) }) : ""}
                </span>
              </div>
              <span className="flex flex-wrap items-center gap-x-2 text-[12px] text-ink-4">
                {s.location && <span>{s.location}</span>}
                {s.actual_at && s.planned_at && <span>{t("common.plannedShort", { when: formatDateTime(s.planned_at) })}</span>}
                {s.late && <span className="font-medium text-warn-ink">{t("common.late")}</span>}
                {s.recorded_by && s.actual_at && <span>{t("common.recordedBy", { by: s.recorded_by })}</span>}
              </span>
              {s.note && <span className="text-[12.5px] text-ink-3">{s.note}</span>}
            </div>
          </li>
        );
      })}
    </ol>
  );
}

export interface DocRow {
  id: string;
  type_label: string;
  number: string | null;
  issued_on: string | null;
  size_bytes: number;
}

export function DocumentRows({ docs, onDownload, busyId, downloadLabel }: { docs: DocRow[]; onDownload?: (id: string) => void; busyId?: string | null; downloadLabel: string }) {
  return (
    <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
      {docs.map((d) => (
        <li key={d.id} className="flex items-center gap-3 py-2.5">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3">
            <IconDoc size={16} />
          </span>
          <span className="flex min-w-0 flex-1 flex-col">
            <span className="truncate text-[13.5px] font-medium text-ink">{d.type_label}</span>
            <span className="truncate text-[12px] text-ink-4">
              {[d.number, d.issued_on ? formatDate(d.issued_on, { day: "numeric", month: "short", year: "numeric" }) : null, formatBytes(d.size_bytes)].filter(Boolean).join(" · ")}
            </span>
          </span>
          {onDownload && (
            <button
              type="button"
              onClick={() => onDownload(d.id)}
              disabled={busyId === d.id}
              aria-label={`${downloadLabel}: ${d.type_label}${d.number ? ` ${d.number}` : ""}`}
              className="press inline-flex h-8 shrink-0 items-center gap-1.5 rounded-control border border-control bg-panel px-3 text-[13px] text-ink-2 hover:bg-subtle hover:text-ink disabled:opacity-50 touch:h-11 max-md:w-11 max-md:justify-center max-md:px-0"
            >
              <IconDownload size={14} />
              <span className="max-md:sr-only">{downloadLabel}</span>
            </button>
          )}
        </li>
      ))}
    </ul>
  );
}

/** A titled panel on a public/portal page. */
export function Panel({ title, children, actions, className }: { title?: ReactNode; children: ReactNode; actions?: ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-card border border-hairline bg-panel shadow-raise", className)}>
      {(title || actions) && (
        <header className="flex flex-wrap items-center justify-between gap-2 border-b border-hairline px-4 py-3 md:px-5">
          {title && <h2 className="m-0 text-[14px] font-semibold text-ink">{title}</h2>}
          {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
        </header>
      )}
      <div className="px-4 py-3 md:px-5">{children}</div>
    </section>
  );
}

/** Progress bar of the journey. */
export function ProgressBar({ pct, label }: { pct: number; label: string }) {
  return (
    <div role="progressbar" aria-valuemin={0} aria-valuemax={100} aria-valuenow={pct} aria-label={label} className="h-1.5 w-full overflow-hidden rounded-full bg-sunken">
      <div className="h-full rounded-full bg-action transition-[width] duration-500" style={{ width: `${pct}%` }} />
    </div>
  );
}
