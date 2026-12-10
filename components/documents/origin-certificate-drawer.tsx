"use client";

// DOC-14 Certificate of origin
// A certificate of origin on a shipment, opened from the documents tab. A draft is edited here (kind, form from the
// country pack or a free name, agreement, issuing body, lines with origin and criterion); applied → issued
// (number, date, uploaded certificate) or rejected / cancelled (reason) are the steps. Issued is read-only.
import Link from "next/link";
import { useMemo, useState } from "react";
import { useMe } from "@/lib/api/me";
import { todayIn } from "@/lib/api/payments/dates";
import { Button, Callout, Checkbox, Combobox, DateInput, Drawer, FileDrop, Pill, Segmented, Select, Textarea, TextInput, formatBytes, type Option } from "@/components/ui";
import { useToast } from "@/components/ui/toast";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { relatedHref, useShipmentLines } from "@/lib/api/shipments";
import { useUploadDocument } from "@/lib/api/documents";
import {
  FREE_FORM_CODE,
  isDraft,
  nextSteps,
  originErrorCode,
  STATUS_TONE,
  pickForm,
  toLinesIn,
  useCreateOriginCertificate,
  useIssuingBodies,
  useOriginForms,
  useTransitionOriginCertificate,
  useUpdateOriginCertificate,
  validateDraft,
  type LineDraft,
  type OriginCertificate,
  type OriginKind,
  type OriginTransitionBody,
  type OriginTransitionTarget,
} from "@/lib/api/origin-certificates";
import { useDocT } from "./shared";

const KINDS: OriginKind[] = ["non_preferential", "preferential"];

interface Props {
  open: boolean;
  onClose: () => void;
  shipmentId: string;
  /** The certificate to show; null opens a new one. */
  certificate: OriginCertificate | null;
  canWrite: boolean;
  /** Open straight on this step (the row's "Record issued" shortcut). */
  initialStep?: OriginTransitionTarget | null;
}

export function OriginCertificateDrawer(props: Props) {
  // A fresh form each time it opens, or opens on another certificate / version.
  const key = props.open ? `${props.certificate?.id ?? "new"}:${props.certificate?.version ?? 0}:${props.initialStep ?? ""}` : null;
  const [last, setLast] = useState<string | null>(null);
  const [gen, setGen] = useState(0);
  if (key !== last) {
    setLast(key);
    if (key !== null) setGen((g) => g + 1);
  }
  return <DrawerBody key={gen} {...props} />;
}

