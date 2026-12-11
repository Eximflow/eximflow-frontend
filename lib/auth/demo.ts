/**
 * Demo sign-in (development and mock mode). Subjects match the backend's seeded demo workspace
 * (`app/seed/demo_data.py`); the bearer is the backend's fake-auth token `fake:<org>:<prefix><person>`
 * (each workspace has its own subject prefix, see `DEMO_WORKSPACE_ACCESS`).
 * All names and emails are invented.
 */
import type { Schema } from "@/lib/api/core/typed";
import { DEMO_ORG, demoToken } from "./token";

export type Role = Schema<"Role">;

import { DEMO_WORKSPACE_ACCESS, isDemoSubject, type DemoSubject } from "./demo-subjects";
export { DEMO_SUBJECTS, DEMO_SUBJECT_COOKIE, DEMO_ORG_COOKIE, isDemoSubject, resolveDemoSubject, type DemoSubject } from "./demo-subjects";

export interface DemoIdentity {
  subject: DemoSubject;
  userId: string;
  name: string;
  email: string;
  role: Role;
}

const uuid = (n: number) => `0190f0d4-7c1a-7000-8000-${String(n).padStart(12, "0")}`;

export const DEMO_IDENTITIES: Record<DemoSubject, DemoIdentity> = {
  demo_owner: { subject: "demo_owner", userId: uuid(1), name: "Asha Mehta", email: "asha@meridian-exports.example", role: "owner" },
  demo_admin: { subject: "demo_admin", userId: uuid(2), name: "Vikram Rao", email: "vikram@meridian-exports.example", role: "admin" },
  demo_ops: { subject: "demo_ops", userId: uuid(3), name: "Priya Nair", email: "priya@meridian-exports.example", role: "operations" },
  demo_ops2: { subject: "demo_ops2", userId: uuid(4), name: "Rahul Desai", email: "rahul@meridian-exports.example", role: "operations" },
  demo_sales: { subject: "demo_sales", userId: uuid(5), name: "Kiran Shah", email: "kiran@meridian-exports.example", role: "sales" },
  demo_purchasing: { subject: "demo_purchasing", userId: uuid(6), name: "Arjun Pillai", email: "arjun@meridian-exports.example", role: "purchasing" },
  demo_finance: { subject: "demo_finance", userId: uuid(7), name: "Meera Iyer", email: "meera@meridian-exports.example", role: "finance" },
  demo_viewer: { subject: "demo_viewer", userId: uuid(8), name: "Neha Kulkarni", email: "neha@meridian-exports.example", role: "viewer" },
};

export const DEMO_WORKSPACES = [
  { tenantId: "0190f0d4-7c1a-7000-9000-000000000001", org: DEMO_ORG, ...DEMO_WORKSPACE_ACCESS.org_demo_meridian, name: "Meridian Exports", legalName: "Meridian Exports Private Limited", fiscalYearStart: 4, tradeRoles: ["exporter"] as readonly string[], slug: "meridian-exports-demo", country: "IN", timezone: "Asia/Kolkata", currency: "INR", locale: "en-IN" },
  { tenantId: "0190f0d4-7c1a-7000-9000-000000000002", org: "org_demo_nordhafen", ...DEMO_WORKSPACE_ACCESS.org_demo_nordhafen, name: "Nordhafen Handel", legalName: "Nordhafen Handel GmbH", fiscalYearStart: 1, tradeRoles: ["importer"] as readonly string[], slug: "nordhafen-handel-demo", country: "DE", timezone: "Europe/Berlin", currency: "EUR", locale: "de-DE" },
  { tenantId: "0190f0d4-7c1a-7000-9000-000000000003", org: "org_demo_harbourline", ...DEMO_WORKSPACE_ACCESS.org_demo_harbourline, name: "Harbourline Trading", legalName: "Harbourline Trading Ltd", fiscalYearStart: 4, tradeRoles: ["trader"] as readonly string[], slug: "harbourline-trading-demo", country: "HK", timezone: "Asia/Hong_Kong", currency: "HKD", locale: "en-HK" },
  { tenantId: "0190f0d4-7c1a-7000-9000-000000000004", org: "org_demo_lakeshore", ...DEMO_WORKSPACE_ACCESS.org_demo_lakeshore, name: "Lakeshore Industrial Supply", legalName: "Lakeshore Industrial Supply Inc.", fiscalYearStart: 1, tradeRoles: ["importer"] as readonly string[], slug: "lakeshore-industrial-demo", country: "US", timezone: "America/Chicago", currency: "USD", locale: "en-US" },
  { tenantId: "0190f0d4-7c1a-7000-9000-000000000005", org: "org_demo_gulfgate", ...DEMO_WORKSPACE_ACCESS.org_demo_gulfgate, name: "Gulfgate General Trading", legalName: "Gulfgate General Trading LLC", fiscalYearStart: 1, tradeRoles: ["exporter", "importer"] as readonly string[], slug: "gulfgate-trading-demo", country: "AE", timezone: "Asia/Dubai", currency: "AED", locale: "en-AE" },
] as const;


/** The subject (`demo_<person>`) in a demo token, whatever the workspace prefix, or null. */
export function subjectOfToken(token: string | null | undefined): DemoSubject | null {
  const parts = (token ?? "").split(":");
  if (parts.length !== 3 || parts[0] !== "fake") return null;
  const ws = (DEMO_WORKSPACE_ACCESS as Record<string, { prefix: string }>)[parts[1]!];
  const prefix = ws?.prefix ?? "demo_";
  if (!parts[2]!.startsWith(prefix)) return null;
  const subject = `demo_${parts[2]!.slice(prefix.length)}`;
  return isDemoSubject(subject) ? subject : null;
}

let current: { subject: DemoSubject; org: string } | null = null;

/** The demo identity signed in now (mock adapters read it to answer /me as that person). */
export function currentDemo(): { identity: DemoIdentity; org: string; token: string } | null {
  if (!current) return null;
  return { identity: DEMO_IDENTITIES[current.subject], org: current.org, token: demoToken(current.subject, current.org) };
}

export function setCurrentDemo(subject: DemoSubject | null, org: string = DEMO_ORG): void {
  current = subject ? { subject, org } : null;
}
