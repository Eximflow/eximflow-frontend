"use client";

// PO-01 Open demand: raise one draft purchase order for the selected rows (a line can serve several sales orders).
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button, CurrencyPicker, Dialog, NumberInput, PartyPicker, unitLabel, useToast } from "@/components/ui";
import { qtyText } from "@/components/stock/common";
import { isApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import { buildDemandPoBody, orderCount, prefillDemandPo, validateShares, type DemandComponent, type DemandLineDraft, type ShareIssue } from "@/lib/api/purchasing/demand";
import { useRaiseDemandPo, useSupplierInfo } from "@/lib/api/purchasing/hooks";
import { canSeeCosts } from "@/lib/permissions";
import { useApiErrorText, useLooseT, usePermSet } from "@/components/products/shared";

/** Where a server refusal belongs: on a share (by demand row), on a line (1-based), or on the dialog. */
interface Refusal {
  code: string | null;
  message: string;
  demandIds: string[];
  /** The backend's `line_no` (1-based). */
  lineNo: number | null;
  field: string | null;
}

export function DemandPoDialog({ components, selected, onClose, onRaised }: { components: readonly DemandComponent[]; selected: ReadonlySet<string>; onClose: () => void; onRaised: () => void }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const router = useRouter();
  const toast = useToast();
  const { perms } = usePermSet();
  const showPrice = canSeeCosts([...perms]);
  const raise = useRaiseDemandPo();
  const initial = useMemo(() => prefillDemandPo(components, selected), [components, selected]);
  const [supplier, setSupplier] = useState(initial.supplierId);
  // The currency follows the supplier's default until the person picks one.
  const supplierInfo = useSupplierInfo(supplier || null);
  const [pickedCurrency, setCurrency] = useState("");
  const currency = pickedCurrency || supplierInfo.data?.currency || "INR";
  const [lines, setLines] = useState<DemandLineDraft[]>(initial.lines);
  const [submitted, setSubmitted] = useState(false);
  const [refusal, setRefusal] = useState<Refusal | null>(null);

  const issues = validateShares(lines);
  const issueText = (i: ShareIssue, openQty?: string) => lt(`demand.issue.${i.code}`, { open: openQty ?? "" });
  const lineIssue = (li: number) => issues.find((i) => i.line === li && i.share === null);
  const shareIssue = (li: number, si: number) => issues.find((i) => i.line === li && i.share === si);

  const setLine = (li: number, patch: Partial<DemandLineDraft>) => {
    setRefusal(null);
    setLines((ls) => ls.map((l, i) => (i === li ? { ...l, ...patch } : l)));
  };
  const setShare = (li: number, si: number, quantity: string) => setLine(li, { shares: lines[li].shares.map((s, i) => (i === si ? { ...s, quantity } : s)) });

  const submit = async () => {
    setSubmitted(true);
    setRefusal(null);
    if (!supplier || issues.length) return;
    const body = buildDemandPoBody({ supplier_id: supplier, currency }, lines);
    try {
      const result = await raise.mutateAsync(body);
      toast(t("demand.created", { ref: result.purchase_order.ref, count: orderCount(lines) }), { tone: "ok" });
      onRaised();
      router.push(`/purchasing/orders/${result.purchase_order.id}`);
    } catch (e) {
      const api = isApiError(e) ? e : null;
      const details = (api?.problem.details ?? {}) as Record<string, unknown>;
      const code = api?.code ?? null;
      const refs = [...new Set(lines.flatMap((l) => l.shares.map((s) => s.salesOrderRef)))].join(", ");
      const message = code && lt.has(`demand.errors.${code}`) ? lt(`demand.errors.${code}`, { orders: refs }) : errorText(e);
      const fields = api?.fieldErrors ?? {};
      setRefusal({
        code,
        message,
        demandIds: [...(typeof details.component_demand_id === "string" ? [details.component_demand_id] : []), ...(Array.isArray(details.component_demand_ids) ? (details.component_demand_ids as unknown[]).filter((x): x is string => typeof x === "string") : [])],
        lineNo: typeof details.line_no === "number" ? details.line_no : null,
        field: fields.supplier_id ? "supplier_id" : fields.currency ? "currency" : null,
      });
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("demand.poTitle")}
      description={t("demand.poHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={raise.isPending} disabled={issues.length > 0 || orderCount(lines) === 0} onClick={() => void submit()}>
            {t("demand.poCreate")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-5 px-5 py-4">
        {orderCount(lines) === 0 && <p className="m-0 text-[12.5px] text-ink-3">{t("demand.noShares")}</p>}
        <div className="grid gap-4 sm:grid-cols-3">
          <PartyPicker
            label={t("demand.supplier")}
            role="supplier"
            required
            value={supplier}
            onChange={(v) => {
              setSupplier(v);
              setRefusal(null);
            }}
            error={submitted && !supplier ? t("create.supplierRequired") : refusal?.field === "supplier_id" ? refusal.message : undefined}
            className="sm:col-span-2"
          />
          <CurrencyPicker label={t("terms.currency")} required value={currency} onChange={(v) => setCurrency(v)} error={refusal?.field === "currency" ? refusal.message : undefined} />
        </div>
        {lines.map((l, li) => {
          const li1 = lineIssue(li);
          const lineRefused = !!refusal && refusal.lineNo === li + 1 && refusal.demandIds.length === 0;
          return (
            <section key={l.productId} aria-label={`${l.sku} ${l.name}`} className="flex flex-col gap-3 rounded-card border border-hairline bg-panel p-4">
              <header className="flex flex-wrap items-baseline gap-x-2">
                <span className="mono text-[13px] font-medium text-ink">{l.sku}</span>
                <span className="text-[13px] text-ink-3">{l.name}</span>
              </header>
              <div className="grid gap-3 sm:grid-cols-2">
                <NumberInput
                  label={t("demand.lineQuantity", { unit: unitLabel(l.unit) })}
                  required
                  value={l.quantity}
                  onChange={(v) => setLine(li, { quantity: v })}
                  scale={4}
                  min="0"
                  error={li1 ? issueText(li1) : lineRefused ? refusal?.message : undefined}
                />
                {showPrice && <NumberInput label={t("demand.unitPrice")} optional value={l.unitPrice} onChange={(v) => setLine(li, { unitPrice: v })} scale={4} min="0" suffix={<span className="text-[12px] text-ink-4">{currency}</span>} />}
              </div>
              <fieldset className="m-0 flex min-w-0 flex-col gap-2 border-0 p-0">
                <legend className="mb-1 p-0 text-[12.5px] font-medium text-ink-3">{t("demand.sharesTitle")}</legend>
                {l.shares.map((s, si) => {
                  const issue = shareIssue(li, si);
                  const refused = refusal?.demandIds.includes(s.demandId);
                  return (
                    <NumberInput
                      key={s.demandId}
                      label={t("demand.shareFor", { order: s.salesOrderRef })}
                      hint={t("demand.shareOpen", { open: qtyText(s.openQty), unit: unitLabel(l.unit) })}
                      value={s.quantity}
                      onChange={(v) => setShare(li, si, v)}
                      scale={4}
                      min="0"
                      error={issue ? issueText(issue, qtyText(s.openQty)) : refusal && refused ? refusal.message : undefined}
                    />
                  );
                })}
                <p className="m-0 text-[12.5px] text-ink-4">{t("demand.sharesHint")}</p>
              </fieldset>
            </section>
          );
        })}
        {refusal && !refusal.field && refusal.demandIds.length === 0 && !(refusal.lineNo && lines[refusal.lineNo - 1]) && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {refusal.message}
          </p>
        )}
      </div>
    </Dialog>
  );
}
