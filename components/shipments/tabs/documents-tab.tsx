"use client";

import dynamic from "next/dynamic";

// SHP-03f Documents — the required checklist and the documents themselves. Requirements come from the rule packs
// (country pack + buyer rules), grouped by the checkpoint they're needed for; each shows who provides it, its
// owner, due date, status, why it's required, and whether it blocks customs. Generate, upload and open link to the
// documents module; waive needs a reason and can be withdrawn. Findings from the cross-check live in DOC-09.
import { requiredProgress } from "@/lib/api/documents/logic/required-progress";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { useEffect, useId, useState } from "react";
import { cn } from "@/lib/cn";
import { Button, ButtonLink, Countdown, Dialog, DropdownMenu, EmptyState, IconButton, IconMore, IconRefresh, Pill, Textarea, Tooltip, useToast, type MenuEntry } from "@/components/ui";
import { AiLabel } from "@/components/ai";
import { formatRelative } from "@/lib/format";
import { useAiFeature } from "@/lib/api/me";
import { useErrorText } from "@/lib/i18n/errors";
import { relatedHref, useRefreshRequirements, useRunShipmentCheck, useShipmentDocuments, useShipmentPeople, useShipmentRequirements, useUnwaiveRequirement, useWaiveRequirement, type RequiredDocument, type RequiredDocStatus } from "@/lib/api/shipments";
import { documentsByOrigin } from "@/lib/api/shipments";
import { groupByStage, validateWaiveReason, waiveActions } from "@/lib/api/shipments/logic";
import type { Tone } from "@/lib/api/core/types";
import { looseT, useShipLabels, useShipT } from "../i18n";
import { useShipmentRecord } from "../record/context";
// #129 origin certificates start
import { OriginCertificatesSection } from "@/components/documents/origin-certificates-section";
// #129 end
import { DialogActions, DialogError, useResetOnOpen } from "../dialogs/common";
import { Section, SectionState, TabTitle } from "./section";
// BEGIN DOC-15 legalisation (#132)
import { LegalisationsSection } from "@/components/documents/legalisations-section";
// END DOC-15 legalisation (#132)
// #229 out-of-date
import { OutOfDateBadge, useOutOfDateFlags } from "@/components/documents/out-of-date";
import { usePermission } from "@/lib/permissions";
// #151 cloud drives
import { SaveToDriveSection } from "@/components/drives/save-to-drive";
// #151 end
// BM-180 government files (#162)
import { GovFilesMenu } from "@/components/gov-files";

const LcChecklist = dynamic(() => import("./lc-checklist").then((m) => m.LcChecklist));

const STATUS_TONE: Record<RequiredDocStatus, Tone> = { missing: "block", received: "info", in_review: "warn", approved: "ok", waived: "neutral" };

function WaiveDialog({ doc, onClose }: { doc: RequiredDocument | null; onClose: () => void }) {
  const t = useShipT();
  const toast = useToast();
  const ctx = useShipmentRecord();
  const formId = useId();
  const waive = useWaiveRequirement(ctx.id);
  const [reason, setReason] = useState("");
  const [tried, setTried] = useState(false);
  useResetOnOpen(doc ? doc.document_type_code : null, () => {
    setReason("");
    setTried(false);
  });
  useEffect(() => {
    if (doc) {
      waive.reset();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- clear the last attempt's error when it opens
  }, [doc]);
  const problem = validateWaiveReason(reason);
  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    setTried(true);
    if (!doc || problem) return;
    waive.mutate({ code: doc.document_type_code, reason: reason.trim() }, { onSuccess: () => (toast(t("documents.waived", { name: doc.name }), { tone: "ok" }), onClose()) });
  };
  return (
    <Dialog open={!!doc} onClose={onClose} size="sm" title={t("documents.waiveTitle", { name: doc?.name ?? "" })} description={t("documents.waiveDescription")} footer={<DialogActions form={formId} onCancel={onClose} busy={waive.isPending} primary={t("documents.waiveAction")} />}>
      <form id={formId} onSubmit={submit} noValidate className="flex flex-col gap-3 px-5 py-4">
        <Textarea label={t("documents.waiveReason")} required value={reason} onChange={setReason} rows={3} maxLength={500} error={tried && problem ? t("documents.waiveReasonNeeded") : undefined} hint={t("documents.waiveHint")} />
        <DialogError error={waive.error} />
      </form>
    </Dialog>
  );
}

