"use client";

// QC-02 Certificate of analysis
import { useRouter } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useGenerateDocument } from "@/lib/api/documents/hooks";
import { stockKeys } from "@/lib/api/stock";
import { useMemo, useState } from "react";
import { ErrorPanel, FormSkeleton, StatusText } from "@/components/patterns";
import { Button, ButtonLink, Segmented, TextInput, useToast } from "@/components/ui";
import { FocusBar } from "@/components/shell/focus-shell";
import { useMediaQuery } from "@/components/patterns";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { getApiMode } from "@/lib/api/core/config";
import { coaRows, inspectedCoa, type CoaResult, type LotCoa, type LotDetail } from "@/lib/api/stock";
import { useLot, useLotCoa, useSaveLotCoa } from "@/lib/api/stock/hooks";
import { useMe } from "@/lib/api/me";
import { useProductSpecs } from "@/lib/api/products/hooks";
import { useApiErrorText, useLooseT, usePermSet, useToday } from "@/components/products/shared";
import type { ProductSpec } from "@/lib/api/products";
import { limitText } from "@/components/products/tabs/specs-tab";
import paper from "@/components/ui/documents/paper.module.css";

const VERDICT_TONE = { pass: "ok", fail: "block", missing: "warn", check: "info" } as const;

export function CoaScreen({ id }: { id: string }) {
  const t = useT("purchasing");
  const lot = useLot(id);
  const coa = useLotCoa(id);
  const l = lot.data;
  const c = coa.data;
  const error = lot.error ?? coa.error;
  return (
    <div data-screen="QC-02" className="flex min-h-dvh flex-col bg-canvas">
      <FocusBar title={l ? t("coaScreen.title", { lot: l.ref }) : t("coaScreen.titleLoading")} subtitle={l ? `${l.product_sku} · ${l.product_name}` : undefined} doneHref={`/stock/lots/${id}`} />
      <main className="flex min-w-0 flex-1 flex-col">
        {error ? <ErrorPanel error={error} onRetry={() => void (lot.error ? lot.refetch() : coa.refetch())} /> : !l || !c ? <div className="p-6"><FormSkeleton /></div> : <CoaBody lot={l} stored={c} />}
      </main>
    </div>
  );
}

