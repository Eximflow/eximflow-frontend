"use client";

// PRD-03 Product record (tabs PRD-03a…03h; dialogs PRD-04, PRD-06)
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { CommentsPanel, FilesPanel, HistoryDrawer, HistoryList, RecordPage, SectionDrawer, StatusText, useRecordWrite, type FieldSpec, type RecordTab, type RelatedRecord } from "@/components/patterns";
import { Button, Dialog, Flag, IconHistory, IconEdit, Pill, TextInput, countryName, useToast, unitLabel } from "@/components/ui";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { versionOf } from "@/lib/api/core/etag";
import { useT } from "@/lib/i18n";
import { dgSummaryParts, formatHs, nextVariantSku, normalizeCas, PRODUCT_CATEGORIES, productGuards, productPatch, productsApi, toProductRow, validateCas, validateHs, validateSku, type ProductDetail, type ProductUpdate } from "@/lib/api/products";
import { useArchiveProduct, useDangerousGoods, useDuplicateProduct, useProduct, useProducts, useRestoreProduct, usePackings } from "@/lib/api/products/hooks";
import { usePriceLists } from "@/lib/api/price-lists/hooks";
import { useCanSeeArchived } from "@/lib/permissions";
import { useLooseT, useIssueText, usePermSet, useApiErrorText } from "./shared";
import { DetailsTab } from "./tabs/details-tab";
import { ClassificationTab } from "./tabs/classification-tab";
import { PackingTab } from "./tabs/packing-tab";
import { DangerousGoodsTab } from "./tabs/dg-tab";
import { PriceHistoryTab } from "./tabs/price-history-tab";
import { SpecsTab } from "./tabs/specs-tab";
import { CertificatesTab } from "./tabs/certificates-tab";
import { SuppliersTab } from "./tabs/suppliers-tab";
import { BomTab } from "./tabs/bom-tab";
import { OriginTab } from "./tabs/origin-tab";
import { ExportControlTab } from "./tabs/export-control-tab"; // PRD-14

export type ProductTab = "details" | "classification" | "packing" | "dg" | "prices" | "specs" | "certificates" | "suppliers" | "bom" | "origin" | "files" | "history";

