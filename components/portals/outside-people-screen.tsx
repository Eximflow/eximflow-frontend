"use client";

// Outside people (portal accounts) and the review of what they upload. No inventory id yet (module spec S:
// "Outside access" and "Review of partner uploads"); lives under Settings.
import { supportsServiceRead } from "@/lib/api/core/service-availability";
import { useMemo, useState } from "react";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { usePaletteAction } from "@/components/shell/palette-actions";
import { ArchiveDialog, DataTable, ErrorPanel, StatusText, type TableColumn } from "@/components/patterns";
import { Button, Combobox, Drawer, EmailInput, EmptyState, Flag, MultiSelect, PartyChip, Pill, RadioGroup, Segmented, Select, TextInput, formatBytes, useToast, type Option } from "@/components/ui";
import { IconPlus, IconSearch } from "@/components/ui/icons";
import { usePhone } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { formatRelative } from "@/lib/format";
import {
  useArchiveExternalUser,
  useExternalUsers,
  useInviteExternalUser,
  usePortalUploads,
  useResendInvite,
  useReviewUpload,
  useSetExternalUserStatus,
  type ExternalUser,
  type ExternalUserKind,
  type PortalUpload,
  type UploadStatus,
} from "@/lib/api/portals";
import { PARTY_ROLE_FOR_KIND, inviteExpired, uploadTone, userStatusTone, validateExternalUser } from "@/lib/api/portals/logic";
import { usePartySearch, useShipmentSearch } from "@/lib/api/risk/lookups";
import { ReasonDialog, useUrlParam, useResetOnOpen } from "@/components/risk/kit";

const KINDS: ExternalUserKind[] = ["cha", "forwarder", "buyer", "supplier"];
const LANGS = ["en", "de", "es", "fr", "pt-BR", "ar", "zh-CN", "vi", "tr", "hi"];

function InviteDrawer({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT("portals");
  const toast = useToast();
  const errorText = useErrorText();
  const phone = usePhone();
  const invite = useInviteExternalUser();
  const [kind, setKind] = useState<ExternalUserKind>("forwarder");
  const [email, setEmail] = useState("");
  const [name, setName] = useState("");
  const [party, setParty] = useState<{ id: string; name: string; roles: string[] } | null>(null);
  const [partyQ, setPartyQ] = useState("");
  const [mode, setMode] = useState<"all_for_party" | "selected">("all_for_party");
  const [shipments, setShipments] = useState<string[]>([]);
  const [shipQ, setShipQ] = useState("");
  const [language, setLanguage] = useState("en");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const parties = usePartySearch(partyQ, PARTY_ROLE_FOR_KIND[kind]);
  const ships = useShipmentSearch(shipQ);
  useResetOnOpen(open, () => {
      setKind("forwarder");
      setEmail("");
      setName("");
      setParty(null);
      setMode("all_for_party");
      setShipments([]);
      setLanguage("en");
      setErrors({});
  });
  const submit = async () => {
    const body = { email: email.trim(), name: name.trim(), kind, party_id: party?.id ?? "", access: { mode, shipment_ids: mode === "selected" && kind !== "supplier" ? shipments : [], purchase_order_ids: [] }, language };
    const issues = validateExternalUser(body, party?.roles);
    if (kind === "supplier" && mode === "selected") issues.push({ field: "access.purchase_order_ids", code: "access_required" });
    if (issues.length) return setErrors(Object.fromEntries(issues.map((i) => [i.field, t(`portal.issues.account.${i.code}`)])));
    setErrors({});
    try {
      await invite.mutateAsync(body);
      toast(t("people.invited", { email: body.email }), { tone: "ok" });
      onClose();
    } catch (err) {
      setErrors({ form: errorText(err) });
    }
  };
  const partyOptions: Option[] = (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country, leading: <Flag country={p.country} size={14} /> }));
  const shipOptions: Option[] = (ships.data ?? []).map((s) => ({ value: s.id, label: s.ref, hint: s.buyer_name ?? undefined }));
  return (
    <Drawer
      open={open}
      onClose={onClose}
      size="sm"
      title={t("people.inviteTitle")}
      description={supportsServiceRead(kind === "supplier" ? "/portal/purchase-orders" : "/portal/shipments") ? t("people.inviteHelp") : t("people.inviteLimited")}
      footer={
        <div className="flex w-full items-center justify-end gap-2">
          {errors.form && (
            <span role="alert" className="me-auto text-[12.5px] text-block-ink">
              {errors.form}
            </span>
          )}
          <Button variant="ghost" onClick={onClose} disabled={invite.isPending} size={phone ? "lg" : "md"}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" loading={invite.isPending} onClick={submit} size={phone ? "lg" : "md"}>
            {t("people.sendInvite")}
          </Button>
        </div>
      }
    >
      <form
        noValidate
        className="flex flex-col gap-4 p-5"
        onSubmit={(e) => {
          e.preventDefault();
          void submit();
        }}
      >
        <Select
          label={t("people.kind")}
          value={kind}
          onChange={(k) => {
            setKind(k as ExternalUserKind);
            setParty(null);
          }}
          options={KINDS.map((k) => ({ value: k, label: t(`portal.kind.${k}`), description: t(`people.kindHelp.${k}`) }))}
        />
        <EmailInput label={t("people.email")} value={email} onChange={setEmail} required error={errors.email} />
        <TextInput label={t("people.name")} value={name} onChange={setName} required error={errors.name} autoComplete="off" />
        <Combobox
          label={t("people.company")}
          value={party?.id ?? ""}
          onChange={(id) => {
            const p = (parties.data ?? []).find((x) => x.id === id);
            setParty(p ? { id: p.id, name: p.name, roles: p.roles } : null);
          }}
          selectedOption={party ? { value: party.id, label: party.name } : undefined}
          options={partyOptions}
          onQueryChange={setPartyQ}
          serverFiltered
          loading={parties.isFetching}
          required
          hint={t("people.companyHelp", { role: t(`people.role.${PARTY_ROLE_FOR_KIND[kind]}`) })}
          error={errors.party_id}
        />
        <div className="flex flex-col gap-2">
          <span className="text-[12.5px] font-medium text-ink-2">{t("people.access")}</span>
          <RadioGroup label={t("people.access")} value={mode} onChange={setMode} options={(["all_for_party", "selected"] as const).map((m) => ({ value: m, label: t(`portal.access.${m}`), disabled: m === "selected" && kind === "supplier" }))} />
        </div>
        {mode === "selected" && kind !== "supplier" && (
          <MultiSelect label={t("people.shipments")} value={shipments} onChange={setShipments} options={shipOptions} onQueryChange={setShipQ} serverFiltered loading={ships.isFetching} error={errors["access.shipment_ids"]} />
        )}
        <Select label={t("people.language")} value={language} onChange={setLanguage} options={LANGS.map((l) => ({ value: l, label: t(`people.lang.${l.replace("-", "_") as "en"}`) }))} hint={t("people.languageHelp")} />
      </form>
    </Drawer>
  );
}

