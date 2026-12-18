"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate, formatDateTime, formatMoney } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { isApiError, type ApiError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { useAiEnabled } from "@/lib/api/me";
import { AiMark } from "@/components/ai";
import {
  chooseBlocker,
  factsOf,
  isAiWorded,
  outcomeOf,
  slip,
  useChooseOption,
  useException,
  usePlanException,
  type ExceptionKind,
  type OptionView,
  type RecoveryOptionKey,
  type ShipmentException,
} from "@/lib/api/exception-planner";
import { Button, ConfirmDialog, Dialog, Select, Skeleton, Textarea, useToast } from "@/components/ui";
import { IconCheck, IconCheckCircle, IconChevronDown, IconClock, IconMail, IconRefresh, IconClipboard } from "@/components/ui/icons";
import { ErrorPanel, HiddenForRole } from "@/components/patterns";
import { StaleDialog, isStale } from "../shared";

const KINDS: ExceptionKind[] = ["rolled_container", "missed_cutoff", "transshipment_delay", "eta_slip"];

type T = ReturnType<typeof useT<"purser">>;

function delayText(t: T, o: OptionView): string {
  return o.delayDays === null ? t("exceptions.delayUnknown") : t("exceptions.delay", { days: o.delayDays });
}
function costText(t: T, o: OptionView): string {
  if (o.costKind === "none") return t("exceptions.noCost");
  if (o.costKind === "unknown" || !o.cost) return t("exceptions.costUnknown");
  return formatMoney({ amount: o.cost.amount, currency: o.cost.currency });
}

const IMPACT_TONE = { none: "text-ok-ink", minor: "text-warn-ink", major: "text-block-ink" } as const;

function OptionCard({ o, selected, chosen, onSelect, disabled }: { o: OptionView; selected: boolean; chosen: boolean; onSelect: () => void; disabled: boolean }) {
  const t = useT("purser");
  const [open, setOpen] = useState(false);
  return (
    <li
      className={cn(
        "flex flex-col rounded-card border bg-panel transition-[border-color,box-shadow] duration-150",
        chosen ? "border-ok-line shadow-raise" : selected ? "border-action shadow-[var(--shadow-focus)]" : "border-line hover:border-ink-6",
      )}
    >
      <button type="button" role="radio" aria-checked={selected || chosen} disabled={disabled} onClick={onSelect} className="flex flex-col gap-3 p-4 text-start disabled:cursor-default">
        <span className="flex items-start gap-2.5">
          <span aria-hidden="true" className={cn("mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full border", selected || chosen ? "border-action bg-action" : "border-control")}>
            {(selected || chosen) && <span className="size-1.5 rounded-full bg-on-action" />}
          </span>
          <span className="min-w-0 flex-1">
            <span className="flex flex-wrap items-center gap-2">
              <span className="text-[14px] font-semibold text-ink">{o.title}</span>
              {o.recommended && !chosen && <span className="rounded-chip bg-action-tint px-1.5 py-0.5 text-[11px] font-medium text-action">{t("exceptions.recommended")}</span>}
              {chosen && (
                <span className="inline-flex items-center gap-1 rounded-chip bg-ok-tint px-1.5 py-0.5 text-[11px] font-medium text-ok-ink">
                  <IconCheck size={11} />
                  {t("exceptions.chosenTag")}
                </span>
              )}
            </span>
            <span className="mt-1 block text-[12.5px] leading-[18px] text-ink-3">{o.detail}</span>
          </span>
        </span>
        <span className="grid grid-cols-3 gap-2 border-t border-line-soft pt-3 text-[12px]">
          <span className="flex flex-col gap-0.5">
            <span className="text-ink-4">{t("exceptions.delayLabel")}</span>
            <span className="font-medium tabular-nums text-ink">{delayText(t, o)}</span>
          </span>
          <span className="flex flex-col gap-0.5">
            <span className="text-ink-4">{t("exceptions.costLabel")}</span>
            <span className="font-medium tabular-nums text-ink">{costText(t, o)}</span>
          </span>
          <span className="flex flex-col gap-0.5">
            <span className="text-ink-4">{t("exceptions.buyerLabel")}</span>
            <span className={cn("font-medium", IMPACT_TONE[o.buyerImpact])}>{o.buyerImpactLabel}</span>
          </span>
        </span>
        {o.newEta && (
          <span className="text-[12px] text-ink-4">
            {t("exceptions.newEta", { date: formatDate(o.newEta, { day: "numeric", month: "short" }) })}
            {o.etaShiftDays ? ` · ${t("exceptions.shift", { days: o.etaShiftDays })}` : ""}
          </span>
        )}
      </button>
      <div className="mt-auto border-t border-line-soft">
        <button type="button" aria-expanded={open} onClick={() => setOpen((x) => !x)} className="flex w-full flex-wrap items-center gap-x-3 gap-y-1 px-4 py-2.5 text-start text-[12px] text-ink-3 hover:text-ink max-md:min-h-11 pointer-coarse:min-h-11">
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <IconMail size={12} />
            {t("exceptions.approvals", { count: o.approvalsNeeded })}
          </span>
          <span className="inline-flex items-center gap-1 whitespace-nowrap">
            <IconClipboard size={12} />
            {t("exceptions.tasks", { count: o.tasks.length })}
          </span>
          {o.followUpHours.length > 0 && (
            <span className="inline-flex items-center gap-1 whitespace-nowrap">
              <IconClock size={12} />
              {t("exceptions.followUps", { hours: o.followUpHours.join(", ") })}
            </span>
          )}
          <IconChevronDown size={12} className={cn("ms-auto transition-transform", !open && "-rotate-90 rtl:rotate-90")} />
        </button>
        {open && (
          <div className="flex flex-col gap-3 px-4 pb-4 motion-safe:animate-fade">
            {o.messages.map((m, i) => (
              <div key={i} className="rounded-control bg-subtle px-3 py-2.5">
                <p className="m-0 text-[11.5px] text-ink-4">{t(`exceptions.recipient.${m.recipient}`)}</p>
                <p className="m-0 mt-0.5 text-[12.5px] font-medium text-ink">{m.subject}</p>
                <p className="m-0 mt-1 line-clamp-4 whitespace-pre-wrap text-[12px] leading-[18px] text-ink-3">{m.body}</p>
              </div>
            ))}
            {o.tasks.length > 0 && (
              <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12.5px] text-ink-2">
                {o.tasks.map((task, i) => (
                  <li key={i} className="flex items-center gap-2">
                    <IconClipboard size={12} className="text-ink-4" />
                    {task.title}
                    <span className="text-ink-4">· {t("exceptions.dueIn", { hours: task.due_in_hours })}</span>
                  </li>
                ))}
              </ul>
            )}
          </div>
        )}
      </div>
    </li>
  );
}

