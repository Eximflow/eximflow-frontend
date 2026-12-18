"use client";

// JW-02 Job worker bills: the service bills for the processing charge, linked to the order
import Link from "next/link";
import { useState } from "react";
import { StatusText } from "@/components/patterns";
import { Button, Callout, Dialog, DialogBody, HiddenForRole, Select, useToast } from "@/components/ui";
import { Amount } from "@/components/purchasing/common";
import { Section } from "@/components/products/shared";
import { isConflictError } from "@/lib/api/core/errors";
import { useInfiniteOp } from "@/lib/api/core/hooks";
import { useLinkJobWorkBill, useUnlinkJobWorkBill } from "@/lib/api/job-work/hooks";
import type { JobWorkOrder } from "@/lib/api/job-work/types";
import { useLooseT } from "@/components/products/shared";
import { useT } from "@/lib/i18n";
import { useJobWorkError } from "./common";

const STATUS_TONE: Record<string, "ok" | "warn" | "info" | "neutral"> = { draft: "neutral", approved: "info", partially_paid: "warn", paid: "ok", cancelled: "neutral" };
const open = (id: string) => `/payments/costs?segment=shipment&id=${encodeURIComponent(id)}`;

export function BillsSection({ order, canWrite, onConflict }: { order: JobWorkOrder; canWrite: boolean; onConflict: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const toast = useToast();
  const errorText = useJobWorkError();
  const unlink = useUnlinkJobWorkBill(order.id);
  const [linking, setLinking] = useState(false);
  const locked = order.status === "cancelled";
  const run = async (fn: () => Promise<unknown>) => {
    try {
      await fn();
    } catch (err) {
      if (isConflictError(err)) onConflict();
      else toast(errorText(err), { tone: "block" });
    }
  };
  return (
    <Section
      title={t("jobWork.bills.title")}
      description={t("jobWork.bills.hint")}
      id="jw-bills"
      actions={
        canWrite && order.costs_visible && !locked ? (
          <Button size="sm" variant="secondary" onClick={() => setLinking(true)}>
            {t("jobWork.bills.link")}
          </Button>
        ) : undefined
      }
    >
      {!order.costs_visible || (order.vendor_bill_ids.length > 0 && order.bills.length === 0) ? (
        <p className="m-0 flex items-center gap-2 px-4 py-5 text-[13px] text-ink-4 md:px-5">
          <HiddenForRole /> {t("jobWork.bills.hidden")}
        </p>
      ) : order.bills.length === 0 ? (
        <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("jobWork.bills.empty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line-soft p-0">
          {order.bills.map((b) => (
            <li key={b.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5" data-testid="jw-bill">
              <span className="flex min-w-0 flex-wrap items-center gap-3">
                <Link href={open(b.id)} aria-label={t("jobWork.bills.open", { ref: b.ref })} className="mono hit-y font-medium text-action hover:underline">
                  {b.ref}
                </Link>
                <span className="text-[12.5px] text-ink-3">
                  {t("jobWork.bills.number")}: <span className="mono">{b.supplier_bill_number}</span>
                </span>
                <StatusText tone={STATUS_TONE[b.status] ?? "neutral"}>{lt(`bills.statuses.${b.status}`)}</StatusText>
              </span>
              <span className="flex items-center gap-3">
                <Amount amount={b.total_amount} currency={b.currency} />
                {canWrite && !locked && (
                  <Button
                    size="sm"
                    variant="ghost"
                    aria-label={t("jobWork.bills.unlinkAria", { ref: b.ref })}
                    onClick={() =>
                      void run(async () => {
                        await unlink.mutateAsync({ vendorBillId: b.id, version: order.version });
                        toast(t("jobWork.bills.unlinked", { ref: b.ref }), { tone: "ok" });
                      })
                    }
                  >
                    {t("jobWork.bills.unlink")}
                  </Button>
                )}
              </span>
            </li>
          ))}
        </ul>
      )}
      {linking && <LinkBillDialog order={order} onClose={() => setLinking(false)} run={run} />}
    </Section>
  );
}

function LinkBillDialog({ order, onClose, run }: { order: JobWorkOrder; onClose: () => void; run: (fn: () => Promise<unknown>) => Promise<void> }) {
  const t = useT("purchasing");
  const toast = useToast();
  const link = useLinkJobWorkBill(order.id);
  const [pick, setPick] = useState("");
  const lt = useLooseT("purchasing");
  const bills = useInfiniteOp("list_vendor_bills", { query: { supplier_id: order.job_worker_id, kind: "service", limit: 100 } });
  const options = bills.items.filter((b) => b.status !== "cancelled" && !order.vendor_bill_ids.includes(b.id)).map((b) => ({ value: b.id, label: `${b.ref} · ${b.supplier_bill_number}`, hint: lt(`bills.statuses.${b.status}`) }));
  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("jobWork.bills.linkTitle", { worker: order.job_worker_name ?? "" })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!pick}
            loading={link.isPending}
            onClick={() =>
              void run(async () => {
                const ref = options.find((o) => o.value === pick)?.label.split(" · ")[0] ?? "";
                await link.mutateAsync({ vendorBillId: pick, version: order.version });
                toast(t("jobWork.bills.linked", { ref }), { tone: "ok" });
                onClose();
              })
            }
          >
            {t("jobWork.bills.link")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-3">
        <Select label={t("jobWork.bills.pick")} value={pick} onChange={setPick} options={options} placeholder={bills.query.isLoading ? t("common.loading") : t("jobWork.bills.pickPlaceholder")} />
        {!bills.query.isLoading && options.length === 0 && <Callout tone="info">{t("jobWork.bills.noneToLink")}</Callout>}
      </DialogBody>
    </Dialog>
  );
}
