"use client";

// FX-02 Forward contracts — register forward cover; utilise against receipts, roll over or cancel; gain or loss vs spot.
import { useMemo, useState } from "react";
import { DataTable, DateText, ErrorPanel, ListPage, useListState, type FilterField, type QuickFilter, type TableColumn } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, Countdown, CurrencyPicker, DateInput, KeyValueList, MoneyInput, RefChip, Skeleton, TextInput, Textarea, Timeline, useToast } from "@/components/ui";
import {
  forwardCancelProblem,
  forwardCreateProblem,
  forwardRolloverProblem,
  forwardServerQuery,
  forwardUtiliseProblem,
  useBookForward,
  useCancelForward,
  useForwardContract,
  useForwardContracts,
  useRolloverForward,
  useUndoForwardUtilisation,
  useUtiliseForward,
  type ForwardContract,
  type ForwardStatus,
  type ForwardUtilisation,
} from "@/lib/api/payments";
import * as D from "@/lib/api/payments/decimal";
import { formatDate } from "@/lib/format";
import { moneyLabel, Drawer, Dialog, Amount, Meter, MoneyTabs, StatusPill, useMoneyAccess, useMoneyT, useRuleText, useSetParams, useUrlFlag, useWorkspaceDay, useFittedColumns } from "../shared";
import { useForwardErrors } from "./forward-errors";
import { GainLoss } from "./gain-loss";
import { ReceiptPicker } from "./receipt-picker";

const STATUSES: ForwardStatus[] = ["booked", "partly_utilised", "utilised", "rolled_over", "cancelled", "expired"];
const tone = (s: ForwardStatus) => (s === "utilised" ? "ok" : s === "cancelled" ? "neutral" : s === "expired" ? "block" : s === "partly_utilised" ? "info" : "neutral");

