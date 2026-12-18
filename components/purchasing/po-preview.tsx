"use client";

// PO-03 Purchase order preview
import { useMemo, useState } from "react";
import { GeneratedDocumentSurface } from "@/components/patterns";
import { NoAccess } from "@/components/patterns/states/states";
import { documentPreviewKey, previewHtml } from "@/components/patterns/documents/data";
import { Button, Checkbox, ConfirmDialog, ContactPicker, DateInput, Dialog, IconDownload, IconSend, Segmented, Select, TextInput, Textarea, useToast } from "@/components/ui";
import { FocusBar } from "@/components/shell/focus-shell";
import { useAiFeature } from "@/lib/api/me";
import { downloadDraftPdf, downloadGeneratedPdf } from "@/lib/api/sales/documents";
import { getApiMode } from "@/lib/api/core/config";
import { useContacts } from "@/lib/api/reference/contacts";
import { ApiError } from "@/lib/api/core/errors";
import { callOp } from "@/lib/api/core/ops";
import { useQuery, useQueryClient } from "@tanstack/react-query";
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
  const ai = useAiFeature("document_drafting");
  const { perms } = usePermSet();
  const canWrite = perms.has("documents:write") || perms.has("trade:write");
  const [chosenTemplate, setTemplate] = useState<string | null>(null);
  const templates = useQuery({
    queryKey: ["supplier-po", po.id, "templates"],
    enabled: po.costs_visible && canWrite && getApiMode() === "http",
    queryFn: async ({ signal }) => {
      const choices: { value: string; label: string }[] = [];
      let cursor: string | null = null;
      do {
        const page: import("@/lib/api/documents/types").DocumentTemplatePage = await callOp("list_templates", { query: { type: "SUPPLIER_PO", limit: 200, cursor }, signal });
        for (const item of page.items) {
          if (item.is_active && !item.archived_at && item.document_type_code === "SUPPLIER_PO") {
            choices.push({ value: item.id, label: item.name });
          }
        }
        cursor = page.next_cursor ?? null;
      } while (cursor);
      return choices;
    },
  });
  const [chosenDate, setDocDate] = useState<string | null>(null);
  const [aiAssist, setAiAssist] = useState(false);
  const [generating, setGenerating] = useState(false);
  const [sending, setSending] = useState(false);
  const snapshotId = getApiMode() === "http" ? po.document?.generated_document_id : undefined;
  const snapshot = useQuery({
    queryKey: ["supplier-po", po.id, "snapshot", snapshotId],
    enabled: !!snapshotId && po.costs_visible,
    queryFn: () => callOp("get_generated_document", { path: { generated_document_id: snapshotId! } }),
    retry: false,
  });
  const template = chosenTemplate ?? snapshot.data?.template_id ?? "standard";
  const docDate = chosenDate ?? snapshot.data?.doc_date ?? today;
  const loadingSnapshot = !!snapshotId && snapshot.isLoading;
  const request = useMemo(() => ({ type: "SUPPLIER_PO" as const, purchase_order_id: po.id, doc_date: docDate, template_id: template === "standard" ? null : template, ai_assist: aiAssist && ai.enabled }), [po.id, docDate, template, aiAssist, ai.enabled]);
  // A generated copy is a snapshot with its own number, date and totals.
  // Only preview the live order again after the person changes the inputs.
  const [editing, setEditing] = useState(false);
  const source = !editing && getApiMode() === "http" && po.document?.generated_document_id
    ? { generatedDocumentId: po.document.generated_document_id }
    : request;
  // The surface owns the one live preview request. A second `useDocumentPreview` here sent the same POST twice
  // (two query keys), so the page double-fired it; HTTP downloads use the PDF endpoints.
  const [downloading, setDownloading] = useState(false);

  const generate = async () => {
    setGenerating(true);
    try {
      await callOp("generate_document", { body: request });
      await client.invalidateQueries({ queryKey: purchasingKeys.detail(po.id) });
      setTemplate(null);
      setDocDate(null);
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
      if (getApiMode() === "http") {
        const ref = po.ref.replaceAll("/", "_");
        if ("generatedDocumentId" in source) {
          await downloadGeneratedPdf(source.generatedDocumentId, `${ref}-v${po.document?.document_version}.pdf`);
        } else {
          await downloadDraftPdf(source, `${ref}-draft.pdf`);
        }
        return;
      }
      // The mock surface already fetched this exact preview: reuse it, ask again only when it isn't there.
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
            <Select label={t("preview.template")} value={template} onChange={(v) => { setTemplate(v); setEditing(true); }} disabled={locked || generating || loadingSnapshot} options={[{ value: "standard", label: t("preview.templateStandard") }, ...(getApiMode() === "mock" ? [{ value: "with_packing", label: t("preview.templatePacking") }] : templates.data ?? [])]} />
            {templates.error && <ErrorPanel error={templates.error} onRetry={() => void templates.refetch()} compact />}
            <DateInput label={t("preview.docDate")} value={docDate} onChange={(v) => { setDocDate(v ?? today); setEditing(true); }} disabled={locked || generating || loadingSnapshot} />
            {ai.enabled && <Checkbox checked={aiAssist} onChange={(v) => { setAiAssist(v); setEditing(true); }} label={t("preview.aiAssist")} description={t("preview.aiAssistHint")} disabled={locked || generating || loadingSnapshot} />}
            {snapshot.error && <ErrorPanel error={snapshot.error} onRetry={() => void snapshot.refetch()} compact />}
            {!editing && snapshotId && snapshot.data?.ai_explanation && <p role="status" className="m-0 text-sm">{snapshot.data.ai_explanation}</p>}
            <p className="m-0 text-[12.5px] text-ink-4">{po.document ? t("preview.versionNote", { v: po.document.document_version }) : t("preview.notGenerated")}</p>
          </div>
        )}
        actions={
          <div className="flex flex-wrap gap-2">
            <Button size="sm" variant="secondary" icon={<IconDownload size={14} />} loading={downloading} onClick={() => void download()}>
              {t("preview.download")}
            </Button>
            {canWrite && (
              <Button size="sm" variant="secondary" disabled={loadingSnapshot || !!snapshot.error} loading={generating} onClick={() => void generate()}>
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
  const inbox = useT("inbox");
  const target = useContacts(supplierId).data?.find((c) => c.id === contact);
  const address = channel === "email" ? target?.email : target?.whatsapp;
  const recipient = JSON.stringify([contact, channel, address]);
  const [confirming, setConfirming] = useState<string | null>(null);
  const submit = async (confirmed: boolean) => {
    if (!supplierId) return;
    setBusy(true);
    setError(null);
    try {
      const queued = await callOp("send_message", { body: { channel, contact_ids: [contact], party_id: supplierId, subject_type: "purchase_order", subject_id: po.id, subject: channel === "email" ? subject : null, body, document_ids: po.document ? [po.document.document_id] : [], confirm_first_contact: confirmed } });
      const remaining = queued.undo_until ? Date.parse(queued.undo_until) - Date.now() : 0;
      toast(t("send.queued", { ref: po.ref }), {
        tone: "ok",
        ...(remaining > 0 && queued.outbox_item_id ? {
          duration: remaining,
          undo: async () => {
            try {
              await callOp("undo", { path: { outbox_item_id: queued.outbox_item_id } });
              toast(`${t("send.message")} · ${t("status.cancelled")}`, { tone: "info" });
            } catch (err) {
              toast(errorText(err), { tone: "block" });
            }
          },
        } : {}),
      });
      onClose();
    } catch (err) {
      if (!confirmed && err instanceof ApiError && err.code === "first_contact_unconfirmed" && address) {
        setConfirming(recipient);
      } else {
        setError(errorText(err));
      }
    } finally {
      setBusy(false);
    }
  };
  return (
    <>
    <ConfirmDialog
      open={confirming === recipient}
      onClose={() => setConfirming(null)}
      title={inbox("composer.firstContactTitle")}
      confirmLabel={inbox("composer.firstContactConfirm")}
      busy={busy}
      onConfirm={() => {
        setConfirming(null);
        void submit(true);
      }}
    >
      <p>{inbox("composer.firstContactBody")}</p>
      <p>{target?.name} <bdi>{address}</bdi></p>
    </ConfirmDialog>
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
            onClick={() => void submit(false)}
          >
            {t("send.confirm")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <Segmented label={t("send.channel")} value={channel} onChange={setChannel} items={[{ key: "email", label: t("send.email") }]} />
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
    </>
  );
}
