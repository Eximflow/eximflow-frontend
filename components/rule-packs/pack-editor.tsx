"use client";

// SET-12 Rule pack editor: the draft's rules and dependencies, test on a lane, publish with a diff, versions.
import { useMemo, useState } from "react";
import { conditionSummary, diffVersions, documentName, findDependencyCycle, packState, requiredDocuments, snapshotOf, STAGE_ORDER, upsertRule, type DependencySpec, type RulePackDetail, type RuleSpec, type ShipmentFacts } from "@/lib/api/rule-packs";
import { useArchiveRulePack, usePublishRulePack, useRestoreRulePack, useRulePackVersions, useSaveRulePackDraft } from "@/lib/api/rule-packs/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Callout, ConfirmDialog, CountryPicker, Dialog, DialogFooter, Drawer, IconButton, MultiSelect, Pill, Select, Switch, TextInput, Textarea } from "@/components/ui";
import { IconPlus, IconTrash, IconHistory, IconPlay } from "@/components/ui/icons";
import { formatDate, formatRelative } from "@/lib/format";
import { cn } from "@/lib/cn";
import { DrawerBody, Eyebrow, Panel, useRun, useSettingsT, StatusLabel } from "@/components/settings/kit";
import { RuleDialog } from "./rule-dialog";

export function PackEditor({ pack, canEdit, openRuleKey, onRuleOpened }: { pack: RulePackDetail; canEdit: boolean; openRuleKey?: string | null; onRuleOpened?: () => void }) {
  const { t, tx } = useSettingsT();
  const save = useSaveRulePackDraft();
  const archive = useArchiveRulePack();
  const restore = useRestoreRulePack();
  const run = useRun();
  const [ruleOpen, setRuleOpen] = useState<RuleSpec | "new" | null>(null);
  const [publishing, setPublishing] = useState(false);
  const [testing, setTesting] = useState(false);
  const [versions, setVersions] = useState(false);
  const [archiving, setArchiving] = useState(false);
  const [depFrom, setDepFrom] = useState("");
  const [depOn, setDepOn] = useState("");
  const state = packState(pack);
  const working = pack.draft ?? pack.published;
  const rules = useMemo(() => working?.rules ?? [], [working]);
  const deps = working?.dependencies ?? [];
  const archived = state === "archived";
  const editable = canEdit && !archived;

  // A rule the AI-08 panel asked to open (Edit first).
  const pendingRule = openRuleKey ? rules.find((r) => r.rule_key === openRuleKey) : undefined;
  if (pendingRule && ruleOpen === null) {
    setRuleOpen(pendingRule);
    onRuleOpened?.();
  }

  const saveDraft = async (nextRules: RuleSpec[], nextDeps: DependencySpec[] = deps, success?: string) => {
    const done = await run(() => save.mutateAsync({ pack, body: { name: pack.name, jurisdiction: pack.jurisdiction, description: pack.description, rules: nextRules, dependencies: nextDeps } }), { success });
    return done !== undefined;
  };

  const meta = pack.draft
    ? t("rulePacks.editor.editingDraft", { version: pack.draft.version_no, when: formatRelative(pack.draft.created_at) })
    : pack.published
      ? t("rulePacks.editor.publishedMeta", { version: pack.published.version_no, when: pack.published.published_at ? formatDate(pack.published.published_at) : "" })
      : t("rulePacks.editor.empty");
  const docOptions = [...new Set(rules.flatMap((r) => (r.document_type_code ? [r.document_type_code] : [])))].map((c) => ({ value: c, label: documentName(c) }));
  const cycle = findDependencyCycle(deps);
  const fromValue = depFrom || docOptions[0]?.value || "";
  const onOptions = docOptions.filter((o) => o.value !== fromValue);
  const onValue = depOn || onOptions[0]?.value || "";

  return (
    <div className="flex min-w-0 flex-col gap-4">
      <Panel className="flex flex-wrap items-start justify-between gap-3 p-4">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="m-0 text-[16px] font-semibold text-ink">{pack.name}</h2>
            <Pill className="mono">{pack.jurisdiction}</Pill>
            <Pill>{tx(`rulePacks.origin.${pack.origin}`)}</Pill>
            <StateBadge pack={pack} />
          </div>
          <p className="m-0 mt-1 text-[12.5px] text-ink-4">{meta}</p>
          {pack.description && <p className="m-0 mt-1 max-w-[70ch] text-[13px] text-ink-3">{pack.description}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <Button size="sm" variant="secondary" icon={<IconPlay size={12} />} onClick={() => setTesting(true)} disabled={!rules.length}>
            {t("rulePacks.editor.test")}
          </Button>
          <IconButton label={t("rulePacks.editor.versions")} icon={<IconHistory size={14} />} variant="secondary" size="sm" onClick={() => setVersions(true)} />
          {editable && pack.draft && (
            <Button size="sm" variant="primary" onClick={() => setPublishing(true)}>
              {t("rulePacks.editor.publish", { version: pack.draft.version_no })}
            </Button>
          )}
          {canEdit &&
            (archived ? (
              <Button size="sm" variant="secondary" loading={restore.isPending} onClick={() => run(() => restore.mutateAsync(pack), { success: t("common.restoredToast", { name: pack.name }) })}>
                {t("common.restore")}
              </Button>
            ) : (
              <Button size="sm" variant="ghost" onClick={() => setArchiving(true)}>
                {t("common.archive")}
              </Button>
            ))}
        </div>
      </Panel>

      <Panel className="overflow-hidden">
        <div className="flex items-center justify-between gap-3 border-b border-line-soft px-4 py-2.5">
          <span className="text-[13px] font-semibold text-ink">{t("rulePacks.editor.rules", { count: rules.length })}</span>
          {editable && (
            <Button size="sm" variant="secondary" icon={<IconPlus size={13} />} onClick={() => setRuleOpen("new")}>
              {t("rulePacks.editor.addRule")}
            </Button>
          )}
        </div>
        {rules.length === 0 ? (
          <p className="m-0 px-4 py-8 text-center text-[13px] text-ink-4">{t("rulePacks.editor.noRules")}</p>
        ) : (
          <ul className="m-0 list-none divide-y divide-hairline p-0">
            {[...rules]
              .sort((a, b) => STAGE_ORDER.indexOf(a.needed_by_stage) - STAGE_ORDER.indexOf(b.needed_by_stage) || a.name.localeCompare(b.name))
              .map((r) => (
                <li key={r.rule_key}>
                  <button type="button" onClick={() => setRuleOpen(r)} className={cn("grid w-full gap-x-4 gap-y-1 px-4 py-3 text-start hover:bg-subtle md:grid-cols-[minmax(0,1.4fr)_minmax(0,1fr)_120px_110px]", r.is_active === false && "opacity-55")}>
                    <span className="min-w-0">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{r.name}</span>
                      <span className="block truncate text-[12px] text-ink-4">{conditionSummary(r.conditions)}</span>
                    </span>
                    <span className="min-w-0">
                      <span className="block truncate text-[13px] text-ink-2">{documentName(r.document_type_code ?? "")}</span>
                      <span className="block truncate text-[12px] text-ink-4">{tx(`rulePacks.providers.${r.provider}`)}</span>
                    </span>
                    <span className="text-[12.5px] text-ink-3">
                      {tx(`rulePacks.stages.${r.needed_by_stage}`)}
                      {r.lead_time_days ? <span className="block text-ink-4">{t("rulePacks.editor.lead", { count: r.lead_time_days })}</span> : null}
                    </span>
                    <span>{r.level === "conditional" ? <Pill>{t("rulePacks.levels.conditional")}</Pill> : <Pill tone="neutral">{t("rulePacks.levels.mandatory")}</Pill>}</span>
                  </button>
                </li>
              ))}
          </ul>
        )}
      </Panel>

      <Panel className="p-4">
        <div className="mb-2 flex items-baseline justify-between gap-3">
          <span className="text-[13px] font-semibold text-ink">{t("rulePacks.editor.dependencies")}</span>
          <span className="text-[12px] text-ink-4">{t("rulePacks.editor.dependenciesMeta")}</span>
        </div>
        {cycle && <Callout tone="block" className="mb-2">{t("rulePacks.editor.cycle", { path: cycle.map(documentName).join(" → ") })}</Callout>}
        {deps.length > 0 ? (
          <ul className="m-0 mb-3 flex list-none flex-col gap-1.5 p-0">
            {deps.map((d, i) => (
              <li key={i} className="flex items-center justify-between gap-2 rounded-control bg-subtle px-3 py-1.5 text-[13px]">
                <span className="text-ink-2">{t("rulePacks.editor.dependsOn", { doc: documentName(d.document_type_code), on: documentName(d.depends_on_type_code) })}</span>
                {editable && <IconButton label={t("common.remove")} icon={<IconTrash size={13} />} variant="ghost" size="sm" onClick={() => saveDraft(rules, deps.filter((_, j) => j !== i))} />}
              </li>
            ))}
          </ul>
        ) : (
          <p className="m-0 mb-3 text-[12.5px] text-ink-4">{t("rulePacks.editor.noDependencies")}</p>
        )}
        {editable && docOptions.length > 1 && (
          <div className="flex flex-wrap items-end gap-2">
            <Select size="sm" label={t("rulePacks.editor.document")} value={depFrom || docOptions[0]?.value || ""} onChange={setDepFrom} options={docOptions} className="w-[220px]" />
            <Select size="sm" label={t("rulePacks.editor.needsFirst")} value={depOn || onOptions[0]?.value || ""} onChange={setDepOn} options={onOptions} className="w-[220px]" />
            <Button size="sm" variant="secondary" disabled={!fromValue || !onValue} onClick={async () => (await saveDraft(rules, [...deps, { document_type_code: fromValue, depends_on_type_code: onValue, kind: "needs_data" }])) && (setDepFrom(""), setDepOn(""))}>
              {t("rulePacks.editor.addDependency")}
            </Button>
          </div>
        )}
      </Panel>

      <RuleDialog
        open={!!ruleOpen}
        rule={ruleOpen === "new" ? null : ruleOpen}
        others={rules}
        saving={save.isPending}
        onClose={() => setRuleOpen(null)}
        onSave={async (r) => {
          if (!editable) return setRuleOpen(null);
          const replaced = ruleOpen !== "new" && ruleOpen ? rules.map((x) => (x.rule_key === ruleOpen.rule_key ? r : x)) : upsertRule(rules, r);
          if (await saveDraft(replaced, deps, t("rulePacks.editor.ruleSaved", { name: r.name }))) setRuleOpen(null);
        }}
      />
      <PublishDialog open={publishing} pack={pack} onClose={() => setPublishing(false)} />
      <TestDialog open={testing} pack={pack} onClose={() => setTesting(false)} />
      <VersionsDrawer open={versions} pack={pack} onClose={() => setVersions(false)} />
      <ConfirmDialog
        open={archiving}
        onClose={() => setArchiving(false)}
        tone="danger"
        title={t("rulePacks.editor.archiveTitle", { name: pack.name })}
        confirmLabel={t("rulePacks.editor.archiveConfirm")}
        onConfirm={async () => {
          setArchiving(false);
          await run(() => archive.mutateAsync(pack), { success: t("common.archivedToast", { name: pack.name }) });
        }}
      >
        {t("rulePacks.editor.archiveBody")}
      </ConfirmDialog>
    </div>
  );

}

function StateBadge({ pack: p }: { pack: RulePackDetail }) {
  const { t } = useSettingsT();
  const s = packState(p);
  if (s === "archived") return <Pill>{t("common.archived")}</Pill>;
  if (s === "draft_only") return <Pill tone="warn">{t("rulePacks.state.draftOnly")}</Pill>;
  if (s === "published_with_draft") return <Pill tone="warn">{t("rulePacks.state.withDraft", { version: p.published_version_no ?? 0 })}</Pill>;
  return <Pill tone="ok">{t("rulePacks.state.published", { version: p.published_version_no ?? 0 })}</Pill>;
}

function DiffList({ before, after }: { before: RuleSpec[]; after: RuleSpec[] }) {
  const { t } = useSettingsT();
  const d = diffVersions(before, after);
  if (!d.added.length && !d.removed.length && !d.changed.length) return <p className="m-0 text-[13px] text-ink-4">{t("rulePacks.diff.none")}</p>;
  return (
    <ul className="m-0 flex list-none flex-col gap-1.5 p-0 text-[13px]">
      {d.added.map((r) => (
        <li key={`a${r.rule_key}`} className="flex gap-2">
          <StatusLabel tone="ok">{t("rulePacks.diff.added")}</StatusLabel>
          <span className="text-ink-2">{r.name}</span>
        </li>
      ))}
      {d.changed.map((c) => (
        <li key={`c${c.after.rule_key}`} className="flex gap-2">
          <StatusLabel tone="warn">{t("rulePacks.diff.changed")}</StatusLabel>
          <span className="text-ink-2">
            {c.after.name} <span className="text-ink-4">({c.fields.join(", ")})</span>
          </span>
        </li>
      ))}
      {d.removed.map((r) => (
        <li key={`r${r.rule_key}`} className="flex gap-2">
          <StatusLabel tone="block">{t("rulePacks.diff.removed")}</StatusLabel>
          <span className="text-ink-2">{r.name}</span>
        </li>
      ))}
    </ul>
  );
}

function PublishDialog({ open, pack, onClose }: { open: boolean; pack: RulePackDetail; onClose: () => void }) {
  const { t } = useSettingsT();
  const publish = usePublishRulePack();
  const run = useRun();
  const errorText = useErrorText();
  const [notes, setNotes] = useState("");
  const [error, setError] = useState<string | null>(null);
  const version = pack.draft?.version_no ?? 0;
  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("rulePacks.publish.title", { version })}
      description={t("rulePacks.publish.body")}
      size="md"
      footer={
        <DialogFooter>
          <Button variant="secondary" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={publish.isPending}
            onClick={async () => {
              setError(null);
              try {
                await publish.mutateAsync({ pack, notes: notes.trim() || null });
                onClose();
                setNotes("");
                await run(async () => undefined, { success: t("rulePacks.publish.done", { name: pack.name, version }) });
              } catch (err) {
                setError(isConflictError(err) ? t("rulePacks.publish.conflict") : errorText(err));
              }
            }}
          >
            {t("rulePacks.publish.confirm", { version })}
          </Button>
        </DialogFooter>
      }
    >
      <div className="flex flex-col gap-4">
        <div>
          <Eyebrow className="mb-2">{t("rulePacks.publish.changes", { from: pack.published?.version_no ?? 0 })}</Eyebrow>
          <DiffList before={pack.published?.rules ?? []} after={pack.draft?.rules ?? []} />
        </div>
        <Textarea label={t("rulePacks.publish.notes")} value={notes} onChange={setNotes} rows={2} placeholder={t("rulePacks.publish.notesPlaceholder")} />
        {error && (
          <p role="alert" className="m-0 text-[12.5px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}

const CATEGORIES = ["chemicals", "pharma", "textiles", "agri", "food", "engineering", "ceramics", "electronics", "other"] as const;
const FLAGS = ["dangerous_goods", "perishable", "organic", "plant_origin", "animal_origin", "food", "pharma_api", "childrens_product", "metal_scrap", "temperature_controlled"] as const;
const INCOTERMS = ["EXW", "FCA", "FOB", "CFR", "CIF", "CPT", "CIP", "DAP", "DPU", "DDP"] as const;
const PAYMENTS = ["advance", "lc_sight", "lc_usance", "dp", "da", "open_account"] as const;

/** "Test on a shipment": runs the same engine as the server on this pack's draft, before anything is published. */
function TestDialog({ open, pack, onClose }: { open: boolean; pack: RulePackDetail; onClose: () => void }) {
  const { t, tx } = useSettingsT();
  const [f, setF] = useState<ShipmentFacts>({ origin_country: "IN", destination_country: "VN", trade_direction: "export", transport_mode: "sea", preference_claimed: false, incoterm: "CIF", payment_method: "lc_sight", hs_codes: ["290613"], product_categories: ["chemicals"], product_flags: [], packing_materials: ["wood"], lc_present: true });
  const snap = snapshotOf(pack, "draft");
  const docs = useMemo(() => (snap ? requiredDocuments(f, [snap]) : []), [snap, f]);
  const set = (p: Partial<ShipmentFacts>) => setF((x) => ({ ...x, ...p }));
  const byStage = STAGE_ORDER.map((s) => ({ stage: s, docs: docs.filter((d) => d.needed_by_stage === s) })).filter((g) => g.docs.length);
  return (
    <Drawer open={open} onClose={onClose} title={t("rulePacks.test.title")} description={t("rulePacks.test.body", { version: (pack.draft ?? pack.published)?.version_no ?? 0 })} size="lg">
      <DrawerBody className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]">
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <CountryPicker label={t("rulePacks.test.from")} value={f.origin_country} onChange={(v) => set({ origin_country: v })} />
            <CountryPicker label={t("rulePacks.test.to")} value={f.destination_country} onChange={(v) => set({ destination_country: v })} />
            <Select label={t("rulePacks.rule.fields.directions")} value={f.trade_direction ?? "export"} onChange={(v) => set({ trade_direction: v as ShipmentFacts["trade_direction"] })} options={(["export", "import"] as const).map((d) => ({ value: d, label: tx(`rulePacks.directions.${d}`) }))} />
            <Select label={t("rulePacks.test.mode")} value={f.transport_mode ?? "sea"} onChange={(v) => set({ transport_mode: v as ShipmentFacts["transport_mode"] })} options={(["sea", "air", "road", "rail", "multimodal"] as const).map((m) => ({ value: m, label: tx(`rulePacks.modes.${m}`) }))} />
            <Select label={t("rulePacks.test.incoterm")} value={f.incoterm ?? ""} onChange={(v) => set({ incoterm: (v || null) as ShipmentFacts["incoterm"] })} options={INCOTERMS.map((i) => ({ value: i, label: i }))} />
            <Select label={t("rulePacks.test.payment")} value={f.payment_method ?? ""} onChange={(v) => set({ payment_method: (v || null) as ShipmentFacts["payment_method"], lc_present: v.startsWith("lc_") })} options={PAYMENTS.map((p) => ({ value: p, label: tx(`rulePacks.payments.${p}`) }))} />
          </div>
          <TextInput label={t("rulePacks.test.hs")} value={(f.hs_codes ?? []).join(", ")} onChange={(v) => set({ hs_codes: v.split(/[,\s]+/).filter(Boolean) })} mono />
          <MultiSelect label={t("rulePacks.rule.fields.categories")} value={f.product_categories ?? []} onChange={(v) => set({ product_categories: v as ShipmentFacts["product_categories"] })} options={CATEGORIES.map((c) => ({ value: c, label: tx(`rulePacks.categories.${c}`) }))} />
          <MultiSelect label={t("rulePacks.test.flags")} value={f.product_flags ?? []} onChange={(v) => set({ product_flags: v as ShipmentFacts["product_flags"] })} options={FLAGS.map((c) => ({ value: c, label: tx(`rulePacks.flags.${c}`) }))} />
          <Switch checked={(f.packing_materials ?? []).includes("wood")} onChange={(on) => set({ packing_materials: on ? ["wood"] : ["non_wood"] })} label={t("rulePacks.test.wood")} />
          <Switch checked={!!f.preference_claimed} onChange={(on) => set({ preference_claimed: on })} label={t("rulePacks.test.preference")} />
        </div>
        <div className="flex min-w-0 flex-col gap-3" aria-live="polite">
          <Eyebrow>{t("rulePacks.test.result", { count: docs.length })}</Eyebrow>
          {byStage.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-4">{t("rulePacks.test.none")}</p>
          ) : (
            byStage.map((g) => (
              <div key={g.stage} className="flex flex-col gap-1.5">
                <div className="text-[12px] font-semibold text-ink-3">{tx(`rulePacks.stages.${g.stage}`)}</div>
                {g.docs.map((d) => (
                  <div key={d.document_type_code} className="rounded-control border border-hairline bg-panel px-3 py-2">
                    <div className="flex items-baseline justify-between gap-2">
                      <span className="text-[13px] font-medium text-ink">{d.name}</span>
                      <span className="mono text-[11.5px] text-ink-4">{d.document_type_code}</span>
                    </div>
                    <div className="text-[12px] text-ink-4">
                      {tx(`rulePacks.providers.${d.provider}`)}
                      {d.reasons[0] ? ` · ${d.reasons[0].rule_name}` : ""}
                      {d.depends_on.length ? ` · ${t("rulePacks.test.after", { list: d.depends_on.map((x) => x.document_type_code).join(", ") })}` : ""}
                    </div>
                  </div>
                ))}
              </div>
            ))
          )}
        </div>
      </DrawerBody>
    </Drawer>
  );
}

function VersionsDrawer({ open, pack, onClose }: { open: boolean; pack: RulePackDetail; onClose: () => void }) {
  const { t } = useSettingsT();
  const q = useRulePackVersions(open ? pack.id : null);
  const list = [...(q.data ?? [])].sort((a, b) => b.version_no - a.version_no);
  return (
    <Drawer open={open} onClose={onClose} title={t("rulePacks.versions.title", { name: pack.name })} size="md">
      <DrawerBody>
        {q.isPending ? (
          <div className="skeleton h-40 rounded-card" />
        ) : (
          <ol className="m-0 flex list-none flex-col gap-3 p-0">
            {list.map((v, i) => (
              <li key={v.id} className="rounded-card border border-hairline bg-panel p-3">
                <div className="flex items-baseline justify-between gap-2">
                  <span className="text-[13.5px] font-semibold text-ink">{t("rulePacks.versions.version", { version: v.version_no })}</span>
                  <span className="text-[12px] text-ink-4">{v.published_at ? t("rulePacks.versions.published", { date: formatDate(v.published_at) }) : t("rulePacks.versions.draft")}</span>
                </div>
                {v.notes && <p className="m-0 mt-1 text-[12.5px] text-ink-3">{v.notes}</p>}
                <div className="mt-2">
                  <DiffList before={list[i + 1]?.rules ?? []} after={v.rules} />
                </div>
              </li>
            ))}
          </ol>
        )}
      </DrawerBody>
    </Drawer>
  );
}
