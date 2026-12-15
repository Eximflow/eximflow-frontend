// SHP-20 DG declaration
"use client";

import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useAiFeature } from "@/lib/api/me";
import { usePermission } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import { useShipmentFacts, type ShipmentFacts } from "@/lib/api/shipment-ops/facts";
import { formatContainerNumber, useContainers } from "@/lib/api/containers";
import { ApiError } from "@/lib/api/core/errors";
import { dgDescription, dgMissing, grossByClass, useDgDeclaration, useFinalizeDgDeclaration, useSaveDgDeclaration, validateDgDeclaration, validateDgLine, type DgDeclaration, type DgDeclarationLine, type DgDeclarationWrite, type DgIssue } from "@/lib/api/dg";
import { FocusBar, type SaveState } from "@/components/shell/focus-shell";
import { useShortcut } from "@/components/shell/shortcuts";
import { ErrorPanel, FormSkeleton } from "@/components/patterns";
import { AiLabel } from "@/components/ai";
import { Button, Callout, Countdown, EmptyState, NumberInput, Select, Switch, TextInput, Textarea, useToast } from "@/components/ui";
import { errorCode, useOpsErrorText, useOpsT, type OpsT, qty, useOpsCanWrite, isShipmentClosed, ClosedNotice } from "./shared";
import { ReviseDialog } from "./packing-list-screen";
import { useCutoffs } from "./use-cutoffs";

type LineEdit = Pick<DgDeclarationLine, "line_id" | "technical_name" | "limited_quantity" | "net_quantity" | "net_quantity_unit">;
type Head = Pick<DgDeclaration, "emergency_contact_name" | "emergency_contact_phone" | "signatory_name" | "signatory_position" | "place_of_signing" | "packing_certificate_name" | "additional_information">;
const HEAD_KEYS = ["emergency_contact_name", "emergency_contact_phone", "signatory_name", "signatory_position", "place_of_signing", "packing_certificate_name", "additional_information"] as const;

function issueText(t: OpsT, i: DgIssue): string {
  if (i.code === "line") return t("dgForm.lineIssues", { line: i.line_no, issues: i.issues.map((x) => t(`dgForm.lineIssue.${x}`)).join(" ") });
  return t(`dgForm.issue.${i.code}`);
}

/** "emergency_contact_phone" → its label; "lines.1.technical_name" → "Technical name for line 1 (N.O.S.)". */
function missingText(t: OpsT, key: string): string {
  const line = /^lines\.(\d+)\.technical_name$/.exec(key);
  if (line) return t("dgForm.missingTechnical", { line: line[1] });
  const header = ["emergency_contact_name", "emergency_contact_phone", "signatory_name", "place_of_signing"] as const;
  return (header as readonly string[]).includes(key) ? t(`dgForm.missing.${key as (typeof header)[number]}`) : t("dgForm.missingOther");
}

const isStaleError = (e: unknown): boolean => e instanceof ApiError && e.status === 412;

function NoDg({ t }: { t: OpsT }) {
  return (
    <section className="rounded-card border border-hairline bg-panel shadow-raise">
      <EmptyState title={t("dg.noDangerousGoods")} drawing="doc" action={<Link href="/products" className="text-[13.5px] font-medium text-action">{t("dgForm.productsLink")}</Link>}>
        {t("dgForm.noDgBody")}
      </EmptyState>
    </section>
  );
}

export function DgDeclarationScreen({ refId }: { refId: string }) {
  const t = useOpsT();
  const facts = useShipmentFacts(refId);
  if (facts.data) return <Dg facts={facts.data} />;
  return (
    <>
      <FocusBar title={t("dg.titleFor", { ref: refId })} doneHref={`/shipments/${refId}/booking`} />
      <main className="mx-auto w-full max-w-[1280px] px-4 py-5 md:px-6">{facts.error ? <ErrorPanel error={facts.error} onRetry={() => facts.refetch()} /> : <FormSkeleton />}</main>
    </>
  );
}

