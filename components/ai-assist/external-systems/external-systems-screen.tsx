// AIA-04 External systems
"use client";

import { supportsServiceList } from "@/lib/api/core/service-availability";
import Link from "next/link";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { formatDateTime, formatNumber, formatRelative } from "@/lib/format";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { isApiError, type ApiError, type Dependent } from "@/lib/api/core/errors";
import { useMe } from "@/lib/api/me";
import { useAnyAiFeature } from "@/lib/api/ai-admin";
import {
  MCP_SCOPES,
  connectionStatus,
  domainMatches,
  partnerUrlProblem,
  scopeProblem,
  toolState,
  useAgentEndpoints,
  useAuthorizePartner,
  useConnectPartner,
  useDisconnectPartner,
  useExternalLogs,
  useMcpGrants,
  usePartnerCandidates,
  usePartnerConnections,
  useRejectEndpoint,
  useRevokeMcpGrant,
  useSetPartnerTool,
  useUpdateMcpGrant,
  useVerifyEndpoint,
  verifyBlocker,
  type AgentEndpoint,
  type ConnectorType,
  type LogStatus,
  type McpGrant,
  type McpScope,
  type PartnerConnection,
} from "@/lib/api/external-systems";
import { Button, Checkbox, ConfirmDialog, Dialog, PartyChip, Segmented, Select, Switch, Textarea, TextInput, useToast } from "@/components/ui";
import { IconAlert, IconCheckCircle, IconExternal, IconLock, IconPlug, IconPlus, IconXCircle } from "@/components/ui/icons";
import { DependentsList, ErrorPanel, StatusText } from "@/components/patterns";
import { PageBody, PageHeader } from "@/components/shell/panel";
import { AiOffPanel, CardsSkeleton, Figure, ScrollRail, StaleDialog, isStale, useParam } from "../shared";

type Tab = "clients" | "partners" | "assistants" | "activity";
const TABS: Tab[] = ["clients", "partners", "assistants", "activity"];
const SCOPE_KEY: Record<McpScope, "read" | "draft" | "read_external_content"> = { "mcp:read": "read", "mcp:draft": "draft", "mcp:read_external_content": "read_external_content" };

const MEMBER_ROLES = ["owner", "admin", "sales", "operations", "purchasing", "finance", "viewer"] as const;
const PARTY_ROLES = ["forwarder", "carrier", "supplier", "customs_broker", "freight_forwarder", "shipping_line", "trucker"] as const;
type T = ReturnType<typeof useT<"purser">>;
function roleLabel(t: T, role: string): string {
  return (MEMBER_ROLES as readonly string[]).includes(role) ? t(`external.memberRole.${role as (typeof MEMBER_ROLES)[number]}`) : role;
}
function partyRoleLabel(t: T, role: string): string {
  return (PARTY_ROLES as readonly string[]).includes(role) ? t(`external.role.${role as (typeof PARTY_ROLES)[number]}`) : role;
}

function Row({ children, muted, className }: { children: React.ReactNode; muted?: boolean; className?: string }) {
  return <li className={cn("rounded-card border border-line bg-panel p-4 shadow-raise transition-opacity md:p-5", muted && "bg-subtle shadow-none", className)}>{children}</li>;
}

function useFailure() {
  const errorText = useErrorText();
  const toast = useToast();
  const [stale, setStale] = useState(false);
  const fail = (e: unknown) => (isStale(e) ? setStale(true) : toast(isApiError(e, "validation") ? (Object.values((e as ApiError).fieldErrors)[0] ?? errorText(e)) : errorText(e), { tone: "block" }));
  return { fail, stale, setStale };
}

/* ------------------------------------------------------------------ AI clients (MCP grants) */

