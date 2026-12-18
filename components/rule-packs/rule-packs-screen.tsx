"use client";

// SET-12 Rule packs: which documents each lane needs, drafts, versions, tests; AI-08 rule suggestions; document checks.
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useMemo, useState } from "react";
import { packErrors, PACK_CODE_RE, suggestionConfidence, type CheckRule, type RulePack, type RuleSuggestion, type RuleSpec } from "@/lib/api/rule-packs";
import { useAcceptRuleSuggestion, useCheckRules, useCreateRulePack, useInstallStarterRulePacks, useRejectRuleSuggestion, useRulePack, useRulePacks, useRuleSuggestions, useUpdateCheckRule } from "@/lib/api/rule-packs/hooks";
import { useAiEnabled } from "@/lib/api/me";
import { AiLabel, Confidence } from "@/components/ai";
import { ErrorPanel, SectionDrawer } from "@/components/patterns";
import { Button, Dialog, DialogFooter, EmptyState, Pill, Segmented, Select, Switch, Textarea } from "@/components/ui";
import { IconPlus, IconArrowLeft } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { Panel, PanelHead, ReadOnlyNote, SettingsPage, str, throwIfErrors, useHas, useRun, useSettingsT } from "@/components/settings/kit";
import { RuleDialog } from "./rule-dialog";
import { PackEditor } from "./pack-editor";

type Tab = "packs" | "checks";

export function RulePacksScreen() {
  const { t } = useSettingsT();
  const has = useHas();
  const canEdit = has("settings:manage");
  const params = useSearchParams();
  const router = useRouter();
  const path = usePathname();
  const tab: Tab = params.get("tab") === "checks" ? "checks" : "packs";
  const setParam = (patch: Record<string, string | null>) => {
    const sp = new URLSearchParams(params.toString());
    for (const [k, v] of Object.entries(patch)) {
      if (v) sp.set(k, v);
      else sp.delete(k);
    }
    router.replace(`${path}${sp.size ? `?${sp}` : ""}`, { scroll: false });
  };
  const [creating, setCreating] = useState(false);
  return (
    <SettingsPage
      screen="SET-12"
      title={t("sections.rule-packs.label")}
      description={t("rulePacks.intro")}
      rail={false}
      width="full"
      actions={
        canEdit && tab === "packs" ? (
          <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setCreating(true)}>
            {t("rulePacks.newPack")}
          </Button>
        ) : null
      }
    >
      {!canEdit && <ReadOnlyNote>{t("rulePacks.readOnly")}</ReadOnlyNote>}
      <Segmented
        label={t("rulePacks.tabs.label")}
        value={tab}
        onChange={(v) => setParam({ tab: v === "packs" ? null : v, pack: null })}
        items={[
          { key: "packs", label: t("rulePacks.tabs.packs") },
          { key: "checks", label: t("rulePacks.tabs.checks") },
        ]}
        className="self-start"
      />
      {tab === "packs" ? <Packs canEdit={canEdit} selected={params.get("pack")} onSelect={(id) => setParam({ pack: id })} /> : <Checks canEdit={canEdit} />}
      <NewPackDrawer open={creating} onClose={() => setCreating(false)} onCreated={(id) => setParam({ pack: id })} />
    </SettingsPage>
  );
}