function DrawerBody({ open, onClose, shipmentId, certificate, canWrite, initialStep = null }: Props) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorText();
  const cert = certificate;
  const editable = canWrite && (!cert || isDraft(cert));
  const me = useMe();

  const forms = useOriginForms(shipmentId, open);
  const shipmentLines = useShipmentLines(shipmentId, { enabled: open });
  const create = useCreateOriginCertificate(shipmentId);
  const update = useUpdateOriginCertificate();
  const transition = useTransitionOriginCertificate();
  const upload = useUploadDocument();

  const [kind, setKind] = useState<OriginKind>(cert?.kind ?? "non_preferential");
  const [formCode, setFormCode] = useState(cert?.form_code ?? "");
  const [formName, setFormName] = useState(cert?.form_name ?? "");
  const [agreement, setAgreement] = useState(cert?.agreement_code ?? "");
  const [body, setBody] = useState(cert?.issuing_body_party_id ?? "");
  const [bodyQ, setBodyQ] = useState("");
  const [picked, setPicked] = useState<Record<string, LineDraft>>(() => Object.fromEntries((cert?.lines ?? []).map((l) => [l.shipment_line_id, { shipment_line_id: l.shipment_line_id, origin_country: l.origin_country, origin_criterion: l.origin_criterion ?? "" }])));
  const [tried, setTried] = useState(false);
  const [error, setError] = useState<unknown>(null);

  const [step, setStep] = useState<OriginTransitionTarget | null>(initialStep);
  const [on, setOn] = useState<string | null>(() => todayIn(me.data?.tenant?.timezone ?? "UTC"));
  const [ref, setRef] = useState("");
  const [number, setNumber] = useState("");
  const [file, setFile] = useState<File | null>(null);
  const [fileError, setFileError] = useState<string | null>(null);
  const [uploadedId, setUploadedId] = useState<string | null>(null);
  const [reason, setReason] = useState("");

  const packForms = useMemo(() => forms.data ?? [], [forms.data]);
  const parties = useIssuingBodies(bodyQ, open && editable);
  const bodyOptions = useMemo<Option[]>(() => {
    const list: Option[] = (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, ...(p.country ? { hint: p.country } : {}) }));
    if (cert?.issuing_body_party_id && cert.issuing_body_name && !list.some((o) => o.value === cert.issuing_body_party_id)) list.unshift({ value: cert.issuing_body_party_id, label: cert.issuing_body_name });
    return list;
  }, [parties.data, cert]);

  const formOptions = useMemo<Option[]>(() => {
    const list: Option[] = packForms.map((f) => ({ value: f.code, label: f.name, ...(f.verified ? {} : { hint: t("origin.fields.toVerify") }) }));
    if (formCode && !list.some((o) => o.value === formCode)) list.unshift({ value: formCode, label: formName || formCode });
    return list;
  }, [packForms, formCode, formName, t]);
  const chosenForm = pickForm(packForms, formCode);
  const fromPack = packForms.length > 0;

  const lines = shipmentLines.data ?? [];
  const lineList = cert && !editable ? cert.lines : lines.map((l) => ({ shipment_line_id: l.id, line_no: l.line_no, description: l.description, hs_code: l.hs_code ?? null, origin_country: l.origin_country ?? "", origin_criterion: null as string | null }));

  const preferential = kind === "preferential";
  const problems = validateDraft({ kind, formCode: fromPack ? formCode : formCode || FREE_FORM_CODE, formName, agreement, lines: Object.values(picked) });
  const showProblem = (p: (typeof problems)[number]) => tried && problems.includes(p);

  const chooseForm = (code: string) => {
    const f = pickForm(packForms, code);
    setFormCode(code);
    if (f) {
      setFormName(f.name);
      setKind(f.kind);
      if (f.agreement_code) setAgreement(f.agreement_code);
    }
  };
  const toggleLine = (id: string, country: string, on: boolean) =>
    setPicked((p) => {
      const next = { ...p };
      if (on) next[id] = { shipment_line_id: id, origin_country: country, origin_criterion: "" };
      else delete next[id];
      return next;
    });
  const patchLine = (id: string, patch: Partial<LineDraft>) => setPicked((p) => (p[id] ? { ...p, [id]: { ...p[id], ...patch } } : p));

  const buildBody = () => ({
    kind,
    form_code: fromPack ? formCode : FREE_FORM_CODE,
    form_name: formName.trim(),
    agreement_code: preferential ? agreement.trim() || null : null,
    issuing_body_party_id: body || null,
    lines: toLinesIn(Object.values(picked), kind),
  });
  // Unsaved edits on a draft are saved before a step is taken, so the step acts on what the person sees.
  const signature = JSON.stringify([kind, formCode, formName, agreement, body, Object.values(picked)]);
  const [initialSignature] = useState(signature);
  const dirty = !!cert && editable && signature !== initialSignature;

  const save = async () => {
    setTried(true);
    setError(null);
    if (problems.length) return;
    try {
      if (cert) await update.mutateAsync({ cert, body: buildBody() });
      else await create.mutateAsync(buildBody());
      toast(cert ? t("origin.drawer.saved") : t("origin.drawer.created"), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  const stepProblem = (): "date" | "number" | "reason" | null => {
    if (step === "applied") return on ? null : "date";
    if (step === "issued") return !number.trim() ? "number" : on ? null : "date";
    return reason.trim() ? null : "reason";
  };
  const confirm = async () => {
    setTried(true);
    setError(null);
    if (!cert || !step || stepProblem()) return;
    if (dirty && problems.length) return;
    try {
      let target = cert;
      if (dirty) target = await update.mutateAsync({ cert, body: buildBody() });
      let payload: OriginTransitionBody;
      if (step === "applied") payload = { to: "applied", applied_on: on!, application_ref: ref.trim() || null };
      else if (step === "issued") {
        let documentId = uploadedId;
        if (file && !documentId) {
          const doc = await upload.mutateAsync({ file, filename: file.name, document_type_code: "COO_CERT", shipment_id: target.shipment_id, doc_number: number.trim(), issued_on: on });
          documentId = doc.id;
          setUploadedId(doc.id);
        }
        payload = { to: "issued", certificate_no: number.trim(), issued_on: on!, issued_document_id: documentId };
      } else payload = { to: step, reason: reason.trim() };
      await transition.mutateAsync({ cert: target, body: payload });
      toast(t("origin.drawer.transitioned", { status: t(`origin.status.${step === "applied" ? "applied" : step}`) }), { tone: "ok" });
      onClose();
    } catch (e) {
      setError(e);
    }
  };

  const errorMessage = (e: unknown) => {
    const code = originErrorCode(e);
    return code ? t(`origin.errors.${code}`) : errorText(e);
  };
  const busy = create.isPending || update.isPending || transition.isPending || upload.isPending;
  const steps = cert && canWrite ? nextSteps(cert) : [];
  const title = cert ? `${t("origin.drawer.title")} · ${cert.form_name}` : t("origin.drawer.titleNew");
  const description = !cert ? t("origin.drawer.descriptionNew") : cert.status === "issued" ? t("origin.drawer.descriptionLocked") : !editable ? t("origin.drawer.descriptionReadOnly") : undefined;

  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="md"
      title={title}
      description={description}
      autoFocusField={editable}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("origin.drawer.close")}
          </Button>
          {editable && !step && (
            <Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>
              {cert ? t("origin.drawer.save") : t("origin.drawer.create")}
            </Button>
          )}
          {step && (
            <Button variant="primary" onClick={confirm} loading={transition.isPending || upload.isPending}>
              {t("origin.transition.confirm")}
            </Button>
          )}
        </>
      }
    >
      {/* DOC-14 Certificate of origin */}
      <div data-screen="DOC-14" className="flex flex-col gap-4 px-5 py-4">
        {cert && !editable ? <Summary cert={cert} /> : null}

        {editable && (
          <>
            {chosenForm ? (
              <div className="flex flex-col gap-1">
                <span className="text-[13px] font-medium text-ink-2">{t("origin.fields.kind")}</span>
                <span className="text-[13.5px] text-ink" data-testid="origin-kind-locked">{t(`origin.kind.${kind}`)}</span>
              </div>
            ) : (
              <Segmented<OriginKind> label={t("origin.fields.kind")} value={kind} onChange={setKind} items={KINDS.map((k) => ({ key: k, label: t(`origin.kind.${k}`) }))} className="self-start" />
            )}
            {fromPack ? (
              <div className="flex flex-col gap-1.5">
                <Select label={t("origin.fields.form")} value={formCode} onChange={chooseForm} options={formOptions} placeholder={t("origin.fields.formPlaceholder")} error={showProblem("form") ? t("origin.problems.form") : undefined} />
                {chosenForm && !chosenForm.verified && <Pill tone="warn" className="self-start">{t("origin.fields.toVerify")}</Pill>}
              </div>
            ) : (
              <TextInput label={t("origin.fields.formName")} value={formName} onChange={(v) => (setFormName(v), setFormCode(FREE_FORM_CODE))} maxLength={160} hint={forms.isSuccess ? t("origin.fields.formNameHint") : undefined} error={showProblem("form") ? t("origin.problems.form") : undefined} />
            )}
            {preferential && <TextInput label={t("origin.fields.agreement")} value={agreement} onChange={setAgreement} maxLength={30} mono hint={t("origin.fields.agreementHint")} error={showProblem("agreement") ? t("origin.problems.agreement") : undefined} />}
            <Combobox
              label={t("origin.fields.issuingBody")}
              value={body}
              onChange={(v) => setBody(v)}
              options={bodyOptions}
              onQueryChange={setBodyQ}
              serverFiltered
              loading={parties.isFetching}
              placeholder={t("origin.fields.issuingBodyPlaceholder")}
              emptyText={t("origin.fields.issuingBodyEmpty")}
              clearable
              optional
            />
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1 p-0 text-[13px] font-medium text-ink-2">{t("origin.fields.lines")}</legend>
              {shipmentLines.isLoading && <p className="m-0 text-[13px] text-ink-4">…</p>}
              {shipmentLines.isSuccess && lineList.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t("origin.fields.linesEmpty")}</p>}
              {lineList.map((l) => {
                const p = picked[l.shipment_line_id];
                return (
                  <div key={l.shipment_line_id} className="flex flex-col gap-2 rounded-control border border-hairline px-3 py-2.5">
                    <Checkbox checked={!!p} onChange={(v) => toggleLine(l.shipment_line_id, l.origin_country, v)} label={`${l.line_no}. ${l.description}`} ariaLabel={t("origin.fields.lineSelect", { no: l.line_no })} description={l.hs_code ?? undefined} />
                    {p && (
                      <div className={preferential ? "grid grid-cols-2 gap-3" : "grid grid-cols-1 gap-3"}>
                        <TextInput label={t("origin.fields.lineOrigin")} value={p.origin_country} onChange={(v) => patchLine(l.shipment_line_id, { origin_country: v.toUpperCase() })} maxLength={2} mono />
                        {preferential && <TextInput label={t("origin.fields.lineCriterion")} value={p.origin_criterion} onChange={(v) => patchLine(l.shipment_line_id, { origin_criterion: v })} maxLength={10} mono />}
                      </div>
                    )}
                  </div>
                );
              })}
              {showProblem("lines") && (
                <p role="alert" className="m-0 text-[12.5px] text-block-ink">
                  {t("origin.problems.lines")}
                </p>
              )}
            </fieldset>
          </>
        )}

        {steps.length > 0 && (
          <div className="flex flex-col gap-3 border-t border-hairline pt-4">
            <div className="flex flex-wrap gap-2">
              {steps.map((s) => (
                <Button key={s} size="sm" variant={s === step ? "primary" : "secondary"} onClick={() => (setStep(s === step ? null : s), setTried(false), setError(null))}>
                  {t(`origin.transition.${s}`)}
                </Button>
              ))}
            </div>
            {step === "applied" && (
              <div className="grid gap-3 sm:grid-cols-2">
                <DateInput label={t("origin.fields.appliedOn")} value={on} onChange={setOn} error={tried && stepProblem() === "date" ? t("origin.problems.date") : undefined} />
                <TextInput label={t("origin.fields.applicationRef")} value={ref} onChange={setRef} maxLength={60} mono optional />
              </div>
            )}
            {step === "issued" && (
              <div className="flex flex-col gap-3">
                <div className="grid gap-3 sm:grid-cols-2">
                  <TextInput label={t("origin.fields.certificateNo")} value={number} onChange={setNumber} maxLength={60} mono required error={tried && stepProblem() === "number" ? t("origin.problems.number") : undefined} />
                  <DateInput label={t("origin.fields.issuedOn")} value={on} onChange={setOn} error={tried && stepProblem() === "date" ? t("origin.problems.date") : undefined} />
                </div>
                <div className="flex flex-col gap-1.5" role="group" aria-labelledby="origin-file-label">
                  <span id="origin-file-label" className="text-[13px] font-medium text-ink-2">{t("origin.fields.file")}</span>
                  {file ? (
                    <div className="flex items-center gap-3 rounded-control border border-line bg-subtle px-3 py-2 text-[13px]">
                      <span className="min-w-0 flex-1 truncate text-ink">{file.name}</span>
                      <span className="text-ink-3 tabular">{formatBytes(file.size)}</span>
                      <Button size="sm" variant="ghost" onClick={() => (setFile(null), setUploadedId(null))}>
                        {t("origin.transition.back")}
                      </Button>
                    </div>
                  ) : (
                    <FileDrop compact onFiles={(fs) => fs[0] && (setFile(fs[0]), setFileError(null))} accept=".pdf,image/*" multiple={false} maxSize={20 * 1024 * 1024} title={t("origin.fields.file")} hint={t("origin.fields.fileHint")} onReject={() => setFileError(t("origin.fields.fileHint"))} />
                  )}
                  {fileError && <p role="alert" className="m-0 text-[12.5px] text-block-ink">{fileError}</p>}
                </div>
              </div>
            )}
            {(step === "rejected" || step === "cancelled") && <Textarea label={t("origin.fields.reason")} value={reason} onChange={setReason} rows={3} maxLength={500} required error={tried && stepProblem() === "reason" ? t("origin.problems.reason") : undefined} />}
          </div>
        )}

        {error != null && (
          <Callout tone="block">{errorMessage(error)}</Callout>
        )}
      </div>
    </Drawer>
  );
}

