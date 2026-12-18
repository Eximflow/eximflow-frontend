"use client";

// AI-05 Phone approvals — stacked cards; swipe toward the end to approve (risky ones ask first), toward the start to skip.
import { useRef, useState, type PointerEvent as RPointerEvent } from "react";
import type { Approval } from "@/lib/api/approvals";
import { approveLabelKey, risksOf, swipeAction, urgencyOf, type LimitRefusal, type SwipeAction } from "@/lib/api/approvals/logic";
import { formatCountdown } from "@/lib/format";
import { cn } from "@/lib/cn";
import { useDir } from "@/lib/i18n";
import { Button, Flag, MoneyText } from "@/components/ui";
import { IconAlert, IconArrowRight, IconCheck, IconLock } from "@/components/ui/icons";
import { Chip, useAiT, useDeskName } from "../shared";
import { deskGroupOf } from "@/lib/api/approvals/logic";

const THRESHOLD = 96;

export function SwipeCard({ a, now, limit, canDecide, hasDraft, aiOn, onOpen, onApprove, onConfirm, onSkip }: { a: Approval; now: number; limit: LimitRefusal | null; canDecide: boolean; hasDraft?: boolean; aiOn: boolean; onOpen: () => void; onApprove: () => void; onConfirm: () => void; onSkip: () => void }) {
  const { t, tx, txOr } = useAiT();
  const deskName = useDeskName();
  const dir = useDir();
  const sign = dir === "rtl" ? -1 : 1;
  const [dx, setDx] = useState(0);
  const [refused, setRefused] = useState(false);
  const start = useRef<{ x: number; y: number; id: number; locked: boolean | null } | null>(null);
  const action: SwipeAction = canDecide && !hasDraft ? swipeAction(a, limit) : "open";
  const risks = risksOf(a, { limit });
  const cd = a.expires_at ? formatCountdown(a.expires_at, now) : null;
  const expired = urgencyOf(a, now) === "expired";
  const forward = dx * sign;

  const down = (e: RPointerEvent) => {
    if (e.pointerType === "mouse" && e.button !== 0) return;
    start.current = { x: e.clientX, y: e.clientY, id: e.pointerId, locked: null };
  };
  const move = (e: RPointerEvent) => {
    const s = start.current;
    if (!s || s.id !== e.pointerId) return;
    const mx = e.clientX - s.x;
    const my = e.clientY - s.y;
    if (s.locked === null && (Math.abs(mx) > 8 || Math.abs(my) > 8)) {
      s.locked = Math.abs(mx) > Math.abs(my);
      if (s.locked) (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId);
    }
    if (s.locked) setDx(mx);
  };
  const up = () => {
    const s = start.current;
    start.current = null;
    if (!s?.locked) return;
    const f = dx * sign;
    setDx(0);
    if (f > THRESHOLD) {
      if (action === "approve") onApprove();
      else if (action === "confirm") onConfirm();
      else if (hasDraft) onOpen();
      else {
        setRefused(true);
        setTimeout(() => setRefused(false), 2400);
      }
    } else if (f < -THRESHOLD) onSkip();
  };

  return (
    <li className="relative overflow-hidden rounded-card" data-swipe-card={a.id} data-swipe-action={action}>
      <div aria-hidden="true" className={cn("absolute inset-0 flex items-center px-5 text-[13px] font-semibold", forward > 0 ? (action === "open" ? "justify-start bg-subtle text-ink-3" : "justify-start bg-ok-tint text-ok-ink") : "justify-end bg-subtle text-ink-3")}>
        {forward > 0 ? (
          <span className="inline-flex items-center gap-1.5">
            {action === "open" ? <IconLock size={14} /> : <IconCheck size={14} />}
            {action === "open" ? tx("approvals.swipe.open") : action === "confirm" ? t("approvals.swipe.check") : t("approvals.keyboard.approve")}
          </span>
        ) : (
          <span className="inline-flex items-center gap-1.5">
            {t("approvals.skip")}
            <IconArrowRight size={14} className="rtl:-scale-x-100" />
          </span>
        )}
      </div>
      <article
        onPointerDown={down}
        onPointerMove={move}
        onPointerUp={up}
        onPointerCancel={() => {
          start.current = null;
          setDx(0);
        }}
        style={{ transform: dx ? `translateX(${dx}px)` : undefined, touchAction: "pan-y" }}
        className={cn("relative rounded-card border border-hairline bg-panel shadow-raise", !dx && "transition-transform duration-200 ease-out", expired && "opacity-60")}
      >
        <button type="button" onClick={onOpen} className="flex w-full flex-col gap-2 px-4 pb-2 pt-3.5 text-start" aria-label={t("approvals.openItem", { title: a.summary })}>
          <span className="flex items-center gap-2 text-[12px] text-ink-4">
            {aiOn && <span className="font-medium text-ink-3">{deskName(deskGroupOf(a))}</span>}
            {cd && <span className={cn("ms-auto tabular-nums", cd.tone === "block" ? "font-medium text-block-ink" : cd.tone === "warn" ? "text-warn-ink" : "")}>{expired ? tx("urgency.expired") : cd.text}</span>}
          </span>
          <span className="text-[15px] font-semibold leading-[21px] text-ink">{a.summary}</span>
          <span className="flex min-w-0 items-center gap-1.5 text-[12.5px] text-ink-3">
            {a.recipient_country && <Flag country={a.recipient_country} size={13} />}
            <span className="truncate">{a.recipient.party_name ?? a.target_system ?? a.automation_name}</span>
            {a.money && (
              <span className="ms-auto shrink-0">
                <MoneyText amount={a.money.amount} currency={a.money.currency} />
              </span>
            )}
          </span>
          {risks.length > 0 && (
            <span className="flex flex-wrap gap-1">
              {risks.slice(0, 3).map((r) => (
                <Chip key={r.key} tone={r.severity === "block" ? "block" : "warn"} icon={<IconAlert size={10} />}>
                  {txOr(`risks.${r.key}`, r.label)}
                </Chip>
              ))}
            </span>
          )}
        </button>
        <div className="flex items-center gap-2 border-t border-hairline px-3 py-2">
          {refused ? (
            <span role="status" className="text-[12.5px] font-medium text-ink-3">
              {tx(limit ? `approvals.blocks.${limit}` : a.scan_findings.length ? "approvals.blocks.scan_findings" : "approvals.swipe.tierC")}
            </span>
          ) : (
            <span className="text-[12px] text-ink-4">{action === "open" ? tx("approvals.swipe.open") : action === "confirm" ? t("approvals.swipe.confirmHint") : tx("approvals.swipe.approve")}</span>
          )}
          {canDecide && action !== "open" && !expired && (
            <Button variant="primary" onClick={action === "approve" ? onApprove : onConfirm} className="ms-auto h-11" icon={<IconCheck size={13} />}>
              {tx(approveLabelKey(a))}
            </Button>
          )}
          {(action === "open" || !canDecide) && (
            <Button variant="secondary" onClick={onOpen} className="ms-auto h-11">
              {t("approvals.openToDecide")}
            </Button>
          )}
        </div>
      </article>
    </li>
  );
}
