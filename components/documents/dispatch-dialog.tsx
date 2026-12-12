"use client";

// DOC-11 Courier dispatch
// Record originals sent by courier: the courier and waybill (checked against the courier's check digit as it is
// typed), who receives them, what's inside (a document set or chosen documents, originals and copies), and the
// journey: prepared → on the way → delivered or returned. The tracking number is fixed once it is on its way.
import { dayKey } from "@/lib/dates";
import { useMemo, useState } from "react";
import { cn } from "@/lib/cn";
import { formatDate } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { usePermission } from "@/lib/permissions";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { Button, Combobox, CountryPicker, DateInput, Dialog, NumberInput, Select, TextInput, Textarea, type Option } from "@/components/ui";
import { IconArchive, IconCheckCircle, IconExternal } from "@/components/ui/icons";
import { useToast } from "@/components/ui/toast";
import {
  useArchiveDispatch,
  useCourierDispatch,
  useCreateDispatch,
  useDocumentSets,
  useDocuments,
  useParties,
  useRecordBrief,
  useUpdateDispatch,
  type Courier,
  type CourierDispatch,
  type DispatchContent,
  type DispatchStatus,
} from "@/lib/api/documents";
import { canArchiveDispatch, dispatchMoveProblem, transitDays, trackingUrl, validateAwb } from "@/lib/api/documents/logic";
import { docTitle, useDocT, useErrorCopy, useTypeNames } from "./shared";

const COURIERS: Courier[] = ["dhl", "fedex", "ups", "aramex", "tnt", "bluedart", "other"];
export const DISPATCH_TONE: Record<DispatchStatus, "neutral" | "info" | "ok" | "warn"> = { prepared: "neutral", sent: "info", delivered: "ok", returned: "warn" };

/** Today in the workspace's time zone (dates on a waybill are calendar days there). */
const today = () => dayKey(Date.now());
const noonIso = (d: string) => `${d}T12:00:00Z`;

export function DispatchDialog({ open, onClose, shipmentId, dispatchId }: { open: boolean; onClose: () => void; shipmentId?: string | null; dispatchId?: string | null }) {
  const existing = useCourierDispatch(dispatchId);
  if (dispatchId && !existing.data)
    return (
      <DispatchShell open={open} onClose={onClose}>
        {existing.error ? <ErrorPanel error={existing.error} onRetry={() => existing.refetch()} compact /> : <span className="skeleton m-5 block h-64 rounded-card" aria-hidden="true" />}
      </DispatchShell>
    );
  return <DispatchForm key={existing.data?.id ?? "new"} open={open} onClose={onClose} shipmentId={existing.data?.shipment_id ?? shipmentId ?? null} dispatch={existing.data ?? null} />;
}

function DispatchShell({ open, onClose, children }: { open: boolean; onClose: () => void; children: React.ReactNode }) {
  const t = useDocT();
  return (
    <Dialog open={open} onClose={onClose} title={t("dispatch.title")} size="lg">
      {children}
    </Dialog>
  );
}

