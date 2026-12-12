"use client";

/**
 * The shell's view of the session, built on F0 core: useSession (lib/auth), GET /me, GET /me/workspaces and the
 * permissions /me returns. One object the sidebar, top bar, menus and state screens read.
 */
import { useQueryClient } from "@tanstack/react-query";
import { useRouter } from "next/navigation";
import { useCallback, useMemo, useSyncExternalStore } from "react";
import { getApiMode } from "@/lib/api/core";
import { useMe, useWorkspaces } from "@/lib/api/me";
import { isPlatformHold, setMockWorkspaceHoldSource, type PlatformHold } from "@/lib/api/me/workspace-access";
import { DEMO_IDENTITIES, useSession, type DemoSubject } from "@/lib/auth";
import { setTenantId } from "@/lib/auth/token";
import { usePermissions, type Permission, type Role } from "@/lib/permissions";
import { createStore } from "./store";

export type { Permission, Role };

export interface ShellUser {
  name: string;
  initials: string;
  email: string;
  role: Role | null;
  timeZone: string;
}

export interface ShellWorkspace {
  id: string;
  name: string;
  initial: string;
  country: string;
  baseCurrency: string;
  role?: Role;
  current?: boolean;
  /** Clerk organisation / demo org, used to switch. */
  org?: string | null;
  /** "suspended" whenever a hold is set (EximFlow's from `/me.workspace_hold`, or the demo's). */
  status: "active" | "suspended";
  hold?: WorkspaceHold;
}

/**
 * Why the workspace is on hold: EximFlow's platform holds from `/me.workspace_hold` (sign-up under review, paused,
 * declined; #268) or the demo-only billing/admin holds. A platform hold closes every route.
 */
// `string & {}`: a newer backend may add a hold; it is shown as a platform hold (isAppHold), never as the demo's.
export type WorkspaceHold = PlatformHold | "billing" | "admin" | (string & {});

export interface ShellSession {
  signedIn: boolean;
  /** /me has loaded (permission checks are meaningful). */
  ready: boolean;
  subject: DemoSubject | null;
  user: ShellUser;
  workspace: ShellWorkspace;
  workspaces: ShellWorkspace[];
  can: (p: Permission | Permission[] | undefined) => boolean;
}

export function initialsOf(name: string): string {
  return (
    name
      .split(/\s+/)
      .filter(Boolean)
      .map((w) => w[0])
      .slice(0, 2)
      .join("")
      .toUpperCase() || "?"
  );
}

/**
 * Demo only (mock mode): put the current workspace on hold to show ST-04 (`?workspace=suspended` billing hold,
 * `?workspace=pending` sign-up under review, `?workspace=active` clears it). In http mode the hold comes from
 * `/me.workspace_hold`; a 403 `workspace_*` refetches `/me` (lib/api/core/query-client.ts).
 */
export const demoHold = createStore<WorkspaceHold | null>("ef.demo-hold", null);

// The mock `/workspace/access` answers for the demo's platform hold.
setMockWorkspaceHoldSource(() => {
  const h = demoHold.get();
  return isPlatformHold(h) ? h : null;
});

/** The hold in force: the API's (`/me.workspace_hold`) wins; the demo store only applies in mock mode. */
export function holdOf(apiHold: string | null | undefined, demo: WorkspaceHold | null, mode: "mock" | "http"): WorkspaceHold | undefined {
  if (apiHold) return apiHold;
  return demo && mode === "mock" ? demo : undefined;
}

