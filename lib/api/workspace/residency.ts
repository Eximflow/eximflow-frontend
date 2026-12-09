"use client";

// SET-15 / SET-02: where the workspace's data lives against each legal entity's residency rules (GET /workspace/residency, ADR 0282).
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/core/typed";
import { defineMockOp, opKey } from "@/lib/api/core/ops";
import { byMode } from "@/lib/api/setup/adapter";
import { mockHome, respond } from "@/lib/api/setup/mock-kit";
import { ENTITY_HK, ENTITY_IN } from "@/lib/api/entities/fixtures";
import type { Schema } from "@/lib/api/core/typed";

export type WorkspaceResidency = Schema<"WorkspaceResidencyRead">;
export type EntityResidency = Schema<"EntityResidencyRead">;
export type ResidencyRule = Schema<"ResidencyRuleRead">;
export type RetentionSummaryItem = Schema<"RetentionSummaryItem">;

export const residencyKeys = { detail: () => opKey("get_workspace_residency") };

/** `basis="default"` is EximFlow's own 10-year rule; any other basis is a pack rule code ("EU:ACCOUNTING_VOUCHERS:DE"). */
export const DEFAULT_RETENTION_BASIS = "default";
export const DEFAULT_RETENTION_YEARS = 10;

export function isDefaultBasis(basis: string): boolean {
  return basis === DEFAULT_RETENTION_BASIS;
}

export const residencyHttp = { get: (): Promise<WorkspaceResidency> => api.get("/workspace/residency") };

/** The pack's suggested cell for each demo country (synthetic). */
const CELL_FOR: Record<string, string> = { IN: "in-west-1", AE: "me-central-1", DE: "eu-central-1", HK: "me-central-1" };

/** Demo entities and rules. Every rule is `to_verify`: this is demo wording, not legal text. */
export function mockResidency(): WorkspaceResidency {
  const home_cell = CELL_FOR[mockHome().country] ?? "in-west-1";
  const entity = (entity_id: string, country: string, code: string, source: string): EntityResidency => {
    const suggested_cells = [CELL_FOR[country] ?? home_cell];
    return {
      entity_id,
      country,
      suggested_cells,
      matches_suggestion: suggested_cells.includes(home_cell),
      rules: [
        {
          code,
          summary: "Demo rule: records may need to stay in the country or be available on request.",
          legal_basis: "Demo text, not a legal citation",
          records_in_country: true,
          authorisation: null,
          tenant_duty: "Demo text: you decide where records are kept and answer the authority's requests.",
          status: "to_verify",
          sources: [source],
          verify: "Demo text: confirm with the official source before relying on it.",
          current: true,
          effective_from: null,
          effective_to: null,
          member_state: null,
        },
      ],
    };
  };
  return { home_cell, entities: [entity(ENTITY_IN, "IN", "IN:DEMO_RECORDS", "https://www.mca.gov.in/"), entity(ENTITY_HK, "HK", "HK:DEMO_RECORDS", "https://www.elegislation.gov.hk/")] };
}

export const residencyMock = { get: (): Promise<WorkspaceResidency> => respond(mockResidency()) };
export const residencyApi = byMode({ mock: residencyMock, http: residencyHttp });

export function registerResidencyMockOps(): void {
  defineMockOp("get_workspace_residency", () => residencyMock.get());
}
registerResidencyMockOps();

/** Mock-mode retention rows (same shape the API returns once a deletion is scheduled). */
export function mockRetentionSummary(): RetentionSummaryItem[] {
  const end = (y: number) => `${new Date().getUTCFullYear() + y}-12-31`;
  return [
    { document_type: "CI", count: 120, retain_until_max: end(8), basis: "EU:ACCOUNTING_VOUCHERS:DE", start_assumed: false },
    { document_type: "PL", count: 98, retain_until_max: end(9), basis: DEFAULT_RETENTION_BASIS, start_assumed: true },
    { document_type: "BL", count: 41, retain_until_max: end(8), basis: "IN:BOOKS_OF_ACCOUNT", start_assumed: false },
  ];
}

export function useWorkspaceResidency(options: { enabled?: boolean } = {}) {
  return useQuery({ queryKey: residencyKeys.detail(), queryFn: () => residencyApi().get(), enabled: options.enabled, staleTime: 60_000 });
}

