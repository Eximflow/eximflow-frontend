"use client";

// POR-02…06 sign-in for outside people (#95): Clerk's sign-in (same instance as members, backend ADR 0410), then back
// to the portal page they came from. Never the member sign-in screen, never member navigation.
import dynamic from "next/dynamic";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect } from "react";
import { Skeleton } from "@/components/ui";
import { IconLock } from "@/components/ui/icons";
import { useT } from "@/lib/i18n";
import { getApiMode } from "@/lib/api/core/config";
import { useSession } from "@/lib/auth/session-context";
import { GoneState, LanguageSwitch, PoweredBy } from "./kit";

export const PORTAL_HOME = "/portal";
export const PORTAL_SIGN_IN_PATH = "/portal/sign-in";

const PortalClerkSignIn = dynamic(() => import("./portal-clerk-sign-in"), { ssr: false, loading: () => <Skeleton className="h-80" rounded="card" /> });

/** Backslash and control characters (raw or percent-encoded) could turn a path into another origin or hide one. */
const UNSAFE = /[\\\u0000-\u001f\u007f]/;

/**
 * Where to go after signing in: a portal page on this origin only (`/portal`, `/portal?…`, `/portal/…`), never the
 * sign-in page itself, a member page or another origin. Anything else is `/portal`.
 */
export function safePortalNext(next: string | null | undefined): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return PORTAL_HOME;
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return PORTAL_HOME;
  }
  if (UNSAFE.test(next) || UNSAFE.test(decoded) || decoded.startsWith("//")) return PORTAL_HOME;
  let url: URL;
  try {
    url = new URL(next, "http://portal.invalid");
  } catch {
    return PORTAL_HOME;
  }
  if (url.origin !== "http://portal.invalid") return PORTAL_HOME;
  const p = url.pathname;
  const inPortal = p === PORTAL_HOME || p.startsWith(`${PORTAL_HOME}/`);
  const signIn = p === PORTAL_SIGN_IN_PATH || p.startsWith(`${PORTAL_SIGN_IN_PATH}/`);
  return inPortal && !signIn ? `${p}${url.search}` : PORTAL_HOME;
}

/** `/portal/sign-in?next=…` for a portal page (`/portal` itself needs no `next`). */
export function portalSignInUrl(next?: string): string {
  const safe = safePortalNext(next);
  return safe === PORTAL_HOME ? PORTAL_SIGN_IN_PATH : `${PORTAL_SIGN_IN_PATH}?next=${encodeURIComponent(safe)}`;
}

export function PortalSignInScreen() {
  const t = useT("portals");
  const router = useRouter();
  const params = useSearchParams();
  const session = useSession();
  const next = safePortalNext(params.get("next"));
  const mock = getApiMode() === "mock";
  // Mock mode has no outside sign-in (the portal's "view as" stands in); a signed-in Clerk session goes straight on.
  const goOn = mock || (session.kind === "clerk" && session.status === "signed-in");

  useEffect(() => {
    if (goOn) router.replace(next);
  }, [goOn, next, router]);

  return (
    <div className="flex min-h-dvh flex-col" data-screen="POR-02">
      <header className="mx-auto flex h-14 w-full max-w-[1080px] items-center justify-end px-4 md:px-6">
        <LanguageSwitch className="max-sm:w-28" />
      </header>
      {goOn ? (
        <main className="mx-auto w-full max-w-[420px] px-4 py-10" aria-busy="true">
          <h1 className="sr-only">{t("portal.signIn.title")}</h1>
          <Skeleton className="h-80" rounded="card" />
        </main>
      ) : session.kind === "clerk" ? (
        <main className="mx-auto flex w-full max-w-[420px] flex-1 flex-col gap-4 px-4 py-6 md:py-10">
          <div className="flex flex-col gap-1.5 text-center">
            <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("portal.signIn.title")}</h1>
            <p className="m-0 text-[14px] leading-6 text-ink-3">{t("portal.signIn.body")}</p>
          </div>
          {session.status === "loading" ? <Skeleton className="h-80" rounded="card" /> : <PortalClerkSignIn redirectUrl={next} />}
        </main>
      ) : (
        <GoneState icon={<IconLock size={20} />} title={t("portal.signIn.unavailableTitle")} body={t("portal.signIn.unavailable")} />
      )}
      <PoweredBy />
    </div>
  );
}