function DispatchForm({ open, onClose, shipmentId, dispatch }: { open: boolean; onClose: () => void; shipmentId: string | null; dispatch: CourierDispatch | null }) {
  const t = useDocT();
  const toast = useToast();
  const errorText = useErrorCopy();
  const typeName = useTypeNames();
  const canWrite = usePermission("documents:write");
  const brief = useRecordBrief("shipment", shipmentId);
  const sid = brief.data?.id ?? shipmentId;
  const docs = useDocuments({ shipment_id: sid }, { enabled: !!sid, limit: 100 });
  const sets = useDocumentSets(sid);
  const [partyQ, setPartyQ] = useState("");
  const parties = useParties(partyQ, { enabled: open });
  const create = useCreateDispatch();
  const update = useUpdateDispatch(dispatch?.id ?? "");
  const archive = useArchiveDispatch();

  const [courier, setCourier] = useState<Courier>(dispatch?.courier ?? "dhl");
  const [courierName, setCourierName] = useState(dispatch?.courier_name ?? "");
  const [awb, setAwb] = useState(dispatch?.awb ?? "");
  const [awbTouched, setAwbTouched] = useState(!!dispatch);
  const [partyId, setPartyId] = useState(dispatch?.recipient_party_id ?? "");
  const [name, setName] = useState(dispatch?.recipient_name ?? "");
  const [country, setCountry] = useState(dispatch?.recipient_country ?? brief.data?.party_country ?? "");
  const [setId, setSetId] = useState(dispatch?.document_set_id ?? "");
  const [contents, setContents] = useState<DispatchContent[]>(dispatch?.contents ?? []);
  const [note, setNote] = useState(dispatch?.note ?? "");
  const [moveDate, setMoveDate] = useState<string | null>(today());
  const [problem, setProblem] = useState<string | null>(null);
  const [fieldErrors, setFieldErrors] = useState<Record<string, string>>({});

  const status: DispatchStatus = dispatch?.status ?? "prepared";
  const fixedTracking = status !== "prepared";
  const readOnly = !canWrite || !!dispatch?.archived_at;
  const awbProblem = validateAwb(courier, awb);
  const awbError = awbTouched && awbProblem ? t(`courier.problems.${awbProblem}`) : (fieldErrors.awb ?? null);
  const track = !awbProblem ? trackingUrl(courier, awb) : null;

  const partyOptions = useMemo<Option[]>(() => (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country ?? undefined })), [parties.data]);
  const setOptions = useMemo<Option[]>(() => [{ value: "", label: t("dispatch.noSet") }, ...sets.items.filter((s) => !s.archived_at).map((s) => ({ value: s.id, label: s.name, hint: t(`sets.status.${s.status}`) }))], [sets.items, t]);
  const docRows = docs.items.filter((d) => d.is_current && !d.archived_at);

  const pickSet = (id: string) => {
    setSetId(id);
    const s = sets.items.find((x) => x.id === id);
    if (s) setContents(s.items.map((it) => ({ document_id: it.document_id, label: [typeName(it.document_type_code), it.doc_number].filter(Boolean).join(" "), originals: it.originals, copies: it.copies })));
  };
  const toggleDoc = (docId: string, label: string) =>
    setContents((c) => (c.some((x) => x.document_id === docId) ? c.filter((x) => x.document_id !== docId) : [...c, { document_id: docId, label, originals: 1, copies: 0 }]));
  const setCount = (docId: string | null, key: "originals" | "copies", v: string) => setContents((c) => c.map((x) => (x.document_id === docId ? { ...x, [key]: Math.max(0, Math.min(key === "originals" ? 10 : 20, Number(v) || 0)) } : x)));

  const fail = (e: unknown) => {
    // `illegal_move` is the spelling an existing mock test pins; the backend's is dispatch_transition_invalid.
    const code = isApiError(e) ? (e.code === "illegal_move" ? "dispatch_transition_invalid" : e.code) : undefined;
    if (code === "courier_name_required") {
      setFieldErrors({ courier_name: t("dispatch.errors.courier_name_required") });
      return setProblem(t("dispatch.errors.courier_name_required"));
    }
    if (code === "dispatch_document_foreign" || code === "dispatch_set_foreign" || code === "dispatch_archived" || code === "dispatch_dates_invalid") return setProblem(t(`dispatch.errors.${code}`));
    if (code === "dispatch_transition_invalid") {
      const d = isApiError(e) ? e.problem.details : null;
      const name = (v: unknown) => (typeof v === "string" && ["prepared", "sent", "delivered", "returned"].includes(v) ? t(`courier.status.${v as DispatchStatus}`) : String(v ?? ""));
      return setProblem(t("dispatch.errors.dispatch_transition_invalid", { current: name(d?.current), target: name(d?.target) }));
    }
    if (isApiError(e, "validation")) setFieldErrors(e.fieldErrors);
    setProblem(errorText(e));
  };

  const save = async () => {
    setProblem(null);
    setAwbTouched(true);
    if (!fixedTracking && awbProblem) return;
    if (!name.trim()) return setFieldErrors({ recipient_name: t("dispatch.recipientRequired") });
    if (contents.length === 0) return setProblem(t("dispatch.contentsRequired"));
    const body = {
      courier,
      courier_name: courier === "other" ? courierName.trim() || null : null,
      awb,
      recipient_party_id: partyId || null,
      recipient_name: name.trim(),
      recipient_country: country,
      document_set_id: setId || null,
      contents,
      note: note.trim() || null,
    };
    try {
      if (dispatch) {
        const { courier: c, awb: a, ...rest } = body;
        await update.mutateAsync({ body: fixedTracking ? rest : { ...rest, courier: c, awb: a }, version: dispatch.version });
        toast(t("dispatch.saved"));
      } else {
        if (!sid) return setProblem(t("dispatch.shipmentRequired"));
        await create.mutateAsync({ shipment_id: sid, ...body });
        toast(t("dispatch.created", { awb }), { tone: "ok" });
      }
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const move = async (to: DispatchStatus) => {
    if (!dispatch) return;
    const dates = to === "sent" ? { sent_at: moveDate ? noonIso(moveDate) : null } : to === "delivered" ? { delivered_at: moveDate ? noonIso(moveDate) : null } : {};
    const p = dispatchMoveProblem(dispatch, to, dates);
    if (p) return setProblem(t(`courier.problems.${p}`));
    try {
      await update.mutateAsync({ body: { status: to, ...dates }, version: dispatch.version });
      toast(t(`dispatch.moved.${to}`));
      onClose();
    } catch (e) {
      fail(e);
    }
  };

  const days = dispatch ? transitDays(dispatch) : null;
  const busy = create.isPending || update.isPending || archive.isPending;

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      dismissible={!busy}
      title={dispatch ? t("dispatch.titleExisting", { courier: t(`courier.names.${dispatch.courier}`), awb: dispatch.awb }) : t("dispatch.title")}
      description={brief.data ? t("dispatch.description", { ref: brief.data.ref }) : undefined}
      footer={
        readOnly ? (
          <Button variant="secondary" onClick={onClose}>
            {t("common.close")}
          </Button>
        ) : (
          <>
            {dispatch && (
              <Button
                variant="ghost"
                className="me-auto"
                icon={<IconArchive size={14} />}
                disabled={!canArchiveDispatch(dispatch)}
                title={canArchiveDispatch(dispatch) ? undefined : t("courier.problems.in_transit")}
                onClick={() => archive.mutate({ id: dispatch.id, version: dispatch.version }, { onSuccess: () => (toast(t("dispatch.archived")), onClose()), onError: fail })}
              >
                {t("dispatch.archive")}
              </Button>
            )}
            <Button variant="secondary" onClick={onClose} disabled={busy}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" onClick={save} loading={create.isPending || update.isPending}>
              {dispatch ? t("dispatch.save") : t("dispatch.create")}
            </Button>
          </>
        )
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
        {dispatch && (
          <div className="flex flex-col gap-3 rounded-card border border-hairline bg-subtle px-3.5 py-3">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-[13px]">
              <StatusText tone={DISPATCH_TONE[status]}>{t(`courier.status.${status}`)}</StatusText>
              {dispatch.sent_at && <span className="text-ink-3">{t("dispatch.sentOn", { date: formatDate(dispatch.sent_at) })}</span>}
              {dispatch.delivered_at && <span className="text-ink-3">{t("dispatch.deliveredOn", { date: formatDate(dispatch.delivered_at) })}</span>}
              {days !== null && <span className="text-ink-4">{t("dispatch.transitDays", { count: days })}</span>}
              {dispatch.tracking_url && (
                <a href={dispatch.tracking_url} target="_blank" rel="noopener noreferrer" className="ms-auto inline-flex items-center gap-1 font-medium text-action hover:underline">
                  {t("dispatch.track")}
                  <IconExternal size={12} />
                </a>
              )}
            </div>
            {!readOnly && (status === "prepared" || status === "sent" || status === "returned") && (
              <div className="flex flex-wrap items-end gap-2">
                <DateInput label={status === "sent" ? t("dispatch.deliveredDate") : t("dispatch.sentDate")} value={moveDate} onChange={setMoveDate} max={today()} className="w-48" />
                {(status === "prepared" || status === "returned") && (
                  <Button variant="primary" onClick={() => move("sent")} loading={update.isPending}>
                    {t("dispatch.markSent")}
                  </Button>
                )}
                {status === "sent" && (
                  <>
                    <Button variant="primary" icon={<IconCheckCircle size={14} />} onClick={() => move("delivered")} loading={update.isPending}>
                      {t("dispatch.markDelivered")}
                    </Button>
                    <Button variant="secondary" onClick={() => move("returned")}>
                      {t("dispatch.markReturned")}
                    </Button>
                  </>
                )}
              </div>
            )}
          </div>
        )}

        <div className="grid gap-4 md:grid-cols-[200px_minmax(0,1fr)]">
          <Select label={t("dispatch.courier")} value={courier} onChange={(v) => setCourier(v as Courier)} options={COURIERS.map((c) => ({ value: c, label: t(`courier.names.${c}`) }))} disabled={fixedTracking || readOnly} />
          <TextInput
            label={t("dispatch.awb")}
            value={awb}
            onChange={(v) => setAwb(v)}
            onBlur={() => setAwbTouched(true)}
            mono
            disabled={fixedTracking || readOnly}
            error={fixedTracking ? undefined : awbError}
            hint={fixedTracking ? t("dispatch.awbFixed") : !awbProblem ? t("dispatch.awbValid") : t(`dispatch.awbHint.${courier}`)}
            trailing={!fixedTracking && !awbProblem ? <IconCheckCircle size={15} className="text-ok" /> : undefined}
            inputMode={courier === "ups" ? "text" : "numeric"}
            autoComplete="off"
          />
        </div>
        {courier === "other" && <TextInput label={t("dispatch.courierName")} value={courierName} onChange={setCourierName} disabled={readOnly} error={fieldErrors.courier_name} />}
        {!fixedTracking && track && (
          <a href={track} target="_blank" rel="noopener noreferrer" className="-mt-2 inline-flex items-center gap-1 self-start text-[12.5px] font-medium text-action hover:underline">
            {t("dispatch.checkTracking")}
            <IconExternal size={12} />
          </a>
        )}

        <div className="grid gap-4 md:grid-cols-2">
          <Combobox
            label={t("dispatch.recipient")}
            value={partyId}
            onChange={(v, o) => {
              setPartyId(v);
              if (o) {
                setName(o.label);
                if (o.hint) setCountry(o.hint);
              }
            }}
            options={partyOptions}
            onQueryChange={setPartyQ}
            serverFiltered
            loading={parties.isFetching}
            create={{ label: (q) => t("dispatch.useName", { name: q }), onCreate: (q) => (setPartyId(""), setName(q)) }}
            placeholder={t("dispatch.recipientPlaceholder")}
            selectedOption={partyId ? undefined : name ? { value: "", label: name } : undefined}
            disabled={readOnly}
            error={fieldErrors.recipient_name}
          />
          <CountryPicker label={t("dispatch.country")} value={country} onChange={setCountry} disabled={readOnly} />
        </div>

        <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
          <legend className="mb-1 p-0 text-[13px] font-medium text-ink-2">{t("dispatch.contents")}</legend>
          {sets.items.length > 0 && <Select label={t("dispatch.fromSet")} value={setId} onChange={pickSet} options={setOptions} disabled={readOnly} />}
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline p-0">
            {docRows.length === 0 && contents.length === 0 && <li className="px-3 py-3 text-[13px] text-ink-4">{t("dispatch.noDocuments")}</li>}
            {docRows.map((d) => {
              const label = docTitle(typeName(d.document_type_code), d);
              const item = contents.find((c) => c.document_id === d.id);
              return (
                <li key={d.id} className="flex flex-wrap items-center gap-x-3 gap-y-2 px-3 py-2">
                  <label className="flex min-w-0 flex-1 items-center gap-2.5 text-[13px] touch:min-h-11">
                    <input type="checkbox" checked={!!item} onChange={() => toggleDoc(d.id, label)} disabled={readOnly} className="size-4 accent-[var(--color-action)]" />
                    <span className="min-w-0 truncate">{label}</span>
                  </label>
                  {item && (
                    <span className="flex items-center gap-2">
                      <NumberInput label={t("dispatch.originals")} value={String(item.originals)} onChange={(v) => setCount(d.id, "originals", v)} min="0" max="10" steppers className="w-28" disabled={readOnly} />
                      <NumberInput label={t("dispatch.copies")} value={String(item.copies)} onChange={(v) => setCount(d.id, "copies", v)} min="0" max="20" steppers className="w-28" disabled={readOnly} />
                    </span>
                  )}
                </li>
              );
            })}
          </ul>
          {contents.length > 0 && (
            <p className={cn("m-0 text-[12.5px] text-ink-4")}>
              {t("dispatch.totals", { documents: contents.length, originals: contents.reduce((a, c) => a + c.originals, 0), copies: contents.reduce((a, c) => a + c.copies, 0) })}
            </p>
          )}
        </fieldset>

        <Textarea label={t("dispatch.note")} value={note} onChange={setNote} rows={2} disabled={readOnly} />

        {problem && (
          <p role="alert" className="m-0 rounded-control border border-block-line bg-block-tint px-3 py-2 text-[13px] text-block-ink">
            {problem}
          </p>
        )}
      </form>
    </Dialog>
  );
}
