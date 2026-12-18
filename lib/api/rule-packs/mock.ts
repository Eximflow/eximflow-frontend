import { defineMockOp } from "@/lib/api/core/ops";
import { DAY, fromNow } from "@/lib/api/core/mock";
import { act, audit, checkIfMatch, invalidField, mockActor, mockTable, mockUuid, nowIso, pageOf, problem, requirePermission, respond } from "@/lib/api/setup/mock-kit";
import type { RulePacksApi } from "./api";
import { checkRuleFixtures, packSeeds, STARTER_CODES, suggestionFixtures, type PackSeed } from "./fixtures";
import { packErrors, requiredDocuments, snapshotOf, upsertRule, withDependencyDefaults, withRuleDefaults, type DependencySpec, type RulePack, type RulePackDetail, type RulePackVersion, type RuleSpec } from "./logic";

interface PackRow {
  pack: RulePack;
  versions: RulePackVersion[];
}

function fromSeed(s: PackSeed, i: number): PackRow {
  const versions = s.versions.map((v, j) => ({ ...v, id: `${s.id.slice(0, -4)}${String(100 + i * 10 + j).padStart(4, "0")}`, created_at: fromNow(-(60 - j * 10) * DAY), published_by: v.status === "published" ? mockActor().user_id : null }));
  const published = [...versions].reverse().find((v) => v.status === "published");
  return {
    pack: { id: s.id, code: s.code, name: s.name, description: s.description, jurisdiction: s.jurisdiction, origin: s.origin, status: s.archived ? "archived" : "active", archived_at: s.archived ? fromNow(-30 * DAY) : null, published_version_no: published?.version_no ?? null, created_at: fromNow(-90 * DAY), updated_at: fromNow(-5 * DAY), version: versions.length + 1 },
    versions,
  };
}

export const rulePacksTable = mockTable<PackRow>(() => packSeeds().map(fromSeed), "Rule pack", (r) => r.pack.id);
export const suggestionsTable = mockTable(suggestionFixtures, "Rule suggestion");
export const checkRulesTable = mockTable(checkRuleFixtures, "Check rule");

function detail(row: PackRow): RulePackDetail {
  const draft = row.versions.find((v) => v.status === "draft") ?? null;
  const published = row.versions.find((v) => v.version_no === row.pack.published_version_no) ?? null;
  return { ...row.pack, draft, published };
}

function validate(rules: readonly RuleSpec[], deps: readonly DependencySpec[]) {
  const problems = packErrors({ rules, dependencies: deps });
  if (problems.length) throw problem(422, problems[0], { code: "rule_pack_invalid", details: { problems } });
}

function bump(row: PackRow, pack: Partial<RulePack> = {}): PackRow {
  return { ...row, pack: { ...row.pack, ...pack, version: row.pack.version + 1, updated_at: nowIso() } };
}

function live(id: string): PackRow {
  const row = rulePacksTable.find(id);
  if (row.pack.archived_at) throw problem(404, "Rule pack not found.");
  return row;
}

function newVersion(row: PackRow, base?: RulePackVersion | null, notes: string | null = null): RulePackVersion {
  return { id: mockUuid(), version_no: Math.max(0, ...row.versions.map((v) => v.version_no)) + 1, status: "draft", rules: base ? structuredClone(base.rules) : [], dependencies: base ? structuredClone(base.dependencies) : [], notes, created_at: nowIso(), published_at: null, published_by: null };
}