export function ForwardsScreen() {
  const t = useMoneyT();
  const { canWrite } = useMoneyAccess();
  const [openId, setOpenId] = useUrlFlag("id");
  const [creating] = useUrlFlag("new");
  const setParams = useSetParams();
  const fields = useMemo<FilterField<ForwardContract>[]>(
    () => [
      { id: "status", label: t("forward.statusLabel"), type: "enum", options: STATUSES.map((s) => ({ value: s, label: t(`forward.status.${s}`) })), value: (r) => r.status },
      { id: "base", label: t("forward.sells"), type: "text", value: (r) => r.base },
      { id: "bank", label: t("forward.bank"), type: "text", value: (r) => r.bank_name },
      { id: "maturity_date", label: t("forward.maturity"), type: "date", value: (r) => r.maturity_date },
    ],
    [t],
  );
  const quick = useMemo<QuickFilter[]>(
    () => [
      { id: "open", label: t("forward.quick.open"), clauses: [{ field: "status", op: "in", values: ["booked", "partly_utilised", "rolled_over"] }] },
      { id: "maturing", label: t("forward.quick.maturing"), clauses: [{ field: "maturity_date", op: "next_days", values: ["30"] }] },
    ],
    [t],
  );
  const list = useListState<ForwardContract>({ page: "forwards", fields, quickFilters: quick, defaults: { sort: [{ id: "maturity_date", desc: false }] } });
  const { today } = useWorkspaceDay();
  const forwards = useForwardContracts({ ...forwardServerQuery(list.clauses, today), limit: 100 });
  const rows = useMemo(() => list.apply(forwards.items, { search: (r) => [r.ref, r.bank_name, r.base, r.quote].join(" ") }), [list, forwards.items]);

  const columns = useMemo<TableColumn<ForwardContract>[]>(
    () => [
      { id: "ref", header: t("forward.ref"), kind: "ref", width: 140, hideable: false, value: (r) => r.ref, cell: (r) => <span className="mono text-[12.5px] font-medium">{r.ref}</span>, card: "title" },
      { id: "bank", header: t("forward.bank"), width: 150, value: (r) => r.bank_name, cell: (r) => <span className="truncate">{r.bank_name}</span>, card: "subtitle" },
      { id: "pair", header: t("forward.pair"), width: 110, value: (r) => `${r.base}${r.quote}`, cell: (r) => <span className="mono text-[12.5px]">{r.base} → {r.quote}</span>, card: "subtitle" },
      { id: "amount", hidden: true, header: t("forward.booked"), kind: "money", money: (r) => ({ amount: r.amount, currency: r.base }), card: "hidden" },
      { id: "rate", header: t("forward.rate"), kind: "number", width: 100, value: (r) => r.rate, cell: (r) => <span className="mono text-[12.5px]">{r.rate}</span>, card: "hidden" },
      {
        id: "maturity_date",
        width: 130,
        header: t("forward.maturity"),
        kind: "date",
        value: (r) => r.maturity_date,
        cell: (r) =>
          ["booked", "partly_utilised", "rolled_over"].includes(r.status) ? (
            <span className="flex flex-col leading-tight">
              <DateText value={r.maturity_date} />
              <Countdown to={`${r.maturity_date}T12:00:00Z`} className="text-[11.5px]" showIcon={false} />
            </span>
          ) : (
            <DateText value={r.maturity_date} />
          ),
        card: "subtitle",
      },
      { id: "balance", width: 150, header: t("forward.balance"), kind: "money", money: (r) => ({ amount: r.balance_amount, currency: r.base }), sum: true, card: "meta" },
      {
        id: "gain_loss",
        width: 140,
        header: t("forward.gainLoss"),
        kind: "money",
        money: (r) => ({ amount: r.gain_loss, currency: r.quote }),
        cell: (r) => <GainLoss amount={r.gain_loss} currency={r.quote} visible={r.amounts_visible} />,
        sum: true,
        card: "hidden",
      },
      { id: "status", width: 130, header: t("forward.statusLabel"), kind: "status", value: (r) => r.status, cell: (r) => <StatusPill tone={tone(r.status)}>{t(`forward.status.${r.status}`)}</StatusPill>, card: "badge" },
    ],
    [t],
  );
  const fitted = useFittedColumns(columns, ["bank", "rate", "pair"]);

  return (
    <>
      <ListPage
        list={list}
        screen="FX-02"
        title={t("forward.title")}
        noun={t("forward.noun")}
        meta={<MoneyTabs />}
        count={rows.length}
        archivable={false}
        primaryAction={canWrite ? { label: t("forward.book"), onClick: () => setParams({ new: "1" }), shortcut: "C" } : null}
        sortOptions={[
          { id: "maturity_date", label: t("forward.maturity") },
          { id: "balance", label: t("forward.balance") },
        ]}
        loading={forwards.query.isLoading}
        error={forwards.query.error}
        onRetry={() => forwards.query.refetch()}
        isEmpty={rows.length === 0}
        empty={{ title: t("forward.emptyTitle"), body: t("forward.emptyBody"), primary: canWrite ? { label: t("forward.book"), onClick: () => setParams({ new: "1" }) } : null }}
      >
        <DataTable label={t("forward.title")} list={list} rows={rows} columns={fitted} getRowId={(r) => r.id} sorting="client" onRowOpen={(r) => setOpenId(r.id)} persistKey="money-forwards" />
      </ListPage>
      <ForwardDrawer id={openId} onClose={() => setOpenId(null)} canWrite={canWrite} />
      <BookDialog open={!!creating} onClose={() => setParams({ new: null })} onBooked={(c) => setParams({ new: null, id: c.id })} />
    </>
  );
}

const BOOK_FIELDS = ["bank_name", "base", "quote", "amount", "rate", "booked_on", "maturity_date", "ref", "bank_ref", "notes"] as const;

