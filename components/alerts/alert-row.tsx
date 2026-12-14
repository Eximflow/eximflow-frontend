"use client";

import { useState } from "react";
import { cn } from "@/lib/cn";
import { canDo, type AlertItem } from "@/lib/api/alerts";
import { formatDate } from "@/lib/format";
import { usePhone } from "@/components/patterns/hooks";
import { Button, ButtonLink, DropdownMenu, IconButton, IconMore, IconUser, type MenuEntry } from "@/components/ui";
import { AlertAmount, dueText, KindLabel, SeverityLabel, SubjectLink } from "./alert-parts";
import { AssignDialog } from "./assign-dialog";
import { SnoozeMenu, snoozeEntries, UntilDialog } from "./snooze-menu";
import { useAlertActions } from "./use-alert-actions";
import { useAlertsT } from "./use-alerts-t";

/**
 * One alert: severity, kind, title, the server's sentence, days text, amount, the record, who has it, and the
 * actions the server allows (`actions`): "Open" for available records, "Snooze" and "Assign" only when listed. On a phone the row is
 * a card and Snooze / Assign sit in one overflow menu.
 */
export function AlertRow({ item }: { item: AlertItem }) {
  const t = useAlertsT();
  const phone = usePhone();
  const actions = useAlertActions();
  const [dialog, setDialog] = useState<"until" | "assign" | null>(null);
  const due = dueText(t, item);
  const overdue = (item.days_left ?? 0) < 0;
  const snooze = canDo(item, "snooze");
  const assign = canDo(item, "assign");

  const overflow: MenuEntry[] = [
    ...(snooze ? [{ kind: "label", key: "l-snooze", label: t("actions.snooze") } as MenuEntry, ...snoozeEntries(t, item, actions.snooze, () => setDialog("until"))] : []),
    ...(snooze && assign ? [{ kind: "separator", key: "sep" } as MenuEntry] : []),
    ...(assign ? [{ key: "assign", label: t("actions.assign"), icon: <IconUser size={13} />, onSelect: () => setDialog("assign") } as MenuEntry] : []),
  ];

  return (
    <li data-alert-row={item.key} data-kind={item.kind} data-severity={item.severity} className="flex min-w-0 flex-col gap-2 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-[18px]">
      <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-1.5">
        <div className="flex min-w-0 flex-1 flex-col gap-0.5">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-0.5">
            <SeverityLabel item={item} />
            <KindLabel item={item} className="text-[12.5px] text-ink-3" />
          </div>
          <p data-title="" dir="auto" className="m-0 break-words text-[14px] font-medium leading-5 text-ink">
            {item.title}
          </p>
          {item.message && (
            <p dir="auto" className="m-0 break-words text-[13px] leading-5 text-ink-3">
              {item.message}
            </p>
          )}
        </div>
        <div className="flex min-w-0 flex-col items-end gap-0.5 max-md:items-start">
          <AlertAmount item={item} />
          {due && (
            <span data-due="" title={item.due_on ?? undefined} className={cn("text-[12.5px]", overdue ? "font-medium text-block-ink" : "text-ink-3")}>
              {due}
            </span>
          )}
        </div>
      </div>
      <div className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1">
        <div className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-0.5 text-[12.5px] text-ink-3">
          <SubjectLink item={item} t={t} />
          <span data-assignee="" className={cn(!item.assignee_name && "text-ink-3")}>
            {item.assignee_name ? t("assignedTo", { name: item.assignee_name }) : t("unassigned")}
          </span>
          {item.snoozed_until && (
            <span data-snoozed="">{t("snoozedUntil", { date: formatDate(item.snoozed_until, { day: "numeric", month: "short", year: "numeric" }) })}</span>
          )}
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {item.subject.href && <ButtonLink href={item.subject.href} variant="secondary" size="sm" className="max-md:min-h-11 max-md:min-w-11">
            {t("actions.open")}
          </ButtonLink>}
          {phone ? (
            overflow.length > 0 && (
              <DropdownMenu label={t("actions.more")} items={overflow} trigger={<IconButton label={t("actions.more")} icon={<IconMore size={16} />} variant="secondary" size="sm" className="max-md:!size-11" />} />
            )
          ) : (
            <>
              {snooze && <SnoozeMenu item={item} t={t} busy={actions.busy} onUntil={() => setDialog("until")} />}
              {assign && (
                <Button variant="secondary" size="sm" icon={<IconUser size={13} />} onClick={() => setDialog("assign")}>
                  {t("actions.assign")}
                </Button>
              )}
            </>
          )}
        </div>
      </div>
      {dialog === "until" && <UntilDialog item={item} t={t} onClose={() => setDialog(null)} />}
      {dialog === "assign" && <AssignDialog item={item} t={t} onClose={() => setDialog(null)} />}
    </li>
  );
}

