"use client";

// PRD-03 Bill of materials: the draft editor. One draft of every line; one PUT saves it as the next revision.
import { useMemo, useState } from "react";
import { Button, IconPlus, IconTrash, NumberInput, ProductPicker, TextInput, UnitPicker, useToast, unitLabel } from "@/components/ui";
import { useT } from "@/lib/i18n";
import {
  bodyFromDraft,
  bomClientIssues,
  bomDraftEquals,
  bomErrorsByLine,
  draftFromBom,
  emptyDraftLine,
  productsApi,
  BOM_NOTE_MAX,
  type Bom,
  type BomDraft,
  type BomDraftLine,
  type ProductDetail,
} from "@/lib/api/products";
import { useSaveProductBom } from "@/lib/api/products/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useApiErrorText, useLooseT } from "./shared";

export function BomEditor({ product: p, bom, nextRevision, onClose, onSaved, onReload }: { product: ProductDetail; bom: Bom | null; nextRevision: number; onClose: () => void; onSaved: (revision: number) => void; onReload: () => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const errorText = useApiErrorText("products");
  const toast = useToast();
  const save = useSaveProductBom(p.id);
  const [draft, setDraft] = useState<BomDraft>(() => {
    const d = draftFromBom(bom);
    return d.lines.length ? d : { ...d, lines: [emptyDraftLine()] };
  });
  const [serverErrors, setServerErrors] = useState<ReturnType<typeof bomErrorsByLine>>({ byLine: {}, general: null });
  const [conflict, setConflict] = useState(false);
  const [formError, setFormError] = useState<string | null>(null);
  const [touched, setTouched] = useState(false);

  const filled = useMemo<BomDraft>(() => ({ ...draft, lines: draft.lines.filter((l) => l.component_product_id || l.quantity || l.note) }), [draft]);
  const issues = useMemo(() => bomClientIssues(filled, p.id), [filled, p.id]);
  const unchanged = bomDraftEquals(filled, bom);
  const canSave = filled.lines.length > 0 && Object.keys(issues).length === 0 && !unchanged && !conflict;

  const setLine = (key: string, patch: Partial<BomDraftLine>) => setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  const unitText = unitLabel(p.unit);

  const pick = (key: string, id: string, option?: { label: string; hint?: string }) => {
    setLine(key, { component_product_id: id, sku: option?.hint ?? "", name: option?.label ?? "", archived: false });
    // The component's own unit is the sensible default quantity unit.
    void productsApi()
      .get(id)
      .then((c) => setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key && l.component_product_id === id && !l.unit ? { ...l, unit: c.unit, sku: c.sku, name: c.name } : l)) })))
      .catch(() => undefined);
  };

  const submit = async () => {
    setTouched(true);
    setFormError(null);
    setServerErrors({ byLine: {}, general: null });
    if (!canSave) return;
    try {
      const saved = await save.mutateAsync({ body: bodyFromDraft(filled), revision: bom?.revision ?? null });
      toast(t("bom.saved", { revision: saved.revision }), { tone: "ok" });
      onSaved(saved.revision);
    } catch (err) {
      if (isApiError(err, "precondition_failed") || isApiError(err, "precondition_required")) {
        setConflict(true);
        return;
      }
      const mapped = bomErrorsByLine(err);
      setServerErrors(mapped);
      if (!Object.keys(mapped.byLine).length) setFormError(mapped.general ? lt(`errors.${mapped.general.code}`, mapped.general.params) : errorText(err));
    }
  };

  const lineError = (l: BomDraftLine, index: number): string | null => {
    const server = serverErrors.byLine[index + 1];
    if (server) return lt(`errors.${server.code}`, { ...server.params, unit: unitLabel(String(server.params.unit ?? "")), component_unit: unitLabel(String(server.params.component_unit ?? "")) });
    const issue = issues[l.key];
    if (!issue) return null;
    // An untouched, half-filled row only complains once the person tries to save.
    return touched || issue === "bom_duplicate_component" || issue === "bom_self_component" ? lt(`errors.${issue}`) : null;
  };

  return (
    <div className="flex flex-col gap-4 px-4 py-4 md:px-5" data-testid="bom-editor">
      {conflict && (
        <div role="alert" className="flex flex-wrap items-center justify-between gap-2 rounded-control border border-warn/40 bg-warn-bg px-3 py-2.5">
          <span className="flex flex-col">
            <span className="text-[13.5px] font-medium text-ink">{t("bom.conflictTitle")}</span>
            <span className="text-[12.5px] text-ink-3">{t("bom.conflictBody")}</span>
          </span>
          <Button size="sm" variant="secondary" onClick={onReload}>
            {t("bom.reload")}
          </Button>
        </div>
      )}
      {formError && (
        <p role="alert" className="m-0 text-[13px] text-block-ink">
          {formError}
        </p>
      )}
      <TextInput label={t("bom.revisionNote")} hint={t("bom.revisionNoteHint")} value={draft.note} onChange={(v) => setDraft((d) => ({ ...d, note: v }))} maxLength={BOM_NOTE_MAX} optional />
      <table className="table-stack w-full border-collapse text-[13px]">
        <thead>
          <tr className="text-start text-[12px] text-ink-4">
            <th className="px-2 py-2 text-start font-medium">{t("bom.colComponent")}</th>
            <th className="px-2 py-2 text-start font-medium">{t("bom.colQty", { unit: unitText })}</th>
            <th className="px-2 py-2 text-start font-medium">{t("bom.colUnit")}</th>
            <th className="px-2 py-2 text-start font-medium">{t("bom.colScrap")}</th>
            <th className="px-2 py-2 text-start font-medium">{t("bom.colNote")}</th>
            <th className="w-10" />
          </tr>
        </thead>
        <tbody>
          {draft.lines.map((l, i) => {
            const error = lineError(l, i);
            const line = i + 1;
            return (
              <tr key={l.key} data-testid={`bom-line-${line}`} className="align-top">
                <td data-label={t("bom.colComponent")} className="min-w-[220px] px-2 py-2">
                  {l.component_product_id ? (
                    <span className="flex flex-wrap items-center gap-2">
                      <span className="flex min-w-0 flex-col">
                        <span className="mono text-[12.5px] text-ink">{l.sku}</span>
                        <span className="truncate text-[12.5px] text-ink-3">{l.name}</span>
                      </span>
                      <button type="button" className="text-[12.5px] text-action hover:underline max-md:min-h-11" onClick={() => setLine(l.key, { component_product_id: "", sku: "", name: "", unit: "" })}>
                        {t("bom.changeComponent")}
                      </button>
                    </span>
                  ) : (
                    <ProductPicker label={t("bom.pickComponent")} labelHidden value="" onChange={(v, o) => pick(l.key, v, o)} />
                  )}
                  {error && (
                    <p role="alert" className="m-0 mt-1 text-[12.5px] text-block-ink">
                      {error}
                    </p>
                  )}
                </td>
                <td data-label={t("bom.colQty", { unit: unitText })} className="px-2 py-2">
                  <NumberInput label={t("bom.qtyLabel", { unit: unitText, line })} labelHidden value={l.quantity} onChange={(v) => setLine(l.key, { quantity: v })} scale={6} />
                </td>
                <td data-label={t("bom.colUnit")} className="min-w-[140px] px-2 py-2">
                  <UnitPicker label={t("bom.unitLabel", { line })} labelHidden value={l.unit} onChange={(v) => setLine(l.key, { unit: v })} />
                </td>
                <td data-label={t("bom.colScrap")} className="px-2 py-2">
                  <NumberInput label={t("bom.scrapLabel", { line })} labelHidden value={l.scrap_pct} onChange={(v) => setLine(l.key, { scrap_pct: v })} scale={2} suffix="%" />
                </td>
                <td data-label={t("bom.colNote")} className="px-2 py-2">
                  <TextInput label={t("bom.noteLabel", { line })} labelHidden value={l.note} onChange={(v) => setLine(l.key, { note: v })} maxLength={BOM_NOTE_MAX} />
                </td>
                <td className="px-2 py-2">
                  <button type="button" aria-label={t("bom.removeLine", { line })} onClick={() => setDraft((d) => ({ ...d, lines: d.lines.filter((x) => x.key !== l.key) }))} className="flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-block-ink max-md:size-11">
                    <IconTrash size={14} />
                  </button>
                </td>
              </tr>
            );
          })}
        </tbody>
      </table>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setDraft((d) => ({ ...d, lines: [...d.lines, emptyDraftLine()] }))}>
          {t("bom.addLine")}
        </Button>
        <span className="flex items-center gap-2">
          <Button variant="ghost" onClick={onClose}>
            {t("bom.cancel")}
          </Button>
          <Button variant="primary" loading={save.isPending} disabled={!canSave} onClick={() => void submit()}>
            {t("bom.save", { revision: nextRevision })}
          </Button>
        </span>
      </div>
    </div>
  );
}
