"use client";

// INV-02 and the receipt drawer: one line, "Realised gain/loss on this invoice/payment", read from the report's own
// lines for that record (no maths here: one line shows its gain, several show the server's group net).
import Link from "next/link";
import { useRealisedFx, type RealisedFxLine } from "@/lib/api/fx-rates";
import { formatDate } from "@/lib/format";
import { useMoneyAccess, useWorkspaceDay } from "../shared";
import { FX_RATES_HREF, GainText, useRealisedT } from "./shared";

export function RealisedFxSummary({ by, id, from }: { by: "invoice" | "payment"; id: string; from: string }) {
  const { canRead } = useMoneyAccess();
  if (!canRead) return null;
  return <SummaryBody by={by} id={id} from={from} />;
}

function SummaryBody({ by, id, from }: { by: "invoice" | "payment"; id: string; from: string }) {
  const t = useRealisedT();
  const { today, ready } = useWorkspaceDay();
  const q = useRealisedFx({ date_from: from, date_to: today, group_by: by, lines: true }, { enabled: ready && !!from });
  const r = q.data;
  const mine: RealisedFxLine[] = (r?.lines ?? []).filter((l) => (by === "invoice" ? l.invoice_id : l.payment_id) === id);
  if (!r || mine.length === 0) return null;
  const group = r.groups.find((g) => g.key === id);
  const missing = mine.find((l) => l.missing)?.missing;
  const valued = mine.filter((l) => l.gain != null);
  return (
    <p className="m-0 flex flex-wrap items-center gap-x-2 text-[13px] text-ink-3" data-testid={`realised-fx-${by}`}>
      <span>{t(`summary.${by}`)}</span>
      {mine.length === 1 && valued[0]?.gain != null ? (
        <GainText amount={valued[0].gain} currency={valued[0].base_currency} className="font-medium" />
      ) : group && valued.length > 0 ? (
        <GainText amount={group.totals.net} currency={group.totals.base_currency} className="font-medium" />
      ) : null}
      {missing && (
        <span className="text-warn-ink">
          {t("summary.missing", { currency: missing.currency, date: formatDate(missing.on, { day: "numeric", month: "short" }) })}{" "}
          <Link href={FX_RATES_HREF} className="hit-y font-medium text-action hover:underline">
            {t("summary.addRate")}
          </Link>
        </span>
      )}
    </p>
  );
}
