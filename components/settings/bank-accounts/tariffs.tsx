"use client";

// SET-04 › Agreed bank charges: what the bank may deduct from an inward remittance, per account and currency.
// Tariffs are immutable: add a newer one (later start) or archive one.
import { useMemo, useState } from "react";
import { ErrorPanel, formatAbsolute } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, CurrencyPicker, DateInput, Drawer, Pill, Skeleton, TextInput, Textarea, useToast } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { ApiError } from "@/lib/api/core/errors";
import type { BankAccount } from "@/lib/api/bank-accounts";
import { useArchiveChargeTariff, useCreateChargeTariff, useChargeTariffs } from "@/lib/api/bank-accounts/tariff-hooks";
import { agreedCharge, groupTariffs, tariffBody, tariffInEffect, tariffIssues, tariffParts, termsOfForm, type BankChargeTariff, type TariffField, type TariffFormValues } from "@/lib/api/bank-accounts/tariffs";
import { dayKey } from "@/lib/dates";
import { formatDecimal, formatMoney } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { getLocaleContext } from "@/lib/locale-context";
import { ReadOnlyNote, useHas, useSettingsT } from "../kit";

const listFormats = new Map<string, Intl.ListFormat>();
function joinParts(parts: string[]): string {
  const locale = getLocaleContext().uiLocale;
  let f = listFormats.get(locale);
  if (!f) listFormats.set(locale, (f = new Intl.ListFormat(locale, { type: "unit", style: "long" })));
  return f.format(parts);
}

/** One tariff as a sentence: "15.00 USD flat + 0.125% of the remitted sum, at least 10.00, at most 50.00, plus 18% tax". */
export function useTariffText() {
  const { t } = useSettingsT();
  return (tariff: Pick<BankChargeTariff, "currency" | "flat_amount" | "percent" | "min_amount" | "max_amount" | "tax_percent">): string => {
    const p = tariffParts(tariff);
    const money = (v: string, display: "code" | "none") => formatMoney({ amount: v, currency: tariff.currency }, { display });
    const head = [p.flat ? t("bank.tariffs.terms.flat", { amount: money(p.flat, "code") }) : null, p.percent ? t("bank.tariffs.terms.percent", { percent: formatDecimal(p.percent, undefined, getLocaleContext().formatLocale) }) : null].filter((x): x is string => !!x);
    const first = head.length === 2 ? t("bank.tariffs.terms.join", { first: head[0], second: head[1] }) : (head[0] ?? null);
    const parts = [first, p.min ? t("bank.tariffs.terms.min", { amount: money(p.min, "none") }) : null, p.max ? t("bank.tariffs.terms.max", { amount: money(p.max, "none") }) : null, p.tax ? t("bank.tariffs.terms.tax", { percent: formatDecimal(p.tax, undefined, getLocaleContext().formatLocale) }) : null].filter((x): x is string => !!x);
    return parts.length ? joinParts(parts) : t("bank.tariffs.terms.none");
  };
}

