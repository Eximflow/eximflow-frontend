"use client";

// ORG-01 origin worksheet (focus page): agreement, price, bill of materials, live result, confirm.
import { useRouter } from "next/navigation";
import { useEffect, useMemo, useState } from "react";
import { ErrorPanel, FormSkeleton, NoAccess } from "@/components/patterns";
import { FocusBar } from "@/components/shell/focus-shell";
import { Button, Callout, CurrencyPicker, Dialog, minorUnits, NumberInput, Select, useToast } from "@/components/ui";
import { useLooseT, usePermSet } from "@/components/products/shared";
import { memberName, useMembers } from "@/lib/api/comments";
import { formatDate } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { acceptedBases, blankInputRow, changeAgreement, pairBody, pairOf, rowsReady, toInputs, toRows, trimDecimal, type InputRow, type OriginWorksheet, type PriceBasis, type TradingPair } from "@/lib/api/origin";
import { useConfirmOriginWorksheet, useOriginAgreements, useOriginWorksheet, useUpdateOriginWorksheet } from "@/lib/api/origin/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { useProduct } from "@/lib/api/products/hooks";
import { InputsGrid } from "./inputs-grid";
import { ResultPanel } from "./result-panel";
import { useOriginProblem, type OriginProblem } from "./shared";
import { BasisField, EditionNote, TradingPairFields, usePairBlock, type PairErrors } from "./trading-pair";

const AUTOSAVE_MS = 700;
const MIN_ROWS = 3;

interface Draft {
  agreement: string;
  basis: PriceBasis;
  price: string;
  currency: string;
  rows: InputRow[];
  pair: TradingPair;
  validFrom: string | null;
}

const padRows = (rows: InputRow[], currency: string): InputRow[] => {
  const out = [...rows];
  while (out.length < MIN_ROWS) out.push(blankInputRow(currency));
  return out;
};

const draftOf = (w: OriginWorksheet): Draft => ({ agreement: w.agreement_code, basis: w.price_basis, price: trimDecimal(w.price_amount), currency: w.price_currency, rows: padRows(toRows(w.inputs), w.price_currency), pair: pairOf(w), validFrom: w.valid_from });

/** What a save would send, normalised so the server's echo (4 decimals, upper-case) compares equal to the draft. */
function signature(d: Draft): string {
  return JSON.stringify([
    d.agreement,
    d.basis,
    Number(d.price) || 0,
    d.currency,
    d.pair.exporting,
    d.pair.importing,
    d.validFrom,
    toInputs(d.rows).map((i) => [i.description, i.hs_code, i.origin ?? "", Number(i.value), i.currency ?? ""]),
  ]);
}

export function OriginWorksheetScreen({ productId, worksheetId }: { productId: string; worksheetId: string }) {
  const t = useT("products");
  const { perms, ready } = usePermSet();
  const ws = useOriginWorksheet(worksheetId);
  const product = useProduct(productId);
  const w = ws.data;
  const back = `/products/${productId}?tab=origin`;
  return (
    <div data-screen="ORG-01" className="flex min-h-dvh flex-col bg-canvas">
      <FocusBar title={t("origin.screen.title")} subtitle={product.data ? t("origin.screen.subtitle", { sku: product.data.sku, name: product.data.name }) : undefined} doneHref={back} doneLabel={t("origin.screen.done")} />
      <main className="flex min-w-0 flex-1 flex-col">
        {ready && !perms.has("trade:read") ? (
          <NoAccess permission="trade:read" />
        ) : ws.error ? (
          <ErrorPanel error={ws.error} onRetry={() => void ws.refetch()} />
        ) : !w ? (
          <div className="p-4 md:p-6" aria-busy="true">
            <FormSkeleton />
          </div>
        ) : (
          <WorksheetBody key={w.id} worksheet={w} productId={productId} canWrite={perms.has("trade:write")} />
        )}
      </main>
    </div>
  );
}

