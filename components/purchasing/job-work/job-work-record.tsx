"use client";

// JW-02 Job work order: material balance, issues, receipts and the job worker's bills
import { useState } from "react";
import { DateText, FilesPanel, HistoryList, RecordPage, type RecordAction } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, HiddenForRole, MoneyText, RefChip, Textarea, useToast } from "@/components/ui";
import { NoAccess } from "@/components/shell/states";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Qty } from "@/components/stock/common";
import { useLooseT, usePermSet } from "@/components/products/shared";
import { isConflictError } from "@/lib/api/core/errors";
import { cmp } from "@/lib/api/products/decimal";
import { canEditJobWork, canIssueMaterial, canReceive, pctText } from "@/lib/api/job-work/logic";
import { useJobWorkOrder, useTransitionJobWork } from "@/lib/api/job-work/hooks";
import type { JobWorkTransitionTarget } from "@/lib/api/job-work/types";
import { useT } from "@/lib/i18n";
import { BillsSection } from "./bills-section";
import { JobWorkStatusText, useJobWorkError } from "./common";
import { JobWorkFormDialog } from "./job-work-form";
import { IssueDrawer } from "./issue-drawer";
import { BalanceSection, IssuesSection, ReceiptsSection } from "./material-sections";
import { ReceiveDrawer } from "./receive-drawer";

type Dialog = null | "issue" | "receive" | "edit" | { to: JobWorkTransitionTarget };

