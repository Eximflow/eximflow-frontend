"use client";

// BNK-05 Bank facilities: packing credit, PCFC, bill discounting, negotiation and overdraft limits per bank, what
// is drawn and available, review dates, drawdowns with due dates; record a drawdown, mark one repaid, archive.
// Runs on the generated /bank-facilities operations; a saved facility shows the server's `kind_label` (the pack's local name).
import { useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { ApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { Button, Callout, ConfirmDialog, DateInput, EmptyState, MoneyInput, Switch, TextInput, useToast } from "@/components/ui";
import { IconArchive, IconPlus } from "@/components/ui/icons";
import { CreateDrawer, sumDecimals, DateText, DependentsList, ErrorPanel, MoneyText, SectionDrawer, StatusText, type FieldSpec } from "@/components/patterns";
import {
  FACILITY_DOMAIN,
  FACILITY_KINDS,
  bankSubmissionsApi,
  drawdownDue,
  drawdownRefusal,
  useAddDrawdown,
  useArchiveBankFacility,
  useBankFacilities,
  useRepayDrawdown,
  useUpdateBankFacility,
  type BankFacility,
  type DrawdownStatus,
  type FacilityDrawdown,
  type FacilityKind,
} from "@/lib/api/bank-submissions";
import { usePartySearch } from "@/lib/api/customs/lookup";
import { formatMoney } from "@/lib/format";
import { DayCount, PaddedDialog, UsageBar, currencyChoices, errorCode, useAnyPermission, useBaseCurrency, useToday } from "@/components/customs/shared";
import type { Tone } from "@/lib/api/core/types";

const DD_TONE: Record<DrawdownStatus, Tone> = { outstanding: "info", repaid: "ok", overdue: "block" };

export function BankFacilitiesScreen() {
  const t = useT("lc");
  const base = useBaseCurrency();
  const client = useQueryClient();
  const canWrite = useAnyPermission("finance:write");
  const [archived, setArchived] = useState(false);
  const q = useBankFacilities({ includeArchived: archived });
  const banks = usePartySearch("bank", "");
  const [creating, setCreating] = useState(false);
  const items = useMemo(() => q.data?.items ?? [], [q.data]);
  const byCurrency = useMemo(() => {
    const m = new Map<string, { limit: string; available: string }>();
    for (const f of items.filter((x) => !x.archived_at)) {
      const cur = m.get(f.currency) ?? { limit: "0", available: "0" };
      m.set(f.currency, { limit: sumDecimals([cur.limit, f.limit_amount]), available: sumDecimals([cur.available, f.available_amount]) });
    }
    return [...m.entries()];
  }, [items]);

  const fields: FieldSpec[] = [
    { name: "bank_id", label: t("facilities.bank"), type: "select", required: true, options: (banks.data ?? []).map((b) => ({ value: b.id, label: b.name })) },
    { name: "kind", label: t("facilities.kindLabel"), type: "select", required: true, options: FACILITY_KINDS.map((k) => ({ value: k, label: t(`facilities.kind.${k}`) })) },
    { name: "name", label: t("facilities.name"), type: "text", required: true, placeholder: t("facilities.namePlaceholder") },
    { name: "limit_amount", label: t("facilities.limit"), type: "money", required: true, currencyField: "currency", currencies: currencyChoices(base) },
    { name: "tenor_days", label: t("facilities.tenor"), type: "number", min: "1", max: "720", unit: t("terms.days") },
    { name: "interest_rate_pct", label: t("facilities.rate"), type: "decimal", scale: 2, unit: "%" },
    { name: "sanctioned_on", label: t("facilities.sanctioned"), type: "date" },
    { name: "review_on", label: t("facilities.reviewOn"), type: "date" },
    { name: "notes", label: t("bank.create.notes"), type: "textarea", span: 2 },
  ];

  return (
    <div data-screen="BNK-05">
      <PageHeader
        title={t("facilities.title")}
        meta={
          byCurrency.length ? (
            <span className="flex flex-wrap gap-x-4">
              {byCurrency.map(([cur, v]) => (
                <span key={cur} className="inline-flex items-center gap-1.5">
                  <span className="text-ink-4">{t("facilities.availableIn", { currency: cur })}</span>
                  <MoneyText value={{ amount: v.available, currency: cur }} className="text-[12.5px]" />
                  <span className="text-ink-4">/</span>
                  <MoneyText value={{ amount: v.limit, currency: cur }} className="text-[12.5px]" muted />
                </span>
              ))}
            </span>
          ) : undefined
        }
        actions={
          <div className="flex items-center gap-3">
            <Switch checked={archived} onChange={setArchived} label={t("facilities.showArchived")} size="sm" />
            {canWrite && (
              <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setCreating(true)}>
                {t("facilities.new")}
              </Button>
            )}
          </div>
        }
      />
      <PageBody>
        <Callout tone="info">{t("facilities.intro")}</Callout>
        {q.isLoading ? (
          <div className="grid gap-5 xl:grid-cols-2">
            {[0, 1].map((i) => (
              <div key={i} className="skeleton h-72 rounded-card" />
            ))}
          </div>
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />
        ) : items.length === 0 ? (
          <EmptyState title={t("facilities.emptyTitle")} drawing="doc" action={canWrite ? <Button onClick={() => setCreating(true)}>{t("facilities.new")}</Button> : undefined}>
            {t("facilities.emptyBody")}
          </EmptyState>
        ) : (
          <div className="grid gap-5 2xl:grid-cols-2">
            {items.map((f) => (
              <FacilityCard key={f.id} f={f} canWrite={canWrite} />
            ))}
          </div>
        )}
      </PageBody>
      {creating && (
        <CreateDrawer
          open
          onClose={() => setCreating(false)}
          noun={t("facilities.noun")}
          title={t("facilities.new")}
          fields={fields}
          initial={{ currency: base, kind: "pre_shipment" }}
          addAnother={false}
          create={async (v, idempotencyKey) => {
            try {
              const f = await bankSubmissionsApi.createFacility(
              {
                bank_id: String(v.bank_id),
                kind: v.kind as FacilityKind,
                name: String(v.name),
                currency: String(v.currency),
                limit_amount: String(v.limit_amount),
                tenor_days: v.tenor_days ? Number(v.tenor_days) : null,
                interest_rate_pct: v.interest_rate_pct ? String(v.interest_rate_pct) : null,
                sanctioned_on: v.sanctioned_on ? String(v.sanctioned_on) : null,
                review_on: v.review_on ? String(v.review_on) : null,
                notes: v.notes ? String(v.notes) : null,
              },
              { idempotencyKey },
              );
              await client.invalidateQueries({ queryKey: FACILITY_DOMAIN });
              return { id: f.id, ref: f.name };
            } catch (err) {
              throw onField(err, "party_role_mismatch", "bank_id");
            }
          }}
        />
      )}
    </div>
  );
}

/** An API error with a stable code shown on one field: re-thrown as the field's validation issue. */
function onField(err: unknown, code: string, field: string): unknown {
  if (!(err instanceof ApiError) || err.code !== code) return err;
  return new ApiError({ ...err.problem, status: 422, errors: [{ loc: ["body", field], msg: err.message }] });
}

function FacilityCard({ f, canWrite }: { f: BankFacility; canWrite: boolean }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const update = useUpdateBankFacility(f.id);
  const archive = useArchiveBankFacility();
  const [drawing, setDrawing] = useState(false);
  const [repaying, setRepaying] = useState<FacilityDrawdown | null>(null);
  const [editing, setEditing] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [blocked, setBlocked] = useState<ApiError | null>(null);
  const ro = !canWrite || !!f.archived_at;
  const m = (amount: string) => ({ amount, currency: f.currency });
  const reviewDays = f.review_on ? Math.round((Date.parse(f.review_on) - Date.parse(today)) / 86_400_000) : null;

  return (
    <section aria-labelledby={`fac-${f.id}`} className="flex min-w-0 flex-col rounded-card border border-hairline bg-panel shadow-raise">
      <header className="flex flex-wrap items-start justify-between gap-3 border-b border-hairline px-5 py-4">
        <div className="flex min-w-0 flex-col gap-0.5">
          <span className="eyebrow text-ink-4">{f.kind_label}</span>
          <h2 id={`fac-${f.id}`} className="m-0 truncate text-[16px] font-semibold text-ink">
            {f.name}
          </h2>
          <span className="truncate text-[12.5px] text-ink-3">{f.bank_name}</span>
        </div>
        {!ro && (
          <div className="flex flex-wrap gap-1.5">
            <Button size="sm" variant="ghost" onClick={() => setEditing(true)}>
              {t("facilities.edit")}
            </Button>
            <Button size="sm" variant="ghost" icon={<IconArchive size={14} />} onClick={() => setArchiving(true)}>
              {t("facilities.archive")}
            </Button>
            <Button size="sm" variant="primary" icon={<IconPlus size={14} />} onClick={() => setDrawing(true)}>
              {t("facilities.draw")}
            </Button>
          </div>
        )}
        {f.archived_at && <StatusText tone="neutral">{t("facilities.archived")}</StatusText>}
      </header>
      <div className="grid grid-cols-3 gap-4 px-5 pt-4 max-sm:grid-cols-1 max-sm:gap-2">
        <Figure label={t("facilities.limit")} value={<MoneyText value={m(f.limit_amount)} />} />
        <Figure label={t("facilities.drawn")} value={<MoneyText value={m(f.drawn_amount)} />} />
        <Figure label={t("facilities.available")} value={<MoneyText value={m(f.available_amount)} />} />
      </div>
      <div className="flex flex-col gap-1.5 px-5 pb-4 pt-3">
        <UsageBar pct={Number(f.utilised_pct)} label={t("facilities.utilised", { pct: f.utilised_pct })} />
        <div className="flex flex-wrap justify-between gap-2 text-[12px] text-ink-4">
          <span>{t("facilities.utilised", { pct: f.utilised_pct })}</span>
          {f.review_on && (
            <span className="flex items-center gap-1.5">
              {t("facilities.review", { date: "" })}
              <DateText value={f.review_on} />
              <DayCount days={reviewDays} tone={reviewDays !== null && reviewDays < 30 ? "warn" : "neutral"} />
            </span>
          )}
        </div>
      </div>
      <div className="border-t border-hairline">
        <h3 className="m-0 px-5 pb-1 pt-3 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("facilities.drawdowns")}</h3>
        {f.drawdowns.length === 0 ? (
          <p className="m-0 px-5 pb-4 text-[13px] text-ink-4">{t("facilities.noDrawdowns")}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
            {f.drawdowns.map((d) => {
              const st = d.status;
              const due = drawdownDue(d, today);
              return (
                <li key={d.id} className="flex flex-wrap items-center justify-between gap-3 px-5 py-2.5">
                  <div className="flex min-w-0 flex-col">
                    <MoneyText value={{ amount: d.amount, currency: d.currency }} />
                    <span className="text-[12px] text-ink-4">
                      <DateText value={d.drawn_on} />
                      {d.reference && <span className="ms-1.5">· {d.reference}</span>}
                    </span>
                  </div>
                  <div className="flex items-center gap-3">
                    <span className="flex flex-col items-end">
                      <StatusText tone={DD_TONE[st]}>{t(`facilities.drawdownStatus.${st}`)}</StatusText>
                      {due && <DayCount days={due.days} tone={due.tone} />}
                    </span>
                    {!ro && st !== "repaid" && (
                      <Button size="sm" variant="secondary" onClick={() => setRepaying(d)}>
                        {t("facilities.repay")}
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
      </div>
      {drawing && <DrawdownDialog f={f} onClose={() => setDrawing(false)} />}
      {repaying && <RepayDialog f={f} d={repaying} onClose={() => setRepaying(null)} />}
      {editing && (
        <SectionDrawer
          open
          onClose={() => setEditing(false)}
          title={t("facilities.edit")}
          fields={[
            { name: "name", label: t("facilities.name"), type: "text", required: true },
            { name: "limit_amount", label: t("facilities.limit"), type: "decimal", scale: 2, required: true, unit: f.currency },
            { name: "tenor_days", label: t("facilities.tenor"), type: "number", unit: t("terms.days") },
            { name: "interest_rate_pct", label: t("facilities.rate"), type: "decimal", scale: 2, unit: "%" },
            { name: "review_on", label: t("facilities.reviewOn"), type: "date" },
            { name: "notes", label: t("bank.create.notes"), type: "textarea", span: 2 },
          ]}
          initial={{ name: f.name, limit_amount: f.limit_amount, tenor_days: f.tenor_days ? String(f.tenor_days) : "", interest_rate_pct: f.interest_rate_pct ?? "", review_on: f.review_on ?? "", notes: f.notes ?? "" }}
          onSave={async (v) => {
            await update.mutateAsync({
              body: { name: String(v.name), limit_amount: String(v.limit_amount), tenor_days: v.tenor_days ? Number(v.tenor_days) : null, interest_rate_pct: v.interest_rate_pct ? String(v.interest_rate_pct) : null, review_on: v.review_on ? String(v.review_on) : null, notes: v.notes ? String(v.notes) : null },
              version: f.version,
            });
            toast(t("facilities.saved"), { tone: "ok" });
          }}
        />
      )}
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        tone="danger"
        title={t("facilities.archiveTitle", { name: f.name })}
        confirmLabel={t("facilities.archive")}
        busy={archive.isPending}
        onConfirm={async () => {
          try {
            await archive.mutateAsync({ id: f.id, version: f.version });
            toast(t("facilities.archivedToast", { name: f.name }), { tone: "ok" });
            setArchiving(false);
          } catch (err) {
            setArchiving(false);
            if (err instanceof ApiError && (err.kind === "has_dependents" || errorCode(err) === "has_dependents" || errorCode(err) === "facility_has_outstanding")) setBlocked(err);
            else toast(errorText(err), { tone: "block" });
          }
        }}
      >
        {t("facilities.archiveBody")}
      </ConfirmDialog>
      {blocked && (
        <PaddedDialog open onClose={() => setBlocked(null)} size="sm" title={t("facilities.cantArchive")} description={errorText(blocked)} footer={<Button onClick={() => setBlocked(null)}>{t("shared.close")}</Button>}>
          {blocked.dependents?.length ? <DependentsList dependents={blocked.dependents} hrefOf={() => undefined} /> : null}
        </PaddedDialog>
      )}
    </section>
  );
}

function Figure({ label, value }: { label: string; value: ReactNode }) {
  return (
    <div className="flex min-w-0 flex-col gap-0.5 max-sm:flex-row max-sm:items-baseline max-sm:justify-between">
      <span className="text-[12px] text-ink-4">{label}</span>
      <span className="truncate text-[14px] font-medium text-ink">{value}</span>
    </div>
  );
}

function DrawdownDialog({ f, onClose }: { f: BankFacility; onClose: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const canExcess = useAnyPermission("finance:write");
  const add = useAddDrawdown(f.id);
  const [amount, setAmount] = useState({ amount: "", currency: f.currency });
  const [drawn, setDrawn] = useState<string | null>(today);
  const [due, setDue] = useState<string | null>(f.tenor_days ? new Date(Date.parse(today) + f.tenor_days * 86_400_000).toISOString().slice(0, 10) : null);
  const [ref, setRef] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [amountError, setAmountError] = useState<string | null>(null);
  // The bank allowed more than the limit: the person confirmed it, and the server said so (or the screen saw it first).
  const [excess, setExcess] = useState(false);
  const [serverLimit, setServerLimit] = useState(false);
  const refusal = drawn ? drawdownRefusal(f, f.drawdowns, { amount: amount.amount, drawn_on: drawn, due_on: due }) : null;
  const overLimit = refusal === "limit_exceeded" || serverLimit;
  const blocking = refusal && refusal !== "limit_exceeded" ? refusal : drawn && due && due < drawn ? ("due_before_drawn" as const) : null;
  const save = async () => {
    setError(null);
    setAmountError(null);
    if (!drawn) return setError(t("bank.record.dateRequired"));
    if (blocking) return setError(t(`facilities.issues.${blocking}`));
    if (overLimit && !excess) return setError(t("facilities.issues.limit_exceeded"));
    try {
      await add.mutateAsync({ amount: amount.amount, currency: amount.currency, drawn_on: drawn, due_on: due, reference: ref || null, allow_excess: overLimit && excess });
      toast(t("facilities.drawn_toast"), { tone: "ok" });
      onClose();
    } catch (err) {
      const code = errorCode(err);
      if (code === "facility_limit_exceeded") {
        setServerLimit(true);
        setExcess(false);
      } else if (code === "drawdown_currency_mismatch") setAmountError(t("facilities.issues.currency_mismatch", { currency: f.currency }));
      else setError(errorText(err));
    }
  };
  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="sm"
      title={t("facilities.draw")}
      description={`${f.name} · ${t("facilities.available")} ${formatMoney({ amount: f.available_amount, currency: f.currency }, { display: "code" })}`}
      dismissible={!add.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={add.isPending}>
            {t("facilities.draw")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <MoneyInput
          label={t("bank.create.amount")}
          value={amount}
          onChange={(v) => {
            setAmount(v);
            setAmountError(null);
            setServerLimit(false);
            setExcess(false);
          }}
          currencyLocked
          required
          error={amountError ?? undefined}
        />
        <div className="grid gap-4 md:grid-cols-2">
          <DateInput label={t("facilities.drawnOn")} value={drawn} onChange={setDrawn} required max={today} />
          <DateInput label={t("facilities.dueOn")} value={due} onChange={setDue} optional />
        </div>
        <TextInput label={t("facilities.reference")} value={ref} onChange={setRef} optional hint={t("facilities.referenceHint")} />
        {blocking && blocking !== "amount_positive" && amount.amount && <Callout tone="block">{t(`facilities.issues.${blocking}`)}</Callout>}
        {overLimit && !excess && (
          <Callout tone="block">
            <div className="flex flex-col items-start gap-2">
              <span>
                {t("facilities.issues.limit_exceeded")} {t("facilities.excess.body", { available: formatMoney({ amount: f.available_amount, currency: f.currency }, { display: "code" }) })}
              </span>
              {canExcess && (
                <Button size="sm" variant="secondary" onClick={() => setExcess(true)}>
                  {t("facilities.excess.record")}
                </Button>
              )}
            </div>
          </Callout>
        )}
        {overLimit && excess && <Callout tone="warn">{t("facilities.excess.noted")}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}

function RepayDialog({ f, d, onClose }: { f: BankFacility; d: FacilityDrawdown; onClose: () => void }) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const today = useToday();
  const repay = useRepayDrawdown(f.id);
  const [on, setOn] = useState<string | null>(today);
  const [error, setError] = useState<string | null>(null);
  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="sm"
      title={t("facilities.repay")}
      description={`${formatMoney({ amount: d.amount, currency: d.currency }, { display: "code" })} · ${f.name}`}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("shared.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={repay.isPending}
            onClick={async () => {
              setError(null);
              if (!on) return setError(t("bank.record.dateRequired"));
              if (on < d.drawn_on) return setError(t("facilities.issues.repaid_before_drawn"));
              try {
                await repay.mutateAsync({ drawdownId: d.id, repaidOn: on });
                toast(t("facilities.repaidToast"), { tone: "ok" });
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("facilities.repay")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <DateInput label={t("facilities.repaidOn")} value={on} onChange={setOn} required max={today} min={d.drawn_on} />
        {error && <Callout tone="block">{error}</Callout>}
      </div>
    </PaddedDialog>
  );
}