function PeopleTab({ canManage }: { canManage: boolean }) {
  const t = useT("portals");
  const toast = useToast();
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [kind, setKind] = useState("");
  const users = useExternalUsers({ q: q || undefined, kind: (kind || undefined) as ExternalUserKind | undefined });
  const setStatus = useSetExternalUserStatus();
  const resend = useResendInvite();
  const archive = useArchiveExternalUser();
  const [removing, setRemoving] = useState<ExternalUser | null>(null);
  const columns = useMemo<TableColumn<ExternalUser>[]>(
    () => [
      { id: "name", header: t("people.name"), minWidth: 220, value: (r) => r.name, cell: (r) => <span className="flex min-w-0 flex-col leading-tight"><span className="truncate font-medium text-ink">{r.name}</span><span className="truncate text-[12px] text-ink-4">{r.email}</span></span>, card: "title", hideable: false },
      { id: "company", header: t("people.company"), minWidth: 200, value: (r) => r.party_name, cell: (r) => <PartyChip name={r.party_name} country={r.party_country} outside />, card: "subtitle" },
      { id: "kind", header: t("people.kind"), width: 130, value: (r) => r.kind, cell: (r) => <span className="text-ink-2">{t(`portal.kind.${r.kind}`)}</span>, card: "meta" },
      { id: "access", header: t("people.access"), width: 150, value: (r) => r.access.mode, cell: (r) => <span className="text-ink-3">{r.access.mode === "selected" ? t("people.selectedCount", { count: r.access.shipment_ids.length + r.access.purchase_order_ids.length }) : t("people.allForCompany")}</span>, card: "hidden" },
      { id: "status", header: t("people.status"), kind: "status", width: 160, value: (r) => r.status, cell: (r) => <StatusText tone={userStatusTone(r)}>{inviteExpired(r) ? t("people.inviteExpired") : t(`portal.userStatus.${r.status}`)}</StatusText>, card: "badge" },
      { id: "last_seen", header: t("people.lastSeen"), width: 130, value: (r) => r.last_seen_at, cell: (r) => <span className="text-ink-3">{r.last_seen_at ? formatRelative(r.last_seen_at) : t("people.never")}</span>, card: "hidden" },
      { id: "pending", header: t("people.pending"), width: 90, align: "end", value: (r) => r.pending_uploads, cell: (r) => (r.pending_uploads ? <Pill tone="warn">{r.pending_uploads}</Pill> : <span className="text-ink-4">—</span>), card: "hidden" },
    ],
    [t],
  );
  const act = (p: Promise<unknown>, ok: string) => p.then(() => toast(ok, { tone: "ok" })).catch((e) => toast(errorText(e), { tone: "block" }));
  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap gap-2">
        <TextInput label={t("people.search")} labelHidden value={q} onChange={setQ} placeholder={t("people.search")} leading={<IconSearch size={14} />} clearable className="min-w-0 flex-1 sm:max-w-xs" />
        <Select label={t("people.kind")} labelHidden value={kind} onChange={setKind} options={[{ value: "", label: t("people.allKinds") }, ...KINDS.map((k) => ({ value: k, label: t(`portal.kind.${k}`) }))]} className="w-full sm:w-48" />
      </div>
      {users.query.error ? (
        <ErrorPanel error={users.query.error} onRetry={() => users.query.refetch()} />
      ) : !users.query.isLoading && users.items.length === 0 ? (
        <div className="rounded-card border border-hairline bg-panel">
          <EmptyState title={t("people.emptyTitle")} drawing="inbox">
            {q || kind ? t("people.emptyFiltered") : t("people.empty")}
          </EmptyState>
        </div>
      ) : (
        <DataTable
          label={t("people.title")}
          rows={users.items}
          columns={columns}
          getRowId={(r) => r.id}
          sorting="client"
          loading={users.query.isLoading}
          selectable={false}
          fill={false}
          persistKey="outside-people"
          rowActions={
            canManage
              ? (r) => [
                  ...(r.status === "invited" ? [{ id: "resend", label: t("portal.actions.resend"), onSelect: () => act(resend.mutateAsync(r.id), t("people.resent", { email: r.email })) }] : []),
                  r.status === "suspended"
                    ? { id: "restore", label: t("portal.actions.reactivate"), onSelect: () => act(setStatus.mutateAsync({ id: r.id, status: "active", version: r.version }), t("people.restored", { name: r.name })) }
                    : { id: "pause", label: t("portal.actions.suspend"), onSelect: () => act(setStatus.mutateAsync({ id: r.id, status: "suspended", version: r.version }), t("people.paused", { name: r.name })) },
                  { id: "remove", label: t("portal.actions.revoke"), tone: "danger" as const, separator: true, onSelect: () => setRemoving(r) },
                ]
              : undefined
          }
        />
      )}
      {removing && (
        <ArchiveDialog
          open
          onClose={() => setRemoving(null)}
          label={removing.name}
          noun={t("people.noun")}
          onConfirm={() => archive.mutateAsync({ id: removing.id, version: removing.version })}
          dependentHref={() => "/settings/outside-people?tab=uploads"}
          onDone={() => setRemoving(null)}
        />
      )}
    </div>
  );
}

