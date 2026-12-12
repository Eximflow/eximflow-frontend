"use client";

// PRL-03 Bulk price change
import { useMemo, useState } from "react";
import { Button, Checkbox, Dialog, MultiSelect, NumberInput, Segmented, Select, useToast } from "@/components/ui";
import { useDebounced } from "@/components/patterns";
import { formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { changeSummary, difference, previewBulkUpdate, PRODUCT_CATEGORIES_FOR_BULK, type BulkUpdate, type PriceListDetail, type RoundingMode } from "./bulk-model";
import { useApplyBulkUpdate, useBulkPricePreview } from "@/lib/api/price-lists/hooks";
import { useProducts } from "@/lib/api/products/hooks";
import { useCanSeeArchived } from "@/lib/permissions";
import { useApiErrorText, useIssueText, useLooseT } from "../shared";

const STEPS = ["", "0.01", "0.05", "1", "10", "custom"];

function places(p: string): number {
  return Math.min(4, Math.max(2, (p.split(".")[1] ?? "").replace(/0+$/, "").length));
}

export function BulkPriceDialog({ detail: d, onClose }: { detail: PriceListDetail; onClose: () => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const toast = useToast();
  const canSeeArchived = useCanSeeArchived();
  const catalogue = useProducts(canSeeArchived ? { include_archived: true } : {}, { limit: 200 });
  const apply = useApplyBulkUpdate(d.id);
  const [method, setMethod] = useState<"percent" | "amount">("percent");
  const [value, setValue] = useState("");
  const [scope, setScope] = useState<"all" | "category" | "products">("all");
  const [category, setCategory] = useState("");
  const [products, setProducts] = useState<string[]>([]);
  const [breaks, setBreaks] = useState(true);
  const [mode, setMode] = useState<RoundingMode>("half_up");
  const [stepChoice, setStepChoice] = useState("0.01");
  const [customStep, setCustomStep] = useState("");
  const [error, setError] = useState<string | null>(null);

  const categoryOf = useMemo(() => new Map(catalogue.items.map((p) => [p.id, p.category])), [catalogue.items]);
  const step = stepChoice === "custom" ? customStep : stepChoice;
  const req: Omit<BulkUpdate, "preview"> | null = value
    ? {
        method,
        value,
        include_breaks: breaks,
        category: scope === "category" && category ? (category as BulkUpdate["category"]) : null,
        product_ids: scope === "products" && products.length ? products : null,
        rounding: { mode, step: step || null },
      }
    : null;
  const reqKey = JSON.stringify(req);
  const local = useMemo(() => {
    const r = JSON.parse(reqKey) as Omit<BulkUpdate, "preview"> | null;
    return r
        ? previewBulkUpdate(
            d.lines.map((l) => ({ id: l.id, product_id: l.product_id, sku: l.sku, category: categoryOf.get(l.product_id) ?? null, unit_price: l.unit_price, breaks: l.breaks })),
            r,
          )
        : null;
  }, [reqKey, d.lines, categoryOf]);
  const debounced = useDebounced(local?.ok ? req : null, 400);
  const server = useBulkPricePreview(d.id, debounced);
  const summary = local?.ok ? changeSummary(local.changes) : null;
  const productOptions = useMemo(() => {
    const seen = new Map<string, string>();
    for (const l of d.lines) seen.set(l.product_id, `${l.sku} · ${l.product_name}`);
    return [...seen].map(([v, label]) => ({ value: v, label }));
  }, [d.lines]);

  return (
    <Dialog
      open
      onClose={onClose}
      size="xl"
      title={t("bulk.title", { name: d.name })}
      description={t("bulk.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button
            variant="primary"
            disabled={!local?.ok}
            loading={apply.isPending}
            onClick={async () => {
              if (!req || !local?.ok) return;
              setError(null);
              try {
                const res = await apply.mutateAsync({ body: req, version: d.version });
                toast(t("bulk.applied", { count: res.changes.length }), { tone: "ok" });
                onClose();
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {local?.ok ? t("bulk.apply", { count: local.changes.length }) : t("bulk.applyNone")}
          </Button>
        </>
      }
    >
      <div className="grid gap-5 px-5 py-4 lg:grid-cols-[minmax(0,320px)_minmax(0,1fr)]">
        <div className="flex flex-col gap-4">
          <div className="flex flex-col gap-1.5">
            <span className="text-[13px] font-medium text-ink-2">{t("bulk.method")}</span>
            <Segmented label={t("bulk.method")} value={method} onChange={setMethod} items={[{ key: "percent", label: t("bulk.percent") }, { key: "amount", label: t("bulk.amount", { currency: d.currency }) }]} />
          </div>
          <NumberInput label={method === "percent" ? t("bulk.valuePercent") : t("bulk.valueAmount", { currency: d.currency })} value={value} onChange={setValue} scale={4} hint={t("bulk.valueHint")} suffix={<span className="text-[12px] text-ink-4">{method === "percent" ? "%" : d.currency}</span>} autoFocus />
          <Select
            label={t("bulk.which")}
            value={scope}
            onChange={(v) => setScope(v as typeof scope)}
            options={[
              { value: "all", label: t("bulk.all", { count: d.line_count }) },
              { value: "category", label: t("bulk.byCategory") },
              { value: "products", label: t("bulk.byProduct") },
            ]}
          />
          {scope === "category" && <Select label={t("fields.category")} value={category} onChange={setCategory} options={PRODUCT_CATEGORIES_FOR_BULK.map((c) => ({ value: c, label: lt(`category.${c}`) }))} placeholder={t("bulk.pickCategory")} />}
          {scope === "products" && <MultiSelect label={t("bulk.products")} value={products} onChange={setProducts} options={productOptions} />}
          <Checkbox checked={breaks} onChange={setBreaks} label={t("bulk.includeBreaks")} />
          <div className="grid grid-cols-2 gap-2">
            <Select label={t("bulk.rounding")} value={mode} onChange={(v) => setMode(v as RoundingMode)} options={(["half_up", "up", "down"] as const).map((m) => ({ value: m, label: lt(`bulk.modes.${m}`) }))} />
            <Select label={t("bulk.step")} value={stepChoice} onChange={setStepChoice} options={STEPS.map((s) => ({ value: s, label: s === "" ? t("bulk.noStep") : s === "custom" ? t("bulk.customStep") : s }))} />
          </div>
          {stepChoice === "custom" && <NumberInput label={t("bulk.customStep")} value={customStep} onChange={setCustomStep} scale={4} min="0" />}
        </div>
        <div className="flex min-w-0 flex-col gap-2" aria-live="polite">
          <div className="flex items-baseline justify-between gap-2">
            <h3 className="m-0 text-[13.5px] font-semibold text-ink">{t("bulk.preview")}</h3>
            {summary && (
              <span className="text-[12.5px] text-ink-3">
                {t("bulk.summary", { count: summary.count })}
                {server.data && server.data.changes.length !== summary.count && <span className="ms-2 text-warn-ink">{t("bulk.serverDiffers", { count: server.data.changes.length })}</span>}
              </span>
            )}
          </div>
          {!local ? (
            <p className="m-0 rounded-card border border-dashed border-line px-4 py-8 text-center text-[13px] text-ink-4">{t("bulk.enterValue")}</p>
          ) : !local.ok ? (
            <p role="alert" className="m-0 rounded-card border border-block-line bg-block-tint px-4 py-3 text-[13px] text-block-ink">
              {issueText(local.issue)}
            </p>
          ) : (
            <div className="max-h-[360px] overflow-auto rounded-card border border-hairline">
              <table className="table-stack w-full border-collapse text-[13px]">
                <thead className="sticky top-0 bg-subtle text-[12px] text-ink-4">
                  <tr>
                    <th className="px-3 py-2 text-start font-medium">{t("bulk.sku")}</th>
                    <th className="px-3 py-2 text-start font-medium">{t("bulk.break")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("bulk.old")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("bulk.new")}</th>
                    <th className="px-3 py-2 text-end font-medium">{t("bulk.delta")}</th>
                  </tr>
                </thead>
                <tbody>
                  {local.changes.map((c) => {
                    const delta = difference(c.old_price, c.new_price);
                    return (
                      <tr key={`${c.line_id}-${c.break_min_quantity ?? "base"}`} className="border-t border-line-soft">
                        <td data-stack="title" className="mono px-3 py-1.5 text-ink-2">{c.sku}</td>
                        <td data-label={t("bulk.break")} className="px-3 py-1.5 text-ink-4">{c.break_min_quantity ? `≥ ${c.break_min_quantity}` : t("bulk.basePrice")}</td>
                        <td data-label={t("bulk.old")} className="mono tabular px-3 py-1.5 text-end text-ink-3">{formatDecimal(c.old_price, places(c.old_price))}</td>
                        <td data-label={t("bulk.new")} className="mono tabular px-3 py-1.5 text-end font-medium text-ink">{formatDecimal(c.new_price, places(c.new_price))}</td>
                        <td data-label={t("bulk.delta")} className={`mono tabular px-3 py-1.5 text-end ${delta.startsWith("-") ? "text-block-ink" : "text-ok-ink"}`}>{delta.startsWith("-") ? "−" : "+"}{formatDecimal(delta.replace("-", ""), places(delta.replace("-", "")))}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            </div>
          )}
          {error && (
            <p role="alert" className="m-0 text-[13px] text-block-ink">
              {error}
            </p>
          )}
        </div>
      </div>
    </Dialog>
  );
}