export function ProductRecordScreen({ id, tab }: { id: string; tab?: ProductTab }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const toast = useToast();
  const router = useRouter();
  const { perms } = usePermSet();
  const product = useProduct(id);
  const p = product.data;
  const parent = useProduct(p?.variant_of_id ?? null);
  const dg = useDangerousGoods(p?.is_dg ? id : null);
  const packings = usePackings(id);
  const archive = useArchiveProduct(id);
  const restore = useRestoreProduct(id);
  const [history, setHistory] = useState(false);
  const [editing, setEditing] = useState(false);
  const [duplicating, setDuplicating] = useState(false);
  const guards = p ? productGuards(p, perms) : null;
  useBreadcrumb(p ? `${p.sku} · ${p.name}` : null);

  const lists = usePriceLists({ product: id }, { enabled: !!p });

  const write = useRecordWrite<ProductDetail>({
    record: p,
    noun: t("record.noun"),
    fields: [
      { key: "name", label: t("fields.name") },
      { key: "description", label: t("fields.description") },
      { key: "customs_description", label: t("fields.customsDescription") },
      { key: "technical_name", label: t("fields.technicalName") },
      { key: "cas_number", label: t("fields.cas") },
      { key: "grade", label: t("fields.grade") },
      { key: "hs_code", label: t("fields.hs") },
      { key: "origin_country", label: t("fields.origin") },
      { key: "category", label: t("fields.category") },
    ],
    save: async (patch, ifMatch) => {
      const saved = await productsApi().update(id, patch as ProductUpdate, versionOf(ifMatch) ?? p?.version ?? 0);
      return { ...(p as ProductDetail), ...saved };
    },
    reload: () => productsApi().get(id),
    onSaved: () => void product.refetch(),
  });

  const related = useMemo<RelatedRecord[]>(() => {
    const out: RelatedRecord[] = [];
    for (const pl of lists.items.slice(0, 6))
      out.push({ id: pl.id, ref: pl.ref, label: pl.name, href: `/price-lists/${pl.id}`, type: "price_list", status: <StatusText tone={pl.status === "active" ? "ok" : "neutral"}>{lt(`status.${pl.status}`)}</StatusText> });
    return out;
  }, [lists.items, lt]);

  if (!p || !guards) {
    return <RecordPage screen="PRD-03" noun={t("record.noun")} loading={product.isLoading} error={product.error} onRetry={() => void product.refetch()} back={{ label: t("list.title"), href: "/products" }} header={{ ref: "", title: "" }} tabs={[]} />;
  }

  const row = toProductRow(p);
  const readOnly = !guards.canEdit;
  const subject = { type: "product" as const, id };

  const tabs: RecordTab[] = [
    { id: "details", label: t("tabs.details"), content: <DetailsTab product={p} write={write} readOnly={readOnly} /> },
    { id: "classification", label: t("tabs.classification"), content: <ClassificationTab product={p} readOnly={readOnly} /> },
    { id: "packing", label: t("tabs.packing"), count: packings.data?.length ?? null, content: <PackingTab product={p} readOnly={readOnly} /> },
    { id: "dg", label: t("tabs.dg"), content: <DangerousGoodsTab product={p} readOnly={readOnly} /> },
    { id: "prices", label: t("tabs.prices"), hidden: !perms.has("trade:read"), content: <PriceHistoryTab product={p} /> },
    { id: "specs", label: t("tabs.specs"), content: <SpecsTab product={p} readOnly={readOnly} /> },
    { id: "certificates", label: t("tabs.certificates"), content: <CertificatesTab product={p} readOnly={readOnly} /> },
    { id: "suppliers", label: t("tabs.suppliers"), content: <SuppliersTab product={p} readOnly={readOnly} /> },
    { id: "bom", label: t("tabs.bom"), content: <BomTab product={p} readOnly={readOnly} /> },
    // ORG-01 (origin worksheets, #43)
    { id: "origin", label: t("origin.tab"), hidden: !perms.has("trade:read"), content: <OriginTab product={p} readOnly={readOnly || !perms.has("trade:write")} /> },
    { id: "exportControl", label: t("tabs.exportControl"), content: <ExportControlTab product={p} readOnly={readOnly} /> }, // PRD-14
    { id: "files", label: t("tabs.files"), content: <FilesPanel subject={subject} readOnly={readOnly} /> },
    { id: "history", label: t("tabs.history"), content: <HistoryList subject={subject} /> },
  ];

  return (
    <>
      <RecordPage
        screen="PRD-03"
        noun={t("record.noun")}
        defaultTab={tab ?? "details"}
        back={{ label: t("list.title"), href: "/products" }}
        header={{
          ref: p.sku,
          title: p.name,
          status: (
            <span className="inline-flex flex-wrap items-center gap-1.5">
              <Pill>{lt(`category.${p.category}`)}</Pill>
              {p.is_dg && (
                <span title={dg.data ? dgSummaryParts(dg.data).join(" · ") : undefined}>
                  <Pill tone="warn">{dg.data ? t("dg.summary", { un: dg.data.un_number, cls: dg.data.imdg_class }) : t("list.dgPill")}</Pill>
                </span>
              )}
              {p.variant_of_id && (
                <span className="text-[12.5px] text-ink-3">
                  {t("record.variantOf")}{" "}
                  <Link href={`/products/${p.variant_of_id}`} className="mono text-action hover:underline">
                    {parent.data?.sku ?? "…"}
                  </Link>
                </span>
              )}
            </span>
          ),
          facts: [
            { label: t("fields.hs"), value: p.hs_code ? <span className="mono tabular">{formatHs(p.hs_code)}</span> : <span className="text-ink-4">{t("list.notStated")}</span> },
            {
              label: t("fields.origin"),
              value: p.origin_country ? (
                <span className="inline-flex items-center gap-1.5">
                  <Flag country={p.origin_country} size={14} />
                  {countryName(p.origin_country)}
                </span>
              ) : (
                <span className="text-ink-4">{t("list.notStated")}</span>
              ),
            },
            { label: t("fields.unit"), value: <span>{unitLabel(p.unit)}{unitLabel(p.unit) !== p.unit && <span className="mono ms-1.5 text-[12px] text-ink-4">{p.unit}</span>}</span> },
            { label: t("fields.netWeightShort"), value: row.netWeight ? <span className="mono tabular">{row.netWeight.replace(/\S+$/, (u) => unitLabel(u))}</span> : <span className="text-ink-4">{t("list.notStated")}</span> },
          ],
          primary: guards.canEdit ? { label: t("record.edit"), icon: <IconEdit size={14} />, onClick: () => setEditing(true), shortcut: "E" } : null,
          secondary: [{ label: t("record.history"), icon: <IconHistory size={14} />, onClick: () => setHistory(true) }],
          onDuplicate: guards.canDuplicate ? () => setDuplicating(true) : undefined,
        }}
        archive={
          guards.canArchive
            ? {
                noun: t("record.noun"),
                reasons: [t("record.reasonDiscontinued"), t("record.reasonDuplicate"), t("record.reasonMistake")],
                onConfirm: () => archive.mutateAsync({ version: p.version }),
                onDone: () => toast(t("record.archived", { sku: p.sku }), { tone: "ok" }),
                dependentHref: (d, ref) => (d.subject_type === "purchase_order" ? `/purchasing/orders?q=${encodeURIComponent(ref)}` : d.subject_type === "price_list" ? `/price-lists?q=${encodeURIComponent(ref)}` : undefined),
              }
            : undefined
        }
        archived={p.archived_at ? { at: p.archived_at, canRestore: guards.canRestore, onRestore: () => restore.mutateAsync() } : null}
        banners={
          guards.readOnlyReason === "no_permission" ? (
            <p className="m-0 rounded-control border border-hairline bg-subtle px-3 py-2 text-[13px] text-ink-3">{t("guards.no_permission")}</p>
          ) : undefined
        }
        tabs={tabs}
        rail={{
          related,
          comments: <CommentsPanel subject={subject} compact readOnly={!perms.has("master:read")} />,
        }}
      />
      {write.dialog}
      <HistoryDrawer open={history} onClose={() => setHistory(false)} subject={subject} title={t("record.historyOf", { sku: p.sku })} />
      {editing && <EditProductDrawer product={p} onClose={() => setEditing(false)} save={write.save} />}
      {duplicating && <DuplicateDialog product={p} onClose={() => setDuplicating(false)} onDone={(newId) => router.push(`/products/${newId}`)} />}
    </>
  );
}

