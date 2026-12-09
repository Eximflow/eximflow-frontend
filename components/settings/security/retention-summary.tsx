"use client";

// SET-17: what the law makes EximFlow keep after the workspace is deleted, per document type (ADR 0282).
import { useDocumentTypes } from "@/lib/api/documents/hooks";
import { DEFAULT_RETENTION_YEARS, isDefaultBasis, type RetentionSummaryItem } from "@/lib/api/workspace/residency";
import { formatDate } from "@/lib/format";
import { Panel, PanelHead, useSettingsT } from "../kit";

export function RetentionSummary({ items }: { items: readonly RetentionSummaryItem[] | null | undefined }) {
  const { t } = useSettingsT();
  const types = useDocumentTypes();
  const names = new Map((types.data ?? []).map((d) => [d.code, d.name]));
  return (
    <Panel as="section" aria-labelledby="kept-h">
      <PanelHead title={<span id="kept-h">{t("retention.title")}</span>} meta={t("retention.meta")} />
      {!items ? (
        <div className="skeleton m-4 h-16 rounded-control" aria-busy="true" />
      ) : items.length === 0 ? (
        <p className="m-0 p-4 text-[13px] text-ink-3">{t("retention.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {items.map((r) => (
            <li key={r.document_type} className="flex flex-wrap items-baseline justify-between gap-x-4 gap-y-1 px-4 py-3">
              <div className="min-w-0 text-[13.5px] font-medium text-ink">
                {names.get(r.document_type) ?? r.document_type} <span className="text-ink-4">· {t("retention.count", { count: r.count })}</span>
              </div>
              <div className="min-w-0 text-[12.5px] text-ink-3">
                {t("retention.until", { date: formatDate(`${r.retain_until_max}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC") })}
                {" · "}
                {isDefaultBasis(r.basis) ? t("retention.defaultBasis", { years: DEFAULT_RETENTION_YEARS }) : <span className="mono">{r.basis}</span>}
                {r.start_assumed && <span className="text-ink-4"> · {t("retention.startAssumed")}</span>}
              </div>
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}