export function TariffsSheet({ account, onClose }: { account: BankAccount | null; onClose: () => void }) {
  const { t } = useSettingsT();
  const has = useHas();
  const archivedAccount = !!account?.archived_at;
  const canWrite = has("finance:write") && !archivedAccount;
  const q = useChargeTariffs(account?.id, { enabled: !!account });
  const archive = useArchiveChargeTariff(account?.id ?? "");
  const toast = useToast();
  const errorText = useErrorText();
  const tariffText = useTariffText();
  const [adding, setAdding] = useState(false);
  const [archiving, setArchiving] = useState<BankChargeTariff | null>(null);
  const today = dayKey(new Date());
  const live = useMemo(() => q.data ?? [], [q.data]);
  const groups = useMemo(() => groupTariffs(live), [live]);

  const close = () => {
    setAdding(false);
    setArchiving(null);
    onClose();
  };

  return (
    <Drawer open={!!account} onClose={close} size="sm" title={t("bank.tariffs.title", { label: account?.label ?? "" })} description={t("bank.tariffs.intro")}>
      {account && (
        <div className="flex flex-col gap-4 p-5" data-testid="tariffs-sheet">
          {!has("finance:write") ? <ReadOnlyNote>{t("bank.tariffs.readOnly")}</ReadOnlyNote> : archivedAccount ? <ReadOnlyNote>{t("bank.tariffs.archivedAccount")}</ReadOnlyNote> : null}
          {q.error ? (
            <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
          ) : q.isPending ? (
            <div className="flex flex-col gap-2" aria-busy="true">
              <Skeleton className="h-16 w-full" />
              <Skeleton className="h-16 w-full" />
            </div>
          ) : (
            <>
              {canWrite && !adding && (
                <div>
                  <Button variant="primary" size="sm" className="max-md:min-h-11" icon={<IconPlus size={13} />} onClick={() => setAdding(true)}>
                    {t("bank.tariffs.add")}
                  </Button>
                </div>
              )}
              {adding && canWrite && <TariffForm key={account.id} account={account} live={live} onDone={() => setAdding(false)} />}
              {groups.length === 0 ? (
                <p className="m-0 text-[13px] text-ink-4">{t("bank.tariffs.empty")}</p>
              ) : (
                groups.map(([currency, list]) => {
                  const current = tariffInEffect(list, currency, today);
                  return (
                    <section key={currency} aria-label={currency} className="flex flex-col gap-2">
                      <h3 className="eyebrow m-0">{currency}</h3>
                      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
                        {list.map((tariff) => (
                          <li key={tariff.id} className="flex flex-wrap items-start justify-between gap-3 px-3 py-3">
                            <div className="flex min-w-0 flex-1 flex-col gap-1">
                              <span className="text-[13.5px] text-ink">{tariffText(tariff)}</span>
                              <span className="flex flex-wrap items-center gap-2 text-[12.5px] text-ink-4">
                                <span>{t("bank.tariffs.from", { date: formatAbsolute(tariff.effective_from, false) })}</span>
                                {current?.id === tariff.id ? <Pill tone="ok">{t("bank.tariffs.inEffect")}</Pill> : tariff.effective_from > today ? <Pill tone="neutral">{t("bank.tariffs.starts", { date: formatAbsolute(tariff.effective_from, false) })}</Pill> : null}
                              </span>
                              {tariff.notes && <span className="text-[12.5px] text-ink-3">{tariff.notes}</span>}
                            </div>
                            {canWrite && (
                              <Button size="sm" variant="ghost" className="max-md:min-h-11" aria-label={t("bank.tariffs.archiveFor", { currency, date: formatAbsolute(tariff.effective_from, false) })} onClick={() => setArchiving(tariff)}>
                                {t("bank.tariffs.archive")}
                              </Button>
                            )}
                          </li>
                        ))}
                      </ul>
                    </section>
                  );
                })
              )}
            </>
          )}
        </div>
      )}
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        tone="danger"
        title={t("bank.tariffs.archiveTitle")}
        confirmLabel={t("bank.tariffs.archiveConfirm")}
        busy={archive.isPending}
        onConfirm={async () => {
          const tariff = archiving!;
          setArchiving(null);
          try {
            await archive.mutateAsync(tariff);
            toast(t("bank.tariffs.archived"), { tone: "ok" });
          } catch (e) {
            // Already archived: someone got there first, the refetch shows the list as it is. Anything else is said.
            if (!(e instanceof ApiError && e.code === "already_archived")) toast(errorText(e), { tone: "block" });
          }
        }}
      >
        {t("bank.tariffs.archiveBody")}
      </ConfirmDialog>
    </Drawer>
  );
}

const blank = (currency: string): TariffFormValues => ({ currency, flat_amount: "", percent: "", min_amount: "", max_amount: "", tax_percent: "", effective_from: null, notes: "" });