function CoaBody({ lot: l, stored }: { lot: LotDetail; stored: LotCoa }) {
  const t = useT("purchasing");
  const lt = useLooseT("purchasing");
  const pt = useT("products");
  const toast = useToast();
  const today = useToday();
  // Below 1100 px the paper and the results don't both fit: one pane at a time.
  const narrow = useMediaQuery("(max-width: 1099px)");
  const errorText = useApiErrorText("purchasing");
  const { perms } = usePermSet();
  const me = useMe();
  // The HTTP certificate displays a completed inspection. Results are edited on the QC tab.
  const readOnly = getApiMode() === "http";
  const canWrite = perms.has("trade:write") && !readOnly;
  const check = stored.inspection?.product_id === l.product_id ? stored.inspection : undefined;
  const specs = useProductSpecs(check ? null : l.product_id);
  const update = useSaveLotCoa(l.id);
  const [results, setResults] = useState<CoaResult[]>(stored.results);
  const [pane, setPane] = useState<"data" | "preview">("data");
  const coa = useMemo(() => check ? inspectedCoa(check) : coaRows(specs.data ?? [], results), [check, specs.data, results]);
  const dirty = JSON.stringify(results) !== JSON.stringify(stored.results);
  const setResult = (spec: ProductSpec, raw: string) => {
    const numeric = !!(spec.min_value || spec.max_value);
    const clean = raw.trim();
    setResults((rs) => [...rs.filter((r) => r.spec_id !== spec.id), ...(clean ? [{ spec_id: spec.id, value: numeric ? clean.replace(",", ".") : null, text_value: numeric ? null : clean }] : [])]);
  };
  const save = async () => {
    try {
      await update.mutateAsync({ results });
      toast(t("coaScreen.saved"), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };
  const generate = async () => {
    try {
      // MOCK: the CoA template is the print module's; the lot keeps a reference to the generated document.
      await update.mutateAsync({ results, coa_document_id: `coa_${l.id}_${Date.now().toString(36)}` });
      toast(t("coaScreen.generated", { lot: l.ref }), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };

  // The PDF is built from the inspection snapshot, including any missing dates.
  const trace = readOnly && check ? check : l;
  const traceFields = [
    ["batch_number", t("coaScreen.batch")],
    ["manufactured_on", t("coaScreen.mfg")],
    ["expires_on", t("coaScreen.expiry")],
  ] as const;
  const differences = traceFields.filter(([key]) => (trace[key] ?? null) !== (l[key] ?? null));
  const warning = differences.length > 0 && (
    <aside role="status" className="mx-4 mt-3 rounded-md border p-3 text-sm text-warn-ink [overflow-wrap:anywhere]">
      <p>{t("coaScreen.traceWarning")}</p>
      {differences.map(([key,label]) => (
        <div key={key}>
          <strong>{label}</strong> · {t("coaScreen.stockSource")} <bdi>{l[key] ?? "—"}</bdi> · {t("coaScreen.checkSource")} <bdi>{trace[key] ?? "—"}</bdi>
        </div>
      ))}
    </aside>
  );
  const data = (
    <section className="flex min-w-0 flex-col gap-4 p-4 md:p-6">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex flex-col">
          <h2 className="m-0 text-[15px] font-semibold text-ink">{t("coaScreen.results")}</h2>
          <p className="m-0 text-[12.5px] text-ink-3">{readOnly ? <ButtonLink href={`/stock/lots/${l.id}?tab=qc`} size="sm" variant="link">{t("lot.inspections")}{check ? " · " + check.ref : ""}</ButtonLink> : t("coaScreen.resultsHint")}</p>
        </div>
        <StatusText tone={!coa.rows.length ? "warn" : coa.verdict === "pass" ? "ok" : coa.verdict === "fail" ? "block" : "warn"}>{lt(`coa.verdict${!coa.rows.length ? "Incomplete" : coa.verdict === "pass" ? "Pass" : coa.verdict === "fail" ? "Fail" : "Incomplete"}`)}</StatusText>
      </div>
      {check ? (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {coa.rows.map((row) => (
            <li key={row.spec_id} className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-hairline bg-panel px-3 py-2.5">
              <span className="flex flex-col text-[13.5px] font-medium">
                {row.parameter}
                <span className="text-[12px] text-ink-4">{row.limit.text}</span>
              </span>
              <span className="mono tabular text-[13px]">{row.result ?? "—"}</span>
              <StatusText tone={VERDICT_TONE[row.verdict]}>{lt(`coa.${row.verdict}`)}</StatusText>
            </li>
          ))}
        </ul>
      ) : specs.isLoading ? (
        <FormSkeleton />
      ) : (specs.data ?? []).length === 0 ? (
        <div className="rounded-card border border-dashed border-line px-4 py-6 text-[13px] text-ink-3">
          {t("coaScreen.noSpecs")}{" "}
          <ButtonLink href={`/products/${l.product_id}/specs`} size="sm" variant="link">
            {t("coaScreen.addSpecs")}
          </ButtonLink>
        </div>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-2 p-0">
          {[...(specs.data ?? [])]
            .sort((a, b) => a.position - b.position)
            .map((s) => {
              const row = coa.rows.find((r) => r.spec_id === s.id);
              const r = results.find((x) => x.spec_id === s.id);
              return (
                <li key={s.id} className="grid grid-cols-[minmax(0,1fr)_150px] items-start gap-3 rounded-card border border-hairline bg-panel px-3 py-2.5 sm:grid-cols-[minmax(0,1fr)_160px_120px]">
                  <span className="flex min-w-0 flex-col">
                    <span className="truncate text-[13.5px] font-medium text-ink">{s.parameter}</span>
                    <span className="truncate text-[12px] text-ink-4">
                      {limitText(s, pt)}
                      {s.method ? ` · ${s.method}` : ""}
                    </span>
                  </span>
                  <TextInput label={t("coaScreen.resultFor", { name: s.parameter })} labelHidden value={r?.value ?? r?.text_value ?? ""} onChange={(v) => setResult(s, v)} mono={!!(s.min_value || s.max_value)} inputMode={s.min_value || s.max_value ? "decimal" : "text"} disabled={!canWrite} placeholder={s.unit ?? ""} />
                  <span className="max-sm:col-span-2 sm:pt-2">{row && <StatusText tone={VERDICT_TONE[row.verdict]}>{lt(`coa.${row.verdict}`)}</StatusText>}</span>
                </li>
              );
            })}
        </ul>
      )}
      {readOnly && check?.id && (stored.coa_document_id ? (
        <ButtonLink href={`/documents/${stored.coa_document_id}`}>{t("coaScreen.hasCoa")}</ButtonLink>
      ) : perms.has("documents:write") && (check.outcome === "pass" || check.disposition === "accepted") ? (
        <GenerateCertificate inspectionId={check.id} lotId={l.id} />
      ) : null)}
      {canWrite && (
        <div className="flex flex-wrap items-center justify-end gap-2 border-t border-line-soft pt-3">
          {stored.coa_document_id && <span className="me-auto text-[12.5px] text-ok-ink">{t("coaScreen.hasCoa")}</span>}
          <Button variant="secondary" disabled={!dirty} loading={update.isPending && dirty} onClick={() => void save()}>
            {t("coaScreen.save")}
          </Button>
          <Button variant="primary" disabled={!coa.canGenerate} title={!coa.canGenerate ? t("coaScreen.cantGenerate") : undefined} onClick={() => void generate()}>
            {t("coaScreen.generate")}
          </Button>
        </div>
      )}
    </section>
  );

  const preview = (
    <section aria-label={t("coaScreen.preview")} className="flex min-w-0 justify-center bg-sunken p-4 md:p-8">
      <article className={`${paper.paper} w-full max-w-[680px] rounded-[4px] bg-paper p-8 text-(--paper-ink) shadow-lift ring-1 ring-black/5`}>
        <header className="flex items-start justify-between gap-4 border-b border-(--paper-line) pb-4">
          <div>
            <div className="text-[20px] font-semibold tracking-[-0.01em]">{t("coaScreen.paperTitle")}</div>
            <div className="mono mt-1 text-[12px] text-(--paper-ink-3)">{l.ref}</div>
          </div>
          <div className="text-end text-[12px] leading-5 text-(--paper-ink-3)">
            <div className="text-[14px] font-semibold text-(--paper-ink)">{me.data?.tenant.legal_name ?? me.data?.tenant.name ?? ""}</div>
            <div>{formatDate(`${today}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC")}</div>
          </div>
        </header>
        <dl className="m-0 grid grid-cols-2 gap-3 py-4 text-[12px]">
          {[
            [t("coaScreen.product"), `${l.product_name} (${l.product_sku})`],
            [t("coaScreen.batch"), trace.batch_number ?? "—"],
            [t("coaScreen.mfg"), trace.manufactured_on ? formatDate(`${trace.manufactured_on}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC") : "—"],
            [t("coaScreen.expiry"), trace.expires_on ? formatDate(`${trace.expires_on}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC") : "—"],
          ].map(([k, v]) => (
            <div key={k}>
              <dt className="text-[10.5px] uppercase tracking-[0.06em] text-(--paper-ink-3)">{k}</dt>
              <dd className="m-0">{v}</dd>
            </div>
          ))}
        </dl>
        <table className="w-full border-collapse text-[12px]">
          <thead>
            <tr className="border-b border-(--paper-line) text-start text-[10.5px] uppercase tracking-[0.05em] text-(--paper-ink-3)">
              <th className="py-1.5 text-start font-medium">{t("coaScreen.parameter")}</th>
              <th className="py-1.5 text-start font-medium">{t("coaScreen.method")}</th>
              <th className="py-1.5 text-start font-medium">{t("coaScreen.limit")}</th>
              <th className="py-1.5 text-end font-medium">{t("coaScreen.result")}</th>
            </tr>
          </thead>
          <tbody>
            {coa.rows.map((r) => (
              <tr key={r.spec_id} className="border-b border-(--paper-line)">
                <td className="py-1.5">{r.parameter}</td>
                <td className="py-1.5 text-(--paper-ink-3)">{r.method ?? "—"}</td>
                <td className="py-1.5">{r.limit.min && r.limit.max ? `${r.limit.min} – ${r.limit.max}` : r.limit.min ? `≥ ${r.limit.min}` : r.limit.max ? `≤ ${r.limit.max}` : r.limit.text}{r.unit ? ` ${r.unit}` : ""}</td>
                <td className={`py-1.5 text-end font-medium ${r.verdict === "fail" ? "underline decoration-2 underline-offset-2" : ""}`}>{r.result ?? "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <p className="mb-0 mt-5 text-[12px]">{!coa.rows.length || coa.verdict === "incomplete" ? t("coa.verdictIncomplete") : coa.verdict === "pass" ? t("coaScreen.conforms") : t("coaScreen.notConforms")}</p>
      </article>
    </section>
  );

  return narrow ? (
    <div className="flex flex-col">
      <div className="sticky top-14 z-10 border-b border-line bg-panel px-4 py-2">
        <Segmented label={t("coaScreen.pane")} value={pane} onChange={setPane} items={[{ key: "data", label: t("coaScreen.data") }, { key: "preview", label: t("coaScreen.preview") }]} />
      </div>
      {warning}
      {pane === "data" ? data : preview}
    </div>
  ) : (
    <div className="grid min-h-0 flex-1 grid-cols-[minmax(380px,520px)_minmax(0,1fr)]">
      <div className="min-w-0 border-e border-line bg-canvas">{warning}{data}</div>
      {preview}
    </div>
  );
}

function GenerateCertificate({ inspectionId, lotId }: { inspectionId: string; lotId: string }) {
  const t = useT("purchasing");
  const router = useRouter();
  const qc = useQueryClient();
  const generate = useGenerateDocument();
  const toast = useToast();
  const errorText = useApiErrorText("purchasing");
  const draft = async () => {
    try {
      const result = await generate.mutateAsync({ type: "COA", inspection_id: inspectionId, ai_assist: false });
      void qc.invalidateQueries({ queryKey: stockKeys.coa(lotId) });
      router.push(`/documents/${result.document_id}`);
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };
  return <Button variant="primary" loading={generate.isPending} onClick={draft}>{t("coaScreen.generate")}</Button>;
}