function GrantRow({ g, isOwner }: { g: McpGrant; isOwner: boolean }) {
  const t = useT("purser");
  const toast = useToast();
  const update = useUpdateMcpGrant();
  const revoke = useRevokeMcpGrant();
  const grants = useMcpGrants();
  const { fail, stale, setStale } = useFailure();
  const [confirmExternal, setConfirmExternal] = useState(false);
  const [ack, setAck] = useState(false);
  const [revoking, setRevoking] = useState(false);
  const revoked = g.status === "revoked";
  const memberCanDraft = g.member.role !== "viewer" && g.member.role !== "finance";

  const toggle = (scope: McpScope, on: boolean, acknowledged = false) => {
    let next = on ? [...g.scopes, scope] : g.scopes.filter((s) => s !== scope);
    if (on && scope !== "mcp:read" && !next.includes("mcp:read")) next = ["mcp:read", ...next];
    if (!on && scope === "mcp:read") next = [];
    update.mutate({ id: g.id, scopes: next, acknowledge_external_content: acknowledged || undefined }, { onSuccess: () => toast(t("external.scopesSaved"), { tone: "ok" }), onError: fail });
  };

  const reasonFor = (scope: McpScope): string | null => {
    if (revoked) return null;
    if (g.scopes.includes(scope)) return null;
    const p = scopeProblem([...g.scopes, scope, "mcp:read"], { memberCanDraft, actorIsOwner: isOwner, acknowledged: true });
    return p ? t(`external.scope.${p}`) : null;
  };

  return (
    <Row muted={revoked}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <p className="m-0 flex items-center gap-2 text-[14px] font-semibold text-ink">
            {g.client_name}
            {revoked && <StatusText tone="neutral">{t("external.revoked")}</StatusText>}
          </p>
          <p className="m-0 mt-0.5 text-[12.5px] text-ink-4">
            {t("external.connectedBy", { name: g.member.name, role: roleLabel(t, g.member.role) })} · <span className="mono">{g.client_id}</span>
          </p>
        </div>
        {!revoked && (
          <Button size="sm" variant="danger" onClick={() => setRevoking(true)}>
            {t("external.revoke")}
          </Button>
        )}
      </div>
      <div className="mt-4 grid grid-cols-1 gap-3 sm:grid-cols-3">
        {MCP_SCOPES.map((scope) => {
          const reason = reasonFor(scope);
          return (
            <div key={scope} className={cn("rounded-control border border-line-soft px-3 py-2.5", g.scopes.includes(scope) && !revoked && "border-action-line bg-action-tint/30")}>
              <Switch
                checked={g.scopes.includes(scope)}
                disabled={revoked || !!reason || update.isPending}
                onChange={(on) => (on && scope === "mcp:read_external_content" ? setConfirmExternal(true) : toggle(scope, on))}
                label={t(`external.scopeName.${SCOPE_KEY[scope]}`)}
                description={reason ?? t(`external.scopeHelp.${SCOPE_KEY[scope]}`)}
              />
            </div>
          );
        })}
      </div>
      <dl className="m-0 mt-4 flex flex-wrap gap-x-6 gap-y-1 text-[12.5px] text-ink-4">
        <div className="flex gap-1.5">
          <dt>{t("external.usage")}</dt>
          <dd className="m-0 tabular-nums text-ink-2">{t("external.calls30d", { count: g.calls_30d })}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>{t("external.limit")}</dt>
          <dd className="m-0 tabular-nums text-ink-2">{t("external.rateLimit", { count: g.rate_limit_per_minute })}</dd>
        </div>
        <div className="flex gap-1.5">
          <dt>{revoked ? t("external.revokedAt") : t("external.lastUsed")}</dt>
          <dd className="m-0 text-ink-2">{revoked && g.revoked_at ? formatDateTime(g.revoked_at) : g.last_used_at ? formatRelative(g.last_used_at) : t("external.never")}</dd>
        </div>
      </dl>
      <Dialog
        open={confirmExternal}
        onClose={() => setConfirmExternal(false)}
        title={t("external.externalTitle", { client: g.client_name })}
        description={t("external.externalBody")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setConfirmExternal(false)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="primary"
              disabled={!ack}
              onClick={() => {
                toggle("mcp:read_external_content", true, true);
                setConfirmExternal(false);
                setAck(false);
              }}
            >
              {t("external.allowExternal")}
            </Button>
          </>
        }
      >
        <div className="p-5">
          <Checkbox checked={ack} onChange={setAck} label={t("external.acknowledge")} />
        </div>
      </Dialog>
      <ConfirmDialog
        open={revoking}
        onClose={() => setRevoking(false)}
        tone="danger"
        title={t("external.revokeTitle", { client: g.client_name })}
        confirmLabel={t("external.revoke")}
        busy={revoke.isPending}
        onConfirm={() => revoke.mutateAsync(g.id).then(() => toast(t("external.revokedToast"), { tone: "ok" }), fail)}
      >
        {t("external.revokeBody", { name: g.member.name })}
      </ConfirmDialog>
      <StaleDialog open={stale} onClose={() => setStale(false)} onReload={() => void grants.refetch()} noun={t("external.grantNoun")} />
    </Row>
  );
}

