"use client";

// Utilise dialog: pick the receipt the converted money came from. Receipts are searched by payer, bank reference
// or remitter, and only those in the contract's base currency are offered (the receipts list has no currency filter).
import { useEffect, useMemo } from "react";
import { Combobox, type Option } from "@/components/ui";
import { useReceiptList, type Payment } from "@/lib/api/receipts";
import { formatMoney } from "@/lib/format";
import { useMoneyT } from "../shared";

const MAX_PAGES = 5;

export function receiptOption(p: Pick<Payment, "id" | "payer_name" | "remitter_text" | "bank_reference" | "amount" | "currency" | "value_date">, unknown: string): Option {
  const label = p.payer_name ?? p.remitter_text ?? unknown;
  return {
    value: p.id,
    label,
    description: [p.bank_reference, p.value_date].filter(Boolean).join(" · "),
    hint: formatMoney({ amount: p.amount, currency: p.currency }, { display: "code" }),
    keywords: [p.bank_reference, p.remitter_text, p.payer_name].filter(Boolean).join(" "),
  };
}

export function ReceiptPicker({ currency, value, onChange, error, label }: { currency: string; value: string; onChange: (id: string) => void; error?: string; label: string }) {
  const t = useMoneyT();
  const list = useReceiptList({ limit: 100 });
  useEffect(() => {
    if (list.hasMore && list.pages.length < MAX_PAGES) list.loadMore();
  }, [list]);
  const options = useMemo(() => list.items.filter((p) => p.currency === currency).map((p) => receiptOption(p, t("receipt.unknownPayer"))), [list.items, currency, t]);
  return (
    <Combobox
      label={label}
      optional
      value={value}
      onChange={(v) => onChange(v)}
      options={options}
      loading={list.query.isLoading || list.isLoadingMore}
      placeholder={t("forward.receiptPlaceholder", { currency })}
      emptyText={t("forward.receiptNone", { currency })}
      error={error}
      listMinWidth={340}
    />
  );
}
