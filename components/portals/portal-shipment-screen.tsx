"use client";

import { supportsServiceRead } from "@/lib/api/core/service-availability";

// POR-02 Partner portal: one shipment (requests, milestones, documents, your uploads) with POR-03 Upload and
// POR-04 Update milestone. A shipment not shared with this person answers 404 with no hint.
import { useState } from "react";
import Link from "next/link";
import { Button, Flag, KeyValueList, PhasePill, Skeleton, formatBytes, useToast } from "@/components/ui";
import { IconArrowLeft, IconFlag, IconUpload } from "@/components/ui/icons";
import { ErrorPanel, StatusText } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { isApiError } from "@/lib/api/core/errors";
import { usePortalShipment, useRecordMilestone, useUploadShipmentDocument, type UploadKind } from "@/lib/api/portals";
import { uploadTone } from "@/lib/api/portals/logic";
import { timeline } from "@/lib/api/share-links/logic";
import { DocumentRows, GoneState, JourneyTimeline, Panel } from "./kit";
import { MilestoneDialog, UploadDialog } from "./portal-dialogs";
import { PortalFrame } from "./portal-frame";

const dateShort = (d: string) => formatDate(d, { day: "numeric", month: "short", year: "numeric" });

export function PortalShipmentScreen({ id }: { id: string }) {
  const t = useT("portals");
  const toast = useToast();
  const settings = useT("settings");
  const available = supportsServiceRead("/portal/shipments/{shipment_id}");
  const q = usePortalShipment(available ? id : null);
  const upload = useUploadShipmentDocument(id);
  const record = useRecordMilestone(id);
  const [uploading, setUploading] = useState<UploadKind | "any" | null>(null);
  const [recording, setRecording] = useState(false);
  const s = q.data;

  return (
    <PortalFrame active="shipments">
      {(session) => {
        if (!available) return <p role="status">{settings("integrations.notAvailable")}</p>;
        const caps = session.capabilities;
        if (q.isLoading)
          return (
            <div className="flex flex-col gap-4" aria-busy="true">
              <h1 className="sr-only">{t("portal.shipment.loading")}</h1>
              <Skeleton className="h-36" rounded="card" />
              <Skeleton className="h-72" rounded="card" />
            </div>
          );
        if (q.error && isApiError(q.error, "not_found")) return <GoneState inline title={t("portal.shipment.notFoundTitle")} body={t("portal.shipment.notFound")} />;
        if (q.error || !s)
          return (
            <>
              <h1 className="sr-only">{t("portal.title")}</h1>
              <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
            </>
          );
        const steps = timeline(s.milestones).map((st, i) => ({ ...st, recorded_by: s.milestones[i]?.recorded_by, note: s.milestones[i]?.note }));
        const departed = s.milestones.find((m) => m.code === "SAILED")?.actual_at ?? s.atd;
        const arrived = s.milestones.find((m) => m.code === "ARRIVED")?.actual_at ?? s.ata;
        const canUpload = caps.upload_kinds.length > 0 && s.phase !== "closed";
        const canMilestone = caps.milestone_codes.length > 0 && s.phase !== "closed";
        return (
          <div data-screen="POR-02" className="flex flex-col gap-4">
            <Link href="/portal?tab=shipments" className="inline-flex w-fit items-center gap-1.5 text-[13px] text-ink-3 hover:text-ink touch:min-h-11">
              <IconArrowLeft size={14} className="rtl:-scale-x-100" />
              {t("portal.shipment.back")}
            </Link>
            <section aria-labelledby="pship-title" className="flex flex-col gap-4 rounded-panel border border-hairline bg-panel p-5 shadow-raise">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex min-w-0 flex-col gap-1">
                  <h1 id="pship-title" className="m-0 flex flex-wrap items-center gap-2 text-[22px] font-semibold tracking-[-0.015em] text-ink">
                    <span className="mono">{s.ref}</span>
                    <PhasePill phase={s.phase} />
                  </h1>
                  <span className="flex flex-wrap items-center gap-1.5 text-[13.5px] text-ink-2">
                    <Flag country={s.origin.country} size={13} /> {s.origin.name} <span className="text-ink-4">→</span> <Flag country={s.destination.country} size={13} /> {s.destination.name}
                  </span>
                </div>
                <div className="flex flex-wrap gap-2 max-md:w-full max-md:[&>*]:flex-1">
                  {canMilestone && (
                    <Button icon={<IconFlag size={14} />} onClick={() => setRecording(true)} size="lg" className="md:h-9">
                      {t("portal.actions.recordMilestone")}
                    </Button>
                  )}
                  {canUpload && (
                    <Button variant="primary" icon={<IconUpload size={14} />} onClick={() => setUploading("any")} size="lg" className="md:h-9">
                      {t("portal.actions.upload")}
                    </Button>
                  )}
                </div>
              </div>
              <KeyValueList
                className="max-sm:grid-cols-2"
                items={[
                  { key: "etd", label: departed ? t("share.public.departed") : t("share.public.etd"), value: departed ? formatDateTime(departed) : s.etd ? dateShort(s.etd) : null },
                  { key: "eta", label: arrived ? t("share.public.arrived") : t("share.public.eta"), value: arrived ? formatDateTime(arrived) : s.eta ? dateShort(s.eta) : null },
                  { key: "carrier", label: t("share.public.carrier"), value: s.carrier },
                  { key: "vessel", label: s.mode === "air" ? t("share.public.flight") : t("share.public.vessel"), value: [s.vessel, s.voyage].filter(Boolean).join(" · ") || null },
                  { key: "goods", label: t("portal.shipment.goods"), value: s.goods, wide: true },
                  ...(s.buyer_po_ref && session.user.kind === "buyer" ? [{ key: "po", label: t("portal.orders.yourPo"), value: s.buyer_po_ref, mono: true }] : []),
                ]}
              />
            </section>
            <div className="grid grid-cols-[minmax(0,1fr)] items-start gap-4 lg:grid-cols-[minmax(0,1.25fr)_minmax(0,1fr)]">
              <div className="flex flex-col gap-4">
                {s.requests.length > 0 && (
                  <Panel title={t("portal.shipment.requests")}>
                    <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                      {s.requests.map((r) => (
                        <li key={r.kind} className="flex flex-wrap items-center gap-3 py-2.5">
                          <span className="flex min-w-0 flex-1 flex-col">
                            <span className="text-[13.5px] font-medium text-ink">{t(`portal.uploadKind.${r.kind}`)}</span>
                            {r.due && <span className="text-[12px] text-ink-4">{t("portal.shipment.due", { date: dateShort(r.due) })}</span>}
                          </span>
                          <StatusText tone={r.state === "done" ? "ok" : r.state === "pending_review" ? "info" : "warn"}>{t(`portal.requestState.${r.state}`)}</StatusText>
                          {r.state === "open" && canUpload && caps.upload_kinds.includes(r.kind) && (
                            <Button size="sm" onClick={() => setUploading(r.kind)}>
                              {t("portal.shipment.uploadThis")}
                            </Button>
                          )}
                        </li>
                      ))}
                    </ul>
                  </Panel>
                )}
                <Panel title={t("share.public.timeline")}>
                  <JourneyTimeline steps={steps} label={t("share.public.timeline")} />
                </Panel>
              </div>
              <div className="flex flex-col gap-4">
                <Panel title={t("share.public.documents")}>
                  {s.documents.length ? <DocumentRows docs={s.documents} downloadLabel={t("share.public.download")} /> : <p className="m-0 py-1 text-[13px] text-ink-4">{t("portal.documents.none")}</p>}
                </Panel>
                {caps.upload_kinds.length > 0 && (
                  <Panel title={t("portal.shipment.yourUploads")}>
                    {s.uploads.length === 0 ? (
                      <p className="m-0 py-1 text-[13px] text-ink-4">{t("portal.shipment.noUploads")}</p>
                    ) : (
                      <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
                        {s.uploads.map((u) => (
                          <li key={u.id} className="flex flex-col gap-1 py-2.5">
                            <span className="flex items-center justify-between gap-2">
                              <span className="truncate text-[13.5px] font-medium text-ink">{u.file_name}</span>
                              <StatusText tone={uploadTone(u.status)}>{t(`portal.uploadStatus.${u.status}`)}</StatusText>
                            </span>
                            <span className="text-[12px] text-ink-4">
                              {t(`portal.uploadKind.${u.kind}`)} · {formatBytes(u.size_bytes)} · {formatRelative(u.uploaded_at)}
                            </span>
                            {u.review_note && <span className="rounded-control bg-block-tint px-2.5 py-1.5 text-[12.5px] text-ink-2">{u.review_note}</span>}
                          </li>
                        ))}
                      </ul>
                    )}
                  </Panel>
                )}
              </div>
            </div>
            {canUpload && (
              <UploadDialog
                open={uploading !== null}
                onClose={() => setUploading(null)}
                kind={session.user.kind}
                kinds={caps.upload_kinds}
                defaultKind={uploading && uploading !== "any" ? uploading : undefined}
                recordRef={s.ref}
                onSubmit={async (input) => {
                  await upload.mutateAsync(input);
                  toast(t("portal.upload.sent", { name: input.file.name }), { tone: "ok" });
                }}
              />
            )}
            {canMilestone && (
              <MilestoneDialog
                open={recording}
                onClose={() => setRecording(false)}
                kind={session.user.kind}
                existing={s.milestones}
                recordRef={s.ref}
                onSubmit={async (input) => {
                  await record.mutateAsync(input);
                  toast(t("portal.milestone.sent"), { tone: "ok" });
                }}
              />
            )}
          </div>
        );
      }}
    </PortalFrame>
  );
}
