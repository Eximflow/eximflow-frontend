"use client";

import { useEffect, useMemo, useState, type ReactNode } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { getApiMode } from "@/lib/api/core/config";
import { readCookie, writeCookie } from "@/lib/theme/config";
import { DEMO_ORG, demoToken, onUnauthenticated, setTenantId, setTokenSource } from "./token";
import { DEMO_ORG_COOKIE, DEMO_SUBJECT_COOKIE, isDemoSubject, resolveDemoSubject, type DemoSubject } from "./demo-subjects";
import { setCurrentDemo } from "./demo";
import { SessionContext, type SessionStatus, type SessionValue } from "./session-context";

const SESSION_CHANGE = "ef_demo_session_change";

function notifySessionChange() {
  if (getApiMode() !== "http") return;
  try {
    // Cookies are authoritative. The event carries no identity or credentials.
    window.localStorage.setItem(SESSION_CHANGE, String(Date.now()));
  } catch {
    // Tabs also reconcile when focused or restored from browser history.
  }
}

function apply(subject: DemoSubject | null, org: string) {
  setCurrentDemo(subject, org);
  setTokenSource(async () => (subject ? demoToken(subject, org) : null));
}

function initial(server?: { subject: DemoSubject | null; org: string | null }): { subject: DemoSubject | null; org: string } {
  if (typeof document === "undefined") {
    // Server render: the root layout passed the request's cookie (proxy.ts set it in mock mode).
    const org = server?.org || DEMO_ORG;
    const subject = server?.subject ? resolveDemoSubject(server.subject, org).subject : null;
    // No apply(): module state must not be shared between requests on the server.
    return { subject, org };
  }
  const fromCookie = readCookie(DEMO_SUBJECT_COOKIE) ?? server?.subject ?? null;
  const org = readCookie(DEMO_ORG_COOKIE) || server?.org || DEMO_ORG;
  // Mock mode with no session: sign in as the owner (proxy.ts does the same on the server).
  const wanted = isDemoSubject(fromCookie) ? fromCookie : getApiMode() === "mock" ? "demo_owner" : null;
  // A person who is not in that workspace is its owner (same rule as signInDemo); keep the cookie in step.
  const subject = wanted ? resolveDemoSubject(wanted, org).subject : null;
  if (subject && subject !== fromCookie) writeCookie(DEMO_SUBJECT_COOKIE, subject);
  apply(subject, org); // before children's first query runs
  return { subject, org };
}

function clearCookie(name: string) {
  document.cookie = `${name}=; path=/; max-age=0; SameSite=Lax`;
}

/**
 * Demo sign-in: bearer `fake:<org>:<prefix><person>` (the backend's fake auth; the prefix is per workspace). The subject lives in a cookie so a reload
 * keeps you signed in and proxy.ts can protect routes; the token itself is built in memory per request.
 */
export function DemoSession({ children, initial: server }: { children: ReactNode; initial?: { subject: DemoSubject | null; org: string | null } }) {
  const qc = useQueryClient();
  const [{ subject, org }, setState] = useState(() => initial(server));
  const [expired, setExpired] = useState(false);

  useEffect(() => {
    apply(subject, org); // keep in step (and after React's dev remount)
  }, [subject, org]);

  useEffect(() => onUnauthenticated(() => setExpired(true)), []);

  useEffect(() => {
    if (!subject || getApiMode() !== "http") return;
    let leaving = false;
    const reconcile = () => {
      if (leaving) return;
      const current = readCookie(DEMO_SUBJECT_COOKIE);
      if (current === subject && (readCookie(DEMO_ORG_COOKIE) || DEMO_ORG) === org) return;
      leaving = true;
      apply(null, org);
      setTenantId(null);
      qc.clear();
      window.location.replace("/sign-in");
    };
    const onStorage = (e: StorageEvent) => {
      if (e.key === SESSION_CHANGE) reconcile();
    };
    // Cover missed storage events during hydration and tabs with storage disabled.
    const check = window.setInterval(reconcile, 2000);
    document.addEventListener("visibilitychange", reconcile);
    window.addEventListener("storage", onStorage);
    window.addEventListener("focus", reconcile);
    window.addEventListener("pageshow", reconcile);
    return () => {
      window.clearInterval(check);
      document.removeEventListener("visibilitychange", reconcile);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener("focus", reconcile);
      window.removeEventListener("pageshow", reconcile);
    };
  }, [subject, org, qc]);

  const value = useMemo<SessionValue>(() => {
    const status: SessionStatus = expired ? "expired" : subject ? "signed-in" : "signed-out";
    return {
      kind: "demo",
      status,
      subject,
      signInDemo: (wanted, nextOrg = org) => {
        // A person who is not in that workspace signs in as its owner (the switcher says so).
        const next = resolveDemoSubject(wanted, nextOrg).subject;
        writeCookie(DEMO_SUBJECT_COOKIE, next);
        writeCookie(DEMO_ORG_COOKIE, nextOrg);
        notifySessionChange();
        apply(next, nextOrg);
        setTenantId(null);
        setExpired(false);
        setState({ subject: next, org: nextOrg });
        qc.clear(); // nothing from the previous person may show
      },
      signOut: async () => {
        clearCookie(DEMO_SUBJECT_COOKIE);
        notifySessionChange();
        apply(null, org);
        setTenantId(null);
        setState({ subject: null, org });
        qc.clear();
      },
      expire: () => setExpired(true),
    };
  }, [subject, org, expired, qc]);

  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}
