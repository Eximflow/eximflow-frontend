"use client";

// STK-02 Lot record (opens STK-03, QC-01; links QC-02)
import Link from "next/link";
import { useState } from "react";
import { DateText, FilesPanel, HistoryList, RecordPage, StatusText } from "@/components/patterns";
import { Button, ButtonLink, ConfirmDialog, HiddenForRole, MoneyText, RefChip, Select, TextInput, useToast, unitLabel } from "@/components/ui";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { useT } from "@/lib/i18n";
import { coaRows, inspectedCoa, placeName, type LotDetail, type LotStatus } from "@/lib/api/stock";
import { useDeallocateLot, useInspections, useLocationNames, useLot, useLotCoa, useUpdateLot } from "@/lib/api/stock/hooks";
import { useProductSpecs } from "@/lib/api/products/hooks";
import { subjectHref } from "@/components/shell/subject-links";
import { Section, useApiErrorText, useLooseT, usePermSet } from "@/components/products/shared";
import { ExpiryText, LotStatusPill, Qty, qtyText } from "./common";
import { AllocateDialog } from "./allocate-dialog";
import { InspectionDialog } from "./inspection-dialog";
import { InspectionDetailDialog } from "./inspection-detail-dialog";

export function LotScreen({ id }: { id: string }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const { perms } = usePermSet();
  const lot = useLot(id);
  const l = lot.data;
  const names = useLocationNames();
  const coaData = useLotCoa(id);
  const inspections = useInspections(id);
  const specs = useProductSpecs(l?.product_id ?? null);
  const [dialog, setDialog] = useState<null | "allocate" | "inspect" | { open: string } | { to: "available" | "on_hold" } | { release: string }>(null);
  useBreadcrumb(l ? `${l.ref} · ${l.product_sku ?? ""}` : null);

  if (!l) return <RecordPage screen="STK-02" noun={t("lot.noun")} loading={lot.isLoading} error={lot.error} onRetry={() => void lot.refetch()} back={{ label: t("stock.title"), href: "/stock?by=lot" }} header={{ ref: "", title: "" }} tabs={[]} />;

  const canWrite = perms.has("trade:write");
  const check = coaData.data?.inspection;
  const coa = check && check.product_id === l.product_id ? inspectedCoa(check) : coaRows(specs.data ?? [], coaData.data?.results ?? []);
  const exp = l.expiry_state;
  const active = l.allocations.filter((a) => a.status === "active");
  const releasable = l.status === "available" && exp !== "expired";

  return (
    <>
      <RecordPage
        screen="STK-02"
        noun={t("lot.noun")}
        back={{ label: t("stock.title"), href: "/stock?by=lot" }}
        header={{
          ref: l.ref,
          title: l.product_name ?? "",
          status: (
            <span className="inline-flex flex-wrap items-center gap-2">
              <LotStatusPill status={l.status} label={l.status_label} />
              <Link href={`/products/${l.product_id}`} className="mono text-[12.5px] text-action hover:underline max-md:inline-flex max-md:min-h-11 max-md:items-center">
                {l.product_sku}
              </Link>
              {l.batch_number && <span className="text-[12.5px] text-ink-4">{t("lot.batch", { batch: l.batch_number })}</span>}
              {l.status === "on_hold" && l.hold_reason && <span className="text-[12.5px] text-warn-ink">{l.hold_reason}</span>}
            </span>
          ),
          facts: [
            { label: t("lot.received"), value: <Qty value={l.received_qty} unit={l.unit} /> },
            { label: t("stock.onHand"), value: <Qty value={l.on_hand_qty} unit={l.unit} strong /> },
            { label: t("stock.allocated"), value: <Qty value={l.allocated_qty} unit={l.unit} /> },
            { label: t("stock.available"), value: <Qty value={l.available_qty} unit={l.unit} strong /> },
            { label: t("stock.warehouse"), value: placeName(l.location_id, l.location_label, names.data) || "—" },
            { label: t("stock.expiry"), value: <ExpiryText date={l.expires_on} state={l.expiry_state} /> },
            { label: t("lot.unitCost"), value: l.costs_visible ? <MoneyText amount={l.unit_cost} currency={l.cost_currency ?? ""} /> : <HiddenForRole /> },
          ],
          primary: canWrite ? (releasable ? { label: t("stock.allocate"), onClick: () => setDialog("allocate") } : { label: t("lot.recordInspection"), onClick: () => setDialog("inspect") }) : null,
          secondary: [
            { label: t("lot.recordInspection"), onClick: () => setDialog("inspect"), hidden: !canWrite || !releasable },
            { label: t("lot.coa"), href: `/stock/lots/${id}/coa` },
          ],
        }}
        banners={exp === "expired" ? <p className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">{t("lot.expiredBanner")}</p> : undefined}
        tabs={[
          {
            id: "movements",
            label: t("lot.movements"),
            count: l.movements.length,
            content: (
              <Section title={t("lot.movements")}>
                {l.movements.length === 0 ? (
                  <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("lot.noMovements")}</p>
                ) : (
                  <ol className="m-0 list-none divide-y divide-line-soft p-0">
                    {[...l.movements]
                      .sort((a, b) => b.created_at.localeCompare(a.created_at))
                      .map((m) => (
                        <li key={m.id} className="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-3 px-4 py-2.5 md:grid-cols-[160px_minmax(0,1fr)_140px] md:px-5">
                          <span className="text-[12.5px] text-ink-4 max-md:hidden">
                            <DateText value={m.occurred_on} />
                          </span>
                          <span className="flex min-w-0 flex-col">
                            <span className="text-[13.5px] text-ink">{m.kind_label}</span>
                            <span className="truncate text-[12px] text-ink-4">{[m.reference, m.reason].filter(Boolean).join(" · ")}</span>
                          </span>
                          <span className={`mono tabular text-end text-[13.5px] ${m.quantity.startsWith("-") ? "text-block-ink" : "text-ok-ink"}`}>
                            {`${m.quantity.startsWith("-") ? "−" : "+"}${qtyText(m.quantity.replace("-", ""))} ${unitLabel(l.unit)}`}
                          </span>
                        </li>
                      ))}
                  </ol>
                )}
              </Section>
            ),
          },
          {
            id: "allocations",
            label: t("lot.allocations"),
            count: active.length || null,
            content: (
              <Section
                title={t("lot.allocations")}
                actions={
                  canWrite && releasable ? (
                    <Button size="sm" variant="secondary" onClick={() => setDialog("allocate")}>
                      {t("stock.allocate")}
                    </Button>
                  ) : undefined
                }
              >
                {active.length === 0 ? (
                  <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("lot.noAllocations")}</p>
                ) : (
                  <ul className="m-0 list-none divide-y divide-line-soft p-0">
                    {active.map((a) => (
                      <li key={a.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
                        <span className="flex items-center gap-2">
                          <RefChip value={a.target_ref} href={(a.target === "shipment_line" ? subjectHref("shipment", a.shipment_id) : subjectHref("sales_order", a.sales_order_id)) ?? undefined} size="sm" />
                          <span className="text-[12.5px] text-ink-4">{lt(`lot.subject.${a.target === "shipment_line" ? "shipment" : "sales_order"}`)}</span>
                        </span>
                        <span className="flex items-center gap-3">
                          <Qty value={a.remaining_qty} unit={a.unit || l.unit} strong />
                          <span className="text-[12px] text-ink-4">
                            <DateText value={a.created_at} mode="relative" />
                          </span>
                          {canWrite && (
                            <Button size="sm" variant="ghost" onClick={() => setDialog({ release: a.id })}>
                              {t("lot.release")}
                            </Button>
                          )}
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            ),
          },
          {
            id: "qc",
            label: t("lot.qcTab"),
            count: inspections.data?.length || null,
            content: (
              <div className="flex flex-col gap-5">
                <Section
                  title={t("lot.qcStatus")}
                  description={t("lot.qcHint")}
                  actions={
                    canWrite ? (
                      <Button size="sm" variant="secondary" onClick={() => setDialog("inspect")}>
                        {t("lot.recordInspection")}
                      </Button>
                    ) : undefined
                  }
                >
                  <div className="flex flex-wrap items-end gap-3 px-4 py-4 md:px-5">
                    <LotStatusPill status={l.status} label={l.status_label} />
                    {canWrite && l.status !== "reversed" && (
                      <Select
                        label={t("lot.changeQc")}
                        size="sm"
                        value={l.status}
                        onChange={(v) => v !== l.status && setDialog({ to: v as "available" | "on_hold" })}
                        options={(["available", "on_hold"] as const satisfies readonly LotStatus[]).map((q) => ({ value: q, label: lt(`lotStatus.${q}`) }))}
                        className="w-[200px]"
                      />
                    )}
                  </div>
                </Section>
                <Section title={t("lot.inspections")}>
                  {(inspections.data ?? []).length === 0 ? (
                    <p className="m-0 px-4 py-5 text-[13px] text-ink-4 md:px-5">{t("lot.noInspections")}</p>
                  ) : (
                    <ul className="m-0 list-none divide-y divide-line-soft p-0">
                      {(inspections.data ?? []).map((i) => (
                        <li key={i.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5">
                          <span className="flex flex-col">
                            <span className="flex items-center gap-2">
                              <span className="mono text-[13px] text-ink">{i.ref}</span>
                              <StatusText tone={i.outcome === "pass" ? "ok" : i.outcome === "fail" ? "block" : "warn"}>{i.outcome_label}</StatusText>
                            </span>
                            <span className="text-[12.5px] text-ink-4">
                              {i.status_label}
                              {i.disposition ? ` · ${lt(`inspect.dispositions.${i.disposition}`)}` : ""} · <DateText value={i.inspected_on} />
                            </span>
                          </span>
                          <Button size="sm" variant="ghost" aria-label={t("inspect.openRef", { ref: i.ref })} onClick={() => setDialog({ open: i.id })}>
                            {t("inspect.open")}
                          </Button>
                        </li>
                      ))}
                    </ul>
                  )}
                </Section>
              </div>
            ),
          },
          {
            id: "coa",
            label: t("lot.coa"),
            content: (
              <Section
                title={t("lot.coa")}
                description={coa.rows.length ? lt(`coa.verdict${coa.verdict === "pass" ? "Pass" : coa.verdict === "fail" ? "Fail" : "Incomplete"}`) : t("lot.noSpecs")}
                actions={
                  <ButtonLink href={`/stock/lots/${id}/coa`} size="sm" variant="secondary">
                    {t("lot.openCoa")}
                  </ButtonLink>
                }
              >
                {coa.rows.length > 0 && (
                  <ul className="m-0 list-none divide-y divide-line-soft p-0">
                    {coa.rows.map((r) => (
                      <li key={r.spec_id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 md:px-5">
                        <span className="text-[13.5px] text-ink">{r.parameter}</span>
                        <span className="flex items-center gap-3">
                          <span className="mono tabular text-[13px] text-ink-2">{r.result ?? "—"}</span>
                          <StatusText tone={r.verdict === "pass" ? "ok" : r.verdict === "fail" ? "block" : r.verdict === "check" ? "info" : "warn"}>{lt(`coa.${r.verdict}`)}</StatusText>
                        </span>
                      </li>
                    ))}
                  </ul>
                )}
              </Section>
            ),
          },
          { id: "files", label: t("lot.files"), content: <FilesPanel subject={{ type: "lot", id: l.id }} readOnly={!canWrite} /> },
          { id: "history", label: t("tabs.history"), content: <HistoryList subject={{ type: "lot", id: l.id }} /> },
        ]}
        rail={{
          related: [
            ...(l.goods_receipt_ref ? [{ id: "grn", ref: l.goods_receipt_ref, label: l.supplier_name ?? t("lot.receipt"), type: "goods_receipt", href: "/purchasing/receipts" }] : []),
            { id: "product", ref: l.product_sku ?? "", label: l.product_name ?? "", type: "product", href: `/products/${l.product_id}` },
          ],
        }}
      />
      {dialog === "allocate" && <AllocateDialog lotId={id} productId={l.product_id} onClose={() => setDialog(null)} />}
      {dialog === "inspect" && <InspectionDialog lotId={id} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === "object" && "open" in dialog && <InspectionDetailDialog id={dialog.open} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === "object" && "to" in dialog && <StatusDialog lot={l} to={dialog.to} onClose={() => setDialog(null)} />}
      {dialog && typeof dialog === "object" && "release" in dialog && <ReleaseDialog lot={l} allocationId={dialog.release} onClose={() => setDialog(null)} />}
    </>
  );
}

/** Hold a lot (with the reason people will see) or release it. Sent with the lot's version (If-Match). */
function StatusDialog({ lot, to, onClose }: { lot: LotDetail; to: "available" | "on_hold"; onClose: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const update = useUpdateLot(lot.id);
  const [reason, setReason] = useState("");
  const [missing, setMissing] = useState(false);
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={t("lot.qcConfirmTitle", { lot: lot.ref, status: lt(`lotStatus.${to}`) })}
      confirmLabel={t("lot.qcConfirm")}
      tone="default"
      busy={update.isPending}
      onConfirm={async () => {
        if (to === "on_hold" && !reason.trim()) {
          setMissing(true);
          return;
        }
        try {
          await update.mutateAsync({ body: to === "on_hold" ? { status: "on_hold", hold_reason: reason.trim() } : { status: "available" }, version: lot.version });
          toast(t("lot.qcChanged", { status: lt(`lotStatus.${to}`) }), { tone: "ok" });
          onClose();
        } catch (err) {
          toast(errorText(err), { tone: "block" });
        }
      }}
    >
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13.5px] text-ink-2">{t("lot.qcBody")}</p>
        {to === "on_hold" && <TextInput label={t("lot.holdReason")} required value={reason} onChange={(v) => { setReason(v); setMissing(false); }} error={missing ? t("lot.holdReasonRequired") : undefined} />}
      </div>
    </ConfirmDialog>
  );
}

/** Release a reservation, with an optional reason that stays on it. */
function ReleaseDialog({ lot, allocationId, onClose }: { lot: LotDetail; allocationId: string; onClose: () => void }) {
  const t = useT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const toast = useToast();
  const dealloc = useDeallocateLot(lot.id);
  const [reason, setReason] = useState("");
  return (
    <ConfirmDialog
      open
      onClose={onClose}
      title={t("lot.releaseTitle")}
      confirmLabel={t("lot.release")}
      busy={dealloc.isPending}
      onConfirm={async () => {
        try {
          await dealloc.mutateAsync({ allocationId, reason: reason.trim() || null, version: lot.version });
          toast(t("lot.released"), { tone: "ok" });
          onClose();
        } catch (err) {
          toast(errorText(err), { tone: "block" });
        }
      }}
    >
      <div className="flex flex-col gap-3">
        <p className="m-0 text-[13.5px] text-ink-2">{t("lot.releaseBody")}</p>
        <TextInput label={t("lot.releaseReason")} optional value={reason} onChange={setReason} />
      </div>
    </ConfirmDialog>
  );
}
