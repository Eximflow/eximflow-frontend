/**
 * Demo workspaces and people for the http e2e project, and the fake bearer the backend's fake auth accepts
 * (`fake:<org>:<prefix><person>`, backend `app/seed/demo.py` + `demo_eu.py`).
 *
 * Each seeded workspace names its people with its own subject prefix: Meridian `demo_`, Nordhafen `demo_eu_`.
 * When the app's `DEMO_WORKSPACES` carries the prefix (#60 adds it with the HK/US/AE workspaces), that wins;
 * until then the local table below answers.
 */
import { DEMO_WORKSPACES, type DemoSubject } from "@/lib/auth/demo";
import { isDemoSubject } from "@/lib/auth/demo-subjects";

/** A person in a demo workspace: the subject without its prefix (`owner`, `ops`, `finance`, …). */
export type Person = DemoSubject extends `demo_${infer P}` ? P : never;

/** Fallback while `DEMO_WORKSPACES` has no prefixes (backend seed: `demo_data.py`, `demo_eu.py`). */
const LOCAL = {
  meridian: { org: "org_demo_meridian", prefix: "demo_" },
  nordhafen: { org: "org_demo_nordhafen", prefix: "demo_eu_" },
} as const;

/** A demo workspace key: `meridian`, `nordhafen`, or one #60 adds (`org_demo_<key>`). */
export type Workspace = keyof typeof LOCAL | (string & {});

export interface WorkspaceInfo {
  key: string;
  org: string;
  /** Subject prefix: `<prefix><person>` is the fake-auth subject. */
  prefix: string;
}

type Row = { org: string; key?: string; prefix?: string; subjectPrefix?: string };

/** The org and subject prefix of a demo workspace. Throws for a workspace nobody seeds. */
export function workspaceInfo(workspace: Workspace, rows: readonly Row[] = DEMO_WORKSPACES as readonly Row[]): WorkspaceInfo {
  const local = (LOCAL as Record<string, { org: string; prefix: string }>)[workspace];
  const org = local?.org ?? `org_demo_${workspace}`;
  const row = rows.find((r) => r.key === workspace) ?? rows.find((r) => r.org === org);
  const prefix = row?.prefix ?? row?.subjectPrefix ?? local?.prefix;
  if (!prefix) throw new Error(`Unknown demo workspace "${workspace}": add it to DEMO_WORKSPACES (with its subject prefix) or to tests/e2e/http/support/workspaces.ts`);
  return { key: workspace, org: row?.org ?? org, prefix };
}

/** The fake-auth subject of a person: `demo_owner`, `demo_eu_ops`. */
export function subjectOf(workspace: Workspace, person: Person): string {
  return `${workspaceInfo(workspace).prefix}${person}`;
}

/** The bearer token the backend's fake auth accepts: `fake:<org>:<prefix><person>`. */
export function fakeToken(workspace: Workspace, person: Person): string {
  const { org, prefix } = workspaceInfo(workspace);
  return `fake:${org}:${prefix}${person}`;
}

/**
 * The `ef_demo_subject` cookie value for a UI sign-in, or an error when the app would not accept it. The app checks
 * that cookie with `isDemoSubject` (proxy.ts, app/layout.tsx, lib/auth/demo-session.tsx), which today knows only
 * Meridian's `demo_<person>` subjects: with any other subject the proxy sends the page to /sign-in and the test would
 * run signed out. Other workspaces sign in once #60 (or an app change) teaches the app their subjects.
 */
export function signInSubject(workspace: Workspace, person: Person): string {
  const subject = subjectOf(workspace, person);
  if (!isDemoSubject(subject)) {
    throw new Error(
      `signIn: the app does not accept the demo subject "${subject}" (isDemoSubject, lib/auth/demo-subjects.ts), so ` +
        `it would redirect to /sign-in and the test would run signed out. Only Meridian people can sign in through the ` +
        `UI until #60 adds the other workspaces' subjects; api("${workspace}", "${person}") works against the backend.`,
    );
  }
  return subject;
}
