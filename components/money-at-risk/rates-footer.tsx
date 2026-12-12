"use client";

import { dayText } from "@/components/dashboard/owner/shared";
import { useOwnerT } from "@/components/dashboard/owner/use-owner-t";
import type { MoneyAtRisk } from "@/lib/api/money-at-risk";

/** The exchange rates a list used, and a warning for each currency that had none (the owner dashboard's wording). */
export function RatesFooter({ rates, missing_rates, base_currency }: Pick<MoneyAtRisk, "rates" | "missing_rates" | "base_currency">) {
  const t = useOwnerT();
  return (
    <footer data-block="rates" className="flex flex-col gap-1.5 rounded-card border border-hairline bg-panel px-4 py-3 text-[12.5px] text-ink-3 md:px-[18px]">
      <h2 className="m-0 text-[13px] font-medium text-ink-3">{t("rates.title")}</h2>
      {rates.length === 0 ? (
        <p className="m-0">{t("rates.none", { base: base_currency })}</p>
      ) : (
        <ul className="m-0 flex list-none flex-wrap gap-x-5 gap-y-1 p-0">
          {rates.map((r) => (
            <li key={`${r.currency}-${r.rate_date}-${r.basis}`} className="mono tabular">
              {t("rates.line", { currency: r.currency, rate: r.rate, date: dayText(r.rate_date), basis: r.basis_label })}
            </li>
          ))}
        </ul>
      )}
      {missing_rates.length > 0 && (
        <p role="note" className="m-0 text-warn-ink">
          {t("rates.missing", { currencies: missing_rates.join(", ") })}
        </p>
      )}
    </footer>
  );
}
