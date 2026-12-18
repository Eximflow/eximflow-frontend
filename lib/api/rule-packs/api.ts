import type { QueryOf, Schema } from "@/lib/api/core/typed";
import type { CheckRule, CheckRuleUpdate, RequiredDocumentsPreview, RulePackCreate, RulePackDetail, RulePackUpdate, RulePackVersion, RuleSuggestion, RuleSuggestionCreate, ShipmentFacts } from "./logic";

export type RulePackQuery = QueryOf<"/rule-packs">;
export type RulePackPage = Schema<"Page_RulePackRead_">;
export type RuleSuggestionQuery = QueryOf<"/rule-suggestions">;
export type RuleSuggestionPage = Schema<"Page_RuleSuggestionRead_">;

/** Rule packs (SET-12, ONB-06), document checks and AI rule suggestions (AI-08). Writes need `settings:manage`. */
export interface RulePacksApi {
  list(query?: RulePackQuery): Promise<RulePackPage>;
  get(id: string): Promise<RulePackDetail>;
  create(body: RulePackCreate, opts?: { idempotencyKey?: string }): Promise<RulePackDetail>;
  /** Replace the draft's content (creates the draft when there is none). */
  update(id: string, body: RulePackUpdate, ifMatch: string): Promise<RulePackDetail>;
  publish(id: string, notes: string | null, ifMatch: string): Promise<RulePackDetail>;
  archive(id: string, ifMatch: string): Promise<void>;
  restore(id: string): Promise<RulePackDetail>;
  versions(id: string): Promise<RulePackVersion[]>;
  version(id: string, versionNo: number): Promise<RulePackVersion>;
  installStarter(): Promise<RulePackDetail[]>;
  preview(facts: ShipmentFacts): Promise<RequiredDocumentsPreview>;

  suggestions(query?: RuleSuggestionQuery): Promise<RuleSuggestionPage>;
  suggestion(id: string): Promise<RuleSuggestion>;
  createSuggestion(body: RuleSuggestionCreate): Promise<RuleSuggestion>;
  /** Adds (or replaces by key) the rule in the pack's draft; the pack still needs publishing. */
  acceptSuggestion(id: string, body: Schema<"RuleSuggestionAccept">): Promise<RuleSuggestion>;
  rejectSuggestion(id: string, reason: string): Promise<RuleSuggestion>;

  checkRules(): Promise<CheckRule[]>;
  updateCheckRule(id: string, body: CheckRuleUpdate, ifMatch: string): Promise<CheckRule>;
  installStarterCheckRules(): Promise<CheckRule[]>;
}
