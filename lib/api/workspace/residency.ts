"use client";

// SET-15 / SET-02: where the workspace's data lives against each legal entity's residency rules (GET /workspace/residency, ADR 0282).
import { useQuery } from "@tanstack/react-query";
import { api } from "@/lib/api/core/typed";
import { defineMockOp, opKey } from "@/lib/api/core/ops";
import { byMode } from "@/lib/api/setup/adapter";
import { fixtureId, respond } from "@/lib/api/setup/mock-kit";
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

/** Rule codes read "EU:ACCOUNTING_VOUCHERS:DE": show the readable middle ("Accounting vouchers") and the member state. */
export function basisLabel(basis: string): string {
  const parts = basis.split(":");
  const name = (parts[1] ?? parts[0] ?? basis).toLowerCase().replace(/_/g, " ");
  const pretty = name.charAt(0).toUpperCase() + name.slice(1);
  return parts[2] ? `${pretty} (${parts[2]})` : pretty;
}

/** Entities whose workspace cell isn't one the pack suggests. */
export function mismatchedEntities(r: WorkspaceResidency): EntityResidency[] {
  return r.entities.filter((e) => !e.matches_suggestion);
}

export const residencyHttp = { get: (): Promise<WorkspaceResidency> => api.get("/workspace/residency") };

export function mockResidency(): WorkspaceResidency {
  return {
    home_cell: "in-west-1",
    entities: [
      {
        entity_id: fixtureId(3, 31),
        country: "IN",
        suggested_cells: ["in-west-1", "ap-south-1"],
        matches_suggestion: true,
        rules: [
          {
            code: "IN:BOOKS_OF_ACCOUNT",
            summary: "Books of account may be kept electronically if a copy is accessible in India.",
            legal_basis: "Companies (Accounts) Rules, 2014, rule 3",
            records_in_country: true,
            authorisation: null,
            tenant_duty: "Keep a copy of your books of account reachable from India and tell the registrar if the server moves abroad.",
            status: "verified",
            sources: ["https://example.com/sources/in-books-of-account"],
            verify: null,
            current: true,
            effective_from: null,
            effective_to: null,
            member_state: null,
          },
        ],
      },
      {
        entity_id: fixtureId(3, 32),
        country: "DE",
        suggested_cells: ["eu-central-1"],
        matches_suggestion: false,
        rules: [
          {
            code: "EU:ACCOUNTING_VOUCHERS:DE",
            summary: "Accounting records may be stored in another EU state if they can be made available on request.",
            legal_basis: "Abgabenordnung section 146",
            records_in_country: false,
            authorisation: "Notify the tax office when records are kept outside Germany.",
            tenant_duty: "You decide where records are kept and answer the tax office's requests.",
            status: "to_verify",
            sources: ["https://example.com/sources/de-ao-146"],
            verify: "Confirm the current wording with your tax adviser.",
            current: true,
            effective_from: null,
            effective_to: null,
            member_state: "DE",
          },
        ],
      },
    ],
  };
}

export const residencyMock = { get: (): Promise<WorkspaceResidency> => respond(mockResidency()) };
export const residencyApi = byMode({ mock: residencyMock, http: residencyHttp });

export function registerResidencyMockOps(): void {
  defineMockOp("get_workspace_residency", () => residencyMock.get());
}
registerResidencyMockOps();

/** Mock-mode deletion preview rows, same shape the API returns. */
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

