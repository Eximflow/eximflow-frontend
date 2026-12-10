"use client";

// ORG-01 product "Origin" tab: the product's origin worksheets and the way to a new one.
import Link from "next/link";
import { useState } from "react";
import { ErrorPanel } from "@/components/patterns";
import { Button, IconFile, IconPlus, Skeleton } from "@/components/ui";
import { NewWorksheetDialog } from "@/components/origin/new-worksheet-dialog";
import { WorksheetPill } from "@/components/origin/shared";
import { useLooseT, Section } from "../shared";
import { memberName, useMembers } from "@/lib/api/comments";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useOriginWorksheets } from "@/lib/api/origin/hooks";
import type { ProductDetail } from "@/lib/api/products";

const dayText = (iso: string) => formatDate(iso, { day: "numeric", month: "short", year: "numeric" }, "UTC");

export function OriginTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const list = useOriginWorksheets(p.id);
  const members = useMembers();
  const [creating, setCreating] = useState(false);
  const items = list.data?.items ?? [];

  return (
    <Section
      id="prd-origin"
      title={t("origin.title")}
      description={t("origin.subtitle")}
      actions={
        !readOnly ? (
          <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setCreating(true)}>
            {t("origin.new")}
          </Button>
        ) : undefined
      }
    >
      {list.isLoading ? (
        <div className="flex flex-col gap-2 p-4" aria-busy="true">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-14" />
          ))}
        </div>
      ) : list.error ? (
        <ErrorPanel error={list.error} onRetry={() => void list.refetch()} compact />
      ) : items.length === 0 ? (
        <div className="flex flex-col items-start gap-2 px-5 py-8">
          <IconFile size={20} className="text-ink-4" />
          <p className="m-0 text-[14px] font-medium text-ink">{t("origin.emptyTitle")}</p>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("origin.emptyBody")}</p>
          {readOnly && <p className="m-0 text-[12.5px] text-ink-4">{t("origin.noteNoWrite")}</p>}
        </div>
      ) : (
        <ul className="m-0 list-none divide-y divide-line-soft p-0" data-testid="origin-worksheets">
          {items.map((w) => (
            <li key={w.id} data-testid="origin-worksheet-row" data-archived={w.archived_at ? "true" : undefined}>
              <Link href={`/products/${p.id}/origin/${w.id}`} aria-label={t("origin.open")} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 hover:bg-hover md:px-5">
                <span className="flex min-w-0 flex-col">
                  <span className="truncate text-[13.5px] font-medium text-ink">{w.agreement_name ?? w.agreement_code}</span>
                  <span className="flex flex-wrap gap-x-3 text-[12px] text-ink-4">
                    <span>{lt(`origin.rules.${w.result.rule}`)}</span>
                    <span>{t("origin.version", { n: w.revision_no })}</span>
                    <span>{w.valid_to ? t("origin.validUntil", { date: dayText(`${w.valid_to}T00:00:00Z`) }) : t("origin.noEnd")}</span>
                    <span>{w.confirmed_at ? (memberName(members.data, w.decided_by) ? t("origin.confirmedBy", { date: dayText(w.confirmed_at), name: memberName(members.data, w.decided_by)! }) : t("origin.confirmedOn", { date: dayText(w.confirmed_at) })) : w.archived_at ? t("origin.replaced") : t("origin.notConfirmed")}</span>
                  </span>
                </span>
                <span className="flex items-center gap-2">
                  {w.locked && !w.archived_at && <span className="text-[12px] text-ink-4">{t("origin.status.confirmed")}</span>}
                  <WorksheetPill worksheet={w} />
                </span>
              </Link>
            </li>
          ))}
        </ul>
      )}
      {creating && <NewWorksheetDialog productId={p.id} onClose={() => setCreating(false)} />}
    </Section>
  );
}