function Dg({ facts }: { facts: ShipmentFacts }) {
  const t = useOpsT();
  const toast = useToast();
  const router = useRouter();
  const errorText = useOpsErrorText();
  const canWrite = useOpsCanWrite(facts);
  const canDraft = usePermission("documents:write") && !isShipmentClosed(facts);
  const ai = useAiFeature("document_check");
  const q = useDgDeclaration(facts.id);
  const containers = useContainers(facts.id);
  const save = useSaveDgDeclaration(facts.id);
  const finalize = useFinalizeDgDeclaration(facts.id);
  const { views } = useCutoffs(facts);
  const dgCutoff = views.find((v) => v.kind === "dg");
  const [headEdits, setHeadEdits] = useState<Partial<Head>>({});
  const [lineEdits, setLineEdits] = useState<Record<string, Partial<LineEdit>>>({});
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [stale, setStale] = useState(false);
  const [revising, setRevising] = useState(false);
  const [sds, setSds] = useState<string[] | null>(null);
  const timer = useRef<number | undefined>(undefined);
  const d = q.data;
  // Server values with the person's unsaved edits on top.
  const head: Head | null = d ? { ...(Object.fromEntries(HEAD_KEYS.map((k) => [k, d[k]])) as Head), ...headEdits } : null;
  const dirty = Object.keys(headEdits).length > 0 || Object.keys(lineEdits).length > 0;

  const final = d?.status === "final";
  const readOnly = !canWrite || final;
  const merged: DgDeclaration | null = d && head ? { ...d, ...head, lines: d.lines.map((l) => ({ ...l, ...(lineEdits[l.line_id] ?? {}) })) } : null;
  const fcl = facts.is_fcl && facts.mode === "sea";
  // Header issues (contact, signatory, place) are the `missing` checklist; the list below keeps the line checks.
  const issues = merged ? validateDgDeclaration(merged, { fcl }).filter((i) => i.code === "line" || i.code === "no_dg_lines") : [];
  // The server's `missing` for what is saved; recomputed from the same rule while there are unsaved edits.
  const missing = (merged ? (dirty ? dgMissing(merged) : merged.missing) : []);
  const numbers = useMemo(() => Object.fromEntries((containers.data ?? []).map((c) => [c.id, c.container_number ? formatContainerNumber(c.container_number) : t("containers.unnumberedOne")])), [containers.data, t]);

  const persist = async (extra: Partial<DgDeclarationWrite> = {}) => {
    if (!merged || !head) return false;
    const sentHead = { ...headEdits };
    const sentLines = JSON.stringify(lineEdits);
    const body: DgDeclarationWrite = {
      ...head,
      lines: merged.lines.map((l) => ({ line_id: l.line_id, technical_name: l.technical_name, limited_quantity: l.limited_quantity, net_quantity: l.net_quantity, net_quantity_unit: l.net_quantity_unit })),
      ...extra,
    };
    setSaveError(null);
    setStale(false);
    try {
      await save.mutateAsync({ body });
      setHeadEdits((e) => Object.fromEntries(Object.entries(e).filter(([k, x]) => x !== (sentHead as Record<string, unknown>)[k])) as Partial<Head>);
      setLineEdits((e) => (JSON.stringify(e) === sentLines ? {} : e));
      setSaved(true);
      return true;
    } catch (e) {
      if (isStaleError(e)) setStale(true);
      else setSaveError(errorText(e));
      return false;
    }
  };

  useEffect(() => {
    if (!dirty || readOnly) return;
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => void persist(), 1200);
    return () => window.clearTimeout(timer.current);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [headEdits, lineEdits]);

  const setH = <K extends keyof Head>(k: K, v: Head[K]) => setHeadEdits((p) => ({ ...p, [k]: v }));
  const setL = (id: string, patch: Partial<LineEdit>) => setLineEdits((p) => ({ ...p, [id]: { ...p[id], ...patch } }));

  const doFinalize = async () => {
    if (dirty && !(await persist())) return;
    try {
      const r = await finalize.mutateAsync();
      toast(t("dgForm.finalized", { number: r.generated.doc_number ?? "" }), {
        tone: "ok",
        description: t("dgForm.awaitingApproval"),
        action: r.declaration.approval_id ? { label: t("packingForm.openApprovals"), onClick: () => router.push(`/approvals?id=${r.declaration.approval_id}`) } : undefined,
      });
    } catch (e) {
      if (errorCode(e) === "dg_declaration_incomplete") void q.refetch();
      else toast(errorText(e), { tone: "block" });
    }
  };

  useShortcut(canWrite && !final ? { id: "dg-save", keys: "mod+s", group: "records", label: t("shortcuts.save"), allowInInput: true, run: (e) => (e.preventDefault(), void persist()) } : null);

  const saveState: SaveState = save.isPending ? { status: "saving" } : saveError ? { status: "error", retry: () => void persist() } : dirty ? { status: "dirty" } : saved && d ? { status: "saved", at: Date.parse(d.updated_at) } : { status: "idle" };
  const shown = issues;
  const reload = async () => {
    setHeadEdits({});
    setLineEdits({});
    setStale(false);
    await q.refetch();
  };
  const emptyState = q.error ? errorCode(q.error) === "no_dg_lines" : false;
  const blocked = missing.length > 0 || issues.length > 0;

  return (
    <>
      <FocusBar
        title={t("dg.titleFor", { ref: facts.ref })}
        subtitle={facts.customer_name}
        save={canWrite && !final ? saveState : undefined}
        doneHref={`/shipments/${facts.ref}/booking`}
        actions={
          d && d.lines.length > 0 && canWrite ? (
            final ? (
              <Button size="sm" variant="secondary" onClick={() => setRevising(true)}>
                {t("dgForm.revise")}
              </Button>
            ) : canDraft ? (
              <Button size="sm" variant="primary" onClick={doFinalize} loading={finalize.isPending} disabled={blocked} className="max-md:hidden">
                {t("dgForm.finalize")}
              </Button>
            ) : null
          ) : undefined
        }
      />
      <main data-screen="SHP-20" className="mx-auto flex w-full max-w-[1280px] flex-col gap-5 px-4 pb-32 pt-5 md:px-6 md:pb-10">
        <ClosedNotice facts={facts} />
        {!d || !merged ? (
          q.error && !emptyState ? <ErrorPanel error={q.error} onRetry={() => q.refetch()} /> : emptyState ? <NoDg t={t} /> : <FormSkeleton />
        ) : d.lines.length === 0 ? (
          <section className="rounded-card border border-hairline bg-panel shadow-raise">
            <EmptyState title={t("dg.noDangerousGoods")} drawing="doc" action={<Link href="/products" className="text-[13.5px] font-medium text-action">{t("dgForm.productsLink")}</Link>}>
              {t("dgForm.noDgBody")}
            </EmptyState>
          </section>
        ) : (
          <>
            <header className="flex flex-wrap items-center justify-between gap-3 rounded-card border border-hairline bg-panel px-4 py-3 shadow-raise md:px-5">
              <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
                <span className={cn("inline-flex items-center gap-1.5 font-medium", final ? "text-ok-ink" : "text-ink")}>
                  <span className={cn("size-1.5 rounded-full", final ? "bg-ok" : "bg-action")} aria-hidden="true" />
                  {final ? t("dgForm.final", { number: d.doc_number ?? "" }) : t("dgForm.draft")}
                </span>
                {grossByClass(merged.lines).map((c) => (
                  <span key={c.imdg_class} className="text-ink-3">
                    {t("dgForm.classTotal", { cls: c.imdg_class, gross: qty({ value: c.gross_kg, unit: "KGM" }) })}
                  </span>
                ))}
              </div>
              {dgCutoff?.at && (
                <span className="flex items-center gap-2 text-[12.5px] text-ink-4">
                  {t("cutoff.dg")}
                  {dgCutoff.done ? <span className="font-medium text-ok-ink">{t("cutoff.done")}</span> : <Countdown to={dgCutoff.at} placeTimeZone={facts.pol.timezone} placeLabel={facts.pol.name} />}
                </span>
              )}
            </header>

            {final && <Callout tone="ok" title={t("dgForm.finalTitle")}>{t("dgForm.finalBody")}</Callout>}
            {saveError && <Callout tone="block">{saveError}</Callout>}
            {stale && (
              <Callout tone="warn" title={t("dgForm.staleTitle")} action={<Button size="sm" variant="secondary" onClick={() => void reload()}>{t("dgForm.reload")}</Button>}>
                {t("dgForm.staleBody")}
              </Callout>
            )}

            <div className="grid items-start gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
              <div className="flex min-w-0 flex-col gap-4">
                {merged.lines.map((l) => {
                  const li = validateDgLine(l, { fcl });
                  return (
                    <section key={l.line_id} aria-labelledby={`dg-${l.line_id}`} className="rounded-card border border-hairline bg-panel p-4 shadow-raise md:p-5" data-testid="dg-line">
                      <div className="mb-3 flex flex-wrap items-start justify-between gap-2">
                        <h2 id={`dg-${l.line_id}`} className="m-0 text-[12px] font-medium text-ink-4">
                          {t("dgForm.lineTitle", { line: l.line_no })}
                        </h2>
                        {l.marine_pollutant && <span className="rounded-chip bg-warn-tint px-1.5 py-0.5 text-[12px] font-medium text-warn-ink">{t("dgForm.marinePollutant")}</span>}
                      </div>
                      <p className="mono m-0 mb-4 rounded-control border border-hairline bg-subtle px-3 py-2.5 text-[13.5px] font-medium leading-6 text-ink" data-testid="dg-description">
                        {dgDescription(l)}
                      </p>
                      <dl className="m-0 mb-4 grid grid-cols-2 gap-x-5 gap-y-3 text-[13px] sm:grid-cols-4">
                        <Item label={t("dgForm.packages")} value={`${l.packages_count} ${l.package_type ?? ""}`.trim()} />
                        <Item label={t("dgForm.gross")} value={l.gross_weight_kg ? qty({ value: l.gross_weight_kg, unit: "KGM" }) : null} />
                        <Item label={t("dgForm.ems")} value={l.ems} mono />
                        <Item
                          label={t("dgForm.containers")}
                          value={
                            l.container_ids.some((id) => numbers[id]) ? (
                              <span className="flex flex-col gap-0.5">
                                {l.container_ids.filter((id) => numbers[id]).map((id) => (
                                  <span key={id} className="whitespace-nowrap">
                                    {numbers[id]}
                                  </span>
                                ))}
                              </span>
                            ) : null
                          }
                          mono
                        />
                      </dl>
                      <div className="grid gap-4 sm:grid-cols-2">
                        {/N\.?O\.?S\.?/i.test(l.proper_shipping_name) || l.technical_name ? (
                          <TextInput label={t("dgForm.technicalName")} value={l.technical_name ?? ""} onChange={(x) => setL(l.line_id, { technical_name: x || null })} disabled={readOnly} required={/N\.?O\.?S\.?/i.test(l.proper_shipping_name)} error={li.includes("nos_technical_name") ? t("dgForm.lineIssue.nos_technical_name") : undefined} />
                        ) : null}
                        <div className="grid grid-cols-[minmax(0,1fr)_96px] items-end gap-2">
                          <NumberInput label={t("dgForm.netQuantity")} value={l.net_quantity ?? ""} onChange={(x) => setL(l.line_id, { net_quantity: x || null, net_quantity_unit: l.net_quantity_unit ?? (x ? "KGM" : null) })} scale={4} min="0" disabled={readOnly} error={li.includes("net_quantity_required") ? t("dgForm.lineIssue.net_quantity_required") : undefined} />
                          <Select label={t("dgForm.unit")} labelHidden value={l.net_quantity_unit ?? "KGM"} onChange={(x) => setL(l.line_id, { net_quantity_unit: x })} options={["KGM", "LTR", "TNE", "MTQ"].map((u) => ({ value: u, label: u }))} disabled={readOnly} />
                        </div>
                        <Switch checked={l.limited_quantity} onChange={(x) => setL(l.line_id, { limited_quantity: x })} label={t("dgForm.limitedQuantity")} description={t("dgForm.limitedHelp")} disabled={readOnly} />
                      </div>
                      {li.filter((x) => x !== "nos_technical_name" && x !== "net_quantity_required").length > 0 && (
                        <p className="m-0 mt-3 text-[12.5px] text-block-ink">
                          {li.filter((x) => x !== "nos_technical_name" && x !== "net_quantity_required").map((x) => t(`dgForm.lineIssue.${x}`)).join(" ")}{" "}
                          {l.product_id && (
                            <Link href={`/products/${l.product_id}?tab=dg`} className="font-medium text-action">
                              {t("dgForm.fixProduct")}
                            </Link>
                          )}
                        </p>
                      )}
                    </section>
                  );
                })}

                <section className="rounded-card border border-hairline bg-panel p-4 shadow-raise md:p-5">
                  <h2 className="m-0 mb-4 text-heading font-semibold">{t("dgForm.declarant")}</h2>
                  <div className="grid gap-4 sm:grid-cols-2">
                    <TextInput label={t("dgForm.emergencyName")} value={head!.emergency_contact_name ?? ""} onChange={(x) => setH("emergency_contact_name", x || null)} disabled={readOnly} required />
                    <TextInput label={t("dgForm.emergencyPhone")} value={head!.emergency_contact_phone ?? ""} onChange={(x) => setH("emergency_contact_phone", x || null)} disabled={readOnly} required type="tel" hint={t("dgForm.emergencyHint")} />
                    <TextInput label={t("dgForm.signatory")} value={head!.signatory_name ?? ""} onChange={(x) => setH("signatory_name", x || null)} disabled={readOnly} required autoComplete="name" />
                    <TextInput label={t("dgForm.position")} value={head!.signatory_position ?? ""} onChange={(x) => setH("signatory_position", x || null)} disabled={readOnly} optional />
                    <TextInput label={t("dgForm.place")} value={head!.place_of_signing ?? ""} onChange={(x) => setH("place_of_signing", x || null)} disabled={readOnly} required />
                    <TextInput label={t("dgForm.packingCertificate")} value={head!.packing_certificate_name ?? ""} onChange={(x) => setH("packing_certificate_name", x || null)} disabled={readOnly} optional hint={t("dgForm.packingCertificateHint")} />
                  </div>
                  <div className="mt-4">
                    <Textarea label={t("dgForm.additional")} value={head!.additional_information ?? ""} onChange={(x) => setH("additional_information", x || null)} rows={3} disabled={readOnly} optional />
                  </div>
                </section>
              </div>

              <aside className="flex min-w-0 flex-col gap-4 max-lg:order-first lg:sticky lg:top-16">
                {!final && missing.length > 0 && (
                  <section aria-labelledby="dg-missing" className="rounded-card border border-hairline bg-panel p-4 shadow-raise" data-testid="dg-missing">
                    <h2 id="dg-missing" className="m-0 mb-3 text-heading font-semibold">
                      {t("dgForm.missingTitle")}
                    </h2>
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {missing.map((k) => (
                        <li key={k} className="flex gap-2 text-[13px] text-block-ink">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-block" aria-hidden="true" />
                          {missingText(t, k)}
                        </li>
                      ))}
                    </ul>
                  </section>
                )}
                <section aria-labelledby="dg-issues" className="rounded-card border border-hairline bg-panel p-4 shadow-raise" data-testid="dg-issues">
                  <h2 id="dg-issues" className="m-0 mb-3 text-heading font-semibold">
                    {t("dgForm.issuesTitle")}
                  </h2>
                  {shown.length ? (
                    <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
                      {shown.map((i, n) => (
                        <li key={`${i.code}-${n}`} className="flex gap-2 text-[13px] text-block-ink">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-block" aria-hidden="true" />
                          {issueText(t, i)}
                        </li>
                      ))}
                    </ul>
                  ) : (
                    <p className="m-0 text-[13px] text-ok-ink">{final ? t("dgForm.finalShort") : t("dgForm.ready")}</p>
                  )}
                </section>
                {ai.enabled && (
                  <section className="rounded-card border border-hairline bg-panel p-4 shadow-raise">
                    {sds === null ? (
                      <div className="flex flex-col items-start gap-2.5">
                      <p className="m-0 text-[12.5px] leading-5 text-ink-3">{t("dgForm.sdsHelp")}</p>
                      <Button size="sm" variant="ai" onClick={() => setSds(merged.lines.map((l) => t("dgForm.sdsMatch", { un: l.un_number, cls: l.imdg_class, pg: l.packing_group ?? "–" })))}>
                        {t("dgForm.checkSds")}
                      </Button>
                      </div>
                    ) : (
                      <div className="flex flex-col gap-2" role="status">
                        <AiLabel>{t("dgForm.sdsResult")}</AiLabel>
                        {sds.map((x) => (
                          <p key={x} className="m-0 text-[13px] text-ink-2">
                            {x}
                          </p>
                        ))}
                      </div>
                    )}
                  </section>
                )}
              </aside>
            </div>

            {canWrite && canDraft && !final && (
              <div className="fixed inset-x-0 bottom-0 z-30 border-t border-line bg-panel/90 px-4 pb-[max(12px,env(safe-area-inset-bottom))] pt-3 backdrop-blur-xl md:hidden">
                <Button variant="primary" className="h-11 w-full" onClick={doFinalize} loading={finalize.isPending} disabled={blocked}>
                  {t("dgForm.finalize")}
                </Button>
              </div>
            )}
          </>
        )}
      </main>
      {revising && (
        <ReviseDialog
          title={t("dgForm.reviseTitle")}
          body={t("dgForm.reviseBody")}
          busy={save.isPending}
          onClose={() => setRevising(false)}
          onRevise={async (reason) => {
            if (reason.trim().length < 5) {
              toast(t("dgForm.reasonTooShort"), { tone: "block" });
              return;
            }
            if (await persist({ revision_reason: reason })) {
              toast(t("dgForm.revised"), { tone: "ok" });
              setRevising(false);
            }
          }}
        />
      )}
    </>
  );
}

function Item({ label, value, mono }: { label: string; value: ReactNode; mono?: boolean }) {
  const t = useOpsT();
  return (
    <div className="flex min-w-0 flex-col gap-0.5">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className={cn("m-0 break-words", mono && "mono", !value && "text-ink-4")}>{value || t("si.notYet")}</dd>
    </div>
  );
}
