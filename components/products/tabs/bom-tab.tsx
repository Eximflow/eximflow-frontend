"use client";

// PRD-03 Bill of materials: the components of one unit, saved as revisions, with history and retire
import Link from "next/link";
import { useState } from "react";
import { DateText } from "@/components/patterns";
import { Button, ConfirmDialog, Dialog, IconEdit, IconHistory, IconPlus, Pill, Skeleton, useToast, unitLabel } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useMembers } from "@/lib/api/reference";
import { plainDecimal, withScrap, type Bom, type ProductDetail } from "@/lib/api/products";
import { useProductBom, useProductBomRevisions, useRetireProductBom } from "@/lib/api/products/hooks";
import { useT } from "@/lib/i18n";
import { BomEditor, useBomErrorText } from "../bom-editor";
import { Section, useApiErrorText, useLooseT } from "../shared";

const STATUS_TONE = { active: "ok", superseded: "neutral", retired: "neutral" } as const;

export function BomTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const bom = useProductBom(p.id);
  const revisions = useProductBomRevisions(p.id);
  const retire = useRetireProductBom(p.id);
  const toast = useToast();
  const errorText = useBomErrorText();
  const [conflict, setConflict] = useState(false);
  const [editing, setEditing] = useState(false);
  const [retiring, setRetiring] = useState<number | null>(null);
  const [history, setHistory] = useState(false);
  const [viewing, setViewing] = useState<Bom | null>(null);
  const active = bom.data ?? null;
  const canWrite = !readOnly;
  const nextRevision = Math.max(active?.revision ?? 0, ...(revisions.data?.items.map((r) => r.revision) ?? [])) + 1;
  const reload = () => {
    setEditing(false);
    setConflict(false);
    void bom.refetch();
    void revisions.refetch();
  };

  const header = active ? (active.note ? t("bom.revisionWithNote", { revision: active.revision, note: active.note }) : t("bom.revision", { revision: active.revision })) : undefined;

  return (
    <Section
      id="prd-bom"
      title={t("bom.title")}
      description={header ?? t("bom.subtitle")}
      actions={
        <>
          <Button size="sm" variant="ghost" icon={<IconHistory size={14} />} onClick={() => setHistory((h) => !h)} aria-expanded={history}>
            {history ? t("bom.historyHide") : t("bom.history")}
          </Button>
          {canWrite && active && !editing && (
            <>
              <Button size="sm" variant="secondary" icon={<IconEdit size={14} />} onClick={() => setEditing(true)}>
                {t("bom.edit")}
              </Button>
              <Button size="sm" variant="ghost" onClick={() => setRetiring(active.revision)}>
                {t("bom.retire")}
              </Button>
            </>
          )}
        </>
      }
    >
      {p.archived_at && <p className="m-0 border-b border-line-soft px-4 py-2.5 text-[12.5px] text-ink-3 md:px-5">{t("bom.archivedProduct")}</p>}
      {!canWrite && !p.archived_at && <p className="m-0 border-b border-line-soft px-4 py-2.5 text-[12.5px] text-ink-3 md:px-5">{t("bom.readOnlyNote")}</p>}
      {conflict && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 border-b border-line-soft bg-warn-bg px-4 py-2.5 md:px-5">
          <span className="flex flex-col">
            <span className="text-[13.5px] font-medium text-ink">{t("bom.conflictTitle")}</span>
            <span className="text-[12.5px] text-ink-3">{t("bom.conflictBody")}</span>
          </span>
          <Button size="sm" variant="secondary" onClick={reload}>
            {t("bom.reload")}
          </Button>
        </div>
      )}
      {editing ? (
        <BomEditor
          product={p}
          bom={active}
          nextRevision={nextRevision}
          onClose={() => setEditing(false)}
          onSaved={() => setEditing(false)}
          onReload={reload}
        />
      ) : bom.isLoading ? (
        <div className="flex flex-col gap-2 p-4" data-testid="bom-loading">
          {[0, 1, 2].map((i) => (
            <Skeleton key={i} className="h-10" />
          ))}
        </div>
      ) : bom.isError ? (
        <div role="alert" className="flex flex-col items-start gap-2 px-5 py-8">
          <p className="m-0 text-[13.5px] text-block-ink">{errorText(bom.error)}</p>
          <Button size="sm" variant="secondary" onClick={() => void bom.refetch()}>
            {t("bom.retry")}
          </Button>
        </div>
      ) : !active ? (
        <div className="flex flex-col items-start gap-2 px-5 py-8">
          <p className="m-0 text-[14px] font-medium text-ink">{t("bom.emptyTitle")}</p>
          <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("bom.emptyBody")}</p>
          {canWrite && (
            <Button size="sm" variant="primary" icon={<IconPlus size={14} />} onClick={() => setEditing(true)}>
              {t("bom.addComponents")}
            </Button>
          )}
        </div>
      ) : (
        <BomLinesTable bom={active} productUnit={p.unit} />
      )}
      {history && <RevisionHistory productId={p.id} onView={setViewing} />}
      <ConfirmDialog
        open={retiring !== null}
        onClose={() => setRetiring(null)}
        title={t("bom.retireTitle")}
        confirmLabel={t("bom.retireConfirm")}
        tone="danger"
        busy={retire.isPending}
        onConfirm={async () => {
          if (retiring === null) return;
          try {
            await retire.mutateAsync({ revision: retiring });
            setRetiring(null);
            toast(t("bom.retired"), { tone: "ok" });
          } catch (err) {
            setRetiring(null);
            if (isApiError(err, "precondition_failed") || isApiError(err, "precondition_required")) setConflict(true);
            else if (isApiError(err, "not_found") && err.code === "bom_not_found") reload();
            else toast(errorText(err), { tone: "block" });
          }
        }}
      >
        <p className="m-0 text-[13.5px] text-ink-2">{t("bom.retireBody")}</p>
      </ConfirmDialog>
      <Dialog
        open={!!viewing}
        onClose={() => setViewing(null)}
        title={viewing ? t("bom.viewTitle", { revision: viewing.revision }) : ""}
        footer={
          <Button variant="ghost" onClick={() => setViewing(null)}>
            {t("bom.close")}
          </Button>
        }
      >
        {viewing && <BomLinesTable bom={viewing} productUnit={p.unit} />}
      </Dialog>
    </Section>
  );
}

