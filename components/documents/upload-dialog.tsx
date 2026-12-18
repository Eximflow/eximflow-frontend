"use client";

// DOC-02 Upload document
// Add a received document (or a new version of one) to a shipment, a sales order or a purchase order: the file,
// its type (guessed from the name, the person confirms), the record, number, date and issuer. With Document
// reading on the AI reads it next; with it off the person types the key fields on the document page.
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { ApiError, isApiError } from "@/lib/api/core/errors";
import { useAiFeature } from "@/lib/api/me";
import { Button, Checkbox, Combobox, DateInput, Dialog, FileDrop, Segmented, Select, TextInput, formatBytes, type Option } from "@/components/ui";
import { IconClose, IconFile } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import { AiMark } from "@/components/ai";
import { documentsApi, documentsKeys, type DocumentRead, useDocument, useDocumentTypes, useParties, useRecordBrief, useRecordOptions, useUploadDocument, type RecordKind } from "@/lib/api/documents";
import { documentEtag, UPLOAD_ACCEPT, UPLOAD_MAX_BYTES, guessTypeFromName, validateFile, validateUploadMeta, type UploadProblem } from "@/lib/api/documents/logic";
import { docTitle, reviewHref, useDocT, useErrorCopy, useTypeNames, usePerms } from "./shared";
// #151 cloud drives: the "From drive" tab
import { DriveFilePicker, type DrivePick } from "@/components/drives/drive-file-picker";
import { useDrives, useImportFromDrive } from "@/lib/api/drives/hooks";
import { savable } from "@/lib/api/drives/logic";
// #151 end

/** The upload checks refuse a file with 413, 415 or 422 and a sentence for people (the catalogue has none for 415). */
const refusal = (e: unknown) => (e instanceof ApiError && [413, 415, 422].includes(e.status) ? e.problem.detail : undefined); // #151

type LinkKind = Exclude<RecordKind, "quotation">;
const LINK_KINDS: LinkKind[] = ["shipment", "sales_order", "purchase_order"];
const LINK_PARAM: Record<LinkKind, "shipment_id" | "sales_order_id" | "purchase_order_id"> = { shipment: "shipment_id", sales_order: "sales_order_id", purchase_order: "purchase_order_id" };