export const rulePacksMock: RulePacksApi = {
  async list(query = {}) {
    const rows = rulePacksTable
      .all()
      .map((r) => r.pack)
      .filter((p) => (query.status ? p.status === query.status : p.status === "active"))
      .filter((p) => !query.jurisdiction || p.jurisdiction === query.jurisdiction)
      .sort((a, b) => Number(a.origin === "starter") - Number(b.origin === "starter") || a.code.localeCompare(b.code));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  get: async (id) => respond(detail(rulePacksTable.find(id))),
  create: (body) =>
    act(() => {
      requirePermission("settings:manage");
      const problems = packErrors({ code: body.code, name: body.name, jurisdiction: body.jurisdiction, rules: body.rules ?? [], dependencies: body.dependencies ?? [] });
      if (problems.length) throw problem(422, problems[0], { code: "rule_pack_invalid", details: { problems } });
      if (rulePacksTable.all().some((r) => !r.pack.archived_at && r.pack.code === body.code)) throw problem(409, "A rule pack with this code already exists.", { code: body.code });
      const now = nowIso();
      const row: PackRow = { pack: { id: mockUuid(), code: body.code, name: body.name, description: body.description ?? null, jurisdiction: body.jurisdiction, origin: "custom", status: "active", archived_at: null, published_version_no: null, created_at: now, updated_at: now, version: 1 }, versions: [] };
      row.versions.push({ ...newVersion(row, null, body.notes ?? null), rules: (body.rules ?? []).map(withRuleDefaults), dependencies: (body.dependencies ?? []).map(withDependencyDefaults) });
      rulePacksTable.insert(row);
      audit({ subject_type: "rule_pack", subject_id: row.pack.id, action: "create", summary: `Created rule pack ${row.pack.code}` });
      return detail(row);
    }),
  update: (id, body, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const row = live(id);
      checkIfMatch(row.pack.version, ifMatch);
      validate(body.rules, body.dependencies ?? []);
      const existing = row.versions.find((v) => v.status === "draft");
      const draft = { ...(existing ?? newVersion(row)), rules: body.rules.map(withRuleDefaults), dependencies: (body.dependencies ?? []).map(withDependencyDefaults), notes: body.notes ?? null };
      const next = bump({ ...row, versions: existing ? row.versions.map((v) => (v.id === existing.id ? draft : v)) : [...row.versions, draft] }, { name: body.name, description: body.description ?? null, jurisdiction: body.jurisdiction });
      rulePacksTable.put(next);
      audit({ subject_type: "rule_pack", subject_id: id, action: "update", summary: `Edited draft v${draft.version_no} of ${row.pack.code}` });
      return detail(next);
    }),
  publish: (id, notes, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const row = rulePacksTable.find(id);
      checkIfMatch(row.pack.version, ifMatch);
      if (row.pack.archived_at) throw problem(409, "This rule pack is archived.", { code: "archived" });
      const draft = row.versions.find((v) => v.status === "draft");
      if (!draft) throw problem(409, "There is no draft to publish. Edit the pack first.", { code: "nothing_to_publish" });
      validate(draft.rules, draft.dependencies);
      const published = { ...draft, status: "published" as const, published_at: nowIso(), published_by: mockActor().user_id, notes: notes ?? draft.notes };
      const next = bump({ ...row, versions: row.versions.map((v) => (v.id === draft.id ? published : v)) }, { published_version_no: draft.version_no });
      rulePacksTable.put(next);
      audit({ subject_type: "rule_pack", subject_id: id, action: "update", summary: `Published ${row.pack.code} v${draft.version_no}` });
      return detail(next);
    }),
  archive: (id, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const row = live(id);
      checkIfMatch(row.pack.version, ifMatch);
      rulePacksTable.put(bump(row, { status: "archived", archived_at: nowIso() }));
      audit({ subject_type: "rule_pack", subject_id: id, action: "archive", summary: `Archived rule pack ${row.pack.code}` });
    }),
  restore: (id) =>
    act(() => {
      requirePermission("settings:manage");
      const row = rulePacksTable.find(id);
      if (!row.pack.archived_at) throw problem(404, "Rule pack not found.");
      if (rulePacksTable.all().some((r) => !r.pack.archived_at && r.pack.code === row.pack.code)) throw problem(409, "Another record now uses this code.", { code: row.pack.code });
      const next = bump(row, { status: "active", archived_at: null });
      rulePacksTable.put(next);
      audit({ subject_type: "rule_pack", subject_id: id, action: "restore", summary: `Restored rule pack ${row.pack.code}` });
      return detail(next);
    }),
  versions: async (id) => respond([...rulePacksTable.find(id).versions].sort((a, b) => b.version_no - a.version_no)),
  async version(id, n) {
    const v = rulePacksTable.find(id).versions.find((x) => x.version_no === n);
    if (!v) throw problem(404, "Rule pack not found.");
    return respond(v);
  },
  installStarter: () =>
    act(() => {
      requirePermission("settings:manage");
      const seeds = packSeeds().filter((s) => STARTER_CODES.includes(s.code));
      const out: RulePackDetail[] = [];
      seeds.forEach((s, i) => {
        const have = rulePacksTable.all().find((r) => r.pack.code === s.code && !r.pack.archived_at);
        if (have) return;
        const row = fromSeed({ ...s, id: mockUuid() }, 50 + i);
        rulePacksTable.append(row);
        audit({ subject_type: "rule_pack", subject_id: row.pack.id, action: "create", summary: `Installed starter rule pack ${s.code}` });
        out.push(detail(row));
      });
      return out;
    }),
  async preview(facts) {
    const own = rulePacksTable.all().filter((r) => !r.pack.archived_at && r.pack.published_version_no !== null);
    const source = own.length ? "tenant" : "starter";
    const rows = own.length ? own : packSeeds().filter((s) => STARTER_CODES.includes(s.code)).map(fromSeed);
    const snaps = rows.map((r) => snapshotOf(detail(r))).filter((s): s is NonNullable<typeof s> => !!s);
    return respond({ source, documents: requiredDocuments(facts, snaps), packs: snaps.map((s) => ({ code: s.pack_code, jurisdiction: s.jurisdiction, version_no: s.version_no })) });
  },

  async suggestions(query = {}) {
    const rows = suggestionsTable
      .all()
      .filter((s) => !query.status || s.status === query.status)
      .sort((a, b) => b.created_at.localeCompare(a.created_at));
    return respond(pageOf(rows, query.cursor, query.limit));
  },
  suggestion: async (id) => respond(suggestionsTable.find(id)),
  createSuggestion: (body) =>
    act(() => {
      requirePermission("settings:manage");
      const row = { id: mockUuid(), title: body.title, proposed_rule: withRuleDefaults(body.proposed_rule), evidence: body.evidence, rule_pack_id: body.rule_pack_id ?? null, source: body.source ?? "manual", confidence: body.confidence == null ? null : String(body.confidence), status: "proposed" as const, accepted_version_id: null, decided_at: null, decided_by: null, decision_note: null, created_at: nowIso(), version: 1 };
      suggestionsTable.insert(row);
      return row;
    }),
  acceptSuggestion: (id, body) =>
    act(() => {
      requirePermission("settings:manage");
      const s = suggestionsTable.find(id);
      if (s.status !== "proposed") throw problem(409, "This suggestion has already been decided.", { code: "suggestion_decided", details: { status: s.status } });
      const packId = body.rule_pack_id ?? s.rule_pack_id;
      if (!packId) throw invalidField("rule_pack_id", "Choose the rule pack to add this rule to.", "rule_pack_required");
      const row = live(packId);
      const base = row.versions.find((v) => v.status === "draft") ?? null;
      const published = row.versions.find((v) => v.version_no === row.pack.published_version_no) ?? null;
      const draft = base ?? newVersion(row, published);
      const nextDraft = { ...draft, rules: upsertRule(draft.rules, body.edited_rule ?? s.proposed_rule).map(withRuleDefaults) };
      validate(nextDraft.rules, nextDraft.dependencies);
      rulePacksTable.put(bump({ ...row, versions: base ? row.versions.map((v) => (v.id === base.id ? nextDraft : v)) : [...row.versions, nextDraft] }));
      const next = { ...s, status: "accepted" as const, rule_pack_id: packId, accepted_version_id: nextDraft.id, decided_at: nowIso(), decided_by: mockActor().user_id, decision_note: body.note ?? null, version: s.version + 1 };
      suggestionsTable.put(next);
      audit({ subject_type: "rule_suggestion", subject_id: id, action: "approve", summary: `Rule suggestion accepted: ${s.title}` });
      return next;
    }),
  rejectSuggestion: (id, reason) =>
    act(() => {
      requirePermission("settings:manage");
      const s = suggestionsTable.find(id);
      if (!reason?.trim()) throw invalidField("reason", "Say why, so the AI learns from it.");
      if (s.status !== "proposed") throw problem(409, "This suggestion has already been decided.", { code: "suggestion_decided", details: { status: s.status } });
      const next = { ...s, status: "rejected" as const, decided_at: nowIso(), decided_by: mockActor().user_id, decision_note: reason.trim(), version: s.version + 1 };
      suggestionsTable.put(next);
      audit({ subject_type: "rule_suggestion", subject_id: id, action: "reject", summary: `Rule suggestion rejected: ${s.title}` });
      return next;
    }),

  checkRules: async () => respond(checkRulesTable.all()),
  updateCheckRule: (id, body, ifMatch) =>
    act(() => {
      requirePermission("settings:manage");
      const r = checkRulesTable.find(id);
      checkIfMatch(r.version, ifMatch);
      const next = { ...r, is_active: body.is_active ?? r.is_active, severity: body.severity ?? r.severity, version: r.version + 1 };
      checkRulesTable.put(next);
      audit({ subject_type: "check_rule", subject_id: id, action: "update", summary: `Changed document check ${r.name}` });
      return next;
    }),
  installStarterCheckRules: () =>
    act(() => {
      requirePermission("settings:manage");
      const have = new Set(checkRulesTable.all().map((r) => r.rule_key));
      for (const r of checkRuleFixtures()) if (!have.has(r.rule_key)) checkRulesTable.append(r);
      return checkRulesTable.all();
    }),
};

