"use client";

// SCR-01 lists panel (list_screening_lists): every official list, whether it is on, the version screened against
// and when it was fetched, its licence, and the backend's notice (e.g. lists off by default for licence reasons).
import { Callout } from "@/components/ui";
import { StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { formatRelative } from "@/lib/format";
import type { ScreeningLists } from "@/lib/api/risk";

export function ListsPanel({ lists, now }: { lists: ScreeningLists | undefined; now?: number }) {
  const t = useT("risk");
  if (!lists) return null;
  const shown = lists.lists.filter((l) => l.list_code !== "fake");
  return (
    <section aria-label={t("screening.listsPanel.title")} className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4">
      <h2 className="m-0 text-[13px] font-semibold text-ink">{t("screening.listsPanel.title")}</h2>
      {lists.notice && <Callout tone="info">{lists.notice}</Callout>}
      <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
        {shown.map((l) => (
          <li key={l.list_code} className="flex min-w-0 flex-col gap-0.5 rounded-control bg-subtle px-3 py-2 text-[12.5px]">
            <span className="flex items-center justify-between gap-2">
              <span className="truncate font-medium text-ink-2" title={l.publisher}>
                {l.name}
              </span>
              <span className="shrink-0">
                <StatusText tone={l.enabled ? "ok" : "neutral"}>{l.enabled ? t("screening.listsPanel.on") : t("screening.listsPanel.off")}</StatusText>
              </span>
            </span>
            <span className="text-ink-4">
              {l.current ? (
                <>
                  {t("screening.listsPanel.version", { version: l.current.version_label, count: l.current.entry_count })} · <span className="mono">{formatRelative(l.current.fetched_at, now)}</span>
                </>
              ) : (
                t("screening.listsPanel.noVersion")
              )}
            </span>
            <span className="flex flex-wrap items-center gap-x-2 text-ink-4">
              <span className="truncate">{l.licence}</span>
              {!l.licence_verified && <span className="text-warn-ink">{t("screening.listsPanel.licenceUnverified")}</span>}
              <a href={l.source_url} target="_blank" rel="noreferrer" className="inline-flex items-center text-action hover:underline touch:min-h-11">
                {t("screening.listsPanel.source")}
              </a>
            </span>
          </li>
        ))}
      </ul>
    </section>
  );
}
