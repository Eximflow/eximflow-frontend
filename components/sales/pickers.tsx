"use client";

/** Buyer and product pickers for the sales forms (ids the sales mocks know in mock mode; parties/products in http). */
import { useMemo, useState } from "react";
import { Combobox, Flag, type Option } from "@/components/ui";
import type { FieldProps } from "@/components/ui/field";
import { useSalesCustomers, useSalesProducts, type SalesCustomer, type SalesProduct } from "@/lib/api/sales/directory";
import { useSalesT } from "./shared";

function customerOption(c: SalesCustomer): Option {
  return { value: c.id, label: c.name, hint: c.country, description: c.currency ? `${c.currency}${c.payment_terms ? ` · ${c.payment_terms}` : ""}` : undefined, leading: <Flag country={c.country} size={18} /> };
}

export function CustomerPicker({
  value,
  onChange,
  onProspect,
  fallbackBuyer,
  ...rest
}: FieldProps & { value: string; onChange: (id: string, customer: SalesCustomer | null) => void; fallbackBuyer?: { id: string; display_name: string | null; legal_name: string }; onProspect?: (name: string) => void; invalid?: boolean; disabled?: boolean; placeholder?: string }) {
  const t = useSalesT();
  const [q, setQ] = useState("");
  const list = useSalesCustomers(q);
  const all = useSalesCustomers("");
  const options = useMemo(() => (list.data ?? []).map(customerOption), [list.data]);
  const selected = useMemo(() => {
    const c = [...(list.data ?? []), ...(all.data ?? [])].find((x) => x.id === value);
    if (c) return customerOption(c);
    if (fallbackBuyer?.id === value) return { value, label: fallbackBuyer.display_name ?? fallbackBuyer.legal_name };
    return undefined;
  }, [list.data, all.data, value, fallbackBuyer]);
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={(v) => onChange(v, [...(list.data ?? []), ...(all.data ?? [])].find((x) => x.id === v) ?? null)}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={list.isFetching}
      selectedOption={selected}
      listMinWidth={340}
      clearable
      placeholder={rest.placeholder ?? t("pickers.buyer")}
      create={onProspect ? { label: (name) => t("pickers.prospect", { name }), onCreate: onProspect } : undefined}
    />
  );
}

function productOption(p: SalesProduct): Option {
  return { value: p.id, label: `${p.sku} · ${p.name}`, hint: p.unit, description: [p.hs_code ? `HS ${p.hs_code}` : null, p.packing].filter(Boolean).join(" · ") || undefined, keywords: `${p.sku} ${p.hs_code ?? ""}` };
}

export function ProductCombo({ value, onChange, ...rest }: FieldProps & { value: string; onChange: (id: string, product: SalesProduct | null) => void; invalid?: boolean; disabled?: boolean; placeholder?: string }) {
  const t = useSalesT();
  const [q, setQ] = useState("");
  const list = useSalesProducts(q);
  const all = useSalesProducts("");
  const options = useMemo(() => (list.data ?? []).map(productOption), [list.data]);
  const pool = useMemo(() => [...(list.data ?? []), ...(all.data ?? [])], [list.data, all.data]);
  const selected = useMemo(() => {
    const p = pool.find((x) => x.id === value);
    return p ? productOption(p) : undefined;
  }, [pool, value]);
  return (
    <Combobox
      {...rest}
      value={value}
      onChange={(v) => onChange(v, pool.find((x) => x.id === v) ?? null)}
      options={options}
      serverFiltered
      onQueryChange={setQ}
      loading={list.isFetching}
      selectedOption={selected}
      listMinWidth={360}
      clearable
      placeholder={rest.placeholder ?? t("pickers.product")}
    />
  );
}