function Row({ doc, onWaive }: { doc: RequiredDocument; onWaive: (d: RequiredDocument) => void }) {
  const t = useShipT();
  const router = useRouter();
  const L = useShipLabels();
  const l = looseT(t);
  const toast = useToast();
  const errorText = useErrorText();
  const ctx = useShipmentRecord();
  const people = useShipmentPeople();
  const unwaive = useUnwaiveRequirement(ctx.id);
  const acts = waiveActions(doc);
  const owner = people.nameOf(doc.owner_user_id);
  const generateHref = `/documents?shipment_id=${encodeURIComponent(ctx.id)}&generate=${encodeURIComponent(doc.document_type_code)}`;
  const uploadHref = `/documents?shipment_id=${encodeURIComponent(ctx.id)}&upload=${encodeURIComponent(doc.document_type_code)}`;
  const menu: MenuEntry[] = [
    doc.current_document_id && { key: "open", label: t("documents.open"), onSelect: () => router.push(relatedHref.document(doc.current_document_id!)) },
    ctx.canWrite && doc.provider === "us" && { key: "generate", label: t("documents.generate"), onSelect: () => router.push(generateHref) },
    ctx.canWrite && { key: "upload", label: t("documents.upload"), onSelect: () => router.push(uploadHref) },
    ctx.canWrite && acts.waive && { kind: "separator" as const, key: "s" },
    ctx.canWrite && acts.waive && { key: "waive", label: t("documents.waive"), onSelect: () => onWaive(doc) },
    ctx.canWrite && acts.unwaive && { key: "unwaive", label: t("documents.unwaive"), onSelect: () => unwaive.mutate({ code: doc.document_type_code }, { onSuccess: () => toast(t("documents.unwaived", { name: doc.name }), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) }) },
  ].filter(Boolean) as MenuEntry[];

  return (
    <li id={`doc-${doc.document_type_code}`} className="group flex scroll-mt-24 flex-wrap items-center gap-x-3 gap-y-1.5 py-2.5 target:rounded-control target:bg-action-tint/50 sm:flex-nowrap">
      <div className="min-w-0 flex-1 basis-56">
        <div className="flex flex-wrap items-center gap-2">
          {doc.current_document_id ? (
            <Link href={relatedHref.document(doc.current_document_id)} className="truncate text-[13.5px] font-medium text-ink hover:text-action">
              {doc.name}
            </Link>
          ) : (
            <span className="truncate text-[13.5px] font-medium text-ink">{doc.name}</span>
          )}
          {doc.level === "conditional" && <span className="text-[11.5px] text-ink-4">{t("documents.conditional")}</span>}
          {doc.blocks_customs && <Pill tone="warn">{t("plan.docs.blocksCustoms")}</Pill>}
        </div>
        <div className="mt-0.5 flex flex-wrap items-center gap-x-2 text-[12px] text-ink-4">
          <span>{l(`documents.provider.${doc.provider}`, doc.provider)}</span>
          {owner && <span>· {owner}</span>}
          {doc.sources.length > 0 && (
            <Tooltip content={<span className="whitespace-pre-line">{doc.sources.join("\n")}</span>}>
              <button type="button" className="hit-y rounded-sm underline decoration-dotted underline-offset-2 hover:text-ink">
                · {t("documents.why", { count: doc.sources.length })}
              </button>
            </Tooltip>
          )}
          {doc.status === "waived" && doc.waived_reason && <span className="truncate">· {t("documents.waivedBecause", { reason: doc.waived_reason })}</span>}
        </div>
      </div>
      <div className="flex shrink-0 items-center gap-3">
        {doc.due_at && doc.status !== "approved" && doc.status !== "waived" ? <Countdown to={doc.due_at} /> : <span className="w-16" />}
        <span className={cn("inline-flex min-w-[84px] items-center gap-1.5 text-[12.5px] font-medium", STATUS_TONE[doc.status] === "block" ? "text-block-ink" : STATUS_TONE[doc.status] === "warn" ? "text-warn-ink" : STATUS_TONE[doc.status] === "ok" ? "text-ok-ink" : STATUS_TONE[doc.status] === "info" ? "text-action" : "text-ink-4")}>
          <span aria-hidden="true" className={cn("size-[7px] rounded-full", STATUS_TONE[doc.status] === "block" ? "bg-block" : STATUS_TONE[doc.status] === "warn" ? "bg-warn" : STATUS_TONE[doc.status] === "ok" ? "bg-ok" : STATUS_TONE[doc.status] === "info" ? "bg-action" : "bg-ink-5")} />
          {L.docStatus(doc.status, doc.status_label)}
        </span>
        {menu.length > 0 ? <DropdownMenu label={t("documents.actions", { name: doc.name })} items={menu} trigger={<IconButton label={t("documents.actions", { name: doc.name })} icon={<IconMore size={15} />} size="sm" />} /> : <span className="w-7" />}
      </div>
    </li>
  );
}