/** The lines of one revision, read-only; cards on phones. */
export function BomLinesTable({ bom, productUnit }: { bom: Bom; productUnit: string }) {
  const t = useT("products");
  const per = unitLabel(productUnit);
  return (
    <div className="overflow-x-auto">
      <table className="table-stack w-full border-collapse text-[13px]" data-testid="bom-lines">
        <thead>
          <tr className="text-[12px] text-ink-4">
            <th className="px-4 py-2 text-start font-medium md:ps-5">{t("bom.colComponent")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("bom.colQty", { unit: per })}</th>
            <th className="px-2 py-2 text-end font-medium">{t("bom.colScrap")}</th>
            <th className="px-2 py-2 text-end font-medium">{t("bom.colInclScrap")}</th>
            <th className="px-2 py-2 text-start font-medium md:pe-5">{t("bom.colNote")}</th>
          </tr>
        </thead>
        <tbody>
          {bom.lines.map((l) => (
            <tr key={l.id} data-testid={`bom-row-${l.line_no}`} className="border-t border-line-soft">
              <td data-label={t("bom.colComponent")} className="px-4 py-2.5 md:ps-5">
                <span className="flex flex-wrap items-center gap-2">
                  <Link href={`/products/${l.component_product_id}`} className="mono text-action hover:underline">
                    {l.component_sku}
                  </Link>
                  <span className="text-ink-3">{l.component_name}</span>
                  {l.component_archived && <Pill tone="warn">{t("bom.archivedPill")}</Pill>}
                </span>
              </td>
              <td data-label={t("bom.colQty", { unit: per })} className="mono tabular px-2 py-2.5 text-end">
                {plainDecimal(l.quantity)} {unitLabel(l.unit)}
              </td>
              <td data-label={t("bom.colScrap")} className="mono tabular px-2 py-2.5 text-end">
                {plainDecimal(l.scrap_pct)}%
              </td>
              <td data-label={t("bom.colInclScrap")} className="mono tabular px-2 py-2.5 text-end">
                {withScrap(l.quantity, l.scrap_pct)} {unitLabel(l.unit)}
              </td>
              <td data-label={t("bom.colNote")} className="px-2 py-2.5 text-ink-3 md:pe-5">
                {l.note ?? "—"}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function RevisionHistory({ productId, onView }: { productId: string; onView: (b: Bom) => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const errorText = useApiErrorText("products");
  const revisions = useProductBomRevisions(productId);
  const members = useMembers();
  const nameOf = (id: string | null) => members.data?.find((m) => m.user_id === id)?.full_name ?? t("bom.unknownPerson");
  return (
    <div className="border-t border-line-soft" data-testid="bom-history">
      <h3 className="m-0 px-4 pt-3 text-[13px] font-semibold text-ink md:px-5">{t("bom.history")}</h3>
      {revisions.isLoading ? (
        <div className="p-4">
          <Skeleton className="h-10" />
        </div>
      ) : revisions.isError ? (
        <p role="alert" className="m-0 px-5 py-4 text-[13px] text-block-ink">
          {errorText(revisions.error)}
        </p>
      ) : !revisions.data?.items.length ? (
        <p className="m-0 px-5 py-4 text-[13px] text-ink-4">{t("bom.historyEmpty")}</p>
      ) : (
        <ul className="m-0 list-none divide-y divide-line-soft p-0">
          {revisions.data.items.map((r) => (
            <li key={r.id} data-testid={`bom-revision-${r.revision}`} className="flex flex-wrap items-center justify-between gap-2 px-4 py-2.5 md:px-5">
              <span className="flex flex-wrap items-center gap-2 text-[13px]">
                <span className="font-medium text-ink">{t("bom.revision", { revision: r.revision })}</span>
                <Pill tone={STATUS_TONE[r.status]}>{lt(`bom.status.${r.status}`)}</Pill>
                <span className="text-ink-3">
                  <DateText value={r.created_at} /> · {t("bom.by", { name: nameOf(r.created_by) })} · {t("bom.lineCount", { count: r.lines.length })}
                </span>
              </span>
              <Button size="sm" variant="ghost" onClick={() => onView(r)}>
                {t("bom.view")}
              </Button>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