function BookDialog({ open, onClose, onBooked }: { open: boolean; onClose: () => void; onBooked: (c: ForwardContract) => void }) {
  const t = useMoneyT();
  const ruleText = useRuleText();
  const { today, baseCurrency } = useWorkspaceDay();
  const book = useBookForward();
  const forwardErrors = useForwardErrors();
  const blank = { bank_name: "", base: "USD", quote: baseCurrency, amount: "", rate: "", booked_on: today as string | null, maturity_date: null as string | null, ref: "", bank_ref: "", notes: "" };
  const [f, setF] = useState(blank);
  const [touched, setTouched] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const [wasOpen, setWasOpen] = useState(open);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setF(blank);
      setTouched(false);
      setError(null);
      setServerErrors({});
    }
  }
  const body = { ...f, maturity_date: f.maturity_date ?? "", ref: f.ref || null, bank_ref: f.bank_ref || null, notes: f.notes || null };
  const missing = !f.bank_name.trim() || !f.amount || !f.rate || !f.maturity_date;
  const p = missing ? null : forwardCreateProblem(body, today);
  async function submit() {
    setTouched(true);
    if (missing || p) return;
    setError(null);
    setServerErrors({});
    try {
      onBooked(await book.mutateAsync(body));
    } catch (e) {
      const r = forwardErrors(e, BOOK_FIELDS);
      setServerErrors(r.fields);
      setError(r.general);
    }
  }
  const fe = (id: string, local?: string) => local ?? serverErrors[id];
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      title={t("forward.bookTitle")}
      description={t("forward.bookDescription")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={book.isPending}>
            {t("forward.book")}
          </Button>
        </>
      }
    >
      <form noValidate className="grid gap-3 sm:grid-cols-2" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <TextInput className="sm:col-span-2" label={t("forward.bank")} required value={f.bank_name} onChange={(v) => setF({ ...f, bank_name: v })} error={fe("bank_name", touched && !f.bank_name.trim() ? t("common.required") : undefined)} />
        <MoneyInput label={t("forward.booked")} required value={{ amount: f.amount, currency: f.base }} onChange={(m) => setF({ ...f, amount: m.amount, base: m.currency })} error={fe("amount", touched && !f.amount ? t("common.required") : undefined)} />
        <CurrencyPicker label={t("forward.buys")} required value={f.quote} onChange={(v) => setF({ ...f, quote: v })} error={serverErrors.quote} />
        <TextInput label={t("forward.rate")} required mono inputMode="decimal" value={f.rate} onChange={(v) => setF({ ...f, rate: v.replace(/[^\d.]/g, "") })} hint={t("forward.rateHint", { base: f.base, quote: f.quote })} error={fe("rate", touched && !f.rate ? t("common.required") : undefined)} />
        <TextInput label={t("forward.refLabel")} optional mono value={f.ref} onChange={(v) => setF({ ...f, ref: v })} error={serverErrors.ref} />
        <TextInput label={t("forward.bankRef")} optional mono value={f.bank_ref} onChange={(v) => setF({ ...f, bank_ref: v })} error={serverErrors.bank_ref} />
        <DateInput label={t("forward.bookedOn")} value={f.booked_on} onChange={(v) => setF({ ...f, booked_on: v })} error={serverErrors.booked_on} />
        <DateInput label={t("forward.maturity")} required value={f.maturity_date} onChange={(v) => setF({ ...f, maturity_date: v })} min={today} error={fe("maturity_date", touched && !f.maturity_date ? t("common.required") : p?.field === "maturity_date" ? (ruleText(p) ?? undefined) : undefined)} />
        {touched && p && p.field !== "maturity_date" && <Callout tone="block" className="sm:col-span-2">{ruleText(p)}</Callout>}
        {error && <Callout tone="block" className="sm:col-span-2">{error}</Callout>}
      </form>
    </Dialog>
  );
}

type Action = "utilise" | "rollover" | "cancel";