export function DocumentsTab() {
  const t = useShipT();
  const router = useRouter();
  const l = looseT(t);
  const toast = useToast();
  const errorText = useErrorText();
  const ctx = useShipmentRecord();
  const req = useShipmentRequirements(ctx.id);
  const docs = useShipmentDocuments(ctx.id);
  // #229 out-of-date: one extra query for this shipment's flagged documents; never blocks the list
  const canReadTrade = usePermission("trade:read");
  const { flags } = useOutOfDateFlags(ctx.id, canReadTrade);
  const refresh = useRefreshRequirements(ctx.id);
  const check = useRunShipmentCheck(ctx.id);
  const aiCheck = useAiFeature("document_check");
  const [waiving, setWaiving] = useState<RequiredDocument | null>(null);
  const r = req.data;
  const { done, total } = requiredProgress(r?.documents ?? []);
  const groups = groupByStage(r?.documents ?? []);
  const { generated, received } = documentsByOrigin(docs.data?.items ?? []);

  const runCheck = () =>
    check.mutate(undefined, {
      onSuccess: (run) =>
        toast(run.blocking_count + run.warning_count === 0 ? t("documents.checkClean") : t("documents.checkFound", { blocking: run.blocking_count, warnings: run.warning_count }), {
          tone: run.blocking_count ? "warn" : "ok",
          action: { label: t("documents.openCheck"), onClick: () => router.push(`/shipments/${ctx.routeKey}/consistency`) },
        }),
      onError: (e) => toast(errorText(e), { tone: "block" }),
    });

  return (
    <div className="flex flex-col gap-4" data-screen="SHP-03f">
      <TabTitle screen="SHP-03f">{t("record.tabs.documents")}</TabTitle>
      {canReadTrade && ctx.detail.lc_id && <LcChecklist lcId={ctx.detail.lc_id} requirements={r?.documents ?? []} />}
      <Section
        title={t("documents.required")}
        count={r ? `${done}/${total}` : undefined}
        description={r ? [r.rules_source ? t("documents.rules", { source: r.rules_source }) : null, r.computed_at ? t("documents.computed", { when: formatRelative(r.computed_at) }) : null].filter(Boolean).join(" · ") : undefined}
        actions={
          <>
            {/* BM-180 government files (#162): shows only when the packs define shipment files */}
            <GovFilesMenu recordType="shipment" records={[{ id: ctx.id }]} canWrite={ctx.canWrite} />
            <ButtonLink size="sm" variant="secondary" href={`/shipments/${ctx.routeKey}/consistency`}>
              {t("documents.openCheck")}
            </ButtonLink>
            {aiCheck.enabled && <AiLabel size="xs">{t("documents.aiChecks")}</AiLabel>}
            {ctx.canWrite && (
              <Button size="sm" variant="ghost" icon={<IconRefresh size={13} />} loading={refresh.isPending} onClick={() => refresh.mutate({}, { onSuccess: () => toast(t("documents.refreshed"), { tone: "ok" }), onError: (e) => toast(errorText(e), { tone: "block" }) })}>
                {t("documents.refresh")}
              </Button>
            )}
            {ctx.canWrite && (
              <Button size="sm" variant="secondary" loading={check.isPending} onClick={runCheck}>
                {t("documents.runCheck")}
              </Button>
            )}
          </>
        }
      >
        <SectionState loading={req.isLoading} error={req.error} onRetry={() => req.refetch()} rows={5} />
        {r && r.outstanding_for_customs.length > 0 && <p className="m-0 mb-2 rounded-control bg-warn-tint/60 px-3 py-2 text-[12.5px] text-ink-2">{t("documents.forCustoms", { count: r.outstanding_for_customs.length })}</p>}
        {r && groups.length === 0 && <EmptyState compact drawing="doc" title={t("documents.noneRequired")} />}
        {groups.map((g) => (
          <div key={g.stage} className="border-t border-hairline pt-2 first:border-0 first:pt-0">
            <h3 className="m-0 mt-2 text-[11px] font-semibold uppercase tracking-[0.06em] text-ink-4">{l(`documents.stage.${g.stage}`, g.stage)}</h3>
            <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
              {g.docs.map((d) => (
                <Row key={d.document_type_code} doc={d} onWaive={setWaiving} />
              ))}
            </ul>
          </div>
        ))}
      </Section>

      {/* #129 origin certificates start */}
      <OriginCertificatesSection shipmentId={ctx.id} canWrite={ctx.canWrite} />
      {/* #129 end */}

      {/* #151 cloud drives */}
      <SaveToDriveSection shipmentId={ctx.id} canWrite={ctx.canWrite} />
      {/* #151 end */}

      <div className="grid gap-4 lg:grid-cols-2">
        {([["generated", generated], ["received", received]] as const).map(([kind, list]) => (
          <Section key={kind} title={t(`documents.${kind}`)} count={list.length}>
            <SectionState loading={docs.isLoading} error={docs.error} onRetry={() => docs.refetch()} rows={2} />
            {!docs.isLoading && list.length === 0 && <p className="m-0 text-[13px] text-ink-4">{t(`documents.${kind}Empty`)}</p>}
            <ul className="m-0 flex list-none flex-col divide-y divide-hairline p-0">
              {list.map((doc) => (
                <li key={doc.id} className="flex items-center gap-3 py-2">
                  <span className="mono w-14 shrink-0 text-[11.5px] text-ink-4">{doc.document_type_code}</span>
                  <Link href={relatedHref.document(doc.id)} className="min-w-0 flex-1 truncate text-[13px] text-ink hover:text-action">
                    {doc.doc_number ?? doc.original_filename}
                  </Link>
                  <span className="shrink-0 text-[12px] text-ink-4">v{doc.version}</span>
                  {doc.is_current && flags.has(doc.id) && <OutOfDateBadge />}
                  <span className="w-24 shrink-0 truncate text-end text-[12px] text-ink-3">{l(`documents.docStatus.${doc.status}`, doc.status)}</span>
                </li>
              ))}
            </ul>
          </Section>
        ))}
      </div>
      {/* BEGIN DOC-15 legalisation (#132) */}
      <LegalisationsSection shipmentId={ctx.id} canWrite={ctx.canWrite} />
      {/* END DOC-15 legalisation (#132) */}
      <WaiveDialog doc={waiving} onClose={() => setWaiving(null)} />
    </div>
  );
}