function Packs({ canEdit, selected, onSelect }: { canEdit: boolean; selected: string | null; onSelect: (id: string | null) => void }) {
  const { t, tx } = useSettingsT();
  const [archived, setArchived] = useState(false);
  const list = useRulePacks(archived ? {} : { status: "active" });
  const install = useInstallStarterRulePacks();
  const run = useRun();
  const ai = useAiEnabled();
  const suggestions = useRuleSuggestions();
  const [openRule, setOpenRule] = useState<string | null>(null);
  const packs = useMemo(() => [...(list.data ?? [])].sort((a, b) => Number(!!a.archived_at) - Number(!!b.archived_at) || a.name.localeCompare(b.name)), [list.data]);
  const current = selected ?? packs.find((p) => !p.archived_at)?.id ?? null;
  const detail = useRulePack(current);
  const pending = (suggestions.data ?? []).filter((s) => s.status === "proposed");

  if (list.error) return <ErrorPanel error={list.error} onRetry={() => list.refetch()} />;
  if (!list.isPending && packs.length === 0 && !archived)
    return (
      <Panel>
        <EmptyState
          title={t("rulePacks.empty.title")}
          drawing="doc"
          action={
            canEdit ? (
              <Button variant="primary" size="sm" loading={install.isPending} onClick={() => run(() => install.mutateAsync(), { success: t("rulePacks.empty.installed") })}>
                {t("rulePacks.empty.install")}
              </Button>
            ) : undefined
          }
        >
          {t("rulePacks.empty.body")}
        </EmptyState>
      </Panel>
    );

  return (
    <div className="grid min-w-0 gap-5 xl:grid-cols-[300px_minmax(0,1fr)]">
      <div className={cn("flex min-w-0 flex-col gap-3", selected && "max-xl:hidden")}>
        {ai.enabled && pending.length > 0 && <Suggestions items={pending} packs={packs} canEdit={canEdit} onOpened={(packId, ruleKey) => (onSelect(packId), setOpenRule(ruleKey))} />}
        <Panel className="overflow-hidden">
          <div className="flex items-center justify-between gap-2 border-b border-line-soft px-3 py-2">
            <span className="text-[12.5px] font-medium text-ink-3">{t("rulePacks.packCount", { count: packs.filter((p) => !p.archived_at).length })}</span>
            <Switch size="sm" checked={archived} onChange={setArchived} label={t("common.showArchived")} />
          </div>
          {list.isPending ? (
            <div className="flex flex-col gap-2 p-3">
              {[0, 1, 2].map((i) => (
                <div key={i} className="skeleton h-14 rounded-control" />
              ))}
            </div>
          ) : (
            <ul className="m-0 list-none p-1.5">
              {packs.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => onSelect(p.id)}
                    aria-current={current === p.id ? "true" : undefined}
                    className={cn("flex w-full flex-col gap-0.5 rounded-control px-2.5 py-2 text-start transition-colors hover:bg-subtle", current === p.id && "bg-action-tint hover:bg-action-tint", p.archived_at && "opacity-60")}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate text-[13.5px] font-medium text-ink">{p.name}</span>
                      <span className="mono shrink-0 text-[11px] text-ink-3">{p.jurisdiction}</span>
                    </span>
                    <span className="flex flex-wrap items-center gap-1.5 text-[11.5px] text-ink-3">
                      <span>{tx(`rulePacks.origin.${p.origin}`)}</span>
                      <span aria-hidden="true">·</span>
                      <span>{p.archived_at ? t("common.archived") : p.published_version_no ? t("rulePacks.state.published", { version: p.published_version_no }) : t("rulePacks.state.draftOnly")}</span>
                      {pending.some((s) => s.rule_pack_id === p.id) && <Pill tone="neutral" className="h-4 text-[10.5px]">{t("rulePacks.suggestionsBadge", { count: pending.filter((s) => s.rule_pack_id === p.id).length })}</Pill>}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
      <div className={cn("min-w-0", !selected && "max-xl:hidden")}>
        {selected && (
          <Button size="sm" variant="ghost" icon={<IconArrowLeft size={13} className="rtl:-scale-x-100" />} className="mb-3 xl:hidden" onClick={() => onSelect(null)}>
            {t("rulePacks.allPacks")}
          </Button>
        )}
        {detail.error ? <ErrorPanel error={detail.error} onRetry={() => detail.refetch()} /> : detail.isPending || !detail.data ? <div className="skeleton h-[420px] rounded-card" /> : <PackEditor key={detail.data.id} pack={detail.data} canEdit={canEdit} openRuleKey={openRule} onRuleOpened={() => setOpenRule(null)} />}
      </div>
    </div>
  );
}

/** AI-08 Rule suggestions: proposed by AI from shipments and messages; a person adds, edits or rejects each. */
function Suggestions({ items, packs, canEdit, onOpened }: { items: RuleSuggestion[]; packs: RulePack[]; canEdit: boolean; onOpened: (packId: string, ruleKey: string) => void }) {
  const { t } = useSettingsT();
  const accept = useAcceptRuleSuggestion();
  const reject = useRejectRuleSuggestion();
  const run = useRun();
  const [editing, setEditing] = useState<RuleSuggestion | null>(null);
  const [rejecting, setRejecting] = useState<RuleSuggestion | null>(null);
  const [reason, setReason] = useState("");
  const [targets, setTargets] = useState<Record<string, string>>({});
  const live = packs.filter((p) => !p.archived_at);
  const doAccept = async (s: RuleSuggestion, edited_rule?: RuleSpec) => {
    const packId = s.rule_pack_id ?? targets[s.id] ?? live[0]?.id;
    if (!packId) return;
    const name = live.find((p) => p.id === packId)?.name ?? "";
    const ok = await run(() => accept.mutateAsync({ suggestion: s, rulePackId: packId, edited_rule }), { success: t("rulePacks.ai.accepted", { pack: name }) });
    if (ok !== undefined) {
      setEditing(null);
      onOpened(packId, "");
    }
  };
  return (
    <Panel as="section" aria-labelledby="ai08-h" className="overflow-hidden ring-ai">
      <PanelHead title={<span id="ai08-h">{t("rulePacks.ai.title", { count: items.length })}</span>} meta={<AiLabel>{t("rulePacks.ai.label")}</AiLabel>} />
      <ul className="m-0 list-none divide-y divide-hairline p-0">
        {items.map((s) => {
          const pct = suggestionConfidence(s);
          const target = s.rule_pack_id ?? targets[s.id] ?? live[0]?.id;
          return (
            <li key={s.id} className="flex flex-col gap-2 px-3 py-3">
              <div className="text-[13px] font-medium leading-[18px] text-ink">{s.title}</div>
              {pct !== null && <Confidence value={pct / 100} />}
              {s.evidence.length > 0 && (
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[12px] text-ink-4">
                  {s.evidence.slice(0, 3).map((e, i) => (
                    <li key={i}>
                      <span className="mono text-ink-3">{e.ref}</span> {e.summary}
                    </li>
                  ))}
                </ul>
              )}
              {!s.rule_pack_id && canEdit && (
                <Select size="sm" label={t("rulePacks.ai.addTo")} value={targets[s.id] ?? live[0]?.id ?? ""} onChange={(v) => setTargets((x) => ({ ...x, [s.id]: v }))} options={live.map((p) => ({ value: p.id, label: p.name }))} placeholder={t("rulePacks.ai.choosePack")} />
              )}
              {s.rule_pack_id && <p className="m-0 text-[12px] text-ink-4">{t("rulePacks.ai.into", { pack: live.find((p) => p.id === s.rule_pack_id)?.name ?? "" })}</p>}
              {canEdit && (
                <div className="flex flex-wrap gap-1.5">
                  <Button size="sm" variant="primary" disabled={!target} loading={accept.isPending && accept.variables?.suggestion.id === s.id} onClick={() => doAccept(s)}>
                    {t("rulePacks.ai.add")}
                  </Button>
                  <Button size="sm" variant="secondary" disabled={!target} onClick={() => setEditing(s)}>
                    {t("rulePacks.ai.editFirst")}
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => (setReason(""), setRejecting(s))}>
                    {t("rulePacks.ai.reject")}
                  </Button>
                </div>
              )}
            </li>
          );
        })}
      </ul>
      <p className="m-0 border-t border-line-soft px-3 py-2 text-[11.5px] text-ink-4">{t("rulePacks.ai.footer")}</p>
      {editing && (
        <RuleDialog
          open
          rule={editing.proposed_rule}
          others={[]}
          saving={accept.isPending}
          onClose={() => setEditing(null)}
          onSave={(rule) => doAccept(editing, rule)}
        />
      )}
      <Dialog
        open={!!rejecting}
        onClose={() => setRejecting(null)}
        title={t("rulePacks.ai.rejectTitle")}
        description={t("rulePacks.ai.rejectBody")}
        size="sm"
        footer={
          <DialogFooter>
            <Button variant="secondary" onClick={() => setRejecting(null)}>
              {t("common.cancel")}
            </Button>
            <Button
              variant="danger"
              disabled={!reason.trim()}
              loading={reject.isPending}
              onClick={async () => {
                const s = rejecting!;
                setRejecting(null);
                await run(() => reject.mutateAsync({ suggestion: s, reason: reason.trim() }), { success: t("rulePacks.ai.rejected") });
              }}
            >
              {t("rulePacks.ai.rejectConfirm")}
            </Button>
          </DialogFooter>
        }
      >
        <Textarea label={t("rulePacks.ai.reason")} value={reason} onChange={setReason} rows={3} placeholder={t("rulePacks.ai.reasonPlaceholder")} />
      </Dialog>
    </Panel>
  );
}

function NewPackDrawer({ open, onClose, onCreated }: { open: boolean; onClose: () => void; onCreated: (id: string) => void }) {
  const { t } = useSettingsT();
  const create = useCreateRulePack();
  return (
    <SectionDrawer
      open={open}
      onClose={onClose}
      title={t("rulePacks.newPack")}
      saveLabel={t("rulePacks.create")}
      fields={[
        { name: "name", label: t("rulePacks.fields.name"), type: "text", required: true, span: 2, placeholder: t("rulePacks.placeholders.name") },
        { name: "code", label: t("rulePacks.fields.code"), type: "text", required: true, help: t("rulePacks.help.code"), validate: (v) => (v && !PACK_CODE_RE.test(v) ? t("rulePacks.errors.code") : null) },
        { name: "jurisdiction", label: t("rulePacks.fields.jurisdiction"), type: "text", required: true, help: t("rulePacks.help.jurisdiction"), placeholder: "VN, EU, GCC, _global" },
        { name: "description", label: t("rulePacks.fields.description"), type: "textarea", span: 2 },
      ]}
      initial={{ jurisdiction: "_global" }}
      onSave={async (v) => {
        const body = { name: str(v.name), code: str(v.code), jurisdiction: str(v.jurisdiction).length === 2 ? str(v.jurisdiction).toUpperCase() : str(v.jurisdiction), description: str(v.description) || null, rules: [], dependencies: [] };
        const problems = packErrors(body);
        throwIfErrors(problems.length ? { jurisdiction: problems[0] } : {});
        const p = await create.mutateAsync(body);
        onCreated(p.id);
      }}
    />
  );
}

/** Document checks: the rules Document check applies across a shipment's documents. */
function Checks({ canEdit }: { canEdit: boolean }) {
  const { t, tx } = useSettingsT();
  const q = useCheckRules();
  const update = useUpdateCheckRule();
  const run = useRun();
  const rows = (q.data ?? []) as CheckRule[];
  if (q.error) return <ErrorPanel error={q.error} onRetry={() => q.refetch()} />;
  return (
    <Panel className="overflow-hidden">
      <PanelHead title={t("rulePacks.checks.title")} meta={t("rulePacks.checks.meta")} />
      {q.isPending ? (
        <div className="skeleton m-4 h-40 rounded-control" />
      ) : (
        <ul className="m-0 list-none divide-y divide-hairline p-0">
          {rows.map((r) => (
            <li key={r.id} className={cn("grid items-center gap-3 px-4 py-3 md:grid-cols-[minmax(0,1fr)_150px_auto]", !r.is_active && "opacity-60")}>
              <div className="min-w-0">
                <div className="flex flex-wrap items-center gap-2 text-[13.5px] font-medium text-ink">
                  {r.name}
                  {r.only_when_lc && <Pill>{t("rulePacks.checks.lcOnly")}</Pill>}
                  <Pill>{tx(`rulePacks.origin.${r.origin}`)}</Pill>
                </div>
                <div className="text-[12px] text-ink-4">
                  <span className="mono">{r.field_key}</span> · {tx(`rulePacks.checks.operators.${r.operator}`)}
                  {r.reference ? ` · ${r.reference}` : ""}
                </div>
              </div>
              <Select size="sm" label={t("rulePacks.checks.severity")} labelHidden value={r.severity} disabled={!canEdit} onChange={(v) => run(() => update.mutateAsync({ rule: r, patch: { severity: v as CheckRule["severity"] } }), { success: t("rulePacks.checks.saved") })} options={(["blocking", "warning", "info"] as const).map((s) => ({ value: s, label: tx(`rulePacks.checks.severities.${s}`) }))} />
              <Switch size="sm" checked={r.is_active} disabled={!canEdit} ariaLabel={t("rulePacks.checks.toggle", { name: r.name })} onChange={(on) => run(() => update.mutateAsync({ rule: r, patch: { is_active: on } }), { success: on ? t("rulePacks.checks.on", { name: r.name }) : t("rulePacks.checks.off", { name: r.name }) })} />
            </li>
          ))}
        </ul>
      )}
    </Panel>
  );
}