function ForwardDrawer({ id, onClose, canWrite }: { id: string | null; onClose: () => void; canWrite: boolean }) {
  const t = useMoneyT();
  const q = useForwardContract(id);
  const c = q.data;
  const [action, setAction] = useState<Action | null>(null);
  const [undoing, setUndoing] = useState<ForwardUtilisation | null>(null);
  const live = c && ["booked", "partly_utilised", "rolled_over"].includes(c.status);
  const used = c ? Number(D.share(c.utilised_amount, c.amount, 1)) : 0;
  return (
    <>
      <Drawer
        open={!!id}
        onClose={onClose}
        modal={!action && !undoing}
        size="md"
        title={c ? c.ref : t("forward.one")}
        description={c ? `${c.bank_name} · ${c.base} → ${c.quote}` : undefined}
        footer={
          c && canWrite && live ? (
            <div className="flex w-full flex-wrap justify-end gap-2 max-md:flex-col-reverse">
              <Button variant="danger" onClick={() => setAction("cancel")}>
                {t("forward.cancel")}
              </Button>
              <Button variant="secondary" onClick={() => setAction("rollover")}>
                {t("forward.rollover")}
              </Button>
              <Button variant="primary" onClick={() => setAction("utilise")}>
                {t("forward.utilise")}
              </Button>
            </div>
          ) : undefined
        }
      >
        {q.isLoading ? (
          <Skeleton className="h-64 w-full" />
        ) : q.error ? (
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
        ) : c ? (
          <div className="flex flex-col gap-5">
            <div className="rounded-card border border-line-soft bg-subtle/60 p-4">
              <div className="flex items-start justify-between gap-3">
                <div>
                  <div className="text-[12px] font-medium text-ink-4">{t("forward.balance")}</div>
                  <Amount amount={c.balance_amount} currency={c.base} size="xl" visible={c.amounts_visible} />
                </div>
                <StatusPill tone={tone(c.status)}>{t(`forward.status.${c.status}`)}</StatusPill>
              </div>
              <Meter className="mt-3" pct={used} label={t("forward.utilised")} tone={used >= 100 ? "ok" : "info"} />
              <div className="mt-2 flex justify-between text-[12.5px] text-ink-4">
                <span>
                  {t("forward.utilised")} <Amount amount={c.utilised_amount} currency={c.base} className="text-[12.5px]" />
                </span>
                <span>
                  {t("forward.of")} <Amount amount={c.amount} currency={c.base} className="text-[12.5px]" />
                </span>
              </div>
            </div>
            <KeyValueList
              items={[
                { key: "rate", label: t("forward.rate"), value: `1 ${c.base} = ${c.rate} ${c.quote}`, mono: true },
                { key: "booked", label: t("forward.bookedOn"), value: formatDate(c.booked_on, { day: "numeric", month: "short", year: "numeric" }) },
                { key: "maturity", label: t("forward.maturity"), value: formatDate(c.maturity_date, { day: "numeric", month: "short", year: "numeric" }) },
                ...(c.bank_ref ? [{ key: "bankref", label: t("forward.bankRef"), value: c.bank_ref, mono: true }] : []),
                { key: "gl", label: t("forward.gainLoss"), value: <GainLoss amount={c.gain_loss} currency={c.quote} visible={c.amounts_visible} /> },
                ...(c.cancel_reason ? [{ key: "cancel", label: t("forward.cancelReason"), value: c.cancel_reason, wide: true }] : []),
              ]}
            />
            <section aria-labelledby="fwd-uses">
              <h3 id="fwd-uses" className="eyebrow m-0 mb-2">
                {t("forward.utilisations")}
              </h3>
              {c.utilisations.length === 0 ? (
                <p className="m-0 text-[13px] text-ink-4">{t("forward.noUtilisations")}</p>
              ) : (
                <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft p-0">
                  {c.utilisations.map((u) => (
                    <li key={u.id} className="flex flex-wrap items-center justify-between gap-2 px-3 py-2.5 text-[13px]">
                      <span className="flex flex-col gap-0.5">
                        <span className="flex items-center gap-2 font-medium">
                          {u.reference ?? t("forward.utilisation")}
                          {u.payment_id && <RefChip value={t("forward.receipt")} href={`/payments/receipts?id=${u.payment_id}`} />}
                        </span>
                        <span className="text-[12px] text-ink-4">
                          {formatDate(u.utilised_on)} · {t("forward.spot", { rate: u.spot_rate })}
                        </span>
                      </span>
                      <span className="flex items-center gap-2">
                        <span className="flex flex-col items-end">
                          <Amount amount={u.amount} currency={c.base} visible={c.amounts_visible} />
                          <GainLoss amount={u.gain_loss} currency={c.quote} visible={c.amounts_visible} className="text-[12px]" />
                        </span>
                        {canWrite && c.status !== "cancelled" && (
                          <Button size="sm" variant="ghost" onClick={() => setUndoing(u)}>
                            {t("forward.undo")}
                          </Button>
                        )}
                      </span>
                    </li>
                  ))}
                </ul>
              )}
            </section>
            {c.rollovers.length > 0 && (
              <section aria-labelledby="fwd-rolls">
                <h3 id="fwd-rolls" className="eyebrow m-0 mb-2">
                  {t("forward.rollovers")}
                </h3>
                <Timeline
                  events={c.rollovers.map((r) => ({
                    id: r.id,
                    at: `${r.rolled_on}T09:00:00Z`,
                    title: t("forward.rolledTo", { date: formatDate(r.to_maturity, { day: "numeric", month: "short", year: "numeric" }) }),
                    body: t("forward.rolledRates", { from: r.from_rate, to: r.to_rate }),
                  }))}
                />
              </section>
            )}
          </div>
        ) : null}
      </Drawer>
      {c && action && <ForwardActionDialog contract={c} action={action} onClose={() => setAction(null)} />}
      {c && undoing && <UndoUtilisationDialog contract={c} utilisation={undoing} onClose={() => setUndoing(null)} />}
    </>
  );
}