export function TariffForm({ account, live, onDone }: { account: BankAccount; live: readonly BankChargeTariff[]; onDone: () => void }) {
  const { t, tx } = useSettingsT();
  const create = useCreateChargeTariff(account.id);
  const errorText = useErrorText();
  const toast = useToast();
  const [v, setV] = useState<TariffFormValues>(() => blank(account.currency));
  const [touched, setTouched] = useState(false);
  const [server, setServer] = useState<Partial<Record<TariffField, string>>>({});
  const [callout, setCallout] = useState<string | null>(null);
  const set = (patch: Partial<TariffFormValues>) => {
    setV((x) => ({ ...x, ...patch }));
    setServer({});
    setCallout(null);
  };
  const issues = tariffIssues(v, live);
  const err = (field: TariffField): string | undefined => {
    if (server[field]) return server[field];
    const i = touched ? issues.find((x) => x.field === field) : undefined;
    return i ? tx(`bank.tariffs.issue.${i.key}`, { date: i.date ? formatAbsolute(i.date, false) : "", currency: v.currency.toUpperCase() }) : undefined;
  };
  let example: string | null = null;
  if (!issues.some((i) => i.field !== "effective_from" && i.field !== "notes")) {
    const fee = agreedCharge(termsOfForm(v), "10000", "45");
    const cur = v.currency.trim().toUpperCase();
    example = t("bank.tariffs.form.example", { amount: formatMoney({ amount: "10000", currency: cur }, { display: "code" }), fee: formatMoney({ amount: fee, currency: cur }, { display: "code" }) });
  }

  async function submit() {
    setTouched(true);
    if (issues.length) return;
    try {
      await create.mutateAsync(tariffBody(v));
      toast(t("bank.tariffs.added"), { tone: "ok" });
      onDone();
    } catch (e) {
      if (e instanceof ApiError && e.code === "tariff_not_latest") setServer({ effective_from: errorText(e) });
      else if (e instanceof ApiError && e.kind === "validation" && Object.keys(e.fieldErrors).some((k) => k in v)) setServer(e.fieldErrors as Partial<Record<TariffField, string>>);
      else setCallout(errorText(e));
    }
  }

  const num = (field: TariffField, label: string, optional = false) => (
    <TextInput label={label} optional={optional} mono inputMode="decimal" value={v[field] as string} onChange={(x) => set({ [field]: x } as Partial<TariffFormValues>)} error={err(field)} />
  );

  return (
    <form
      noValidate
      aria-label={t("bank.tariffs.form.title")}
      className="flex flex-col gap-3 rounded-card border border-line-soft bg-subtle/60 p-4"
      onSubmit={(e) => {
        e.preventDefault();
        void submit();
      }}
    >
      <h3 className="m-0 text-[14px] font-semibold text-ink">{t("bank.tariffs.form.title")}</h3>
      {callout && <Callout tone="block">{callout}</Callout>}
      <CurrencyPicker label={t("bank.tariffs.form.currency")} required value={v.currency} onChange={(x) => set({ currency: x })} error={err("currency")} />
      <div className="grid grid-cols-2 gap-3 max-sm:grid-cols-1">
        {num("flat_amount", t("bank.tariffs.form.flat"), true)}
        {num("percent", t("bank.tariffs.form.percent"), true)}
        {num("min_amount", t("bank.tariffs.form.min"), true)}
        {num("max_amount", t("bank.tariffs.form.max"), true)}
        {num("tax_percent", t("bank.tariffs.form.tax"), true)}
        <DateInput label={t("bank.tariffs.form.from")} required value={v.effective_from} onChange={(x) => set({ effective_from: x })} error={err("effective_from")} />
      </div>
      <Textarea label={t("bank.tariffs.form.notes")} optional value={v.notes} onChange={(x) => set({ notes: x })} maxLength={500} error={err("notes")} />
      {example && <p className="m-0 text-[12.5px] text-ink-3">{example}</p>}
      <div className="flex items-center justify-end gap-2 max-md:flex-col-reverse max-md:items-stretch">
        <Button variant="ghost" className="max-md:min-h-11" onClick={onDone}>
          {t("common.cancel")}
        </Button>
        <Button variant="primary" type="submit" className="max-md:min-h-11" loading={create.isPending}>
          {t("bank.tariffs.add")}
        </Button>
      </div>
    </form>
  );
}