function UploadsTab({ canReview }: { canReview: boolean }) {
  const t = useT("portals");
  const toast = useToast();
  const errorText = useErrorText();
  const [status, setStatus] = useState<UploadStatus>("received_pending_review");
  const uploads = usePortalUploads({ status });
  const review = useReviewUpload();
  const [rejecting, setRejecting] = useState<PortalUpload | null>(null);
  const columns = useMemo<TableColumn<PortalUpload>[]>(
    () => [
      { id: "file", header: t("people.uploads.file"), minWidth: 240, value: (r) => r.file_name, cell: (r) => <span className="flex min-w-0 flex-col leading-tight"><span className="truncate font-medium text-ink">{r.file_name}</span><span className="text-[12px] text-ink-4">{t(`portal.uploadKind.${r.kind}`)} · {formatBytes(r.size_bytes)}</span></span>, card: "title", hideable: false },
      { id: "record", header: t("people.uploads.record"), width: 150, value: (r) => r.record_ref, cell: (r) => <span className="mono text-[12.5px] text-ink-2">{r.record_ref}</span>, card: "subtitle" },
      { id: "from", header: t("people.uploads.from"), minWidth: 200, value: (r) => r.uploaded_by_company, cell: (r) => <span className="flex min-w-0 flex-col leading-tight"><span className="truncate">{r.uploaded_by_name}</span><span className="truncate text-[12px] text-ink-4">{r.uploaded_by_company}</span></span>, card: "subtitle" },
      { id: "when", header: t("people.uploads.when"), width: 120, value: (r) => r.uploaded_at, cell: (r) => <span className="text-ink-3">{formatRelative(r.uploaded_at)}</span>, card: "meta" },
      { id: "note", header: t("people.uploads.note"), minWidth: 180, value: (r) => r.review_note ?? r.note, cell: (r) => <span className="line-clamp-2 text-[12.5px] text-ink-3">{r.review_note ?? r.note ?? "—"}</span>, card: "hidden" },
      { id: "status", header: t("people.status"), kind: "status", width: 190, value: (r) => r.status, cell: (r) => <StatusText tone={uploadTone(r.status)}>{t(`portal.uploadStatus.${r.status}`)}</StatusText>, card: "badge" },
    ],
    [t],
  );
  return (
    <div className="flex flex-col gap-3">
      <Segmented label={t("people.uploads.filter")} value={status} onChange={setStatus} items={(["received_pending_review", "accepted", "rejected"] as UploadStatus[]).map((s) => ({ key: s, label: t(`portal.uploadStatus.${s}`) }))} />
      {uploads.query.error ? (
        <ErrorPanel error={uploads.query.error} onRetry={() => uploads.query.refetch()} />
      ) : !uploads.query.isLoading && uploads.items.length === 0 ? (
        <div className="rounded-card border border-hairline bg-panel">
          <EmptyState title={status === "received_pending_review" ? t("people.uploads.noneTitle") : t("people.uploads.noneOther")} drawing="doc">
            {status === "received_pending_review" ? t("people.uploads.none") : undefined}
          </EmptyState>
        </div>
      ) : (
        <DataTable
          label={t("people.uploads.title")}
          rows={uploads.items}
          columns={columns}
          getRowId={(r) => r.id}
          sorting="client"
          loading={uploads.query.isLoading}
          selectable={false}
          fill={false}
          persistKey="portal-uploads"
          rowActions={
            canReview
              ? (r) =>
                  r.status === "received_pending_review"
                    ? [
                        { id: "accept", label: t("portal.actions.acceptUpload"), onSelect: () => review.mutateAsync({ id: r.id, body: { decision: "accept" } }).then(() => toast(t("people.uploads.accepted", { name: r.file_name }), { tone: "ok" })).catch((e) => toast(errorText(e), { tone: "block" })) },
                        { id: "reject", label: t("portal.actions.rejectUpload"), tone: "danger" as const, onSelect: () => setRejecting(r) },
                      ]
                    : []
              : undefined
          }
        />
      )}
      <ReasonDialog
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={t("portal.actions.rejectUpload")}
        description={rejecting ? t("people.uploads.rejectHelp", { company: rejecting.uploaded_by_company }) : undefined}
        label={t("people.uploads.whatToChange")}
        confirmLabel={t("portal.actions.rejectUpload")}
        onConfirm={async (note) => {
          if (!rejecting) return;
          await review.mutateAsync({ id: rejecting.id, body: { decision: "reject", note } });
          toast(t("people.uploads.rejected"), { tone: "warn" });
        }}
      />
    </div>
  );
}

