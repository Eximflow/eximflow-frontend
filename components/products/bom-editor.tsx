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

/** Text for a failed BOM request: the BOM's own wording for an archived product, else the products copy. */
export function useBomErrorText(): (err: unknown) => string {
  const t = useT("products");
  const errorText = useApiErrorText("products");
  return (err) => (isApiError(err) && err.code === "product_archived" ? t("bom.archivedProduct") : errorText(err));
}

export function BomEditor({ product: p, bom, nextRevision, onClose, onSaved, onReload }: { product: ProductDetail; bom: Bom | null; nextRevision: number; onClose: () => void; onSaved: (revision: number) => void; onReload: () => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const errorText = useBomErrorText();
  const toast = useToast();
  const save = useSaveProductBom(p.id);
  // Keep the draft and its write precondition on the same revision across live refreshes.
  const [base] = useState(() => bom);
  const [draft, setDraft] = useState<BomDraft>(() => {
    const d = draftFromBom(base);
    return d.lines.length ? d : { ...d, lines: [emptyDraftLine()] };
  });
  const [serverErrors, setServerErrors] = useState<ReturnType<typeof bomErrorsByLine>>({ byLine: {}, general: null });
  const [rejected, setConflict] = useState(false);
  const conflict = rejected || base?.id !== bom?.id || base?.revision !== bom?.revision;
  const [formError, setFormError] = useState<string | null>(null);
  const [attempted, setAttempted] = useState(false);
  const [touched, setTouched] = useState<ReadonlySet<string>>(new Set());
  const touch = (key: string) => setTouched((s) => (s.has(key) ? s : new Set(s).add(key)));

  const filled = useMemo<BomDraft>(() => ({ ...draft, lines: draft.lines.filter((l) => l.component_product_id || l.quantity || l.note) }), [draft]);
  const issues = useMemo(() => bomClientIssues(filled, p.id), [filled, p.id]);
  const unchanged = bomDraftEquals(filled, base);
  const canSave = filled.lines.length > 0 && Object.keys(issues).length === 0 && !unchanged && !conflict;

  // The server's `line_no` counts the lines it received (blank rows are not sent), so map it back to the row.
  const keyOfLineNo = filled.lines.map((l) => l.key);
  const setLine = (key: string, patch: Partial<BomDraftLine>) => {
    if (!("component_product_id" in patch) && !("sku" in patch)) touch(key);
    setDraft((d) => ({ ...d, lines: d.lines.map((l) => (l.key === key ? { ...l, ...patch } : l)) }));
  };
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
    setAttempted(true);
    setFormError(null);
    setServerErrors({ byLine: {}, general: null });
    if (!canSave) return;
    try {
      const saved = await save.mutateAsync({ body: bodyFromDraft(filled), revision: base?.revision ?? null });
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

  const issueText = (code: string) => lt(`errors.${code}`);
  /** Why Save is off, in words: the first problem line, an empty list, or "nothing changed". */
  const blocked = (() => {
    if (conflict) return null;
    if (!filled.lines.length) return t("bom.addOne");
    const first = filled.lines.findIndex((l) => issues[l.key]);
    if (first >= 0) return t("bom.saveBlocked", { line: draft.lines.indexOf(filled.lines[first]) + 1, message: issueText(issues[filled.lines[first].key]) });
    return unchanged ? t("bom.nothingToSave") : null;
  })();

  const lineError = (l: BomDraftLine): string | null => {
    const at = keyOfLineNo.indexOf(l.key);
    const server = at >= 0 ? serverErrors.byLine[at + 1] : undefined;
    if (server) return lt(`errors.${server.code}`, { ...server.params, unit: unitLabel(String(server.params.unit ?? "")), component_unit: unitLabel(String(server.params.component_unit ?? "")) });
    const issue = issues[l.key];
    if (!issue) return null;
    // A row only complains once the person has worked in it (or tried to save).
    return attempted || touched.has(l.key) || issue === "bom_duplicate_component" || issue === "bom_self_component" ? issueText(issue) : null;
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
            const error = lineError(l);
            const line = i + 1;
            return (
              <tr
                key={l.key}
                data-testid={`bom-line-${line}`}
                className="align-top"
                onBlur={(e) => {
                  if (!e.currentTarget.contains(e.relatedTarget as Node | null)) touch(l.key);
                }}
              >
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
        <span className="flex flex-wrap items-center justify-end gap-2">
          {blocked && (
            <span data-testid="bom-save-reason" className="text-[12.5px] text-ink-3">
              {blocked}
            </span>
          )}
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