/** Read-only view of a certificate that can't be edited (issued, rejected, cancelled). */
function Summary({ cert }: { cert: OriginCertificate }) {
  const t = useDocT();
  const rows: [string, React.ReactNode][] = [
    [t("origin.fields.kind"), t(`origin.kind.${cert.kind}`)],
    [t("origin.fields.form"), cert.form_name],
    cert.agreement_code ? [t("origin.fields.agreement"), cert.agreement_code] : null,
    cert.issuing_body_name ? [t("origin.fields.issuingBody"), cert.issuing_body_name] : null,
    [t("origin.detail.reference"), cert.application_ref ?? "–"],
    [t("origin.detail.appliedOn"), cert.applied_on ? formatDate(cert.applied_on, { day: "numeric", month: "short", year: "numeric" }) : "–"],
    cert.status === "issued" ? [t("origin.detail.number"), <span key="n" className="mono">{cert.certificate_no}</span>] : null,
    cert.status === "issued" ? [t("origin.detail.issuedOn"), cert.issued_on ? formatDate(cert.issued_on, { day: "numeric", month: "short", year: "numeric" }) : "–"] : null,
    cert.reason ? [t("origin.detail.reason"), cert.reason] : null,
    cert.status === "issued"
      ? [
          t("origin.detail.file"),
          cert.issued_document_id ? (
            <Link key="f" href={relatedHref.document(cert.issued_document_id)} className="text-action hover:underline">
              {t("origin.detail.openFile")}
            </Link>
          ) : (
            t("origin.detail.noFile")
          ),
        ]
      : null,
  ].filter(Boolean) as [string, React.ReactNode][];
  return (
    <div className="flex flex-col gap-3" data-testid="origin-summary">
      <p className="m-0">
        <Pill tone={STATUS_TONE[cert.status]}>{t(`origin.status.${cert.status}`)}</Pill>
      </p>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-[13px]">
        {rows.map(([k, v]) => (
          <div key={k} className="contents">
            <dt className="text-ink-4">{k}</dt>
            <dd className="m-0 min-w-0 break-words text-ink">{v}</dd>
          </div>
        ))}
      </dl>
      <ul className="m-0 flex list-none flex-col divide-y divide-hairline rounded-control border border-hairline p-0 text-[13px]">
        {cert.lines.map((l) => (
          <li key={l.shipment_line_id} className="flex flex-wrap items-center gap-x-3 gap-y-0.5 px-3 py-2">
            <span className="min-w-0 flex-1 basis-40 text-ink">
              {l.line_no}. {l.description}
            </span>
            <span className="mono text-ink-4">{l.origin_country}</span>
            {cert.kind === "preferential" && l.origin_criterion && <span className="mono text-ink-4">{l.origin_criterion}</span>}
          </li>
        ))}
      </ul>
    </div>
  );
}