export function useShellSession(): ShellSession {
  const session = useSession();
  const signedIn = session.status === "signed-in" || session.status === "expired";
  const me = useMe({ enabled: signedIn });
  const wss = useWorkspaces();
  const { permissions, role, ready } = usePermissions();
  const hold = demoHold.use();

  return useMemo<ShellSession>(() => {
    const demo = session.subject ? DEMO_IDENTITIES[session.subject] : null;
    const m = me.data;
    const name = m?.full_name || demo?.name || "";
    const tenant = m?.tenant;
    const wsHold = holdOf(m?.workspace_hold, hold, getApiMode());
    const current: ShellWorkspace = {
      id: tenant?.id ?? "",
      name: tenant?.name ?? "",
      initial: (tenant?.name ?? " ").trim()[0]?.toUpperCase() ?? "",
      country: tenant?.country ?? "",
      baseCurrency: tenant?.base_currency ?? "",
      status: wsHold ? "suspended" : "active",
      hold: wsHold,
    };
    const workspaces: ShellWorkspace[] = (wss.data ?? []).map((w) => ({
      id: w.tenant_id,
      name: w.name,
      initial: w.name.trim()[0]?.toUpperCase() ?? "?",
      country: w.country,
      baseCurrency: w.tenant_id === current.id ? current.baseCurrency : "",
      role: w.role,
      current: w.is_current || w.tenant_id === current.id,
      org: w.external_org_id,
      status: w.tenant_id === current.id ? current.status : "active",
    }));
    const set = new Set(permissions);
    return {
      signedIn,
      ready,
      subject: session.subject,
      user: {
        name,
        initials: initialsOf(name),
        email: m?.email || demo?.email || "",
        role: role ?? demo?.role ?? null,
        timeZone: m?.timezone || tenant?.timezone || "UTC",
      },
      workspace: current,
      workspaces: workspaces.length ? workspaces : current.id ? [{ ...current, current: true }] : [],
      can: (p) => !p || (Array.isArray(p) ? p.every((x) => set.has(x)) : set.has(p)),
    };
  }, [session.subject, signedIn, me.data, wss.data, permissions, role, ready, hold]);
}

/** Switch workspace: demo re-signs into the workspace's org; Clerk/http sets the workspace header (via `tenantHeaders()`, currently off) and refetches. */
export function useSwitchWorkspace() {
  const session = useSession();
  const client = useQueryClient();
  return useCallback(
    (ws: ShellWorkspace) => {
      demoHold.set(null);
      if (session.kind === "demo" && session.subject) {
        session.signInDemo(session.subject, ws.org ?? undefined);
        return;
      }
      setTenantId(ws.id);
      client.removeQueries();
    },
    [session, client],
  );
}

/** The people who can grant access, for the "No access" screen (demo: the seeded owner and admin). */
export function adminsFor(): { subject: string; name: string; initials: string; email: string; role: Role }[] {
  if (getApiMode() !== "mock") return [];
  return Object.values(DEMO_IDENTITIES)
    .filter((u) => u.role === "owner" || u.role === "admin")
    .map((u) => ({ subject: u.subject, name: u.name, initials: initialsOf(u.name), email: u.email, role: u.role }));
}

const SIGNED_OUT_FLAG = "ef.signed-out";

/** Sign out, then the sign-in page says so (the flag survives core's guard redirecting to /sign-in first). */
export function useSignOut() {
  const session = useSession();
  const client = useQueryClient();
  const router = useRouter();
  return useCallback(() => {
    try {
      window.sessionStorage.setItem(SIGNED_OUT_FLAG, "1");
    } catch {
      /* storage blocked: the ?signedOut=1 param still carries it */
    }
    router.push("/sign-in?signedOut=1");
    void session.signOut();
    client.clear();
  }, [session, client, router]);
}

const noSubscribe = () => () => {};
/** True on the sign-in page right after signing out. */
export function useJustSignedOut(): boolean {
  return useSyncExternalStore(
    noSubscribe,
    () => {
      try {
        return window.sessionStorage.getItem(SIGNED_OUT_FLAG) === "1";
      } catch {
        return false;
      }
    },
    () => false,
  );
}

export function clearSignedOutFlag(): void {
  try {
    window.sessionStorage.removeItem(SIGNED_OUT_FLAG);
  } catch {
    /* ignore */
  }
}