export function ReplanDialog({ open, onClose, shipmentId, kind, onPlanned }: { open: boolean; onClose: () => void; shipmentId: string; kind?: ExceptionKind; onPlanned?: (exceptionId: string) => void }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const plan = usePlanException(shipmentId);
  const [k, setK] = useState<ExceptionKind>(kind ?? "rolled_container");
  const [note, setNote] = useState("");
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("exceptions.replanTitle")}
      description={t("exceptions.replanHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={plan.isPending}
            onClick={() =>
              plan.mutate(
                { kind: k, note: note.trim() || null },
                {
                  onSuccess: (e) => {
                    toast(t("exceptions.plannedToast"), { tone: "ok" });
                    onClose();
                    onPlanned?.(e.id);
                  },
                  onError: (e) => toast(isApiError(e) && (e as ApiError).code === "shipment_closed" ? t("exceptions.shipmentClosed") : errorText(e), { tone: "block" }),
                },
              )
            }
          >
            {t("exceptions.plan")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 p-5">
        <Select label={t("exceptions.whatHappened")} value={k} onChange={(v) => setK(v as ExceptionKind)} options={KINDS.map((x) => ({ value: x, label: t(`exceptions.kind.${x}`) }))} />
        <Textarea label={t("exceptions.note")} optional value={note} onChange={setNote} rows={2} maxLength={1000} />
      </div>
    </Dialog>
  );
}

/**
 * One recovery plan: the facts, the options side by side with cost, delay and buyer impact, and the choice.
 * Hosted by the planner page's drawer and by the shipment's Tracking tab (`RecoveryPlanPanel`).
 */
export function RecoveryPlan({ shipmentId, exceptionId, compact }: { shipmentId: string; exceptionId: string; compact?: boolean }) {
  const t = useT("purser");
  const router = useRouter();
  const toast = useToast();
  const errorText = useErrorText();
  const canWrite = usePermission("trade:write");
  const ai = useAiEnabled();
  const q = useException(shipmentId, exceptionId);
  const choose = useChooseOption(shipmentId);
  const [picked, setPicked] = useState<RecoveryOptionKey | null>(null);
  const [confirming, setConfirming] = useState(false);
  const [replanning, setReplanning] = useState(false);
  const [stale, setStale] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const e = q.data;

  if (q.isLoading)
    return (
      <div className="flex flex-col gap-3 p-5" aria-hidden="true">
        <Skeleton className="h-16" />
        <div className="grid grid-cols-1 gap-3 md:grid-cols-2">
          {Array.from({ length: 4 }, (_, i) => (
            <Skeleton key={i} className="h-40 rounded-card" />
          ))}
        </div>
      </div>
    );
  if (q.error && isApiError(q.error, "costs_hidden"))
    return (
      <div className="flex flex-col items-center gap-2 px-6 py-12 text-center">
        <HiddenForRole />
        <p className="m-0 max-w-[360px] text-[13px] text-ink-4">{t("exceptions.costsHidden")}</p>
      </div>
    );
  if (q.error || !e) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} compact />;

  const facts = factsOf(e);
  const s = slip(e);
  const options = q.options;
  const rec = options.find((o) => o.recommended)?.key ?? null;
  const selected = picked ?? (e.status === "open" ? rec : null);
  const blocker = chooseBlocker(e, selected, canWrite);
  const choice = options.find((o) => o.key === selected);
  const outcome = outcomeOf(e);

  const skippedText = (items: ReturnType<typeof outcomeOf>["skipped_messages"]) =>
    items.map(({ reason }) => reason === "no_contact" ? t("exceptions.noContact") :
      reason === "no_party" ? t("exceptions.noParty") : t("exceptions.noDraft")).join(" ");

  const doChoose = () =>
    choose.mutateAsync({ exception: e as ShipmentException, option: selected! }).then(
      (saved) => {
        setProblem(null);
        const result = outcomeOf(saved);
        const count = result.approval_ids.length;
        const message = [t("exceptions.chosenToast", { count }), skippedText(result.skipped_messages)].filter(Boolean).join(" ");
        toast(message, {
          tone: result.skipped_messages.length ? "block" : "ok",
          ...(count ? { action: { label: t("exceptions.openApprovals"), onClick: () => router.push("/approvals") } } : {}),
        });
      },
      (err) => {
        if (isStale(err)) setStale(true);
        else setProblem(isApiError(err) && (err as ApiError).code === "exception_closed" ? t("exceptions.blocked.closed") : isApiError(err) && (err as ApiError).code === "option_unknown" ? t("exceptions.blocked.unknown_option") : errorText(err));
      },
    );

  return (
    <div data-screen="AIA-07" className="flex flex-col">
      <div className={cn("grid grid-cols-2 gap-x-6 gap-y-3 border-b border-line-soft bg-subtle/50 px-5 py-4 text-[12.5px] md:grid-cols-4", compact && "md:grid-cols-2")}>
        <div>
          <p className="m-0 text-ink-4">{t("exceptions.etd")}</p>
          <p className="m-0 mt-0.5 font-medium tabular-nums text-ink">
            {facts.etd ? formatDate(facts.etd) : "—"}
            {s.etdDays ? <span className="ms-1.5 text-warn-ink">{t("exceptions.shift", { days: s.etdDays })}</span> : null}
          </p>
          {facts.planned_etd && <p className="m-0 text-[11.5px] text-ink-4">{t("exceptions.planned", { date: formatDate(facts.planned_etd) })}</p>}
        </div>
        <div>
          <p className="m-0 text-ink-4">{t("exceptions.eta")}</p>
          <p className="m-0 mt-0.5 font-medium tabular-nums text-ink">
            {facts.eta ? formatDate(facts.eta) : "—"}
            {s.etaDays ? <span className="ms-1.5 text-warn-ink">{t("exceptions.shift", { days: s.etaDays })}</span> : null}
          </p>
          {facts.planned_eta && <p className="m-0 text-[11.5px] text-ink-4">{t("exceptions.planned", { date: formatDate(facts.planned_eta) })}</p>}
        </div>
        <div>
          <p className="m-0 text-ink-4">{t("exceptions.booking")}</p>
          <p className="mono m-0 mt-0.5 text-[12px] text-ink">{facts.booking_number ?? "—"}</p>
        </div>
        <div>
          <p className="m-0 text-ink-4">{t("exceptions.nextSailing")}</p>
          <p className="m-0 mt-0.5 font-medium tabular-nums text-ink">{facts.next_sailing_etd ? formatDate(facts.next_sailing_etd) : "—"}</p>
        </div>
      </div>
      <div className="flex flex-col gap-4 px-5 py-5">
        <div>
          <p className="m-0 text-[13.5px] leading-[21px] text-ink-2">{e.summary}</p>
          {e.note && <p className="m-0 mt-1 text-[12.5px] italic text-ink-4">“{e.note}”</p>}
        </div>
        {e.status !== "open" && (
          <div className={cn("flex flex-wrap items-center gap-3 rounded-card px-4 py-3 text-[13px]", e.status === "resolved" ? "bg-ok-tint text-ok-ink" : "bg-subtle text-ink-3")}>
            <IconCheckCircle size={15} />
            <span className="flex-1">
              {e.status === "resolved"
                ? t("exceptions.resolvedLine", { option: options.find((o) => o.key === e.chosen_option)?.title ?? "", date: e.chosen_at ? formatDateTime(e.chosen_at) : "" })
                : t("exceptions.dismissedLine")}
            </span>
            {e.status === "resolved" && (
              <span className="flex flex-wrap gap-3 text-[12.5px]">
                <Link href="/approvals">{t("exceptions.approvals", { count: outcome.approval_ids.length })}</Link>
                <Link href="/tasks">{t("exceptions.tasks", { count: outcome.task_ids.length })}</Link>
                <span>{t("exceptions.timers", { count: outcome.timer_ids.length })}</span>
              </span>
            )}
          </div>
        )}
        {e.status === "resolved" && outcome.skipped_messages.length > 0 && (
          <p role="status" className="m-0 text-[13px] text-block-ink">{skippedText(outcome.skipped_messages)}</p>
        )}
        {!ai.loading && !ai.enabled && <p className="m-0 text-[12px] text-ink-4">{t("exceptions.aiOff")}</p>}
        {isAiWorded(e) && (
          <p className="m-0 flex items-center gap-1.5 text-[12px] text-ink-4">
            <AiMark size={12} />
            {t("exceptions.aiWorded")}
          </p>
        )}
        <ul role="radiogroup" aria-label={t("exceptions.options")} className={cn("m-0 grid list-none grid-cols-1 gap-3 p-0", !compact && "md:grid-cols-2")}>
          {options.map((o) => (
            <OptionCard key={o.key} o={o} selected={e.status === "open" && selected === o.key} chosen={e.chosen_option === o.key} disabled={e.status !== "open" || !canWrite} onSelect={() => setPicked(o.key)} />
          ))}
        </ul>
        {problem && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {problem}
          </p>
        )}
        {e.status === "open" && (
          <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-4 max-md:sticky max-md:bottom-0 max-md:-mx-5 max-md:bg-panel max-md:px-5 max-md:pb-3">
            {blocker && blocker !== "pick_one" && <span className="me-auto text-[12.5px] text-ink-4">{t(`exceptions.blocked.${blocker}`)}</span>}
            {canWrite && (
              <Button variant="ghost" icon={<IconRefresh size={13} />} onClick={() => setReplanning(true)}>
                {t("exceptions.replan")}
              </Button>
            )}
            <Button variant="primary" icon={<IconCheck size={14} />} disabled={!!blocker} onClick={() => setConfirming(true)} className="max-md:flex-1">
              {t("exceptions.choose")}
            </Button>
          </div>
        )}
      </div>
      <ConfirmDialog
        open={confirming}
        onClose={() => setConfirming(false)}
        title={t("exceptions.confirmTitle", { option: choice?.title ?? "" })}
        confirmLabel={t("exceptions.choose")}
        busy={choose.isPending}
        onConfirm={doChoose}
      >
        <ul className="m-0 flex list-disc flex-col gap-1 ps-5 text-[13px] text-ink-2">
          <li>{t("exceptions.willApprovals", { count: choice?.approvalsNeeded ?? 0 })}</li>
          <li>{t("exceptions.willTasks", { count: choice?.tasks.length ?? 0 })}</li>
          <li>{t("exceptions.willFollowUps", { count: choice?.followUpHours.length ?? 0 })}</li>
        </ul>
        <p className="m-0 mt-3 text-[12.5px] text-ink-4">{t("exceptions.neverSent")}</p>
      </ConfirmDialog>
      <ReplanDialog open={replanning} onClose={() => setReplanning(false)} shipmentId={shipmentId} kind={e.kind} />
      <StaleDialog open={stale} onClose={() => setStale(false)} onReload={() => void q.refetch()} noun={t("exceptions.noun")} />
    </div>
  );
}