export function registerRulePacksMockOps(): void {
  defineMockOp("list_rule_packs", ({ query }) => rulePacksMock.list(query));
  defineMockOp("get_rule_pack", ({ path }) => rulePacksMock.get(path!.rule_pack_id));
  defineMockOp("create_rule_pack", ({ body }) => rulePacksMock.create(body!));
  defineMockOp("update_rule_pack", ({ path, body, ifMatch }) => rulePacksMock.update(path!.rule_pack_id, body!, ifMatch ?? ""));
  defineMockOp("publish_rule_pack", ({ path, body, ifMatch }) => rulePacksMock.publish(path!.rule_pack_id, body?.notes ?? null, ifMatch ?? ""));
  defineMockOp("archive_rule_pack", async ({ path, ifMatch }) => {
    await rulePacksMock.archive(path!.rule_pack_id, ifMatch ?? "");
    return undefined as never;
  });
  defineMockOp("restore_rule_pack", ({ path }) => rulePacksMock.restore(path!.rule_pack_id));
  defineMockOp("list_rule_pack_versions", ({ path }) => rulePacksMock.versions(path!.rule_pack_id));
  defineMockOp("get_rule_pack_version", ({ path }) => rulePacksMock.version(path!.rule_pack_id, path!.version_no));
  defineMockOp("install_starter_rule_packs", () => rulePacksMock.installStarter());
  defineMockOp("preview_required_documents", ({ body }) => rulePacksMock.preview(body!.facts));
  defineMockOp("list_rule_suggestions", ({ query }) => rulePacksMock.suggestions(query));
  defineMockOp("get_rule_suggestion", ({ path }) => rulePacksMock.suggestion(path!.rule_suggestion_id));
  defineMockOp("create_rule_suggestion", ({ body }) => rulePacksMock.createSuggestion(body!));
  defineMockOp("accept_rule_suggestion", ({ path, body }) => rulePacksMock.acceptSuggestion(path!.rule_suggestion_id, body ?? {}));
  defineMockOp("reject_rule_suggestion", ({ path, body }) => rulePacksMock.rejectSuggestion(path!.rule_suggestion_id, body!.reason));
  defineMockOp("list_check_rules", () => rulePacksMock.checkRules());
  defineMockOp("update_check_rule", ({ path, body, ifMatch }) => rulePacksMock.updateCheckRule(path!.check_rule_id, body!, ifMatch ?? ""));
  defineMockOp("install_starter_check_rules", () => rulePacksMock.installStarterCheckRules());
}
registerRulePacksMockOps();