function WorksheetBody({ worksheet: w, productId, canWrite }: { worksheet: OriginWorksheet; productId: string; canWrite: boolean }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const router = useRouter();
  const toast = useToast();
  const problemOf = useOriginProblem();
  const agreements = useOriginAgreements();
  const home = useWorkspace().data?.country;
  const update = useUpdateOriginWorksheet(w.id);
  const confirm = useConfirmOriginWorksheet(w.id);
  const [stored, setDraft] = useState<Draft>(() => draftOf(w));
  const agreementsList = agreements.data;
  const [editingLocked, setEditingLocked] = useState(false);
  const [confirming, setConfirming] = useState(false);
  const [error, setError] = useState<OriginProblem | null>(null);
  const [basisNote, setBasisNote] = useState<string | null>(null);
  const members = useMembers();
  const [failedKey, setFailedKey] = useState<string | null>(null);
  const [savedAt, setSavedAt] = useState<number | null>(null);

  // A stored worksheet whose basis the agreement no longer accepts is shown, and saved, with the basis it does accept.
  const storedAgreement = agreementsList?.find((a) => a.code === stored.agreement);
  const needBasis = storedAgreement && !acceptedBases(storedAgreement).includes(stored.basis) ? acceptedBases(storedAgreement)[0] : null;
  const draft: Draft = needBasis && canWrite ? { ...stored, basis: needBasis } : stored;
  const archived = !!w.archived_at;
  const readOnly = !canWrite || archived || (w.locked && !editingLocked);
  const dirty = signature(draft) !== signature(draftOf(w));
  const key = signature(draft);
  const scale = minorUnits(draft.currency);
  const picked = (agreements.data ?? []).find((a) => a.code === draft.agreement);
  const block = usePairBlock(picked, draft.pair);
  const errorCtx = () => ({ agreement: picked, productHs: w.hs_code, inputHs: (i: number) => toInputs(draft.rows)[i]?.hs_code, pair: draft.pair });
  const valid = !block.blocked && rowsReady(draft.rows) && Number(draft.price) > 0 && (draft.price.split(".")[1] ?? "").length <= scale;

  // A change saves itself once it has been still for a moment; a change that failed waits for the next edit.
  useEffect(() => {
    if (readOnly || !dirty || !valid || key === failedKey || update.isPending) return;
    const id = setTimeout(async () => {
      setError(null);
      try {
        const next = await update.mutateAsync({
          body: { agreement_code: draft.agreement, price_basis: draft.basis, price_amount: draft.price, price_currency: draft.currency, inputs: toInputs(draft.rows), ...pairBody(draft.pair), ...(draft.validFrom ? { valid_from: draft.validFrom } : {}) },
          version: w.version,
        });
        setFailedKey(null);
        setSavedAt(Date.now());
        if (next.id !== w.id) {
          toast(t("origin.locked.created", { n: next.revision_no }), { tone: "ok" });
          router.replace(`/products/${productId}/origin/${next.id}`);
        }
      } catch (err) {
        setFailedKey(key);
        setError(problemOf(err, errorCtx()));
      }
    }, AUTOSAVE_MS);
    return () => clearTimeout(id);
    // The timer restarts on every edit (key) and when a save settles; the rest is read when it fires.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [readOnly, dirty, valid, key, failedKey, update.isPending, w.version]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => e.preventDefault();
    window.addEventListener("beforeunload", warn);
    return () => window.removeEventListener("beforeunload", warn);
  }, [dirty]);

  const agreementOptions = useMemo(() => {
    const list = (agreements.data ?? []).map((a) => ({ value: a.code, label: a.name }));
    return list.some((o) => o.value === draft.agreement) ? list : [{ value: draft.agreement, label: w.agreement_name ?? draft.agreement }, ...list];
  }, [agreements.data, draft.agreement, w.agreement_name]);

  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setDraft((d) => ({ ...d, [k]: v }));
  const fieldErrors: PairErrors = error?.field ? { [error.field]: error.text } : {};
  const chooseAgreement = (code: string) => {
    const next = (agreements.data ?? []).find((a) => a.code === code);
    const r = changeAgreement(next, { basis: draft.basis, pair: draft.pair }, home ?? null);
    setDraft((d) => ({ ...d, agreement: code, basis: r.basis, pair: r.pair }));
    setBasisNote(r.basisChanged && next ? t("origin.pair.basisChanged", { basis: t(`origin.pair.basisWord.${r.basis}`), agreement: next.name }) : null);
    setError(null);
  };
  const busy = update.isPending || (dirty && valid && !error);
  const confirmedDate = w.confirmed_at ? formatDate(w.confirmed_at, { day: "numeric", month: "short", year: "numeric" }, "UTC") : "";
  const confirmedBy = memberName(members.data, w.decided_by);
  const ruleWarning = picked?.status === "to_verify" ? t("origin.dialog.toVerify", { name: picked.name }) : null;
  const canConfirm = canWrite && !w.locked && !archived && !dirty && w.result.status === "pass" && error?.code !== "origin_hs_edition_changed";

  const doConfirm = async () => {
    try {
      await confirm.mutateAsync({ version: w.version });
      toast(t("origin.confirm.done"), { tone: "ok" });
      setConfirming(false);
    } catch (err) {
      setConfirming(false);
      setError(problemOf(err, errorCtx()));
    }
  };

  return (
    <div className="mx-auto grid w-full max-w-[1400px] min-w-0 grid-cols-1 gap-4 p-4 md:p-6 lg:grid-cols-[minmax(0,1fr)_400px]">
      <div className="flex min-w-0 flex-col gap-4">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <span className="text-[12.5px] text-ink-4" role="status" aria-live="polite" data-testid="origin-save-state">
            {readOnly ? "" : update.isPending || busy ? t("origin.save.saving") : dirty && !valid ? t("origin.save.invalid") : savedAt ? t("origin.save.saved") : ""}
          </span>
          <span className="flex flex-wrap gap-2">
            {w.locked && !archived && canWrite && !editingLocked && (
              <Button variant="secondary" size="sm" onClick={() => setEditingLocked(true)}>
                {t("origin.locked.edit")}
              </Button>
            )}
            {canWrite && !w.locked && !archived && (
              <Button variant="primary" size="sm" disabled={!canConfirm} onClick={() => setConfirming(true)} title={w.result.status !== "pass" ? t("origin.confirm.needsPass") : dirty ? t("origin.confirm.unsaved") : undefined}>
                {t("origin.confirm.button")}
              </Button>
            )}
          </span>
        </div>

        {ruleWarning && <Callout tone="warn">{ruleWarning}</Callout>}
        {w.locked && !archived && (
          <Callout tone="info" title={confirmedBy ? t("origin.confirmedBy", { date: confirmedDate, name: confirmedBy }) : t("origin.locked.title", { date: confirmedDate })}>
            {editingLocked ? t("origin.locked.editing") : t("origin.locked.body")}
          </Callout>
        )}
        {archived && <Callout tone="warn">{t("origin.replaced")}</Callout>}
        {error && (
          <Callout
            tone={error.code === "origin_hs_edition_changed" ? "warn" : "block"}
            action={
              error.useBasis && !readOnly ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setDraft((d) => ({ ...d, basis: error.useBasis! }));
                    setError(null);
                    setFailedKey(null);
                  }}
                >
                  {t("origin.pair.useBasis", { basis: t(`origin.pair.basisWord.${error.useBasis}`) })}
                </Button>
              ) : error.code === "origin_input_currency_mismatch" && !readOnly ? (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => {
                    setDraft((d) => ({ ...d, rows: d.rows.map((r) => ({ ...r, currency: d.currency })) }));
                    setError(null);
                    setFailedKey(null);
                  }}
                >
                  {t("origin.useCurrency", { currency: draft.currency })}
                </Button>
              ) : undefined
            }
          >
            <span role="alert" data-testid="origin-error">
              {error.text}
            </span>
          </Callout>
        )}

        <section aria-label={t("origin.title")} className="grid grid-cols-1 gap-3 rounded-card border border-hairline bg-panel p-4 sm:grid-cols-2 md:p-5">
          <div className="flex min-w-0 flex-col gap-3 sm:col-span-2">
            <Select label={t("origin.fields.agreement")} value={draft.agreement} onChange={chooseAgreement} options={agreementOptions} disabled={readOnly} />
            <EditionNote agreement={picked} />
            <TradingPairFields agreement={picked} pair={draft.pair} onPair={(p) => { set("pair", p); setError(null); }} validFrom={draft.validFrom} onValidFrom={(d) => set("validFrom", d ?? w.valid_from)} validFromRequired disabled={readOnly} showRequired errors={fieldErrors} />
          </div>
          <div className="sm:col-span-2">
            <BasisField agreement={picked} basis={draft.basis} onBasis={(v) => set("basis", v)} disabled={readOnly} changedNote={basisNote ?? (needBasis && canWrite && picked ? t("origin.pair.basisChanged", { basis: t(`origin.pair.basisWord.${needBasis}`), agreement: picked.name }) : null)} />
          </div>
          <NumberInput label={t("origin.fields.price")} value={draft.price} onChange={(v) => set("price", v)} scale={scale} min="0" disabled={readOnly} />
          <CurrencyPicker label={t("origin.fields.currency")} value={draft.currency} onChange={(v) => set("currency", v)} disabled={readOnly} />
        </section>

        <section className="flex min-w-0 flex-col gap-2 rounded-card border border-hairline bg-panel p-4 md:p-5">
          <div className="flex flex-col gap-0.5">
            <h2 className="m-0 text-[14px] font-semibold text-ink">{t("origin.grid.title")}</h2>
            <p className="m-0 text-[12.5px] text-ink-4">{t("origin.grid.hint")}</p>
          </div>
          <InputsGrid rows={draft.rows} onChange={(rows) => set("rows", rows)} currency={draft.currency} readOnly={readOnly} />
        </section>
      </div>

      <aside className="min-w-0">
        <ResultPanel worksheet={w} busy={busy} stale={dirty} />
      </aside>

      {confirming && (
        <Dialog
          open
          onClose={() => setConfirming(false)}
          title={t("origin.confirm.title")}
          description={t("origin.confirm.body")}
          footer={
            <>
              <Button variant="ghost" onClick={() => setConfirming(false)}>
                {t("origin.confirm.cancel")}
              </Button>
              <Button variant="primary" loading={confirm.isPending} onClick={doConfirm}>
                {t("origin.confirm.yes")}
              </Button>
            </>
          }
        >
          {ruleWarning && <Callout tone="warn">{ruleWarning}</Callout>}
          <span className="sr-only">{lt(`origin.rules.${w.result.rule}`)}</span>
        </Dialog>
      )}
    </div>
  );
}
