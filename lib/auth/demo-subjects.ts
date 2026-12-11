/** Demo subject names and cookies, dependency-free (used by proxy.ts at the edge). */
export const DEMO_SUBJECTS = ["demo_owner", "demo_admin", "demo_ops", "demo_ops2", "demo_sales", "demo_purchasing", "demo_finance", "demo_viewer"] as const;
export type DemoSubject = (typeof DEMO_SUBJECTS)[number];

export const DEMO_SUBJECT_COOKIE = "ef_demo_subject";
export const DEMO_ORG_COOKIE = "ef_demo_org";

export function isDemoSubject(v: unknown): v is DemoSubject {
  return typeof v === "string" && (DEMO_SUBJECTS as readonly string[]).includes(v);
}

/**
 * Who exists in each demo workspace, per the backend's seeds: the fake-auth subject is `<prefix><person>`
 * (Meridian `demo_owner`, Nordhafen `demo_eu_owner`, Harbourline `demo_hk_owner`, ...). A `DemoSubject` is the person
 * key with Meridian's `demo_` prefix (`demo_ops` = the `ops` person); the workspace's prefix is applied in the token.
 */
export const DEMO_WORKSPACE_ACCESS = {
  org_demo_meridian: { prefix: "demo_", people: ["owner", "admin", "ops", "ops2", "sales", "purchasing", "finance", "viewer"] },
  org_demo_nordhafen: { prefix: "demo_eu_", people: ["owner", "ops"] },
  org_demo_harbourline: { prefix: "demo_hk_", people: ["owner", "ops", "finance"] },
  org_demo_lakeshore: { prefix: "demo_us_", people: ["owner", "ops", "finance"] },
  org_demo_gulfgate: { prefix: "demo_ae_", people: ["owner", "ops", "finance"] },
} as const satisfies Record<string, { prefix: string; people: readonly string[] }>;

/** The person key of a demo subject (`demo_ops` -> `ops`). */
export function personOf(subject: string): string {
  return subject.startsWith("demo_") ? subject.slice("demo_".length) : subject;
}

/**
 * The subject to use in `org`: the same person when they exist there, else the owner (`fellBack`). An org that is
 * not a known demo workspace keeps the subject as it is.
 */
export function resolveDemoSubject(subject: DemoSubject, org: string): { subject: DemoSubject; fellBack: boolean } {
  const ws = (DEMO_WORKSPACE_ACCESS as Record<string, { people: readonly string[] }>)[org];
  if (!ws || ws.people.includes(personOf(subject))) return { subject, fellBack: false };
  return { subject: "demo_owner", fellBack: true };
}

/** The backend's fake-auth subject of a person in a workspace (`ops`, Nordhafen -> `demo_eu_ops`). */
export function fakeSubject(subject: string, org: string): string {
  const ws = (DEMO_WORKSPACE_ACCESS as Record<string, { prefix: string; people: readonly string[] }>)[org];
  if (!ws) return subject;
  const person = personOf(subject);
  return `${ws.prefix}${ws.people.includes(person) ? person : "owner"}`;
}
