"use client";

// GTE-02 Guarantee record: terms, the record it secures, the events timeline (reductions, claims, extensions,
// release) with "Add event", the moves (activate, release, cancel with a reason), files and comments.
import Link from "next/link";
import { useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { versionOf } from "@/lib/api/core/etag";
import { ApiError, isConflictError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Banner, Button, Callout, DateInput, KeyValueList, MoneyInput, Select, Textarea, useToast } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { CommentsPanel, DateText, FieldList, FilesPanel, HistoryList, InlineField, MoneyText, NotStated, RecordPage, StatusText, useRecordWrite, type RecordAction } from "@/components/patterns";
import {
  CLAIM_RESULTS,
  FIELD_OF_CODE,
  GUARANTEE_DOMAIN,
  STATUS_TONE,
  allowedEventKinds,
  allowedTransitions,
  counterpartyOf,
  countdownTone,
  guaranteeKeys,
  guaranteesApi,
  isEditable,
  isLive,
  linkHref,
  transitionNeedsReason,
  useAddGuaranteeEvent,
  useBankGuarantee,
  useTransitionBankGuarantee,
  type BankGuarantee,
  type ClaimResult,
  type GuaranteeEvent,
  type GuaranteeEventKind,
  type GuaranteeField,
  type GuaranteeTransition,
} from "@/lib/api/guarantees";
import { EditGuaranteeDrawer } from "./edit-guarantee-drawer";
import { DayCount, PaddedDialog, Panel, errorCode, filled, useAnyPermission, useToday } from "@/components/customs/shared";
import { formatMoney } from "@/lib/format";

/** Codes that mean the record moved on under us: refresh it and say so rather than showing a field error. */
const STALE_CODES = new Set(["transition_not_allowed", "event_not_allowed", "not_editable"]);

/** One place for what a failed write does: stale record -> refresh + notice; a known code -> that field; the rest -> a message. */
function useWriteFailure(onStale: () => void) {
  const t = useT("lc");
  const errorText = useErrorText();
  const toast = useToast();
  const client = useQueryClient();
  return (err: unknown): { field: GuaranteeField | null; text: string } | null => {
    if (isConflictError(err) || (err instanceof ApiError && err.status === 412) || STALE_CODES.has(errorCode(err) ?? "")) {
      void client.invalidateQueries({ queryKey: GUARANTEE_DOMAIN });
      toast(t("guarantees.record.changed"), { tone: "warn" });
      onStale();
      return null;
    }
    return { field: FIELD_OF_CODE[errorCode(err) ?? ""] ?? null, text: errorText(err) };
  };
}

export function GuaranteeRecord({ id }: { id: string }) {
  const t = useT("lc");
  const today = useToday();
  const canWrite = useAnyPermission("finance:write");
  const q = useBankGuarantee(id);
  const g = q.data;
  const [event, setEvent] = useState<GuaranteeEventKind | null>(null);
  const [move, setMove] = useState<GuaranteeTransition | null>(null);
  const [editing, setEditing] = useState(false);
  const failed = useWriteFailure(() => setEditing(false));
  const write = useGuaranteeWrite(g);
  useBreadcrumb(g ? (g.our_ref ?? g.bank_ref ?? null) : null);

  const moves = g ? allowedTransitions(g.status) : [];
  const kinds = g ? allowedEventKinds(g) : [];
  const ref = g ? (g.our_ref ?? g.bank_ref ?? g.id.slice(0, 8)) : "";
  const primary = ((): RecordAction | null => {
    if (!g || !canWrite) return null;
    if (g.status === "draft") return { label: t("guarantees.moves.active"), onClick: () => setMove("active") };
    return null;
  })();
  const secondary: RecordAction[] = g
    ? [
        ...(kinds.filter((k) => k !== "release").length ? [{ label: t("guarantees.record.addEvent"), icon: <IconPlus size={14} />, hidden: !canWrite, onClick: () => setEvent(kinds.find((k) => k !== "release")!) }] : []),
        ...moves.filter((m) => m !== "active").map((m) => ({ label: t(`guarantees.moves.${m}`), hidden: !canWrite, onClick: () => setMove(m), tone: m === "cancelled" ? ("danger" as const) : undefined })),
      ]
    : [];

  return (
    <>
      <RecordPage
        screen="GTE-02"
        noun={t("guarantees.record.noun")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        back={{ label: t("guarantees.register.title"), href: "/guarantees" }}
        header={
          g
            ? {
                ref,
                title: `${t(`guarantees.purpose.${g.purpose}`)} · ${counterpartyOf(g) ?? t("guarantees.record.notStated")}`,
                party: g.issuing_bank_name ? { name: g.issuing_bank_name, role: t("guarantees.create.bank") } : null,
                status: <StatusText tone={STATUS_TONE[g.status]}>{t(`guarantees.status.${g.status}`)}</StatusText>,
                facts: [
                  { label: t("guarantees.record.current"), value: <MoneyText value={{ amount: g.current_amount, currency: g.currency }} /> },
                  { label: t("guarantees.columns.direction"), value: t(`guarantees.direction.${g.direction}`) },
                  { label: t("guarantees.columns.instrument"), value: t(`guarantees.instrument.${g.instrument}`) },
                  {
                    label: t("guarantees.columns.expiry"),
                    value: (
                      <span className="flex flex-col leading-tight">
                        <DateText value={g.expiry_date} />
                        {isLive(g.status) && <DayCount days={g.days_to_expiry} tone={countdownTone(g)} />}
                      </span>
                    ),
                  },
                ],
                primary,
                secondary,
              }
            : { ref: "", title: "" }
        }
        banners={
          g ? (
            <>
              {isLive(g.status) && g.days_to_expiry <= 30 && <Banner tone={g.days_to_expiry <= 7 ? "block" : "warn"}>{g.days_to_expiry < 0 ? t("guarantees.record.pastExpiry") : t("guarantees.record.expiresSoon", { days: g.days_to_expiry })}</Banner>}
              {g.status_reason && (g.status === "cancelled" || g.status === "released") && <Banner tone="info">{g.status_reason}</Banner>}
            </>
          ) : undefined
        }
        tabs={
          g
            ? [
                { id: "overview", label: t("guarantees.record.tabs.overview"), content: <Overview g={g} ro={!canWrite || !isEditable(g.status)} write={write} kinds={kinds} canWrite={canWrite} onAdd={(k) => setEvent(k)} onEdit={() => setEditing(true)} /> },
                { id: "files", label: t("guarantees.record.tabs.files"), content: <FilesPanel subject={{ type: "bank_guarantee", id }} readOnly={!canWrite} /> },
                { id: "history", label: t("tabs.history"), content: <HistoryList subject={{ type: "bank_guarantee", id }} /> },
              ]
            : []
        }
        rail={
          g
            ? {
                deadlines: [
                  ...(isLive(g.status) ? [{ id: "expiry", label: t("guarantees.columns.expiry"), at: `${g.expiry_date}T23:59:00Z` }] : []),
                  ...(g.claim_period_end && isLive(g.status) ? [{ id: "claim", label: t("guarantees.create.claimEnd"), at: `${g.claim_period_end}T23:59:00Z` }] : []),
                ],
                related: g.linked && linkHref(g.linked.type, g.linked.id) ? [{ id: g.linked.id, ref: g.linked.ref ?? g.linked.id, label: t("guarantees.record.secures"), type: g.linked.type, href: linkHref(g.linked.type, g.linked.id)! }] : [],
                comments: <CommentsPanel subject={{ type: "bank_guarantee", id }} compact readOnly={!canWrite} />,
              }
            : undefined
        }
      />
      {write.dialog}
      {g && event && <EventDialog g={g} initial={event} today={today} onClose={() => setEvent(null)} />}
      {g && editing && <EditGuaranteeDrawer g={g} onClose={() => setEditing(false)} onFailure={failed} />}
      {g && move && <MoveDialog g={g} to={move} onClose={() => setMove(null)} />}
    </>
  );
}

function useGuaranteeWrite(g: BankGuarantee | undefined) {
  const t = useT("lc");
  const client = useQueryClient();
  return useRecordWrite<BankGuarantee>({
    record: g,
    noun: t("guarantees.record.noun"),
    fields: [
      { key: "bank_ref", label: t("guarantees.create.bankRef") },
      { key: "our_ref", label: t("guarantees.create.ourRef") },
      { key: "notes", label: t("guarantees.create.notes") },
    ],
    save: (patch, ifMatch) => guaranteesApi.update(g!.id, patch as never, versionOf(ifMatch) ?? g!.version),
    reload: () => guaranteesApi.get(g!.id),
    onSaved: (saved) => {
      client.setQueryData(guaranteeKeys.detail(saved.id), saved);
      void client.invalidateQueries({ queryKey: GUARANTEE_DOMAIN });
    },
  });
}

function Overview({ g, ro, write, kinds, canWrite, onAdd, onEdit }: { g: BankGuarantee; ro: boolean; write: ReturnType<typeof useGuaranteeWrite>; kinds: GuaranteeEventKind[]; canWrite: boolean; onAdd: (k: GuaranteeEventKind) => void; onEdit: () => void }) {
  const t = useT("lc");
  const save = (field: "bank_ref" | "our_ref" | "notes") => async (v: string) => {
    const r = await write.save({ [field]: v || null } as Partial<BankGuarantee>);
    if (!r) throw new Error(t("guarantees.record.notSaved"));
  };
  const href = g.linked ? linkHref(g.linked.type, g.linked.id) : null;
  return (
    <div className="grid gap-5 xl:grid-cols-2">
      <Panel
        title={t("guarantees.record.terms")}
        bodyClassName="px-4 py-1 md:px-5"
        actions={
          canWrite ? (
            <Button size="sm" variant="secondary" onClick={onEdit} disabled={!isEditable(g.status)} aria-describedby={isEditable(g.status) ? undefined : "guarantee-edit-blocked"}>
              {t("guarantees.record.edit")}
            </Button>
          ) : null
        }
      >
        <FieldList>
          <InlineField label={t("guarantees.create.ourRef")} value={g.our_ref ?? ""} display={g.our_ref ? <span className="mono">{g.our_ref}</span> : <NotStated />} readOnly={ro} onSave={save("our_ref")} />
          <InlineField label={t("guarantees.create.bankRef")} value={g.bank_ref ?? ""} display={g.bank_ref ? <span className="mono">{g.bank_ref}</span> : <NotStated />} readOnly={ro} onSave={save("bank_ref")} />
          <InlineField label={t("guarantees.create.notes")} value={g.notes ?? ""} display={g.notes ?? <NotStated />} field={{ type: "textarea", maxLength: 5000 }} readOnly={ro} onSave={save("notes")} />
        </FieldList>
        <KeyValueList
          items={filled([
            { key: "purpose", label: t("guarantees.columns.purpose"), value: t(`guarantees.purpose.${g.purpose}`) },
            { key: "rules", label: t("guarantees.create.rules"), value: t(`guarantees.rules.${g.rules}`) },
            { key: "amount", label: t("guarantees.record.original"), value: <MoneyText value={{ amount: g.amount, currency: g.currency }} /> },
            { key: "current", label: t("guarantees.record.current"), value: <MoneyText value={{ amount: g.current_amount, currency: g.currency }} /> },
            { key: "issue", label: t("guarantees.create.issueDate"), value: <DateText value={g.issue_date} /> },
            { key: "expiry", label: t("guarantees.create.expiryDate"), value: <DateText value={g.expiry_date} /> },
            { key: "claim", label: t("guarantees.create.claimEnd"), value: g.claim_period_end ? <DateText value={g.claim_period_end} /> : null },
            { key: "applicant", label: t("guarantees.record.applicant"), value: g.applicant_name },
            { key: "beneficiary", label: t("guarantees.record.beneficiary"), value: g.beneficiary_name },
            { key: "bank", label: t("guarantees.create.bank"), value: g.issuing_bank_name },
          ])}
        />
        {canWrite && !isEditable(g.status) && <p id="guarantee-edit-blocked" className="m-0 py-3 text-[12px] text-ink-4">{t("guarantees.record.editBlocked")}</p>}
        {!ro && g.status === "active" && <p className="m-0 py-3 text-[12px] text-ink-4">{t("guarantees.record.activeLocked")}</p>}
      </Panel>
      <div className="flex flex-col gap-5">
        <Panel title={t("guarantees.record.linked")}>
          {g.linked ? (
            <p className="m-0 text-[13px]">
              <span className="text-ink-4">{["sales_order", "purchase_order", "lc", "customs_declaration"].includes(g.linked.type) ? t(`guarantees.linkType.${g.linked.type as "lc"}`) : g.linked.type}{" "}</span>
              {href ? (
                <Link className="hit-y mono text-action hover:underline" href={href}>
                  {g.linked.ref ?? g.linked.id}
                </Link>
              ) : (
                <span className="mono">{g.linked.ref ?? g.linked.id}</span>
              )}
            </p>
          ) : (
            <p className="m-0 text-[13px] text-ink-4">{t("guarantees.record.linkedNone")}</p>
          )}
        </Panel>
        <Panel
          title={t("guarantees.record.events")}
          actions={
            canWrite && kinds.length > 0 ? (
              <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => onAdd(kinds[0]!)}>
                {t("guarantees.record.addEvent")}
              </Button>
            ) : null
          }
        >
          <Events g={g} />
        </Panel>
      </div>
    </div>
  );
}

function Events({ g }: { g: BankGuarantee }) {
  const t = useT("lc");
  const events = g.events ?? [];
  if (!events.length) return <p className="m-0 text-[13px] text-ink-4">{t("guarantees.record.eventsNone")}</p>;
  return (
    <ol className="m-0 flex list-none flex-col gap-3 p-0">
      {events.map((e: GuaranteeEvent) => (
        <li key={e.id} className="flex flex-col gap-0.5 border-s-2 border-hairline ps-3 text-[13px]">
          <span className="flex flex-wrap items-center gap-x-2 font-medium text-ink">
            {t(`guarantees.event.kinds.${e.kind}`)}
            {e.amount && <MoneyText value={{ amount: e.amount, currency: g.currency }} className="text-[13px]" />}
            {e.result && <StatusText tone={e.result === "paid" ? "block" : e.result === "pending" ? "warn" : "ok"}>{t(`guarantees.event.results.${e.result}`)}</StatusText>}
          </span>
          <span className="text-[12.5px] text-ink-4">
            <DateText value={e.on_date} />
            {e.kind === "extension" && ` · ${t("guarantees.event.newExpiry")}`}
          </span>
          {e.note && <span className="text-[12.5px] text-ink-3">{e.note}</span>}
        </li>
      ))}
    </ol>
  );
}

function EventDialog({ g, initial, today, onClose }: { g: BankGuarantee; initial: GuaranteeEventKind; today: string; onClose: () => void }) {
  const t = useT("lc");
  const toast = useToast();
  const add = useAddGuaranteeEvent(g.id);
  const kinds = allowedEventKinds(g);
  const [kind, setKind] = useState<GuaranteeEventKind>(initial);
  const [date, setDate] = useState<string | null>(today);
  const [amount, setAmount] = useState({ amount: "", currency: g.currency });
  const [result, setResult] = useState<ClaimResult | "">("");
  const [note, setNote] = useState("");
  const [attempted, setAttempted] = useState(false);
  const [failure, setFailure] = useState<{ field: GuaranteeField | null; text: string } | null>(null);
  const failed = useWriteFailure(onClose);
  const needsAmount = kind === "reduction" || kind === "claim";
  const miss = (cond: boolean) => (attempted && cond ? t("guarantees.issues.required") : undefined);
  const at = (...f: GuaranteeField[]) => (failure?.field && f.includes(failure.field) ? failure.text : undefined);

  const save = async () => {
    setAttempted(true);
    setFailure(null);
    if (!date || (needsAmount && !amount.amount) || (kind === "claim" && !result)) return;
    try {
      await add.mutateAsync({ body: { kind, on_date: date, amount: needsAmount ? amount.amount : null, result: kind === "claim" ? (result as ClaimResult) : null, note: note.trim() || null }, version: g.version });
      toast(t("guarantees.event.saved", { kind: t(`guarantees.event.kinds.${kind}`) }), { tone: "ok" });
      onClose();
    } catch (err) {
      setFailure(failed(err));
    }
  };

  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="sm"
      title={t("guarantees.record.addEvent")}
      description={`${g.our_ref ?? ""} · ${formatMoney({ amount: g.current_amount, currency: g.currency })}`}
      dismissible={!add.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={add.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant="primary" onClick={() => void save()} loading={add.isPending}>
            {t("guarantees.event.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        <Select label={t("guarantees.event.kind")} value={kind} onChange={(v) => setKind(v as GuaranteeEventKind)} options={kinds.map((k) => ({ value: k, label: t(`guarantees.event.kinds.${k}`) }))} />
        <DateInput label={kind === "extension" ? t("guarantees.event.newExpiry") : t("guarantees.event.date")} value={date} onChange={setDate} required error={miss(!date) ?? at("on_date")} />
        {needsAmount && <MoneyInput label={kind === "reduction" ? t("guarantees.event.newAmount") : t("guarantees.event.claimed")} value={amount} onChange={setAmount} currencyLocked required error={miss(!amount.amount) ?? at("amount")} />}
        {kind === "claim" && <Select label={t("guarantees.event.result")} value={result} onChange={(v) => setResult(v as ClaimResult)} options={CLAIM_RESULTS.map((r) => ({ value: r, label: t(`guarantees.event.results.${r}`) }))} placeholder={t("guarantees.event.chooseResult")} required error={miss(!result) ?? at("result")} />}
        <Textarea label={t("guarantees.event.note")} value={note} onChange={setNote} rows={2} optional />
        {failure && !failure.field && <Callout tone="block">{failure.text}</Callout>}
      </div>
    </PaddedDialog>
  );
}

function MoveDialog({ g, to, onClose }: { g: BankGuarantee; to: GuaranteeTransition; onClose: () => void }) {
  const t = useT("lc");
  const toast = useToast();
  const go = useTransitionBankGuarantee(g.id);
  const needsReason = transitionNeedsReason(to);
  const [reason, setReason] = useState("");
  const [failure, setFailure] = useState<{ field: GuaranteeField | null; text: string } | null>(null);
  const [attempted, setAttempted] = useState(false);
  const failed = useWriteFailure(onClose);

  const save = async () => {
    setAttempted(true);
    setFailure(null);
    if (needsReason && !reason.trim()) return;
    try {
      await go.mutateAsync({ body: { to, reason: reason.trim() || null }, version: g.version });
      toast(t("guarantees.moves.moved", { status: t(`guarantees.status.${to === "released" ? "released" : to === "active" ? "active" : "cancelled"}`) }), { tone: "ok" });
      onClose();
    } catch (err) {
      setFailure(failed(err));
    }
  };

  return (
    <PaddedDialog
      open
      onClose={onClose}
      size="sm"
      title={t(`guarantees.moves.${to}`)}
      description={`${g.our_ref ?? ""} · ${formatMoney({ amount: g.current_amount, currency: g.currency })}`}
      dismissible={!go.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={go.isPending}>
            {t("shared.cancel")}
          </Button>
          <Button variant={to === "cancelled" ? "dangerSolid" : "primary"} onClick={() => void save()} loading={go.isPending}>
            {t(`guarantees.moves.${to}`)}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4">
        {to === "active" && <p className="m-0 text-[12.5px] text-ink-4">{t("guarantees.moves.activeNote")}</p>}
        {to !== "active" && <Textarea label={t(needsReason ? "guarantees.moves.reason" : "guarantees.moves.note")} value={reason} onChange={setReason} rows={2} required={needsReason} optional={!needsReason} autoFocus error={attempted && needsReason && !reason.trim() ? t("guarantees.issues.reasonRequired") : failure?.field === "reason" ? failure.text : undefined} />}
        {failure && failure.field !== "reason" && <Callout tone="block">{failure.text}</Callout>}
      </div>
    </PaddedDialog>
  );
}