function EditProductDrawer({ product: p, onClose, save }: { product: ProductDetail; onClose: () => void; save: (patch: Partial<ProductDetail>) => Promise<unknown> }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const issueText = useIssueText("products");
  const fields: FieldSpec[] = [
    { name: "name", label: t("fields.name"), type: "text", required: true, maxLength: 300, span: 2 },
    { name: "category", label: t("fields.category"), type: "select", required: true, options: PRODUCT_CATEGORIES.map((c) => ({ value: c, label: lt(`category.${c}`) })) },
    { name: "hs_code", label: t("fields.hs"), type: "text", help: t("fields.hsHint"), validate: (v) => { const i = validateHs(v); return i ? issueText(i) : null; } },
    { name: "origin_country", label: t("fields.origin"), type: "text", maxLength: 2, help: t("fields.originHint"), pattern: { regex: "^[A-Za-z]{2}$", message: t("fields.originInvalid") } },
    { name: "technical_name", label: t("fields.technicalName"), type: "text" },
    { name: "cas_number", label: t("fields.cas"), type: "text", validate: (v) => { if (!v) return null; const r = validateCas(v); return r.ok ? null : issueText(r.issue); } },
    { name: "grade", label: t("fields.grade"), type: "text" },
    { name: "description", label: t("fields.description"), type: "textarea", span: 2, maxLength: 2000 },
    { name: "customs_description", label: t("fields.customsDescription"), type: "textarea", span: 2, maxLength: 2000, help: t("fields.customsDescriptionHint") },
  ];
  const initial = {
    name: p.name,
    category: p.category,
    hs_code: p.hs_code ?? "",
    origin_country: p.origin_country ?? "",
    technical_name: p.technical_name ?? "",
    cas_number: p.cas_number ?? "",
    grade: p.grade ?? "",
    description: p.description ?? "",
    customs_description: p.customs_description ?? "",
  };
  return (
    <SectionDrawer
      open
      onClose={onClose}
      title={t("record.editTitle", { sku: p.sku })}
      fields={fields}
      initial={initial}
      onSave={async (v) => {
        const after: Record<string, unknown> = { ...v };
        if (after.origin_country) after.origin_country = String(after.origin_country).toUpperCase();
        if (after.cas_number) after.cas_number = normalizeCas(String(after.cas_number)) ?? after.cas_number;
        if (after.hs_code) after.hs_code = String(after.hs_code).replace(/\D/g, "");
        const patch = productPatch(initial as Record<string, unknown>, after);
        if (!Object.keys(patch).length) return;
        const saved = await save(patch as Partial<ProductDetail>);
        if (!saved) throw null;
      }}
    />
  );
}

function DuplicateDialog({ product: p, onClose, onDone }: { product: ProductDetail; onClose: () => void; onDone: (id: string) => void }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const toast = useToast();
  const canSeeArchived = useCanSeeArchived();
  const all = useProducts(canSeeArchived ? { include_archived: true } : {}, { limit: 200 });
  const taken = useMemo(() => new Set(all.items.map((x) => x.sku)), [all.items]);
  const [sku, setSku] = useState(() => nextVariantSku(p.sku, new Set([p.sku])));
  const [name, setName] = useState(p.name);
  const [error, setError] = useState<string | null>(null);
  const dup = useDuplicateProduct(p.id);
  const skuIssue = validateSku(sku);
  const skuError = skuIssue ? issueText(skuIssue) : taken.has(sku) ? issueText({ code: "sku_taken", field: "sku" }) : null;
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("duplicate.title", { sku: p.sku })}
      description={t("duplicate.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={dup.isPending}
            disabled={!!skuError || !name.trim()}
            onClick={async () => {
              setError(null);
              try {
                const created = await dup.mutateAsync({ sku: sku.trim(), name: name.trim() });
                toast(t("duplicate.done", { sku: created.sku }), { tone: "ok" });
                onClose();
                onDone(created.id);
              } catch (err) {
                setError(errorText(err));
              }
            }}
          >
            {t("duplicate.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <TextInput label={t("fields.sku")} mono required value={sku} onChange={(v) => setSku(v.toUpperCase())} error={skuError ?? undefined} autoFocus />
        <TextInput label={t("fields.name")} required value={name} onChange={setName} />
        <p className="m-0 text-[12.5px] text-ink-4">{t("duplicate.copies")}</p>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

