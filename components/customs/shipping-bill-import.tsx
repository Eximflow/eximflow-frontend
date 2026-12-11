"use client";

// CUS-02 Declarations tab · CUS-04 declaration form · DOC-05: import the filed shipping bill. The person uploads the
// filed bill, document reading reads it (or they type the fields on DOC-05 with AI off), and EximFlow proposes the
// export declaration: each value with where it was read, what wasn't read, the pack's checks and the mismatches with
// the invoice. Nothing is recorded until the person saves the normal declaration form; nothing is filed with customs.
import Link from "next/link";
import { useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { useAiFeature } from "@/lib/api/me/ai-features";
import { AiLabel } from "@/components/ai";
import { Badge, Button, ButtonLink, Callout, Drawer, FileDrop, Skeleton } from "@/components/ui";
import { countryName } from "@/components/ui/display";
import { DateText } from "@/components/patterns";
import { IconPlus } from "@/components/ui/icons";
import { formatMoney } from "@/lib/format";
import { useExtraction, useUploadDocument } from "@/lib/api/documents/hooks";
import {
  EXPORT_DECLARATION_DOCUMENT_TYPE,
  lineSourceOf,
  documentName,
  proposalChangeCount,
  rememberUpload,
  uploadShipmentId,
  sourceChecked,
  sourceOf,
  useCustomsDeclaration,
  useDeclarationTypes,
  useProposeDeclaration,
  useUploadedDeclarations,
  type Declaration,
  type DeclarationPrefill,
  type DeclarationProposal,
  type DeclarationProposalMismatch,
  type DeclarationProposalSource,
  type DeclarationType,
  type UploadedShippingBill,
} from "@/lib/api/customs";
import { useShipmentInfo } from "@/lib/api/customs/lookup";
import { DeclarationEditor } from "./declaration-editor";
import { errorCode } from "./shared";

const READING = new Set(["queued", "running"]);
const UNREADABLE = new Set(["failed", "skipped"]);
/** Asking again while the server still reads the file: 1.5 s, doubling to 30 s, for about two minutes. */
const RETRY_FIRST_MS = 1_500;
const RETRY_MAX_MS = 30_000;
const RETRY_GIVE_UP_MS = 120_000;
const KNOWN_ERRORS = new Set(["document_not_export_declaration", "document_without_shipment", "no_export_declaration_type"]);
const MAX_BYTES = 25 * 1024 * 1024;

type Translate = ReturnType<typeof useT<"customs">>;

/** The "Import filed shipping bill" action of the Declarations tab: only for export shipments whose origin pack has an export declaration type. */
export function ShippingBillImport({ shipmentId }: { shipmentId: string }) {
  const t = useT("customs");
  const canPropose = usePermission("trade:write");
  const canUpload = usePermission("documents:write");
  const canWrite = canPropose && canUpload;
  const shipment = useShipmentInfo(shipmentId);
  const origin = shipment.data?.direction === "export" ? shipment.data.originCountry : null;
  const types = useDeclarationTypes({ country: origin ?? undefined, direction: "export" }, { enabled: !!origin });
  if (!canWrite || !origin || !(types.data?.length ?? 0)) return null;
  return <ImportFlow shipmentId={shipmentId} types={types.data ?? []} label={t("sbImport.action", { doc: documentName(types.data![0]!.name) })} />;
}

function ImportFlow({ shipmentId, types, label }: { shipmentId: string; types: DeclarationType[]; label: string }) {
  const t = useT("customs");
  const errorText = useErrorText();
  const client = useQueryClient();
  const ai = useAiFeature("document_reading");
  const shipment = useShipmentInfo(shipmentId);
  const upload = useUploadDocument();
  const propose = useProposeDeclaration();

  const [open, setOpen] = useState(false);
  const [fileName, setFileName] = useState<string | null>(null);
  const [documentId, setDocumentId] = useState<string | null>(null);
  const [uploadError, setUploadError] = useState<string | null>(null);
  const [proposal, setProposal] = useState<DeclarationProposal | null>(null);
  const [proposeError, setProposeError] = useState<{ code?: string; text: string } | null>(null);
  const [waiting, setWaiting] = useState(false);
  const [stale, setStale] = useState(false);
  const [recording, setRecording] = useState(false);
  const [recorded, setRecorded] = useState<Declaration | null>(null);
  const uploaded = useUploadedDeclarations(shipmentId, open && !documentId);
  const proposedFor = useRef<string | null>(null);
  const uploadToken = useRef(0);
  const attempts = useRef({ count: 0, since: 0 });

  const extraction = useExtraction(documentId, { enabled: !!documentId && ai.enabled });
  const reading = !!documentId && ai.enabled && (!extraction.data ? extraction.isPending : READING.has(extraction.data.status));
  const type = types.find((x) => x.code === proposal?.type_code) ?? types[0] ?? null;
  const doc = documentName(type?.name ?? "");
  const docRaw = type?.name ?? "";
  const unreadable = !!documentId && ai.enabled && !!extraction.data && UNREADABLE.has(extraction.data.status);
  const needsTyping = !!documentId && (!ai.enabled && !ai.loading ? true : unreadable);

  const existing = useCustomsDeclaration(proposal?.action === "update" ? proposal.existing_declaration_id : null);

  const retryTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const stopRetry = () => {
    if (retryTimer.current) clearTimeout(retryTimer.current);
    retryTimer.current = null;
  };
  useEffect(() => stopRetry, []);

  const runProposal = (id: string) => {
    propose.mutate(id, {
      onSuccess: (p) => {
        setWaiting(false);
        setProposal(p);
      },
      onError: (err) => {
        const code = errorCode(err);
        if (code === "document_reading") {
          // The server still says it is being read: keep waiting and ask again, backing off, for about two minutes.
          const a = attempts.current;
          if (a.count === 0) a.since = Date.now();
          if (Date.now() - a.since > RETRY_GIVE_UP_MS) {
            setWaiting(false);
            setProposeError({ code, text: t("sbImport.stillReading", { doc }) });
            return;
          }
          setWaiting(true);
          stopRetry();
          retryTimer.current = setTimeout(() => runProposal(id), Math.min(RETRY_FIRST_MS * 2 ** a.count, RETRY_MAX_MS));
          a.count += 1;
          return;
        }
        setWaiting(false);
        setProposeError({ code, text: code && KNOWN_ERRORS.has(code) ? t(`sbImport.errors.${code as "document_not_export_declaration"}`, { doc }) : errorText(err) });
      },
    });
  };
  const retry = (id: string) => {
    attempts.current = { count: 0, since: 0 };
    setProposeError(null);
    runProposal(id);
  };

  // Reading finished (or failed to start): propose once per document.
  useEffect(() => {
    if (!documentId || !ai.enabled || reading || unreadable || proposedFor.current === documentId) return;
    if (!extraction.data && extraction.isPending) return;
    proposedFor.current = documentId;
    runProposal(documentId);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [documentId, ai.enabled, reading, unreadable, extraction.data, extraction.isPending]);

  const reset = () => {
    stopRetry();
    uploadToken.current += 1;
    attempts.current = { count: 0, since: 0 };
    setFileName(null);
    setDocumentId(null);
    setUploadError(null);
    setProposal(null);
    setProposeError(null);
    setWaiting(false);
    setStale(false);
    setRecording(false);
    setRecorded(null);
    proposedFor.current = null;
    propose.reset();
    upload.reset();
  };
  const close = () => {
    setOpen(false);
    reset();
  };

  const onFiles = async (files: File[]) => {
    const file = files[0];
    if (!file) return;
    reset();
    const token = uploadToken.current;
    setFileName(file.name);
    try {
      const target = shipment.data ? await uploadShipmentId(shipment.data) : shipmentId;
      const created = await upload.mutateAsync({ file, filename: file.name, document_type_code: EXPORT_DECLARATION_DOCUMENT_TYPE, shipment_id: target });
      await rememberUpload(created.id, shipmentId);
      // The drawer was closed (or another file chosen) while this was uploading: the file stays uploaded, the flow doesn't start.
      if (token === uploadToken.current) setDocumentId(created.id);
    } catch (err) {
      if (token === uploadToken.current) setUploadError(errorText(err));
    }
  };

  /** Start from a shipping bill that is already uploaded: propose from it right away (the person may have typed the values since). */
  const chooseUploaded = (d: UploadedShippingBill) => {
    reset();
    setFileName(d.fileName);
    setDocumentId(d.id);
    proposedFor.current = d.id;
    runProposal(d.id);
  };

  const afterRecord = (d: Declaration) => {
    setRecorded(d);
    setRecording(false);
    for (const queryKey of [["incentives"], ["customs-declarations"], ["shipments"]]) void client.invalidateQueries({ queryKey });
  };

  const onStale = () => {
    setStale(true);
    setRecording(false);
    setProposal(null);
    if (documentId) retry(documentId);
  };

  const changes = proposal ? proposalChangeCount(proposal) : 0;
  const nothingToChange = proposal?.action === "update" && changes === 0;
  const prefill: DeclarationPrefill | null = proposal ? ((proposal.action === "create" ? proposal.create : proposal.update) ?? null) : null;
  const existingVersion = proposal?.existing_version;
  const editingExisting = useMemo(() => (existing.data ? { ...existing.data, version: existingVersion ?? existing.data.version } : null), [existing.data, existingVersion]);
  const canRecord = !!proposal && !nothingToChange && (proposal.action === "create" ? !!shipment.data : !!editingExisting);

  let body: ReactNode;
  if (recorded) {
    body = (
      <div className="flex flex-col gap-4">
        <Callout tone="ok" title={recorded.number ? t("sbImport.recorded", { doc: docRaw, number: recorded.number }) : t("sbImport.recordedNoNumber", { doc: docRaw })}>
          {t("sbImport.incentives", { doc })}
        </Callout>
        <div className="flex flex-col gap-2 md:flex-row md:justify-end">
          <ButtonLink href="/payments/incentives" variant="secondary" className="h-11 w-full justify-center md:h-8 md:w-auto">
            {t("sbImport.seeIncentives")}
          </ButtonLink>
          <Button variant="primary" className="h-11 w-full justify-center md:h-8 md:w-auto" onClick={close}>
            {t("sbImport.done")}
          </Button>
        </div>
      </div>
    );
  } else if (upload.isPending) {
    body = <Busy title={t("sbImport.uploading", { name: fileName ?? "" })} />;
  } else if (!documentId) {
    body = (
      <div className="flex flex-col gap-4">
        <FileDrop onFiles={(f) => void onFiles(f)} accept=".pdf,image/*" multiple={false} maxSize={MAX_BYTES} compact title={t("sbImport.drop", { doc })} hint={t("sbImport.dropHint")} />
        {uploadError && <Callout tone="block">{uploadError}</Callout>}
        {(uploaded.data?.length ?? 0) > 0 && (
          <section aria-label={t("sbImport.useExisting", { doc })} className="flex flex-col gap-2">
            <h3 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("sbImport.useExisting", { doc })}</h3>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {uploaded.data!.map((d) => (
                <li key={d.id}>
                  <button type="button" onClick={() => chooseUploaded(d)} className="flex min-h-11 w-full min-w-0 flex-col items-start gap-0.5 rounded-control border border-hairline bg-panel px-3 py-2 text-start hover:bg-subtle">
                    <span className="min-w-0 max-w-full truncate text-[13.5px] font-medium text-ink">{d.fileName}</span>
                    <span className="text-[12px] text-ink-4">
                      <DateText value={d.createdAt} />
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </section>
        )}
      </div>
    );
  } else if (proposal) {
    body = (
      <ProposalView
        proposal={proposal}
        type={type}
        existing={existing.data ?? null}
        stale={stale}
        aiOn={ai.enabled}
        doc={doc}
        docRaw={docRaw}
        nothingToChange={nothingToChange}
        fileName={fileName}
        footer={
          <div className="flex flex-col gap-2 md:flex-row md:justify-end">
            <Button variant="ghost" className="h-11 w-full justify-center md:h-8 md:w-auto" onClick={reset}>
              {t("sbImport.chooseAnother")}
            </Button>
            {!nothingToChange && (
              <Button variant="primary" className="h-11 w-full justify-center md:h-8 md:w-auto" disabled={!canRecord} loading={proposal.action === "update" && existing.isPending} onClick={() => setRecording(true)}>
                {t("sbImport.record")}
              </Button>
            )}
          </div>
        }
      />
    );
  } else if (proposeError) {
    body = (
      <div className="flex flex-col gap-4">
        <Callout tone="block" title={undefined}>
          {proposeError.text}
        </Callout>
        <div className="flex flex-col gap-2 md:flex-row md:justify-end">
          <Button variant="ghost" className="h-11 w-full justify-center md:h-8 md:w-auto" onClick={reset}>
            {t("sbImport.chooseAnother")}
          </Button>
          <Button variant="secondary" className="h-11 w-full justify-center md:h-8 md:w-auto" onClick={() => documentId && retry(documentId)}>
            {t("sbImport.tryAgain")}
          </Button>
        </div>
      </div>
    );
  } else if (waiting || (!needsTyping && (reading || ai.loading))) {
    body = (
      <Busy title={t("sbImport.reading", { doc })} hint={t("sbImport.readingHint")}>
        <Link href={`/documents/${documentId}`} target="_blank" rel="noopener noreferrer" className="text-[13px] font-medium text-action hover:underline touch:flex touch:min-h-11 touch:items-center">
          {t("sbImport.typeValues")}
        </Link>
      </Busy>
    );
  } else if (needsTyping) {
    body = (
      <div className="flex flex-col gap-4">
        {unreadable && <Callout tone="warn" title={t("sbImport.readFailed")} />}
        <Callout tone="info" title={t("sbImport.manualTitle")}>
          {t("sbImport.manualHint", { doc })}
        </Callout>
        <div className="flex flex-col gap-2 md:flex-row md:justify-end">
          <Button variant="ghost" className="h-11 w-full justify-center md:h-8 md:w-auto" onClick={reset}>
            {t("sbImport.chooseAnother")}
          </Button>
          <ButtonLink href={`/documents/${documentId}`} target="_blank" rel="noopener noreferrer" variant="secondary" className="h-11 w-full justify-center md:h-8 md:w-auto">
            {t("sbImport.documentLink")}
          </ButtonLink>
          <Button variant="primary" className="h-11 w-full justify-center md:h-8 md:w-auto" loading={propose.isPending} onClick={() => retry(documentId)}>
            {t("sbImport.propose")}
          </Button>
        </div>
      </div>
    );
  } else {
    body = <Busy title={t("sbImport.proposing")} />;
  }

  return (
    <>
      <Button size="sm" variant="secondary" icon={<IconPlus size={14} />} onClick={() => setOpen(true)}>
        {label}
      </Button>
      <Drawer open={open && !recording} onClose={close} size="lg" title={t("sbImport.title", { doc })} description={t("sbImport.description", { doc })}>
        <div className="p-5 max-md:p-4">{body}</div>
      </Drawer>
      {recording && proposal && prefill && (
        <DeclarationEditor
          open
          onClose={() => setRecording(false)}
          declaration={editingExisting}
          shipment={proposal.action === "create" ? shipment.data : null}
          typeCode={proposal.type_code}
          prefill={prefill}
          proposal={{ action: proposal.action, changes, onStale }}
          onSaved={afterRecord}
        />
      )}
    </>
  );
}

function Busy({ title, hint, children }: { title: string; hint?: string; children?: ReactNode }) {
  return (
    <div className="flex flex-col gap-3" role="status" aria-live="polite" aria-busy="true">
      <p className="m-0 text-[14px] font-medium text-ink">{title}</p>
      {hint && <p className="m-0 text-[12.5px] text-ink-4">{hint}</p>}
      <Skeleton className="h-16 w-full" />
      {children}
    </div>
  );
}

/* ------------------------------------------------------------------ */
/* the proposal                                                        */
/* ------------------------------------------------------------------ */

function ProposalView({ proposal, type, existing, stale, aiOn, doc, docRaw, nothingToChange, fileName, footer }: { proposal: DeclarationProposal; type: DeclarationType | null; existing: Declaration | null; stale: boolean; aiOn: boolean; doc: string; docRaw: string; nothingToChange: boolean; fileName: string | null; footer: ReactNode }) {
  const t = useT("customs");
  const base = type?.base_currency ?? "INR";
  const body = proposal.action === "create" ? proposal.create : proposal.update;
  const currency = ((body as { currency?: string | null } | null)?.currency ?? existing?.currency ?? base) as string;
  const labels = useMemo(() => fieldLabels(type, t, base), [type, t, base]);

  const rows = body ? headerRows(body as HeaderBody, labels, { currency, base, existing, t }) : [];
  const lines = (body?.lines ?? []) as LineBody[];
  const sources = proposal.sources;

  return (
    <div className="flex flex-col gap-4">
      {stale && <Callout tone="warn">{t("sbImport.stale", { doc })}</Callout>}
      {fileName && <p className="m-0 truncate text-[12.5px] text-ink-4">{t("sbImport.forDocument", { name: fileName })}</p>}

      {nothingToChange ? (
        <Callout tone="ok" title={t("sbImport.nothingToChange", { doc })}>
          {t("sbImport.nothingToChangeHint")}
        </Callout>
      ) : (
        <Card title={proposal.action === "update" ? t("sbImport.changesFor", { name: type?.name ?? proposal.type_code }) : t("sbImport.sections.values")}>
          <dl className="m-0 flex flex-col divide-y divide-hairline">
            {rows.map((r) => (
              <ValueRow key={r.path} label={r.label} value={r.value} was={r.was} source={sourceOf(sources, r.path)} aiOn={aiOn} />
            ))}
          </dl>
        </Card>
      )}

      {lines.length > 0 && (
        <section aria-label={t("sbImport.sections.items")} className="flex flex-col gap-3">
          {lines.map((l, i) => (
            <Card key={`${l.line_no ?? i}-${i}`} title={t("sbImport.itemTitle", { n: l.line_no ?? i + 1, description: l.description })}>
              <dl className="m-0 flex flex-col divide-y divide-hairline">
                {lineRows(l, labels, currency, base, t).map((r) => (
                  <ValueRow key={r.path} label={r.label} value={r.value} source={lineSourceOf(sources, l.line_no ?? i + 1, r.path)} aiOn={aiOn} />
                ))}
              </dl>
            </Card>
          ))}
        </section>
      )}

      <Card title={t("sbImport.sections.notRead")}>
        {proposal.not_read.length ? <p className="m-0 text-[13px] text-ink-2">{t("sbImport.notRead", { list: proposal.not_read.map((p) => pathLabel(p, labels, t)).join(", ") })}</p> : <p className="m-0 text-[13px] text-ink-4">{t("sbImport.nothingNotRead")}</p>}
      </Card>

      <Card title={t("sbImport.sections.issues", { country: countryName(proposal.country) })}>
        {proposal.issues.length ? (
          <ul className="m-0 flex list-none flex-col gap-2 p-0">
            {proposal.issues.map((i, n) => (
              <li key={`${i.path}-${i.code}-${n}`} className="flex flex-wrap items-start gap-2 text-[13px]">
                <Badge tone={i.severity === "error" ? "block" : "warn"} className="h-auto min-h-[18px] shrink-0 py-0.5">
                  {i.severity === "error" ? t("sbImport.issue.error") : t("sbImport.issue.warning")}
                </Badge>
                <span className="min-w-0 flex-1 break-words text-ink-2">
                  <span className="font-medium">{pathLabel(i.path, labels, t)}:</span> {i.message}
                </span>
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[13px] text-ink-4">{t("sbImport.noIssues")}</p>
        )}
      </Card>

      <Card title={t("sbImport.sections.mismatches")}>
        {proposal.notes.length > 0 && (
          <ul className="m-0 mb-2.5 flex list-none flex-col gap-1 p-0 text-[12.5px] text-ink-4">
            {proposal.notes.map((n) => (
              <li key={n}>{n}</li>
            ))}
          </ul>
        )}
        {proposal.mismatches.length ? (
          <ul className="m-0 flex list-none flex-col gap-2.5 p-0">
            {proposal.mismatches.map((m, i) => (
              <MismatchRow key={`${m.field_key}-${m.row_ref ?? ""}-${i}`} m={m} doc={docRaw} t={t} />
            ))}
          </ul>
        ) : (
          <p className="m-0 text-[13px] text-ok-ink">{t("sbImport.matches")}</p>
        )}
      </Card>

      {footer}
    </div>
  );
}

function Card({ title, children }: { title: ReactNode; children: ReactNode }) {
  return (
    <section className="min-w-0 rounded-card border border-hairline bg-panel">
      <h3 className="m-0 border-b border-hairline px-3.5 py-2.5 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{title}</h3>
      <div className="px-3.5 py-2.5">{children}</div>
    </section>
  );
}

function ValueRow({ label, value, was, source, aiOn }: { label: string; value: string; was?: string | null; source?: DeclarationProposalSource; aiOn: boolean }) {
  const t = useT("customs");
  return (
    <div className="flex min-w-0 flex-col gap-0.5 py-2 first:pt-0 last:pb-0">
      <dt className="text-[12px] text-ink-4">{label}</dt>
      <dd className="m-0 flex min-w-0 flex-wrap items-baseline gap-x-2 gap-y-0.5">
        <span className="min-w-0 break-words text-[13.5px] font-medium text-ink">{value}</span>
        {was && <span className="text-[12px] text-ink-4">{t("sbImport.was", { value: was })}</span>}
        {source && sourceChecked(source.status) && (
          <Badge tone="ok" className="h-auto min-h-[18px] py-0.5">
            {t("sbImport.marker.checked")}
          </Badge>
        )}
        {source && !sourceChecked(source.status) && aiOn && <AiLabel size="xs">{t("sbImport.marker.ai")}</AiLabel>}
      </dd>
      {source && (source.quote || source.page) && (
        <span className="min-w-0 break-words text-[12px] text-ink-4">
          {source.quote && t("sbImport.source", { quote: source.quote })}
          {source.quote && source.page ? " · " : ""}
          {source.page ? t("sbImport.sourcePage", { page: source.page }) : ""}
        </span>
      )}
    </div>
  );
}

function MismatchRow({ m, doc, t }: { m: DeclarationProposalMismatch; doc: string; t: Translate }) {
  // The label already names the item ("Item 1: Quantity").
  const text = t("sbImport.mismatchRow", { doc, label: m.label, declared: m.declaration_value ?? t("sbImport.noValue"), invoiced: m.invoice_value ?? t("sbImport.noValue"), result: t(`sbImport.mismatchResult.${m.result}`) });
  return (
    <li className="flex min-w-0 flex-col items-start gap-1.5 text-[13px]">
      <span className="min-w-0 break-words text-ink-2">{text}</span>
      {m.blocks_igst_refund && (
        <Badge tone="block" className="h-auto min-h-[18px] whitespace-normal py-0.5 text-start">
          {t("sbImport.holdsIgst")}
        </Badge>
      )}
    </li>
  );
}

/* ------------------------------------------------------------------ */
/* labels and rows                                                     */
/* ------------------------------------------------------------------ */

interface Labels {
  header: Record<string, string>;
  data: Record<string, string>;
  lineData: Record<string, string>;
  line: Record<string, string>;
  yes: string;
  no: string;
}

function fieldLabels(type: DeclarationType | null, t: Translate, base: string): Labels {
  return {
    header: { number: type?.number_label || t("register.columns.number"), declaration_date: t("form.date"), customs_office: type?.office_label || t("form.sections.identity"), value_basis: type?.value_basis_label || t("form.sections.values"), currency: t("form.currency"), value: t("form.sections.values"), exchange_rate: t("form.rate"), base_value: t("form.baseValue", { currency: base }), notes: t("form.notes") },
    data: Object.fromEntries((type?.fields ?? []).map((f) => [f.key, f.label])),
    lineData: Object.fromEntries((type?.line_fields ?? []).map((f) => [f.key, f.label])),
    line: { description: t("form.line.description"), tariff_code: t("form.line.tariff"), quantity: t("form.line.quantity"), quantity_unit: t("form.line.unit"), value: t("form.line.value") },
    yes: t("form.yes"),
    no: t("form.no"),
  };
}

/** "data.lut_arn" → "LUT ARN"; "base_value" → "Value in INR"; "lines.0.data.rodtep_amount" → "Item 1: RoDTEP amount". */
function pathLabel(path: string, labels: Labels, t: Translate): string {
  const m = /^lines\.(\d+)\.(.+)$/.exec(path);
  if (m) {
    const field = m[2];
    const label = field.startsWith("data.") ? (labels.lineData[field.slice(5)] ?? field.slice(5)) : (labels.line[field] ?? field);
    return `${t("sbImport.item", { n: Number(m[1]) })}: ${label}`;
  }
  if (path.startsWith("data.")) return labels.data[path.slice(5)] ?? path.slice(5);
  return labels.header[path] ?? path;
}

type HeaderBody = Partial<Record<"number" | "declaration_date" | "customs_office" | "value_basis" | "currency" | "value" | "exchange_rate" | "base_value" | "notes", string | null>> & { data?: Record<string, string | boolean | number | null> };
type LineBody = { line_no?: number | null; description: string; tariff_code?: string | null; quantity?: string | null; quantity_unit?: string | null; value?: string | null; data?: Record<string, string | boolean | number | null> };
interface Row {
  path: string;
  label: string;
  value: string;
  was?: string | null;
}

const HEADER_ORDER = ["number", "declaration_date", "customs_office", "value_basis", "currency", "value", "exchange_rate", "base_value", "notes"] as const;

function show(v: string | boolean | number | null | undefined, labels: Labels, money?: string): string {
  if (v === null || v === undefined || v === "") return "";
  if (typeof v === "boolean") return v ? labels.yes : labels.no;
  return money ? formatMoney({ amount: String(v), currency: money }) : String(v);
}

function headerRows(b: HeaderBody, labels: Labels, ctx: { currency: string; base: string; existing: Declaration | null; t: Translate }): Row[] {
  const { existing } = ctx;
  const moneyIn = (key: string) => (key === "value" ? ctx.currency : key === "base_value" ? ctx.base : undefined);
  const rows: Row[] = [];
  for (const key of HEADER_ORDER) {
    const v = b[key];
    if (v === undefined) continue;
    const old = existing ? (existing[key as keyof Declaration] as string | null | undefined) : undefined;
    rows.push({ path: key, label: labels.header[key]!, value: show(v, labels, moneyIn(key)) || ctx.t("sbImport.noValue"), was: existing && old ? show(old, labels, moneyIn(key)) : null });
  }
  for (const [key, v] of Object.entries(b.data ?? {})) {
    const old = existing?.data[key];
    const money = /_amount$/.test(key) ? ctx.base : undefined;
    rows.push({ path: `data.${key}`, label: labels.data[key] ?? key, value: show(v, labels, money) || ctx.t("sbImport.noValue"), was: existing && old !== undefined && old !== null ? show(old, labels, money) : null });
  }
  return rows;
}

function lineRows(l: LineBody, labels: Labels, currency: string, base: string, t: Translate): Row[] {
  const rows: Row[] = [];
  if (l.tariff_code) rows.push({ path: "tariff_code", label: labels.line.tariff_code!, value: l.tariff_code });
  if (l.quantity) rows.push({ path: "quantity", label: labels.line.quantity!, value: [l.quantity, l.quantity_unit].filter(Boolean).join(" ") });
  if (l.value) rows.push({ path: "value", label: labels.line.value!, value: formatMoney({ amount: l.value, currency }) });
  for (const [key, v] of Object.entries(l.data ?? {})) {
    rows.push({ path: `data.${key}`, label: labels.lineData[key] ?? key, value: show(v, labels, /_amount$/.test(key) ? base : undefined) || t("sbImport.noValue") });
  }
  return rows;
}