function ClientsTab({ isOwner }: { isOwner: boolean }) {
  const t = useT("purser");
  const q = useMcpGrants();
  if (q.isLoading) return <CardsSkeleton rows={3} />;
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  const rows = [...(q.data ?? [])].sort((a, b) => Number(a.status === "revoked") - Number(b.status === "revoked"));
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 max-w-[720px] text-[13px] leading-5 text-ink-3">{t("external.clientsIntro")}</p>
      {rows.length === 0 ? (
        <p className="m-0 rounded-panel border border-dashed border-line px-6 py-10 text-center text-[13px] text-ink-4">{t("external.clientsEmpty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {rows.map((g) => (
            <GrantRow key={g.id} g={g} isOwner={isOwner} />
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ partner systems */

function ConnectDialog({ open, onClose }: { open: boolean; onClose: () => void }) {
  const t = useT("purser");
  const toast = useToast();
  const errorText = useErrorText();
  const candidates = usePartnerCandidates(open);
  const connect = useConnectPartner();
  const [party, setParty] = useState("");
  const [url, setUrl] = useState("https://");
  const [touched, setTouched] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const urlProblem = partnerUrlProblem(url);
  const close = () => {
    setParty("");
    setUrl("https://");
    setTouched(false);
    setErrors({});
    onClose();
  };
  const submit = () => {
    setTouched(true);
    if (!party || urlProblem) return;
    connect.mutate(
      { party_id: party, server_url: url.trim() },
      {
        onSuccess: (c) => {
          toast(t("external.connectedToast", { name: c.party.name }), { tone: "ok" });
          close();
        },
        onError: (e) => (isApiError(e, "validation") ? setErrors(e.fieldErrors) : setErrors({ form: errorText(e) })),
      },
    );
  };
  return (
    <Dialog
      open={open}
      onClose={close}
      title={t("external.connect")}
      description={t("external.connectHint")}
      footer={
        <>
          <Button variant="ghost" onClick={close}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" onClick={submit} loading={connect.isPending}>
            {t("external.connectConfirm")}
          </Button>
        </>
      }
    >
      <form
        noValidate
        onSubmit={(e) => {
          e.preventDefault();
          submit();
        }}
        className="flex flex-col gap-4 p-5"
      >
        <Select
          label={t("external.partner")}
          required
          value={party}
          onChange={setParty}
          placeholder={t("external.choosePartner")}
          error={errors.party_id ?? (touched && !party ? t("external.choosePartner") : undefined)}
          options={(candidates.data ?? []).map((c) => ({ value: c.id, label: `${c.name} · ${partyRoleLabel(t, c.role)}` }))}
        />
        <TextInput
          label={t("external.serverUrl")}
          required
          value={url}
          onChange={(val) => setUrl(val)}
          inputMode="url"
          autoComplete="off"
          className="mono"
          hint={t("external.serverUrlHint")}
          error={errors.server_url ?? (touched && urlProblem ? t(`external.url.${urlProblem}`) : undefined)}
        />
        {errors.form && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {errors.form}
          </p>
        )}
      </form>
    </Dialog>
  );
}

function PartnerCard({ c }: { c: PartnerConnection }) {
  const t = useT("purser");
  const toast = useToast();
  const setTool = useSetPartnerTool();
  const authorize = useAuthorizePartner();
  const disconnect = useDisconnectPartner();
  const partners = usePartnerConnections();
  const { fail, stale, setStale } = useFailure();
  const [confirm, setConfirm] = useState(false);
  const [dependents, setDependents] = useState<Dependent[] | null>(null);
  const status = connectionStatus(c);
  const tone = status === "active" ? "ok" : status === "needs_review" ? "warn" : status === "error" ? "block" : "neutral";
  const off = status === "disabled";

  return (
    <Row muted={off}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <PartyChip name={c.party.name} country={c.party.country} role={partyRoleLabel(t, c.party.role)} />
          <p className="mono m-0 mt-1.5 truncate text-[12px] text-ink-4">{c.server_url}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <StatusText tone={tone}>{t(`external.partnerStatus.${status}`)}</StatusText>
          {status === "pending_auth" && (
            <Button size="sm" variant="primary" icon={<IconExternal size={13} />} loading={authorize.isPending} onClick={() => authorize.mutate(c.id, { onSuccess: () => toast(t("external.authorizedToast"), { tone: "ok" }), onError: fail })}>
              {t("external.authorize")}
            </Button>
          )}
          {!off && (
            <Button size="sm" variant="ghost" onClick={() => setConfirm(true)}>
              {t("external.disconnect")}
            </Button>
          )}
        </div>
      </div>
      {status === "needs_review" && (
        <p className="m-0 mt-3 flex items-start gap-2 rounded-control bg-warn-tint px-3 py-2 text-[12.5px] leading-[18px] text-warn-ink">
          <IconAlert size={13} className="mt-0.5 shrink-0" />
          {t("external.needsReview")}
        </p>
      )}
      {c.last_error && (
        <p className="m-0 mt-3 flex items-start gap-2 rounded-control bg-block-tint px-3 py-2 text-[12.5px] text-block-ink">
          <IconXCircle size={13} className="mt-0.5 shrink-0" />
          {c.last_error}
        </p>
      )}
      {c.tools.length > 0 && (
        <ul className="m-0 mt-4 flex list-none flex-col divide-y divide-line-soft rounded-control border border-line-soft p-0">
          {c.tools.map((tool) => {
            const state = toolState(tool);
            return (
              <li key={tool.name} className="flex flex-wrap items-center gap-x-4 gap-y-2 px-3 py-2.5">
                <div className="min-w-0 flex-1 max-md:basis-full">
                  <p className="m-0 flex items-center gap-2">
                    <span className="mono text-[12.5px] text-ink">{tool.name}</span>
                    <span className={cn("rounded-chip px-1.5 py-px text-[11px] font-medium", tool.kind === "write" ? "bg-subtle text-ink-4" : "bg-action-tint text-action")}>{t(`external.toolKind.${tool.kind}`)}</span>
                  </p>
                  <p className="m-0 mt-0.5 text-[12px] text-ink-4">{tool.description}</p>
                </div>
                <span className={cn("text-[12px] max-md:me-auto", state === "approved" ? "text-ok-ink" : state === "changed" ? "text-warn-ink" : "text-ink-4")}>{t(`external.toolState.${state}`)}</span>
                {tool.kind === "write" ? (
                  <span className="inline-flex items-center gap-1 text-[12px] text-ink-4">
                    <IconLock size={12} />
                  </span>
                ) : state === "changed" ? (
                  <Button size="sm" variant="secondary" disabled={off} onClick={() => setTool.mutate({ id: c.id, tool: tool.name, allowed: true }, { onSuccess: () => toast(t("external.reapprovedToast"), { tone: "ok" }), onError: fail })}>
                    {t("external.reapprove")}
                  </Button>
                ) : (
                  <Switch
                    size="sm"
                    checked={tool.allowed}
                    disabled={off || status === "pending_auth"}
                    ariaLabel={t("external.allowToolLabel", { tool: tool.name })}
                    onChange={(on) => setTool.mutate({ id: c.id, tool: tool.name, allowed: on }, { onError: fail })}
                  />
                )}
              </li>
            );
          })}
        </ul>
      )}
      <p className="m-0 mt-3 text-[12px] text-ink-4">
        {c.last_sync_at ? t("external.lastSync", { date: formatRelative(c.last_sync_at) }) : t("external.notSynced")}
        {c.pending_outbox > 0 && ` · ${t("external.queued", { count: c.pending_outbox })}`}
      </p>
      <ConfirmDialog
        open={confirm}
        onClose={() => setConfirm(false)}
        tone="danger"
        title={t("external.disconnectTitle", { name: c.party.name })}
        confirmLabel={t("external.disconnect")}
        busy={disconnect.isPending}
        onConfirm={() =>
          disconnect.mutateAsync(c.id).then(
            () => toast(t("external.disconnectedToast", { name: c.party.name }), { tone: "ok" }),
            (e) => (isApiError(e, "has_dependents") ? setDependents((e as ApiError).dependents) : fail(e)),
          )
        }
      >
        {t("external.disconnectBody")}
      </ConfirmDialog>
      <Dialog
        open={!!dependents}
        onClose={() => setDependents(null)}
        title={t("external.cantDisconnect", { name: c.party.name })}
        description={t("external.cantDisconnectBody")}
        footer={
          <>
            <Button variant="primary" onClick={() => setDependents(null)}>
              {t("common.close")}
            </Button>
          </>
        }
      >
        <div className="p-5">
          <DependentsList dependents={dependents ?? []} hrefOf={() => "/approvals"} />
        </div>
      </Dialog>
      <StaleDialog open={stale} onClose={() => setStale(false)} onReload={() => void partners.refetch()} noun={t("external.partnerNoun")} />
    </Row>
  );
}

function PartnersTab() {
  const t = useT("purser");
  const q = usePartnerConnections();
  const [connecting, setConnecting] = useState(false);
  return (
    <div className="flex flex-col gap-4">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="m-0 max-w-[720px] text-[13px] leading-5 text-ink-3">{t("external.partnersIntro")}</p>
        <Button variant="primary" icon={<IconPlus size={14} />} onClick={() => setConnecting(true)}>
          {t("external.connect")}
        </Button>
      </div>
      {q.isLoading ? (
        <CardsSkeleton rows={3} />
      ) : q.error ? (
        <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data?.length ? (
        <p className="m-0 rounded-panel border border-dashed border-line px-6 py-10 text-center text-[13px] text-ink-4">{t("external.partnersEmpty")}</p>
      ) : (
        <ul className="m-0 flex list-none flex-col gap-3 p-0">
          {q.data.map((c) => (
            <PartnerCard key={c.id} c={c} />
          ))}
        </ul>
      )}
      <ConnectDialog open={connecting} onClose={() => setConnecting(false)} />
    </div>
  );
}

/* ------------------------------------------------------------------ buyer and supplier assistants (A2A) */

function EndpointCard({ e }: { e: AgentEndpoint }) {
  const t = useT("purser");
  const toast = useToast();
  const verify = useVerifyEndpoint();
  const reject = useRejectEndpoint();
  const endpoints = useAgentEndpoints();
  const { fail, stale, setStale } = useFailure();
  const [rejecting, setRejecting] = useState(false);
  const [reason, setReason] = useState("");
  const blocker = verifyBlocker(e, true);
  const domainOk = domainMatches(e.card_domain, e.party.domain);
  const tone = e.status === "verified" ? "ok" : e.status === "rejected" ? "block" : "warn";
  return (
    <Row>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <PartyChip name={e.party.name} country={e.party.country} />
          <a href={e.card_url} target="_blank" rel="noreferrer noopener" className="mono mt-1.5 flex w-fit max-w-full items-center gap-1 truncate text-[12px]">
            {e.card_url}
            <IconExternal size={11} />
          </a>
        </div>
        <StatusText tone={tone}>{t(`external.endpointStatus.${e.status}`)}</StatusText>
      </div>
      <ul className="m-0 mt-4 grid list-none grid-cols-1 gap-2 p-0 text-[12.5px] sm:grid-cols-2">
        <li className={cn("flex items-center gap-2", e.signature_valid ? "text-ok-ink" : "text-block-ink")}>
          {e.signature_valid ? <IconCheckCircle size={14} /> : <IconXCircle size={14} />}
          {e.signature_valid ? t("external.signatureOk") : t("external.verifyBlocked.signature_invalid")}
        </li>
        <li className={cn("flex items-center gap-2", domainOk ? "text-ok-ink" : "text-block-ink")}>
          {domainOk ? <IconCheckCircle size={14} /> : <IconXCircle size={14} />}
          {domainOk ? t("external.domainOk", { domain: e.card_domain }) : t("external.domainBad", { card: e.card_domain, party: e.party.domain })}
        </li>
      </ul>
      <div className="mt-3 flex flex-wrap items-center gap-1.5">
        <span className="me-1 text-[12px] text-ink-4">{t("external.skills")}</span>
        {e.accepted_skills.map((s) => (
          <span key={s} className="rounded-chip bg-subtle px-1.5 py-0.5 text-[12px] text-ink-3">
            {t(`external.a2aSkill.${s}`)}
          </span>
        ))}
      </div>
      {e.status === "verified" && e.verified_by && <p className="m-0 mt-3 text-[12px] text-ink-4">{t("external.verifiedBy", { name: e.verified_by.name, date: formatRelative(e.verified_at ?? e.updated_at) })}</p>}
      {e.status === "rejected" && e.reject_reason && <p className="m-0 mt-3 text-[12px] text-ink-4">{t("external.rejectedFor", { reason: e.reject_reason })}</p>}
      {e.status !== "verified" && (
        <div className="mt-4 flex flex-col gap-2">
          {rejecting ? (
            <div className="flex flex-col gap-2 rounded-control bg-subtle p-3">
              <Textarea label={t("external.rejectReason")} value={reason} onChange={setReason} rows={2} maxLength={500} autoFocus />
              <div className="flex justify-end gap-2">
                <Button size="sm" variant="ghost" onClick={() => setRejecting(false)}>
                  {t("common.cancel")}
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  disabled={!reason.trim()}
                  loading={reject.isPending}
                  onClick={() =>
                    reject.mutate(
                      { id: e.id, reason: reason.trim() },
                      {
                        onSuccess: () => {
                          setRejecting(false);
                          toast(t("external.rejectedToast"));
                        },
                        onError: fail,
                      },
                    )
                  }
                >
                  {t("external.rejectEndpoint")}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap items-center justify-end gap-2">
              {blocker && <span className="me-auto text-[12px] text-block-ink">{t(`external.verifyBlocked.${blocker}`)}</span>}
              {e.status !== "rejected" && (
                <Button size="sm" variant="ghost" onClick={() => setRejecting(true)}>
                  {t("external.rejectEndpoint")}
                </Button>
              )}
              <Button size="sm" variant="primary" disabled={!!blocker} loading={verify.isPending} onClick={() => verify.mutate(e.id, { onSuccess: () => toast(t("external.verifiedToast", { name: e.party.name }), { tone: "ok" }), onError: fail })}>
                {t("external.verify")}
              </Button>
            </div>
          )}
        </div>
      )}
      <StaleDialog open={stale} onClose={() => setStale(false)} onReload={() => void endpoints.refetch()} noun={t("external.endpointNoun")} />
    </Row>
  );
}

function AssistantsTab() {
  const t = useT("purser");
  const q = useAgentEndpoints();
  return (
    <div className="flex flex-col gap-4">
      <p className="m-0 max-w-[720px] text-[13px] leading-5 text-ink-3">{t("external.assistantsIntro")}</p>
      {q.isLoading ? (
        <CardsSkeleton rows={3} />
      ) : q.error ? (
        <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />
      ) : !q.data?.length ? (
        <p className="m-0 rounded-panel border border-dashed border-line px-6 py-10 text-center text-[13px] text-ink-4">{t("external.assistantsEmpty")}</p>
      ) : (
        <ul className="m-0 grid list-none grid-cols-1 gap-3 p-0 wide:grid-cols-2">
          {q.data.map((e) => (
            <EndpointCard key={e.id} e={e} />
          ))}
        </ul>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ activity */

const CONNECTORS: ConnectorType[] = ["mcp_grant", "partner", "a2a"];
const LOG_STATUSES: LogStatus[] = ["ok", "denied", "error", "rate_limited", "blocked"];
const LOG_TONE: Record<LogStatus, "ok" | "warn" | "block" | "neutral"> = { ok: "ok", denied: "warn", error: "block", rate_limited: "warn", blocked: "neutral" };

function ActivityTab() {
  const t = useT("purser");
  const [type, setType] = useParam("type");
  const [status, setStatus] = useParam("status");
  const logs = useExternalLogs({ connector_type: (type as ConnectorType) || null, status: (status as LogStatus) || null });
  const s = logs.summary;
  return (
    <div className="flex flex-col gap-4">
      <div className="grid grid-cols-2 gap-4 rounded-panel border border-hairline bg-panel px-5 py-4 shadow-raise md:grid-cols-4">
        <Figure label={t("external.sumCalls")} value={formatNumber(s.total)} />
        <Figure label={t("external.sumFailed")} value={`${s.failedPct}%`} tone={Number(s.failedPct) >= 5 ? "warn" : "neutral"} />
        <Figure label={t("external.sumDenied")} value={formatNumber(s.counts.denied + s.counts.blocked)} />
        <Figure label={t("external.sumP95")} value={s.p95Ms === null ? "—" : t("external.ms", { count: s.p95Ms })} />
      </div>
      <div className="flex flex-wrap items-end gap-3">
        <div className="w-full sm:w-56">
          <Select size="sm" label={t("external.filterType")} value={type ?? ""} onChange={(v) => setType(v || null)} options={[{ value: "", label: t("external.allTypes") }, ...CONNECTORS.map((c) => ({ value: c, label: t(`external.connector.${c}`) }))]} />
        </div>
        <div className="w-full sm:w-56">
          <Select size="sm" label={t("external.filterStatus")} value={status ?? ""} onChange={(v) => setStatus(v || null)} options={[{ value: "", label: t("external.allStatuses") }, ...LOG_STATUSES.map((c) => ({ value: c, label: t(`external.logStatus.${c}`) }))]} />
        </div>
      </div>
      {logs.query.isLoading ? (
        <CardsSkeleton rows={6} />
      ) : logs.query.error ? (
        <ErrorPanel error={logs.query.error} onRetry={() => void logs.query.refetch()} />
      ) : !logs.items.length ? (
        <p className="m-0 rounded-panel border border-dashed border-line px-6 py-10 text-center text-[13px] text-ink-4">{t("external.logEmpty")}</p>
      ) : (
        <div className="overflow-hidden rounded-panel border border-hairline bg-panel shadow-raise">
          <table className="w-full border-collapse text-[13px] max-md:hidden">
            <thead>
              <tr className="border-b border-line-soft text-[12px] text-ink-4">
                {(["at", "connector", "operation", "status", "duration"] as const).map((k) => (
                  <th key={k} scope="col" className={cn("px-4 py-2.5 text-start font-medium", k === "duration" && "text-end")}>
                    {t(`external.logCol.${k}`)}
                  </th>
                ))}
              </tr>
            </thead>
            <tbody>
              {logs.items.map((l) => (
                <tr key={l.id} className="border-b border-line-soft last:border-0 hover:bg-hover/40">
                  <td className="whitespace-nowrap px-4 py-2.5 text-ink-3 tabular-nums">{formatDateTime(l.at)}</td>
                  <td className="px-4 py-2.5">
                    <span className="block text-ink">{l.connector_label}</span>
                    <span className="text-[12px] text-ink-4">
                      {t(`external.connector.${l.connector_type}`)} · {t(`external.direction.${l.direction}`)}
                    </span>
                  </td>
                  <td className="px-4 py-2.5">
                    <span className="mono text-[12px] text-ink-2">{l.operation}</span>
                    {l.detail && <span className="block text-[12px] text-ink-4">{l.detail}</span>}
                  </td>
                  <td className="px-4 py-2.5">
                    <StatusText tone={LOG_TONE[l.status]}>{t(`external.logStatus.${l.status}`)}</StatusText>
                  </td>
                  <td className="mono px-4 py-2.5 text-end text-[12px] text-ink-3">{t("external.ms", { count: l.duration_ms })}</td>
                </tr>
              ))}
            </tbody>
          </table>
          <ul className="m-0 flex list-none flex-col divide-y divide-line-soft p-0 md:hidden">
            {logs.items.map((l) => (
              <li key={l.id} className="flex flex-col gap-1 px-4 py-3">
                <span className="flex items-center justify-between gap-3">
                  <span className="mono truncate text-[12.5px] text-ink">{l.operation}</span>
                  <StatusText tone={LOG_TONE[l.status]}>{t(`external.logStatus.${l.status}`)}</StatusText>
                </span>
                <span className="text-[12px] text-ink-4">
                  {l.connector_label} · {formatRelative(l.at)} · {t("external.ms", { count: l.duration_ms })}
                </span>
              </li>
            ))}
          </ul>
          {logs.hasMore && (
            <div className="border-t border-line-soft px-4 py-3 text-center">
              <Button size="sm" variant="ghost" loading={logs.isLoadingMore} onClick={() => void logs.loadMore()}>
                {t("external.loadMore")}
              </Button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

/* ------------------------------------------------------------------ page */

export function ExternalSystemsScreen() {
  const t = useT("purser");
  const { data: me } = useMe();
  const ai = useAnyAiFeature("external_agents");
  const [tabParam, setTab] = useParam("tab");
  const tab: Tab = (TABS as string[]).includes(tabParam ?? "") ? (tabParam as Tab) : "clients";
  const isOwner = me?.role === "owner";
  const settings = useT("settings");
  const listPath = { clients: "mcp-grants", partners: "partners", assistants: "party-endpoints", activity: "logs" }[tab];
  const available = supportsServiceList(`/external-systems/${listPath}`);
  const off = !ai.loading && !ai.enabled && tab !== "activity";

  return (
    <div data-screen="AIA-04" className="flex flex-1 flex-col">
      <PageHeader title={t("external.title")} meta={t("external.subtitle")} />
      <PageBody width="narrow">
        <ScrollRail active={tab} className="-mx-4 px-4 md:mx-0 md:px-0">
          <Segmented
            label={t("external.title")}
            value={tab}
            onChange={(k) => setTab(k === "clients" ? null : k)}
            className="w-max max-w-none! flex-nowrap!"
            items={TABS.map((k) => ({ key: k, label: t(`external.tab.${k}`) }))}
          />
        </ScrollRail>
        {!available ? (
          <p role="status">{settings("integrations.notAvailable")}</p>
        ) : off ? (
          <AiOffPanel
            title={t("external.aiOffTitle")}
            body={t("external.aiOff")}
            action={
              <Link href="/integrations" className="inline-flex h-8 items-center gap-1.5 text-[13px] font-medium">
                <IconPlug size={14} />
                {t("external.integrationsLink")}
              </Link>
            }
          />
        ) : tab === "clients" ? (
          <ClientsTab isOwner={isOwner} />
        ) : tab === "partners" ? (
          <PartnersTab />
        ) : tab === "assistants" ? (
          <AssistantsTab />
        ) : (
          <ActivityTab />
        )}
        <p className="m-0 text-[12px] leading-[18px] text-ink-4">
          {t("external.footer")}{" "}
          <Link href="/integrations" className="font-medium">
            {t("external.integrationsLink")}
          </Link>
        </p>
      </PageBody>
    </div>
  );
}
