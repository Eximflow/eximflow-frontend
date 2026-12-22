"use client";

// PRD-03b Classification (with PRD-05 HS code picker in tariff mode)
import { useState } from "react";
import { NotStated } from "@/components/patterns";
import { Button, CountryPicker, DateInput, Dialog, Flag, HSCodePicker, IconEdit, IconPlus, Pill, Skeleton, Textarea, countryName, useToast, unitLabel } from "@/components/ui";
import { isConflictError } from "@/lib/api/core/errors";
import { formatDate, formatDecimal } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { formatHs, hs6Differs, normalizeHs, validateTariffCode, type ClassificationRead, type ProductDetail } from "@/lib/api/products";
import { useClassifications, useSaveClassification } from "@/lib/api/products/hooks";
import { HsReviewPanel } from "../hs-review/hs-review-panel";
import { useApiFieldErrors, Section, useApiErrorText, useIssueText, useLooseT, useToday } from "../shared";
import type { Tone } from "@/lib/api/core/types";

const POLICY_TONE: Record<string, Tone> = { free: "ok", restricted: "warn", prohibited: "block", ste: "warn" };

export function ClassificationTab({ product: p, readOnly }: { product: ProductDetail; readOnly: boolean }) {
  const t = useT("products");
  const today = useToday();
  const [date, setDate] = useState(today);
  const list = useClassifications(p.id, date === today ? null : date);
  const [editing, setEditing] = useState<{ row: ClassificationRead | null } | null>(null);
  const rows = list.data ?? [];

  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-end justify-between gap-3">
        <div className="flex min-w-0 flex-col gap-0.5">
          <h2 className="m-0 text-[15px] font-semibold text-ink">{t("classification.title")}</h2>
          <p className="m-0 text-[13px] text-ink-4">
            {p.hs_code ? t("classification.hsBase", { hs: formatHs(p.hs_code) }) : t("classification.noHsBase")}
          </p>
        </div>
        <div className="flex flex-wrap items-end gap-2">
          <DateInput label={t("classification.asOf")} value={date} onChange={(v) => setDate(v || today)} className="w-[170px]" />
          {!readOnly && (
            <Button variant="secondary" icon={<IconPlus size={14} />} onClick={() => setEditing({ row: null })}>
              {t("classification.addCountry")}
            </Button>
          )}
        </div>
      </div>

      <HsReviewPanel key={p.id} product={p} readOnly={readOnly} />

      {list.isLoading ? (
        <div className="grid gap-4 wide:grid-cols-2">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-64" rounded="card" />
          ))}
        </div>
      ) : list.error ? (
        <Section>
          <p role="alert" className="m-0 px-5 py-6 text-[13px] text-block-ink">
            {t("classification.loadError")}{" "}
            <button type="button" className="text-action underline" onClick={() => void list.refetch()}>
              {t("form.retry")}
            </button>
          </p>
        </Section>
      ) : rows.length === 0 ? (
        <Section>
          <div className="flex flex-col items-start gap-2 px-5 py-8">
            <p className="m-0 text-[14px] font-medium text-ink">{t("classification.emptyTitle")}</p>
            <p className="m-0 max-w-prose text-[13px] text-ink-4">{t("classification.emptyBody")}</p>
            {!readOnly && (
              <Button variant="primary" size="sm" icon={<IconPlus size={14} />} onClick={() => setEditing({ row: null })}>
                {t("classification.addCountry")}
              </Button>
            )}
          </div>
        </Section>
      ) : (
        <div className="grid gap-4 wide:grid-cols-2">
          {rows.map((c) => (
            <CountryCard key={c.country} c={c} product={p} readOnly={readOnly} onEdit={() => setEditing({ row: c })} />
          ))}
        </div>
      )}
      {editing && <ClassificationDialog product={p} row={editing.row} taken={rows.map((r) => r.country)} onClose={() => setEditing(null)} />}
    </div>
  );
}