export function JobWorkRecord({ id }: { id: string }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const errorText = useJobWorkError();
  const { perms, ready } = usePermSet();
  const query = useJobWorkOrder(id);
  const order = query.data;
  const transition = useTransitionJobWork(id);
  const [dialog, setDialog] = useState<Dialog>(null);
  const [conflict, setConflict] = useState(false);
  const [reason, setReason] = useState("");
  const [reasonError, setReasonError] = useState(false);
  useBreadcrumb(order ? `${order.ref} · ${order.job_worker_name ?? ""}` : null);

  if (ready && !perms.has("trade:read")) return <NoAccess permission="trade:read" what={t("jobWork.forbidden")} />;
  if (!order) return <RecordPage screen="JW-02" noun={t("jobWork.recordNoun")} loading={query.isLoading} error={query.error} onRetry={() => void query.refetch()} back={{ label: t("jobWork.record.back"), href: "/purchasing/job-work" }} header={{ ref: "", title: "" }} tabs={[]} />;

  const canWrite = perms.has("trade:write");
  const onConflict = () => {
    setConflict(true);
    void query.refetch();
  };
  const hasOpen = order.issues.some((i) => cmp(i.open_quantity, 0) > 0);
  const subject = { type: "job_work_order" as const, id: order.id };
  const move = (to: JobWorkTransitionTarget): RecordAction => ({
    label: t(`jobWork.transition.${to}`),
    onClick: () => {
      setReason("");
      setReasonError(false);
      setDialog({ to });
    },
    tone: to === "cancelled" ? "danger" : undefined,
    disabledReason: to === "issued" && order.issues.length === 0 ? t("jobWork.transition.needsMaterial") : null,
  });
  const issue: RecordAction = { label: t("jobWork.actions.issue"), onClick: () => setDialog("issue"), hidden: !canWrite || !canIssueMaterial(order.status) };
  const receive: RecordAction = { label: t("jobWork.actions.receive"), onClick: () => setDialog("receive"), hidden: !canWrite || !canReceive(order.status), disabledReason: hasOpen ? null : t("jobWork.receive.nothingOpen") };
  const draft = order.status === "draft";
  const primary = canWrite ? (draft || !canReceive(order.status) ? (issue.hidden ? null : issue) : receive) : null;
  const secondary: RecordAction[] = [
    ...(primary === receive ? [issue] : [receive]),
    { label: t("jobWork.actions.edit"), onClick: () => setDialog("edit"), hidden: !canWrite || !canEditJobWork(order.status) },
    ...order.allowed_transitions.filter((to): to is JobWorkTransitionTarget => to !== "draft" && to !== "partly_received").map(move).map((a) => ({ ...a, hidden: !canWrite })),
  ].filter((a) => a !== primary);

  const charge = order.charge_amount !== null && order.currency ? <MoneyText amount={order.charge_amount} currency={order.currency} /> : null;
  const to = typeof dialog === "object" && dialog ? dialog.to : null;

  return (
    <>
      <RecordPage
        screen="JW-02"
        noun={t("jobWork.recordNoun")}
        back={{ label: t("jobWork.record.back"), href: "/purchasing/job-work" }}
        header={{
          ref: order.ref,
          title: order.process,
          party: { name: order.job_worker_name ?? "", href: `/parties/${order.job_worker_id}`, role: null },
          status: (
            <span className="inline-flex flex-wrap items-center gap-2">
              <JobWorkStatusText status={order.status} />
              {order.status_reason && <span className="text-[12.5px] text-ink-4">{t("jobWork.record.reason", { reason: order.status_reason })}</span>}
            </span>
          ),
          facts: [
            { label: t("jobWork.record.expected"), value: <Qty value={order.output_quantity} unit={order.output_unit} strong /> },
            { label: t("jobWork.record.allowedLoss"), value: `${pctText(order.allowed_loss_pct)}%` },
            { label: t("jobWork.record.due"), value: order.due_on ? <DateText value={order.due_on} /> : t("jobWork.record.none") },
            { label: t("jobWork.record.linkedOrder"), value: order.sales_order_id ? <RefChip value={order.sales_order_ref ?? order.sales_order_id} href={`/sales/orders/${order.sales_order_id}`} size="sm" /> : t("jobWork.record.none") },
            {
              label: t("jobWork.record.charge"),
              value: !order.costs_visible ? <HiddenForRole /> : charge ? <span className="inline-flex flex-wrap items-center gap-1.5">{charge}<span className="text-[12px] text-ink-4">{order.charge_basis ? lt(`jobWork.basis.${order.charge_basis}`) : ""}</span></span> : t("jobWork.record.none"),
            },
          ],
          primary,
          secondary,
        }}
        banners={
          <>
            {!canWrite && <Callout tone="info">{t("jobWork.record.readOnly")}</Callout>}
            {conflict && (
              <Callout tone="warn" action={<Button size="sm" variant="ghost" onClick={() => setConflict(false)}>{t("jobWork.actions.dismiss")}</Button>}>
                {t("jobWork.actions.conflict")}
              </Callout>
            )}
          </>
        }
        tabs={[
          {
            id: "material",
            label: t("jobWork.record.overview"),
            content: (
              <div className="flex flex-col gap-5">
                <BalanceSection order={order} />
                <IssuesSection order={order} actions={issue.hidden ? undefined : <Button size="sm" variant="secondary" onClick={() => setDialog("issue")}>{t("jobWork.actions.issue")}</Button>} />
                <ReceiptsSection order={order} actions={receive.hidden || !hasOpen ? undefined : <Button size="sm" variant="secondary" onClick={() => setDialog("receive")}>{t("jobWork.actions.receive")}</Button>} />
                <BillsSection order={order} canWrite={canWrite} onConflict={onConflict} />
              </div>
            ),
          },
          { id: "files", label: t("jobWork.record.files"), content: <FilesPanel subject={subject} readOnly={!canWrite} /> },
          { id: "history", label: t("jobWork.record.history"), content: <HistoryList subject={subject} /> },
        ]}
      />
      {dialog === "issue" && <IssueDrawer order={order} onClose={() => setDialog(null)} onConflict={onConflict} />}
      {dialog === "receive" && <ReceiveDrawer order={order} onClose={() => setDialog(null)} onConflict={onConflict} />}
      {dialog === "edit" && <JobWorkFormDialog order={order} onClose={() => setDialog(null)} onConflict={onConflict} />}
      {to && (
        <ConfirmDialog
          open
          onClose={() => setDialog(null)}
          title={t("jobWork.transition.title", { action: t(`jobWork.transition.${to}`), ref: order.ref })}
          confirmLabel={t(`jobWork.transition.${to}`)}
          tone={to === "cancelled" ? "danger" : "default"}
          busy={transition.isPending}
          onConfirm={async () => {
            if (to === "cancelled" && !reason.trim()) {
              setReasonError(true);
              return;
            }
            try {
              const saved = await transition.mutateAsync({ to, reason: reason.trim() || null, version: order.version });
              toast(t("jobWork.transition.confirmed", { ref: saved.ref, status: lt(`jobWork.statuses.${saved.status}`).toLowerCase() }), { tone: "ok" });
              setDialog(null);
            } catch (err) {
              if (isConflictError(err)) onConflict();
              else toast(errorText(err), { tone: "block" });
              setDialog(null);
            }
          }}
        >
          <div className="flex flex-col gap-3">
            <p className="m-0 text-[13.5px] text-ink-2">{t(to === "cancelled" ? "jobWork.transition.cancelBody" : to === "completed" ? "jobWork.transition.completeBody" : "jobWork.transition.moveBody")}</p>
            {to === "cancelled" && <Textarea label={t("jobWork.transition.reason")} required rows={2} value={reason} onChange={setReason} error={reasonError && !reason.trim() ? t("jobWork.transition.reasonRequired") : undefined} />}
          </div>
        </ConfirmDialog>
      )}
    </>
  );
}