export function UploadDialog({ open, onClose, shipmentId, replacesId }: { open: boolean; onClose: () => void; shipmentId?: string | null; replacesId?: string | null }) {
  const t = useDocT();
  const router = useRouter();
  const permissions = usePerms();
  const toast = useToast();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const types = useDocumentTypes();
  const reading = useAiFeature("document_reading");
  const replaces = useDocument(replacesId);
  const upload = useUploadDocument();

  const [file, setFile] = useState<File | null>(null);
  const [fileProblem, setFileProblem] = useState<UploadProblem | null>(null);
  const [type, setType] = useState("");
  const [typeGuessed, setTypeGuessed] = useState(false);
  const [kind, setKind] = useState<LinkKind>("shipment");
  const [recordId, setRecordId] = useState(shipmentId ?? "");
  const [recordQ, setRecordQ] = useState("");
  const [number, setNumber] = useState("");
  const [issued, setIssued] = useState<string | null>(null);
  const [issuer, setIssuer] = useState<Option>();
  const [conflict, setConflict] = useState<DocumentRead>();
  const [pendingIssuer, setPendingIssuer] = useState<DocumentRead>();
  const [savingIssuer, setSavingIssuer] = useState(false);
  const qc = useQueryClient();
  const [issuerQ, setIssuerQ] = useState("");
  const [another, setAnother] = useState(false);
  const [serverError, setServerError] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const presetShipment = useRecordBrief("shipment", shipmentId ?? null);
  const records = useRecordOptions(kind, recordQ, { enabled: open && !replacesId });
  const parties = useParties(issuerQ, { enabled: open });

  const replacing = replaces.data ?? null;
  const effectiveType = replacing ? replacing.document_type_code : type;
  const supportsManualFields = (code: string) => !!types.data?.find((item) => item.code === code)?.expected_fields.length;
  // #151 cloud drives
  const drives = useDrives({ enabled: open });
  const importDrive = useImportFromDrive();
  const [source, setSource] = useState<"upload" | "drive">("upload");
  const [drivePick, setDrivePick] = useState<DrivePick | null>(null);
  const [driveError, setDriveError] = useState<string | null>(null);
  const showDriveTab = savable(drives.data?.providers ?? []).length > 0; // only with a connected drive
  const fromDrive = source === "drive" && showDriveTab;
  const busy = savingIssuer || upload.isPending || importDrive.isPending;
  const hasSource = fromDrive ? !!drivePick : !!file;
  const pickFromDrive = (pick: DrivePick) => {
    setServerError(null);
    setDriveError(null);
    setDrivePick(pick);
    if (!replacing && !type) {
      const g = guessTypeFromName(pick.file.name);
      if (g && (!types.data || types.data.some((x) => x.code === g))) {
        setType(g);
        setTypeGuessed(true);
      }
    }
  };
  // #151 end

  const typeOptions = useMemo<Option[]>(
    () =>
      (types.data ?? [])
        .filter((x) => !x.we_generate || x.code === "CI" || x.code === "PL")
        .map((x) => ({ value: x.code, label: x.name, hint: x.code, group: t(`upload.categories.${x.category}`), keywords: x.description ?? undefined })),
    [types.data, t],
  );
  const recordOptions = useMemo<Option[]>(() => {
    const list = (records.data ?? []).map((r) => ({ value: r.id, label: r.ref, hint: r.party_name ?? undefined }));
    const p = presetShipment.data;
    if (p && !list.some((o) => o.value === p.id)) list.unshift({ value: p.id, label: p.ref, hint: p.party_name ?? undefined });
    return list;
  }, [records.data, presetShipment.data]);
  const partyOptions = useMemo<Option[]>(() => (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined })), [parties.data]);

  const takeFile = (f: File) => {
    setServerError(null);
    const problem = validateFile(f);
    setFileProblem(problem);
    setFile(problem ? null : f);
    if (!problem && !replacing && !type) {
      const g = guessTypeFromName(f.name);
      if (g && (!types.data || types.data.some((x) => x.code === g))) {
        setType(g);
        setTypeGuessed(true);
      }
    }
  };

  const reset = () => {
    setFile(null);
    setType("");
    setTypeGuessed(false);
    setNumber("");
    setIssued(null);
    setIssuer(undefined);
    setServerError(null);
    setFieldErrors({});
    setDrivePick(null); // #151
    setDriveError(null); // #151
  };

  const finishUpload = async (doc: DocumentRead) => {
    if (issuer) {
      setSavingIssuer(true);
      try {
        const latest = pendingIssuer ? await documentsApi.get(doc.id) : doc;
        const alreadySaved = latest.issuer_party_id === issuer.value && latest.issuer_name === issuer.label;
        const issuerChanged = latest.issuer_party_id !== doc.issuer_party_id || latest.issuer_name !== doc.issuer_name;
        if (!alreadySaved && issuerChanged) {
          setConflict(latest);
          return;
        }
        if (!alreadySaved) {
          await documentsApi.update(doc.id, { issuer_party_id: issuer.value, issuer_name: issuer.label }, { ifMatch: documentEtag(latest) });
        }
        void qc.invalidateQueries({ queryKey: documentsKeys.lists() });
        void qc.invalidateQueries({ queryKey: documentsKeys.detail(doc.id) });
      } catch (e) {
        setServerError(errorText(e));
        setPendingIssuer(doc);
        return;
      } finally {
        setSavingIssuer(false);
      }
    }
    setPendingIssuer(undefined);
    const title = docTitle(typeName(doc.document_type_code), doc);
    toast(replacing ? t("upload.doneVersion", { title, version: doc.version }) : t("upload.done", { title }), {
      tone: "ok",
      description: reading.enabled ? t("upload.reading") : supportsManualFields(doc.document_type_code) ? t("upload.typeFields") : t("upload.noManualFields"),
      action: { label: reading.enabled ? t("upload.openReview") : t("upload.open"), onClick: () => router.push(reading.enabled ? reviewHref(doc.id) : `/documents/${doc.id}`) },
    });
    if (another && !replacing) reset();
    else onClose();
  };

  const save = async () => {
    setServerError(null);
    setDriveError(null); // #151
    if (replacesId && replacing?.id !== replacesId) return;
    if (!hasSource) {
      setFileProblem("empty");
      return;
    }
    const meta = {
      document_type_code: effectiveType || null,
      doc_number: number.trim() || null,
      issued_on: issued,
      ...(replacing
        ? { replaces_document_id: replacing.id }
        : recordId
          ? { [LINK_PARAM[kind]]: recordId }
          : {}),
    };
    const problem = validateUploadMeta(meta);
    if (problem) {
      setServerError(t(`upload.problems.${problem}`));
      return;
    }
    try {
      // #151 cloud drives: the same metadata, the file comes from the drive
      const doc =
        fromDrive && drivePick
          ? (await importDrive.mutateAsync({ connection_id: drivePick.connectionId, file_id: drivePick.file.id, file_name: drivePick.file.name, ...meta })).document
          : await upload.mutateAsync({ file: file!, filename: file!.name, ...meta });
      // #151 end
      await finishUpload(doc);
    } catch (e) {
      if (isApiError(e, "validation")) setFieldErrors(e.fieldErrors);
      if (fromDrive && !(isApiError(e, "validation") && Object.keys(e.fieldErrors).length > 0)) setDriveError(refusal(e) ?? errorText(e)); // #151 refusals (size, type, virus) show on the file, in the server's words
      else setServerError(errorText(e));
    }
  };

  if (pendingIssuer) {
    const title = docTitle(typeName(pendingIssuer.document_type_code), pendingIssuer);
    return (
      <Dialog open={open} onClose={onClose} dismissible={!busy} title={t("upload.done", { title })}
        footer={<>
          <Button variant="secondary" onClick={onClose} disabled={busy}>{t("common.close")}</Button>
          {conflict ? (
            <Button variant="primary" onClick={() => router.push(`/documents/${conflict.id}`)}>{t("upload.open")}</Button>
          ) : (
            <Button variant="primary" onClick={() => finishUpload(pendingIssuer)} loading={busy}>{t("common.retry")}</Button>
          )}
        </>}>
        <div role="alert" className="px-5 py-4">
          <strong>{t("upload.issuer")} · {issuer?.label}</strong>
          {conflict ? (
            <p>{t("editor.conflictTitle")} · {conflict.issuer_name ?? conflict.issuer_party_id ?? "—"}</p>
          ) : <p>{serverError}</p>}
        </div>
      </Dialog>
    );
  }

  if (!permissions?.includes("documents:write") || (replacing && !replacing.is_current)) {
    const stale = replacing && !replacing.is_current;
    return (
      <Dialog open={open} onClose={onClose} title={t("upload.title")}
        footer={<>
          <Button variant="secondary" onClick={onClose}>{t("common.close")}</Button>
          {stale && replacing.current_version_id && (
            <Button variant="primary" onClick={() => router.push(`/documents/${replacing.current_version_id}`)}>{t("viewer.openLatest")}</Button>
          )}
        </>}>
        <p role="status" className="px-5 py-4">
          {stale ? t("guards.not_current") : permissions ? t("guards.permission") : t("templates.loading")}
        </p>
      </Dialog>
    );
  }

  if (replacesId && !replacing) {
    return (
      <Dialog open={open} onClose={onClose} title={t("upload.title")}
        footer={<>
          <Button variant="secondary" onClick={onClose}>{t("common.cancel")}</Button>
          {replaces.isError && (
            <Button variant="primary" loading={replaces.isFetching} onClick={() => void replaces.refetch()}>{t("common.retry")}</Button>
          )}
        </>}>
        <div className="px-5 py-4">
          {replaces.isError ? <p role="alert">{errorText(replaces.error)}</p> : <p role="status">{t("templates.loading")}</p>}
        </div>
      </Dialog>
    );
  }

  const fileError = fileProblem ? t(`upload.problems.${fileProblem}`) : null;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="md"
      dismissible={!busy}
      title={replacing ? t("upload.titleVersion", { title: docTitle(typeName(replacing.document_type_code), replacing) }) : t("upload.title")}
      description={replacing ? t("upload.descriptionVersion", { version: replacing.version + 1 }) : t("upload.description")}
      footer={
        <>
          {!replacing && <Checkbox checked={another} onChange={setAnother} label={t("upload.another")} className="me-auto max-md:hidden" />}
          <Button variant="secondary" onClick={onClose} disabled={busy}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={save} loading={busy} disabled={!hasSource}>
            {replacing ? t("upload.submitVersion", { version: replacing.version + 1 }) : t("upload.submit")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4 px-5 py-4"
        onSubmit={(e) => {
          e.preventDefault();
          void save();
        }}
      >
        {/* #151 cloud drives: "From drive" tab */}
        {showDriveTab && (
          <Segmented<"upload" | "drive"> value={source} onChange={setSource} items={[{ key: "upload", label: t("upload.source.upload") }, { key: "drive", label: t("upload.source.drive") }]} label={t("upload.source.label")} className="self-start" />
        )}
        {fromDrive && drivePick && (
          <div>
            <div className="flex items-center gap-3 rounded-card border border-line bg-subtle px-3 py-2.5">
              <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-panel text-ink-3 ring-1 ring-hairline">
                <IconFile size={16} />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block truncate text-[13.5px] font-medium text-ink">{drivePick.file.name}</span>
                <span className="block text-[12px] text-ink-4 tabular">{drivePick.file.size != null ? formatBytes(drivePick.file.size) : ""}</span>
              </span>
              <button type="button" onClick={() => { setDrivePick(null); setDriveError(null); }} aria-label={t("upload.removeFile")} className="press flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink touch:size-11">
                <IconClose size={14} />
              </button>
            </div>
            {driveError && (
              <p role="alert" data-testid="drive-file-error" className="m-0 mt-1.5 text-[12.5px] text-block-ink">
                {driveError}
              </p>
            )}
          </div>
        )}
        {fromDrive && !drivePick && <DriveFilePicker onPick={pickFromDrive} />}
        {/* #151 end */}
        {!fromDrive && (
          <>
        {file ? (
          <div className="flex items-center gap-3 rounded-card border border-line bg-subtle px-3 py-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-control bg-panel text-ink-3 ring-1 ring-hairline">
              <IconFile size={16} />
            </span>
            <span className="min-w-0 flex-1">
              <span className="block truncate text-[13.5px] font-medium text-ink">{file.name}</span>
              <span className="block text-[12px] text-ink-4 tabular">{formatBytes(file.size)}</span>
            </span>
            <button type="button" onClick={() => setFile(null)} aria-label={t("upload.removeFile")} className="press flex size-8 items-center justify-center rounded-control text-ink-4 hover:bg-hover hover:text-ink touch:size-11">
              <IconClose size={14} />
            </button>
          </div>
        ) : (
          <FileDrop
            onFiles={(fs) => fs[0] && takeFile(fs[0])}
            accept={UPLOAD_ACCEPT}
            multiple={false}
            maxSize={UPLOAD_MAX_BYTES}
            title={t("upload.drop")}
            hint={t("upload.dropHint")}
            onReject={(r) => setFileProblem(r[0]?.reason === "size" ? "size" : "type")}
          />
        )}
        {fileError && (
          <p role="alert" className="-mt-2 m-0 text-[12.5px] text-block-ink">
            {fileError}
          </p>
        )}
          </>
        )}

        {!replacing && (
          <Select
            label={t("upload.type")}
            value={type}
            onChange={(v) => {
              setType(v);
              setTypeGuessed(false);
            }}
            options={typeOptions}
            placeholder={t("upload.typePlaceholder")}
            hint={typeGuessed ? t("upload.typeGuessed") : t("upload.typeHint")}
            error={fieldErrors.document_type_code}
          />
        )}

        {!replacing && (
          <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
            <legend className="mb-1.5 p-0 text-[13px] font-medium text-ink-2">{t("upload.linkTo")}</legend>
            <Segmented<LinkKind>
              value={kind}
              onChange={(k) => {
                setKind(k);
                setRecordId("");
              }}
              items={LINK_KINDS.map((k) => ({ key: k, label: t(`upload.kinds.${k}`) }))}
              label={t("upload.linkTo")}
              className="self-start"
            />
            <Combobox
              label={t(`upload.kinds.${kind}`)}
              labelHidden
              value={recordId}
              onChange={(v) => setRecordId(v)}
              options={recordOptions}
              onQueryChange={setRecordQ}
              serverFiltered
              loading={records.isFetching}
              placeholder={t("upload.recordPlaceholder")}
              emptyText={t("upload.recordEmpty")}
              clearable
              error={fieldErrors[LINK_PARAM[kind]]}
            />
          </fieldset>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <TextInput label={t("upload.number")} value={number} onChange={setNumber} maxLength={100} mono error={fieldErrors.doc_number} />
          <DateInput label={t("upload.issued")} value={issued} onChange={setIssued} error={fieldErrors.issued_on} />
        </div>
        <Combobox label={t("upload.issuer")} value={issuer?.value ?? ""} selectedOption={issuer} onChange={(_, option) => setIssuer(option)} options={partyOptions} onQueryChange={setIssuerQ} serverFiltered loading={parties.isFetching} placeholder={t("upload.issuerPlaceholder")} clearable />

        <p className={cn("m-0 flex items-start gap-2 rounded-control px-3 py-2 text-[12.5px] leading-[18px]", reading.enabled ? "bg-ai-tint text-ink-2" : "bg-subtle text-ink-3")}>
          {reading.enabled && <AiMark size={14} className="mt-0.5 shrink-0" />}
          {reading.enabled ? t("upload.aiNote") : supportsManualFields(effectiveType) ? t("upload.manualNote") : t("upload.noManualFields")}
        </p>

        {serverError && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {serverError}
          </p>
        )}
      </form>
    </Dialog>
  );
}
