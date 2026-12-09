"use client";

// INC-03 scrip dialogs — register from credited claims, use against a bill of entry, transfer (sell), reverse a movement.
import { useState } from "react";
import { Button, Callout, Checkbox, DateInput, MoneyInput, Select, TextInput, useToast } from "@/components/ui";
import { programmeFor, realisedPct, scripProblem, useCreateScrip, useIncentives, useReverseScripMovement, useTransferScrip, useUtiliseScrip, type Scrip, type ScripMovement } from "@/lib/api/incentives";
import * as D from "@/lib/api/payments/decimal";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { Dialog, StatusPill, moneyLabel, useHomePack, useMoneyT, useProceedsT, useWorkspaceDay } from "../shared";

type Programme = ReturnType<typeof useHomePack>["programmes"][number];

/**
 * Programmes that pay in scrips. The pack read carries the scrip terms (`scrip` is null for a programme that doesn't);
 * a pack read without the key at all (mock mode's fixtures) falls back to the local programme table.
 */
export function scripProgrammes(packCode: string | null, programmes: readonly Programme[]): Programme[] {
  return programmes.filter((p) => {
    const terms = (p as { scrip?: unknown }).scrip;
    return terms !== undefined ? !!terms : !!packCode && !!programmeFor(packCode, p.code)?.scrip;
  });
}

/** A programme whose scrips can't be sold hides "Transfer". Unknown terms count as transferable. */
export function scripTransferable(programmes: readonly Programme[], code: string): boolean {
  const terms = (programmes.find((p) => p.code === code) as { scrip?: { transferable?: boolean } | null } | undefined)?.scrip;
  return terms?.transferable !== false;
}

const CREDITED = ["sanctioned", "received"] as const;

