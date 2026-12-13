"use client";

// PO-03 Purchase order preview
import { useMemo, useState } from "react";
import { GeneratedDocumentSurface } from "@/components/patterns";
import { NoAccess } from "@/components/patterns/states/states";
import { documentPreviewKey, previewHtml } from "@/components/patterns/documents/data";
import { Button, Checkbox, ContactPicker, DateInput, Dialog, IconDownload, IconSend, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { FocusBar } from "@/components/shell/focus-shell";
import { useAiEnabled } from "@/lib/api/me";
import { getApiMode } from "@/lib/api/core/config";
import { callOp } from "@/lib/api/core/ops";
import { useQueryClient } from "@tanstack/react-query";
import { useT } from "@/lib/i18n";
import { purchasingKeys, type PurchaseOrderDetail } from "@/lib/api/purchasing";
import { installSupplierPoPreview } from "@/lib/api/purchasing/preview-mock";
import { usePurchaseOrder } from "@/lib/api/purchasing/hooks";
import { ErrorPanel, FormSkeleton } from "@/components/patterns";
import { useApiErrorText, usePermSet, useToday } from "@/components/products/shared";

installSupplierPoPreview();

export function PurchaseOrderPreviewScreen({ id }: { id: string }) {
  const t = useT("purchasing");
  const po = usePurchaseOrder(id);
  const d = po.data;
  return (
    <div data-screen="PO-03" className="flex min-h-dvh flex-col bg-canvas">
      <FocusBar title={d ? t("preview.title", { ref: d.ref }) : t("preview.titleLoading")} subtitle={d?.supplier_name ?? undefined} doneHref={`/purchasing/orders/${id}`} doneLabel={t("preview.done")} />
      <main className="flex min-w-0 flex-1 flex-col">
        {po.error ? <ErrorPanel error={po.error} onRetry={() => void po.refetch()} /> : !d ? <div className="p-6"><FormSkeleton /></div> : <PreviewBody po={d} />}
      </main>
    </div>
  );
}

function PreviewBody({ po }: { po: PurchaseOrderDetail }) {
  const t = useT("purchasing");
  const toast = useToast();
  const today = useToday();
  const client = useQueryClient();
  const errorText = useApiErrorText("purchasing");
  const ai = useAiEnabled();
  const { perms } = usePermSet();
  const canWrite = perms.has("documents:write") || perms.has("trade:write");
  const [template, setTemplate] = useState("standard");
  const [docDate, setDocDate] = useState(today);
  const [aiAssist, setAiAssist] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const request = useMemo(() => ({ type: "SUPPLIER_PO" as const, purchase_order_id: po.id, doc_date: docDate, template_id: template === "standard" ? null : template, ai_assist: aiAssist && ai.enabled }), [po.id, docDate, template, aiAssist, ai.enabled]);
  // A generated copy is a snapshot with its own number, date and totals.
  // Only preview the live order again after the person changes the inputs.
  const [editing, setEditing] = useState(false);
  const source = !editing && getApiMode() === "http" && po.document?.generated_document_id
    ? { generatedDocumentId: po.document.generated_document_id }
    : request;
  // The surface owns the one live preview request. A second `useDocumentPreview` here sent the same POST twice
  // (two query keys), so the page double-fired it; Download reads the HTML once, when asked.
  const [downloading, setDownloading] = useState(false);

  const generate = async () => {
    setGenerating(true);
    try {
      await callOp("generate_document", { body: request });
      await client.invalidateQueries({ queryKey: purchasingKeys.detail(po.id) });
      setEditing(false);
      toast(t("preview.generated", { ref: po.ref }), { tone: "ok" });
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    } finally {
      setGenerating(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    let html: string;
    try {
      // The surface already fetched this exact preview: reuse it, ask again only when it isn't there.
      html = client.getQueryData<string>(documentPreviewKey(source, `${po.version}-${template}-${docDate}-${aiAssist}`)) ?? (await previewHtml(source));
    } catch (err) {
      toast(errorText(err), { tone: "block" });
      return;
    } finally {
      setDownloading(false);
    }
    const url = URL.createObjectURL(new Blob([html], { type: "text/html" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${po.ref}${po.document ? `-v${po.document.document_version}` : ""}.html`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  };

  // The backend refuses the preview of a purchase order to roles that can't see supplier costs (403). The order
  // carries the server's own verdict (`costs_visible`, custom roles included): say so instead of asking (FE #432).
  if (!po.costs_visible) return <NoAccess reason="costs" className="flex-1" />;

  return (
    <div className="mx-auto flex w-full max-w-[1600px] flex-1 flex-col px-4 py-4 md:px-6 md:py-6">
      <GeneratedDocumentSurface
        screen="PO-03"
        title={t("preview.surfaceTitle")}
        documentId={po.document?.document_id ?? null}
        docNumber={po.document?.doc_number ?? po.ref}
        version={po.document?.document_version ?? 1}
        request={source}
        previewKey={`${po.version}-${template}-${docDate}-${aiAssist}`}
        form={(locked) => (
          <div className="flex flex-col gap-4 p-4">
            <Select label={t("preview.template")} value={template} onChange={(v) => { setTemplate(v); setEditing(true); }} disabled={locked} options={[{ value: "standard", label: t("preview.templateStandard") }, { value: "with_packing", label: t("preview.templatePacking") }]} />
            <DateInput label={t("preview.docDate")} value={docDate} onChange={(v) => { setDocDate(v ?? today); setEditing(true); }} disabled={locked} />
            {ai.enabled && <Checkbox checked={aiAssist} onChange={(v) => { setAiAssist(v); setEditing(true); }} label={t("preview.aiAssist")} description={t("preview.aiAssistHint")} disabled={locked} />}
            <p className="m-0 text-[12.5px] text-ink-4">{po.document ? t("preview.versionNote", { v: po.document.document_version }) : t("preview.notGenerated")}</p>
          </div>
        )}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={<IconDownload size={14} />} loading={downloading} onClick={() => void download()}>
              {t("preview.download")}
            </Button>
            {canWrite && (
              <Button size="sm" variant="secondary" loading={generating} onClick={() => void generate()}>
                {po.document ? t("preview.regenerate") : t("preview.generate")}
              </Button>
            )}
            {canWrite && (
              <Button size="sm" variant="primary" icon={<IconSend size={14} />} onClick={() => setSending(true)} disabled={po.status === "draft"} title={po.status === "draft" ? t("preview.issueFirst") : undefined}>
                {t("preview.send")}
              </Button>
            )}
          </div>
        }
        onFinalized={() => void client.invalidateQueries({ queryKey: purchasingKeys.detail(po.id) })}
        onRevised={() => void client.invalidateQueries({ queryKey: purchasingKeys.detail(po.id) })}
      />
      {sending && <SendDialog po={po} onClose={() => setSending(false)} />}
    </div>
  );
}

function SendDialog({ po, onClose }: { po: PurchaseOrderDetail; onClose: () => void }) {
  const t = useT("purchasing");
  const toast = useToast();
  const errorText = useApiErrorText("purchasing");
  const [channel, setChannel] = useState<"email" | "whatsapp">("email");
  const [contact, setContact] = useState("");
  const [subject, setSubject] = useState(t("send.defaultSubject", { ref: po.ref }));
  const [body, setBody] = useState(t("send.defaultBody", { ref: po.ref }));
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  // Null when the supplier is withheld from this role; then there is no one to send to.
  const supplierId = po.supplier_id;
  return (
    <Dialog
      open
      onClose={onClose}
      size="lg"
      title={t("send.title", { ref: po.ref })}
      description={t("send.description")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={busy}
            disabled={!contact || !supplierId}
            onClick={async () => {
              if (!supplierId) return;
              setBusy(true);
              setError(null);
              try {
                await callOp("send_message", { body: { channel, contact_ids: [contact], party_id: supplierId, subject_type: "purchase_order", subject_id: po.id, subject: channel === "email" ? subject : null, body, document_ids: po.document ? [po.document.document_id] : [], confirm_first_contact: true } });
                toast(t("send.queued", { ref: po.ref }), { tone: "ok", description: t("send.queuedHint"), undo: () => toast(t("send.undone"), { tone: "info" }) });
                onClose();
              } catch (err) {
                setError(errorText(err));
              } finally {
                setBusy(false);
              }
            }}
          >
            {t("send.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <Segmented label={t("send.channel")} value={channel} onChange={setChannel} items={[{ key: "email", label: t("send.email") }, { key: "whatsapp", label: t("send.whatsapp") }]} />
        <ContactPicker label={t("send.to")} required partyId={po.supplier_id} value={contact} onChange={setContact} />
        {channel === "email" && <TextInput label={t("send.subject")} value={subject} onChange={setSubject} />}
        <Textarea label={t("send.message")} value={body} onChange={setBody} rows={5} />
        <p className="m-0 text-[12.5px] text-ink-4">{po.document ? t("send.attached", { ref: po.document.doc_number, v: po.document.document_version }) : t("send.noDocument")}</p>
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