function CountryCard({ c, product: p, readOnly, onEdit }: { c: ClassificationRead; product: ProductDetail; readOnly: boolean; onEdit: () => void }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const policy = c.export_policy;
  return (
    <section aria-label={countryName(c.country)} className="flex min-w-0 flex-col rounded-card border border-hairline bg-panel">
      <header className="flex items-center justify-between gap-2 border-b border-line-soft px-4 py-3 md:px-5">
        <div className="flex min-w-0 items-center gap-2">
          <Flag country={c.country} size={18} />
          <div className="flex min-w-0 flex-col">
            <h3 className="m-0 truncate text-[14px] font-semibold text-ink">{countryName(c.country)}</h3>
            <span className="text-[12px] text-ink-4">{t("classification.pack", { pack: c.pack.toUpperCase(), version: c.version })}</span>
          </div>
        </div>
        {!readOnly && (
          <Button size="sm" variant="ghost" icon={<IconEdit size={14} />} onClick={onEdit} aria-label={t("classification.editCountry", { country: countryName(c.country) })}>
            {t("classification.edit")}
          </Button>
        )}
      </header>
      <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 px-4 py-4 sm:grid-cols-2 md:px-5">
        <TariffFact label={t("classification.exportCode")} code={c.export_tariff} productHs={p.hs_code} />
        <TariffFact label={t("classification.importCode")} code={c.import_tariff} productHs={p.hs_code} />
      </dl>
      <div className="flex flex-col gap-2 border-t border-line-soft px-4 py-3 md:px-5">
        <div className="flex flex-wrap items-center gap-2">
          <span className="text-[12px] text-ink-4">{t("classification.exportPolicy")}</span>
          {policy?.policy ? <Pill tone={POLICY_TONE[policy.policy] ?? "neutral"}>{lt(`classification.policy.${policy.policy}`)}</Pill> : <NotStated />}
          {policy?.basis === "default" && <span className="text-[12px] text-ink-4">{t("classification.policyDefault")}</span>}
        </div>
        {policy?.conditions && <p className="m-0 text-[12.5px] text-ink-3">{policy.conditions}</p>}
        {policy?.source && <p className="m-0 [overflow-wrap:anywhere] text-[11.5px] text-ink-4">{t("classification.source", { source: policy.source })}</p>}
      </div>
      {c.incentive_rates.length > 0 && (
        <div className="border-t border-line-soft px-4 py-3 md:px-5">
          <h4 className="eyebrow m-0 mb-2">{t("classification.incentives")}</h4>
          <div className="-mx-1 overflow-x-auto" tabIndex={0} role="region" aria-label={t("classification.incentives")}>
            <table className="table-stack w-full min-w-[420px] border-collapse text-[12.5px]">
              <thead>
                <tr className="text-start text-ink-4">
                  <th className="px-1 py-1 text-start font-medium">{t("classification.programme")}</th>
                  <th className="px-1 py-1 text-end font-medium">{t("classification.rate")}</th>
                  <th className="px-1 py-1 text-end font-medium">{t("classification.cap")}</th>
                  <th className="px-1 py-1 text-start font-medium">{t("classification.validTo")}</th>
                  <th className="px-1 py-1 text-start font-medium">{t("classification.verified")}</th>
                </tr>
              </thead>
              <tbody>
                {c.incentive_rates.map((r) => (
                  <tr key={`${r.programme}-${r.valid_from}`} className="border-t border-line-soft">
                    <td data-stack="title" className="px-1 py-1.5 text-ink-2" title={r.programme_name}>
                      {r.programme_name ? r.programme_name.split(" (")[0] : r.programme.toUpperCase()}
                    </td>
                    <td data-label={t("classification.rate")} className="mono tabular px-1 py-1.5 text-end text-ink">{formatDecimal(r.rate_pct)}%</td>
                    <td data-label={t("classification.cap")} className="mono tabular px-1 py-1.5 text-end text-ink-3">{r.cap_amount ? `${formatDecimal(r.cap_amount)} ${r.cap_currency ?? ""}${r.cap_unit ? `/${unitLabel(r.cap_unit)}` : ""}` : "—"}</td>
                    <td data-label={t("classification.validTo")} className="px-1 py-1.5 text-ink-3">{r.valid_to ? formatDate(r.valid_to, { day: "numeric", month: "short", year: "numeric" }) : t("classification.open")}</td>
                    <td data-label={t("classification.verified")} className="px-1 py-1.5">{r.verified ? <Pill tone="ok">{t("classification.yes")}</Pill> : <Pill tone="warn">{t("classification.unverified")}</Pill>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      {(c.warnings.length > 0 || policy?.note) && (
        <ul className="m-0 flex list-none flex-col gap-1.5 border-t border-line-soft px-4 py-3 md:px-5">
          {c.warnings.map((w) => (
            <li key={w.code} className="flex gap-2 text-[12.5px] text-warn-ink">
              <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-warn" />
              {lt.has(`errors.${w.code}`) ? lt(`errors.${w.code}`, { country: countryName(c.country) }) : w.message}
            </li>
          ))}
          {policy?.note && (
            <li className="flex gap-2 text-[12.5px] text-ink-3">
              <span aria-hidden="true" className="mt-1.5 size-1.5 shrink-0 rounded-full bg-ink-5" />
              {policy.note}
            </li>
          )}
        </ul>
      )}
      {c.notes && <p className="m-0 border-t border-line-soft px-4 py-3 text-[12.5px] text-ink-3 md:px-5">{c.notes}</p>}
    </section>
  );
}

function TariffFact({ label, code, productHs }: { label: string; code: ClassificationRead["export_tariff"]; productHs: string | null }) {
  const t = useT("products");
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className="m-0 flex min-w-0 flex-col gap-0.5">
        {code ? (
          <>
            <span className="flex items-center gap-2">
              <span className="mono tabular text-[14px] text-ink">{code.formatted}</span>
              <span className="text-[11.5px] text-ink-4">{code.schedule}</span>
              {productHs && hs6Differs(code.code, productHs) && <Pill tone="warn">{t("classification.hs6Differs")}</Pill>}
            </span>
            {code.tariff_line && (
              <span className="line-clamp-2 text-[12.5px] text-ink-3" title={code.tariff_line.description}>
                {code.tariff_line.description}
                {code.tariff_line.unit ? ` · ${code.tariff_line.unit}` : ""}
              </span>
            )}
          </>
        ) : (
          <NotStated />
        )}
      </dd>
    </div>
  );
}

function ClassificationDialog({ product: p, row, taken, onClose }: { product: ProductDetail; row: ClassificationRead | null; taken: string[]; onClose: () => void }) {
  const t = useT("products");
  const issueText = useIssueText("products");
  const errorText = useApiErrorText("products");
  const fieldErrorsOf = useApiFieldErrors("products");
  const toast = useToast();
  const save = useSaveClassification(p.id);
  const [country, setCountry] = useState(row?.country ?? "");
  const [exportCode, setExportCode] = useState(row?.export_tariff?.code ?? "");
  const [importCode, setImportCode] = useState(row?.import_tariff?.code ?? "");
  const [notes, setNotes] = useState(row?.notes ?? "");
  const [server, setServer] = useState<Record<string, string>>({});
  const [formError, setFormError] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);

  const exportIssue = exportCode ? validateTariffCode(exportCode, "export_code") : null;
  const importIssue = importCode ? validateTariffCode(importCode, "import_code") : null;
  const countryError = !country ? t("classification.countryRequired") : !row && taken.includes(country) ? t("classification.countryTaken") : null;
  const changeCountry = (next: string) => {
    if (country === next) return;
    setCountry(next);
    setExportCode("");
    setImportCode("");
    setServer({});
    setFormError(null);
  };

  const invalid = (!exportCode && !importCode) || !!(exportIssue || importIssue || countryError);

  const submit = async () => {
    setServer({});
    setFormError(null);
    if (invalid) return;
    try {
      await save.mutateAsync({ country, body: { export_code: exportCode ? normalizeHs(exportCode) : null, import_code: importCode ? normalizeHs(importCode) : null, notes: notes || null }, version: row?.version ?? null });
      toast(row ? t("classification.saved", { country: countryName(country) }) : t("classification.created", { country: countryName(country) }), { tone: "ok" });
      onClose();
    } catch (err) {
      if (isConflictError(err)) {
        setConflict(true);
        return;
      }
      const fields = fieldErrorsOf(err);
      const details = (err as { problem?: { details?: { field?: string } } }).problem?.details;
      if (details?.field) fields[details.field] = errorText(err);
      setServer(fields);
      if (!Object.keys(fields).length) setFormError(errorText(err));
    }
  };

  return (
    <>
      <Dialog
        open
        onClose={onClose}
        title={row ? t("classification.editTitle", { country: countryName(row.country) }) : t("classification.addTitle")}
        description={t("classification.dialogHint")}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t("form.cancel")}
            </Button>
            <Button variant="primary" loading={save.isPending} disabled={invalid} onClick={() => void submit()}>
              {row ? t("classification.save") : t("classification.create")}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-4 px-5 py-4">
          {formError && (
            <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
              {formError}
            </p>
          )}
          {row ? (
            <div className="flex items-center gap-2 text-[13.5px] text-ink">
              <Flag country={row.country} size={16} />
              {countryName(row.country)}
            </div>
          ) : (
            <CountryPicker label={t("classification.country")} required value={country} onChange={changeCountry} error={country ? (countryError ?? undefined) : undefined} />
          )}
          <HSCodePicker key={`export-${country}`} label={t("classification.exportCode")} value={exportCode} onChange={(v) => setExportCode(normalizeHs(v))} country={country || undefined} error={(exportIssue ? issueText(exportIssue) : undefined) ?? server.export_code} hint={t("classification.codeHint")} />
          <HSCodePicker key={`import-${country}`} label={t("classification.importCode")} value={importCode} onChange={(v) => setImportCode(normalizeHs(v))} country={country || undefined} error={(importIssue ? issueText(importIssue) : undefined) ?? server.import_code} />
          <Textarea label={t("classification.notes")} value={notes} onChange={setNotes} maxLength={1000} optional />
        </div>
      </Dialog>
      {conflict && (
        <ConflictInline
          onReload={() => {
            setConflict(false);
            onClose();
          }}
        />
      )}
    </>
  );
}

/** The classification has no field-level merge: say it changed, reload. */
function ConflictInline({ onReload }: { onReload: () => void }) {
  const t = useT("products");
  return (
    <Dialog
      open
      onClose={onReload}
      className="max-md:mb-auto"
      title={t("classification.conflictTitle")}
      footer={
        <Button variant="primary" onClick={onReload}>
          {t("classification.conflictReload")}
        </Button>
      }
    >
      <p className="m-0 px-5 py-4 text-[13.5px] text-ink-2">{t("classification.conflictBody")}</p>
    </Dialog>
  );
}