const ACTION_FIELDS = ["amount", "spot_rate", "payment_id", "reference", "to_maturity", "to_rate", "reason", "utilised_on"] as const;

function ForwardActionDialog({ contract: c, action, onClose }: { contract: ForwardContract; action: Action; onClose: () => void }) {
  const t = useMoneyT();
  const ruleText = useRuleText();
  const forwardErrors = useForwardErrors();
  const toast = useToast();
  const { today } = useWorkspaceDay();
  const utilise = useUtiliseForward();
  const rollover = useRolloverForward();
  const cancel = useCancelForward();
  const [amount, setAmount] = useState(c.balance_amount);
  const [spot, setSpot] = useState("");
  const [reference, setReference] = useState("");
  const [paymentId, setPaymentId] = useState("");
  const [toDate, setToDate] = useState<string | null>(null);
  const [toRate, setToRate] = useState("");
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [serverErrors, setServerErrors] = useState<Record<string, string>>({});
  const busy = utilise.isPending || rollover.isPending || cancel.isPending;
  const utiliseBody = { amount, spot_rate: spot, reference: reference || null, payment_id: paymentId || null };

  const p =
    action === "utilise"
      ? amount && spot
        ? forwardUtiliseProblem(c, utiliseBody, today)
        : null
      : action === "rollover"
        ? toDate && toRate
          ? forwardRolloverProblem(c, { to_maturity: toDate, to_rate: toRate }, today)
          : null
        : spot && reason
          ? forwardCancelProblem(c, { reason, spot_rate: spot }, today)
          : null;
  const ready = action === "utilise" ? !!amount && !!spot : action === "rollover" ? !!toDate && !!toRate : !!spot && !!reason.trim();
  const preview = action === "utilise" && amount && spot && D.isDecimal(amount) && D.isDecimal(spot) ? D.roundMoney(D.mul(amount, D.sub(c.rate, spot)), c.quote) : null;
  // A rule from the screen's own check lands on its field; the server's answer replaces it after a submit.
  const fieldError = (id: string) => serverErrors[id] ?? (p?.field === id ? (ruleText(p) ?? undefined) : undefined);
  const onlyField = !!p && !!p.field && (ACTION_FIELDS as readonly string[]).includes(p.field);

  async function submit() {
    if (!ready || p) return;
    setError(null);
    setServerErrors({});
    try {
      if (action === "utilise") {
        const done = await utilise.mutateAsync({ id: c.id, version: c.version, body: utiliseBody });
        const used = done.utilisations.find((u) => !c.utilisations.some((o) => o.id === u.id));
        if (used && done.amounts_visible) toast(t("forward.utilisedToast", { result: gainLossText(t, used.gain_loss, done.quote) }), { tone: "ok" });
      } else if (action === "rollover") await rollover.mutateAsync({ id: c.id, version: c.version, body: { to_maturity: toDate!, to_rate: toRate } });
      else await cancel.mutateAsync({ id: c.id, version: c.version, body: { reason: reason.trim(), spot_rate: spot } });
      onClose();
    } catch (e) {
      const r = forwardErrors(e, ACTION_FIELDS);
      setServerErrors(r.fields);
      setError(r.general);
    }
  }

  const rateInput = (id: string, label: string, v: string, set: (v: string) => void, hint?: string) => (
    <TextInput label={label} required mono inputMode="decimal" value={v} onChange={(x) => set(x.replace(/[^\d.]/g, ""))} hint={hint} error={fieldError(id)} />
  );

  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      dismissible={!busy}
      title={t(`forward.actionTitle.${action}`, { ref: c.ref })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant={action === "cancel" ? "dangerSolid" : "primary"} onClick={submit} loading={busy} disabled={!ready || !!p}>
            {t(`forward.actionConfirm.${action}`)}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {action === "utilise" && (
          <>
            <MoneyInput label={t("forward.utiliseAmount")} required currencyLocked value={{ amount, currency: c.base }} onChange={(m) => setAmount(m.amount)} hint={t("forward.left", { amount: moneyLabel(c.balance_amount, c.base) })} error={fieldError("amount")} />
            {rateInput("spot_rate", t("forward.spotRate"), spot, setSpot, t("forward.rateHint", { base: c.base, quote: c.quote }))}
            <ReceiptPicker label={t("forward.receipt")} currency={c.base} value={paymentId} onChange={setPaymentId} error={fieldError("payment_id")} />
            <TextInput label={t("forward.utiliseRef")} optional value={reference} onChange={setReference} error={fieldError("reference")} />
            {preview && (
              <p className="m-0 text-[13px] text-ink-3">
                {t("forward.previewGainLoss")} <GainLoss amount={preview} currency={c.quote} className="font-semibold" />
              </p>
            )}
          </>
        )}
        {action === "rollover" && (
          <>
            <DateInput label={t("forward.newMaturity")} required value={toDate} onChange={setToDate} min={c.maturity_date} error={fieldError("to_maturity")} />
            {rateInput("to_rate", t("forward.newRate"), toRate, setToRate, t("forward.rateHint", { base: c.base, quote: c.quote }))}
          </>
        )}
        {action === "cancel" && (
          <>
            {rateInput("spot_rate", t("forward.spotRate"), spot, setSpot, t("forward.cancelSpotHint"))}
            <Textarea label={t("forward.cancelReason")} required value={reason} onChange={setReason} maxLength={300} error={fieldError("reason")} />
          </>
        )}
        {p && !onlyField && <Callout tone="block">{ruleText(p)}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

function gainLossText(t: ReturnType<typeof useMoneyT>, amount: string, currency: string): string {
  if (D.isZero(amount)) return moneyLabel(amount, currency);
  return `${D.isPositive(amount) ? t("forward.gain") : t("forward.loss")} ${moneyLabel(D.abs(amount), currency)}`;
}

function UndoUtilisationDialog({ contract: c, utilisation: u, onClose }: { contract: ForwardContract; utilisation: ForwardUtilisation; onClose: () => void }) {
  const t = useMoneyT();
  const undo = useUndoForwardUtilisation();
  const forwardErrors = useForwardErrors();
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  const [errors, setErrors] = useState<{ fields: Record<string, string>; general: string | null }>({ fields: {}, general: null });
  const missing = !reason.trim();
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      tone="danger"
      title={t("forward.undoTitle", { amount: moneyLabel(u.amount, c.base) })}
      confirmLabel={t("forward.undoConfirm")}
      busy={undo.isPending}
      onConfirm={async () => {
        setTried(true);
        setErrors({ fields: {}, general: null });
        if (missing) return;
        try {
          await undo.mutateAsync({ id: c.id, version: c.version, body: { utilisationId: u.id, reason: reason.trim() } });
          onClose();
        } catch (e) {
          setErrors(forwardErrors(e, ["reason"]));
        }
      }}
    >
      <p className="m-0 mb-3 text-[13px] text-ink-3">{t("forward.undoBody")}</p>
      <Textarea label={t("forward.undoReason")} required value={reason} onChange={setReason} maxLength={300} error={tried && missing ? t("common.required") : errors.fields.reason} />
      {errors.general && (
        <p role="alert" className="m-0 mt-2 text-[12.5px] text-block-ink">
          {errors.general}
        </p>
      )}
    </ConfirmDialog>
  );
}