export function OutsidePeopleScreen() {
  const t = useT("portals");
  const canManage = usePermission("members:manage");
  const canReview = usePermission("documents:write");
  const [tab, setTab] = useUrlParam("tab");
  const [inviting, setInviting] = useState(false);
  const current = tab === "uploads" ? "uploads" : "people";
  const settings = useT("settings");
  const available = supportsServiceRead("/portal-uploads");
  const pending = usePortalUploads({ status: "received_pending_review" }, { enabled: available });
  usePaletteAction(canManage ? { id: "outside-invite", label: t("people.inviteTitle"), icon: "plus", run: () => setInviting(true) } : null);
  return (
    <div data-screen="SET-06b" className="flex min-w-0 flex-col">
      <PageHeader
        title={t("people.title")}
        meta={t("people.subtitle")}
        actions={
          canManage ? (
            <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setInviting(true)}>
              {t("portal.actions.invite")}
            </Button>
          ) : undefined
        }
      />
      <PageBody>
        <Segmented
          label={t("people.tabs")}
          value={current}
          onChange={(k) => setTab(k === "people" ? null : k)}
          items={[
            { key: "people", label: t("people.tabPeople") },
            { key: "uploads", label: t("people.tabUploads"), count: pending.items.length || undefined },
          ]}
          className="w-fit"
        />
        {current === "people" ? <PeopleTab canManage={canManage} /> : available ? <UploadsTab canReview={canReview} /> : <p role="status">{settings("integrations.notAvailable")}</p>}
      </PageBody>
      <InviteDrawer open={inviting} onClose={() => setInviting(false)} />
    </div>
  );
}
