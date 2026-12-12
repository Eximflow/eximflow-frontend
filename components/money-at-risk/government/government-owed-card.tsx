"use client";

import Link from "next/link";
import type { GovernmentOwedBlock } from "@/lib/api/government-owed/types";
import { MoneyFigureText } from "@/components/dashboard/owner/money-figure";
import { Fact } from "@/components/dashboard/owner/shared";
import { Tile } from "@/components/operations/shared";
import { useMoneyT } from "../use-money-t";
import { useGovernmentT } from "./use-government-t";

/**
 * The owner dashboard's "Owed by the government" card, from the `owed_by_government` block of the dashboard read
 * (no call of its own): total, count, the oldest item and a link to the filtered view. The server sends no block
 * without `finance:read`, so the card is absent then.
 */
export function GovernmentOwedCard({ block, baseCurrency, className }: { block?: GovernmentOwedBlock | null; baseCurrency: string; className?: string }) {
  const t = useGovernmentT();
  const money = useMoneyT();
  if (!block) return null;
  const oldest = block.oldest;
  return (
    <Tile title={t("title")} href={block.href} hrefLabel={t("seeAll")} className={className} data-block="owed-by-government">
      {block.count === 0 ? (
        <p data-nothing="" className="m-0 py-2 text-[13px] text-ink-4">{t("cardNothing")}</p>
      ) : (
        <div className="flex flex-col gap-3">
          <div className="flex flex-wrap items-end justify-between gap-x-6 gap-y-3">
            <Fact label={t("total")}>
              <MoneyFigureText figure={block.total} baseCurrency={baseCurrency} size="lg" empty={t("cardNothing")} />
            </Fact>
            <span data-count="" className="text-[13px] text-ink-3">{t("items", { count: block.count })}</span>
          </div>
          {oldest && (
            <p data-oldest="" className="m-0 min-w-0 text-[13px] text-ink-3">
              <span>{t("cardOldest", { group: oldest.group_label })}</span>
              {" · "}
              <Link href={oldest.subject.href} className="hit inline-flex min-w-0 items-center touch:min-h-11 font-medium">
                <span className="mono break-words">{oldest.subject.ref ?? money("record")}</span>
              </Link>
              {" · "}
              <span>{t("cardWaiting", { count: oldest.days_waiting })}</span>
            </p>
          )}
        </div>
      )}
    </Tile>
  );
}