export function ScripActionDialog({ scrip: s, kind, onClose }: { scrip: Scrip; kind: "utilise" | "transfer"; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const toast = useToast();
  const { today } = useWorkspaceDay();
  const utilise = useUtiliseScrip();
  const transfer = useTransferScrip();
  const [amount, setAmount] = useState(s.balance_amount);
  const [ref, setRef] = useState("");
  const [price, setPrice] = useState("");
  const [on, setOn] = useState<string | null>(today);
  const [error, setError] = useState<string | null>(null);
  const body = kind === "utilise" ? { amount, reference: ref, on } : { amount, counterparty: ref, price, on };
  const p = amount ? scripProblem(s as Scrip, body, today) : null;
  const ready = !!amount && !!ref.trim() && (kind === "utilise" || !!price);
  const busy = utilise.isPending || transfer.isPending;
  const discount = kind === "transfer" && amount && price && D.isPositive(amount) && D.isDecimal(price) ? D.sub(amount, price) : null;
  async function submit() {
    if (!ready || p) return;
    setError(null);
    try {
      if (kind === "utilise") {
        await utilise.mutateAsync({ id: s.id, version: s.version, body: { amount, reference: ref.trim(), on } });
        toast(t("scrip.utilised_toast"), { tone: "ok" });
      } else {
        const res = await transfer.mutateAsync({ id: s.id, version: s.version, body: { amount, counterparty: ref.trim(), price, on } });
        const made = [...res.movements].reverse().find((m) => m.kind === "transfer" && !m.reversed_at);
        const given = made?.discount ?? (discount && D.isPositive(discount) ? discount : null);
        toast(given && D.isPositive(given) ? tm("scrip.transferredDiscount", { amount: moneyLabel(given, s.currency) }) : t("scrip.transferred_toast"), { tone: "ok" });
      }
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="sm"
      title={kind === "utilise" ? t("scrip.utiliseTitle", { number: s.number }) : t("scrip.transferTitle", { number: s.number })}
      description={t("scrip.balanceLeft", { amount: moneyLabel(s.balance_amount, s.currency), date: formatDate(s.expires_on, { day: "numeric", month: "short", year: "numeric" }) })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={busy} disabled={!ready || !!p}>
            {kind === "utilise" ? t("scrip.utilise") : t("scrip.transfer")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        <MoneyInput label={t("scrip.amount")} required currencyLocked value={{ amount, currency: s.currency }} onChange={(m) => setAmount(m.amount)} />
        <TextInput label={kind === "utilise" ? t("scrip.billOfEntry") : t("scrip.buyer")} required mono={kind === "utilise"} value={ref} onChange={setRef} />
        {kind === "transfer" && (
          <MoneyInput
            label={t("scrip.price")}
            required
            currencyLocked
            value={{ amount: price, currency: s.currency }}
            onChange={(m) => setPrice(m.amount)}
            hint={
              price && amount && D.isPositive(amount)
                ? `${t("scrip.realisedPct", { pct: realisedPct(amount, price) })}${discount && D.isPositive(discount) ? ` · ${tm("scrip.discountHint", { amount: moneyLabel(discount, s.currency) })}` : ""}`
                : undefined
            }
          />
        )}
        <DateInput label={t("scrip.on")} value={on} onChange={setOn} max={today} />
        {p && <Callout tone="block">{tm(`rules.${p.key}`, p.params ?? {})}</Callout>}
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

export function AddScripDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const pack = useHomePack();
  const { today, baseCurrency } = useWorkspaceDay();
  const create = useCreateScrip();
  const programmes = scripProgrammes(pack.code, pack.programmes);
  const [number, setNumber] = useState("");
  const [chosenProgramme, setProgramme] = useState("");
  // The pack can still be loading when the dialog opens: until one is picked, the first scrip programme stands.
  const programme = programmes.some((p) => p.code === chosenProgramme) ? chosenProgramme : (programmes[0]?.code ?? "");
  const [face, setFace] = useState("");
  const [issued, setIssued] = useState<string | null>(today);
  const [expires, setExpires] = useState<string | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [wasOpen, setWasOpen] = useState(false);
  if (open !== wasOpen) {
    setWasOpen(open);
    if (open) {
      setNumber("");
      setProgramme("");
      setFace("");
      setIssued(today);
      setExpires(null);
      setPicked([]);
      setError(null);
    }
  }
  const claims = useIncentives({ programme, status: [...CREDITED] }, { enabled: open && !!programme });
  const free = claims.items.filter((c) => !c.scrip_ref);
  const chosen = free.filter((c) => picked.includes(c.id));
  const currency = chosen[0]?.currency ?? baseCurrency;
  const credited = chosen.reduce((sum, c) => D.add(sum, c.received_amount ?? c.claimed_amount ?? c.expected_amount ?? "0"), "0");
  const ready = number.trim() && programme && face && issued;
  function toggle(id: string, on: boolean) {
    const next = on ? [...picked, id] : picked.filter((x) => x !== id);
    setPicked(next);
    const sum = free.filter((c) => next.includes(c.id)).reduce((acc, c) => D.add(acc, c.received_amount ?? c.claimed_amount ?? c.expected_amount ?? "0"), "0");
    if (D.isPositive(sum)) setFace(D.roundMoney(sum, currency));
  }
  async function submit() {
    if (!ready) return;
    setError(null);
    try {
      await create.mutateAsync({
        number: number.trim(),
        programme_code: programme,
        currency,
        face_value: face,
        issued_on: issued!,
        ...(expires ? { expires_on: expires } : {}),
        ...(picked.length ? { incentive_ids: picked } : {}),
      });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="sm"
      title={t("scrip.add")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={create.isPending} disabled={!ready}>
            {t("scrip.addConfirm")}
          </Button>
        </>
      }
    >
      <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
        {programmes.length === 0 && <Callout tone="info">{tm("scrip.noProgrammes")}</Callout>}
        <TextInput label={t("scrip.number")} required mono value={number} onChange={setNumber} />
        <Select label={t("scrip.programme")} required value={programme} onChange={(v) => (setProgramme(v), setPicked([]))} options={programmes.map((p) => ({ value: p.code, label: p.name }))} />
        <fieldset className="flex flex-col gap-1.5" aria-label={tm("scrip.claims")}>
          <legend className="text-[12.5px] font-medium text-ink-2">{tm("scrip.claims")}</legend>
          {free.length === 0 ? (
            <p className="text-[12.5px] text-ink-4">{tm("scrip.noClaims")}</p>
          ) : (
            free.map((c) => (
              <Checkbox key={c.id} checked={picked.includes(c.id)} onChange={(on) => toggle(c.id, on)} label={`${c.declaration_ref ?? c.id.slice(0, 8)} · ${moneyLabel(c.received_amount ?? c.claimed_amount ?? c.expected_amount, c.currency)}`} />
            ))
          )}
          {chosen.length > 0 && <p className="text-[12px] text-ink-4">{tm("scrip.creditedTotal", { amount: moneyLabel(credited, currency) })}</p>}
        </fieldset>
        <MoneyInput label={t("scrip.face")} required currencyLocked value={{ amount: face, currency }} onChange={(m) => setFace(m.amount)} />
        <div className="grid grid-cols-2 gap-3">
          <DateInput label={t("scrip.issued")} required value={issued} onChange={setIssued} />
          <DateInput label={t("scrip.expires")} value={expires} onChange={setExpires} min={issued ?? undefined} hint={tm("scrip.expiryHint")} />
        </div>
        {error && <Callout tone="block">{error}</Callout>}
      </form>
    </Dialog>
  );
}

/** The scrip's uses and transfers; each live one can be reversed, and a reversal asks for its reason. */
export function ScripMovementsDialog({ scrip: s, canWrite, onClose }: { scrip: Scrip; canWrite: boolean; onClose: () => void }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const toast = useToast();
  const reverse = useReverseScripMovement();
  const [target, setTarget] = useState<ScripMovement | null>(null);
  const [reason, setReason] = useState("");
  const [error, setError] = useState<string | null>(null);
  // The version moves on after a reversal: the dialog follows the scrip it was opened for until it closes.
  const [version, setVersion] = useState(s.version);
  async function submit() {
    if (!target || !reason.trim()) return;
    setError(null);
    try {
      const res = await reverse.mutateAsync({ id: s.id, movementId: target.id, reason: reason.trim(), version });
      setVersion(res.version);
      toast(tm("scrip.reversedToast"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(errorText(e));
    }
  }
  if (target) {
    return (
      <Dialog
        open
        onClose={() => (setTarget(null), setReason(""), setError(null))}
        size="sm"
        title={tm("scrip.reverseTitle")}
        description={`${target.kind === "utilise" ? t("scrip.utilised") : t("scrip.transferred")} · ${moneyLabel(target.amount, s.currency)} · ${formatDate(target.on, { day: "numeric", month: "short", year: "numeric" })}`}
        footer={
          <>
            <Button variant="ghost" onClick={() => (setTarget(null), setReason(""), setError(null))}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={submit} loading={reverse.isPending} disabled={!reason.trim()}>
              {tm("scrip.reverse")}
            </Button>
          </>
        }
      >
        <form noValidate className="flex flex-col gap-3" onSubmit={(e) => (e.preventDefault(), void submit())}>
          <TextInput label={tm("scrip.reason")} required value={reason} onChange={setReason} hint={tm("scrip.reasonHint")} />
          {error && <Callout tone="block">{error}</Callout>}
        </form>
      </Dialog>
    );
  }
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={tm("scrip.movementsTitle", { number: s.number })}
      footer={
        <Button variant="ghost" onClick={onClose}>
          {t("common.done")}
        </Button>
      }
    >
      {s.movements.length === 0 ? (
        <p className="text-[13px] text-ink-4">{tm("scrip.noMovements")}</p>
      ) : (
        <ul className="flex flex-col divide-y divide-line-2">
          {s.movements.map((m) => (
            <li key={m.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5">
              <span className="flex min-w-0 flex-col leading-tight">
                <span className="text-[13px] font-medium">
                  {m.kind === "utilise" ? t("scrip.utilised") : t("scrip.transferred")} · {s.amounts_visible ? moneyLabel(m.amount, s.currency) : "—"}
                </span>
                <span className="truncate text-[12px] text-ink-4">
                  {formatDate(m.on, { day: "numeric", month: "short", year: "numeric" })} · {m.reference ?? m.counterparty ?? ""}
                  {m.discount && D.isPositive(m.discount) ? ` · ${tm("scrip.discountHint", { amount: moneyLabel(m.discount, s.currency) })}` : ""}
                </span>
                {m.reversed_at && m.reversal_reason && <span className="text-[12px] text-ink-4">{tm("scrip.reversedBecause", { reason: m.reversal_reason })}</span>}
              </span>
              {m.reversed_at ? (
                <StatusPill tone="neutral">{tm("scrip.reversed")}</StatusPill>
              ) : (
                canWrite && (
                  <Button variant="ghost" size="sm" onClick={() => setTarget(m)}>
                    {tm("scrip.reverse")}
                  </Button>
                )
              )}
            </li>
          ))}
        </ul>
      )}
    </Dialog>
  );
}
