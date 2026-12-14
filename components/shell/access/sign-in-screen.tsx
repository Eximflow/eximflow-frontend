"use client";

// ACC-01 Sign in: Clerk when configured; otherwise email + the demo workspace picker (one synthetic person per role).
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { TextInput } from "@/components/ui/text-input";
import { ShellIcon } from "../nav-icons";
import { DEMO_IDENTITIES, DEMO_SUBJECTS, DEMO_WORKSPACES, useSession, type DemoIdentity } from "@/lib/auth";
import { clearSignedOutFlag, initialsOf, useJustSignedOut } from "../session";
import { Avatar } from "../user-menu";
import { useT } from "../i18n";
import { ClerkOrgBridge, ClerkWidget } from "./clerk";
import { useClerkOrgApi } from "./clerk-org-api";
import { AuthCard, AuthFrame, AuthHeading, Divider, Notice, authPrimary, authSecondary, emailValid } from "./frame";

/** Characters that let a path become another origin (`/\evil.com`) or hide one: backslash and control characters. */
const UNSAFE_PATH = /[\\\u0000-\u001f\u007f]/;

/**
 * Only same-site paths are followed after sign-in: a relative path that parses to this origin, with no backslash or
 * control character (raw or percent-encoded). Anything else is "/". Returns pathname + search + hash.
 */
export function safeNext(next: string | null): string {
  if (!next || !next.startsWith("/") || next.startsWith("//")) return "/";
  let decoded: string;
  try {
    decoded = decodeURIComponent(next);
  } catch {
    return "/";
  }
  if (UNSAFE_PATH.test(next) || UNSAFE_PATH.test(decoded) || decoded.startsWith("//")) return "/";
  const origin = typeof window !== "undefined" ? window.location.origin : "http://localhost";
  try {
    const url = new URL(next, origin);
    if (url.origin !== origin) return "/";
    return `${url.pathname}${url.search}${url.hash}`;
  } catch {
    return "/";
  }
}

export function SignInScreen() {
  const t = useT("shell");
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const next = safeNext(params.get("next"));
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, setPending] = useState<string | null>(null);

  const auth = useSession();
  const isClerk = auth.kind === "clerk";
  const { org, onReady } = useClerkOrgApi();
  // Clerk's widget comes back here (`?continue=1`) so a person without an active workspace gets one (decision 9).
  const continueParam = isClerk && params.get("continue") === "1";
  const continuing = continueParam && org?.isSignedIn === true;
  const started = useRef(false);
  const [openFailed, setOpenFailed] = useState(false);
  const justOut = useJustSignedOut();

  useEffect(() => {
    if (!continuing || !org || started.current || openFailed) return;
    started.current = true;
    void (async () => {
      let timer: number | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new Error("Workspace selection timed out")), 15000);
        });
        if (!org.activeOrgId) {
          let [first] = await Promise.race([org.memberOrgIds(), timeout]);
          // Clerk can finish signup before the new membership is visible on the first read.
          if (!first && next === "/onboarding") {
            await new Promise((resolve) => window.setTimeout(resolve, 500));
            [first] = await Promise.race([org.memberOrgIds(), timeout]);
          }
          if (!first) return router.replace("/sign-up?new=1");
          await Promise.race([org.setActiveOrg(first), timeout]);
        }
        if (!org.activeOrgId || next === "/onboarding") client.clear();
        router.replace(next);
      } catch {
        setOpenFailed(true);
      } finally {
        window.clearTimeout(timer);
      }
    })();
  }, [continuing, org, next, client, router, openFailed]);
  const people = DEMO_SUBJECTS.map((s) => DEMO_IDENTITIES[s]);
  const enter = (u: DemoIdentity) => {
    setPending(u.subject);
    clearSignedOutFlag();
    client.clear();
    auth.signInDemo(u.subject, DEMO_WORKSPACES[0].org);
    router.push(next);
  };

  const byEmail = (e: React.FormEvent) => {
    e.preventDefault();
    if (!emailValid(email)) return setError(t("access.signIn.emailInvalid"));
    const u = people.find((x) => x.email.toLowerCase() === email.trim().toLowerCase());
    if (!u) return setError(t("access.signIn.emailUnknown"));
    enter(u);
  };

  return (
    <AuthFrame>
      <AuthHeading title={t("access.signIn.title")} sub={t("access.signIn.sub")} />
      {(params.get("signedOut") || justOut) && <Notice tone="ok">{t("access.signIn.signedOut")}</Notice>}
      {params.get("reset") && <Notice tone="ok">{t("access.signIn.resetDone")}</Notice>}
      {isClerk && <ClerkOrgBridge onReady={onReady} />}
      {continuing && openFailed ? (
        <AuthCard>
          <Notice tone="block">{t("access.signUp.errors.openFailed")}</Notice>
          <button type="button" className={authPrimary} onClick={() => { started.current = false; setOpenFailed(false); }}>
            {t("common.retry")}
          </button>
        </AuthCard>
      ) : continueParam && (!org || org.isSignedIn) ? (
        <div aria-busy="true" className="flex items-center gap-3 text-[14px] text-ink-3">
          <span aria-hidden="true" className="size-4 animate-spin rounded-full border-2 border-line border-t-action" />
          {t("access.signIn.continuing")}
        </div>
      ) : isClerk ? (
        <AuthCard>
          <ClerkWidget kind="sign-in" redirectUrl={`/sign-in?continue=1&next=${encodeURIComponent(next)}`} />
        </AuthCard>
      ) : (
        <>
          <AuthCard>
            <form onSubmit={byEmail} noValidate className="flex flex-col gap-4">
              <TextInput
                label={t("access.fields.email")}
                type="email"
                autoComplete="email"
                inputMode="email"
                value={email}
                onChange={(v: string) => {
                  setEmail(v);
                  setError(null);
                }}
                error={error}
                placeholder={t("access.fields.emailPlaceholder")}
              />
              <button type="submit" className={authPrimary} disabled={!!pending}>
                {t("access.signIn.continue")}
              </button>
            </form>
            <Divider>{t("access.or")}</Divider>
            <button type="button" className={authSecondary} disabled aria-describedby="sso-hint">
              <ShellIcon name="globe" size={15} />
              {t("access.signIn.google")}
            </button>
            <p id="sso-hint" className="m-0 mt-2 text-center text-[12px] text-ink-4">
              {t("access.signIn.ssoHint")}
            </p>
          </AuthCard>
          <section aria-labelledby="demo-title" className="mt-6">
            <div className="mb-2.5 flex items-baseline justify-between gap-3">
              <h2 id="demo-title" className="m-0 text-[13px] font-semibold text-ink">
                {t("access.signIn.demoTitle")}
              </h2>
              <span className="text-[12px] text-ink-4">{DEMO_WORKSPACES[0].name}</span>
            </div>
            <p className="m-0 mb-3 text-[12.5px] leading-[18px] text-ink-3">{t("access.signIn.demoHint")}</p>
            <ul className="m-0 grid list-none grid-cols-1 gap-1.5 p-0 sm:grid-cols-2">
              {people.map((u) => (
                <li key={u.subject}>
                  <button
                    type="button"
                    onClick={() => enter(u)}
                    disabled={!!pending}
                    aria-label={t("access.signIn.continueAs", { name: u.name, role: t(`roles.${u.role}`) })}
                    className={cn(
                      "press flex min-h-12 w-full items-center gap-2.5 rounded-card border border-line bg-panel px-3 py-2 text-start transition-colors hover:border-ink-6 hover:bg-subtle disabled:opacity-60",
                      pending === u.subject && "border-action",
                    )}
                  >
                    <Avatar initials={initialsOf(u.name)} size={28} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13px] font-medium text-ink">{u.name}</span>
                      <span className="block truncate text-[11.5px] text-ink-4">
                        {t(`roles.${u.role}`)} · {t(`access.demoTitles.${u.subject}`)}
                      </span>
                    </span>
                    {pending === u.subject ? (
                      <span aria-hidden="true" className="size-3.5 animate-spin rounded-full border-2 border-line border-t-action" />
                    ) : (
                      <ShellIcon name="arrowRight" size={14} className="shrink-0 text-ink-5" />
                    )}
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </>
      )}
      <div className="mt-6 flex flex-wrap items-center justify-between gap-2 text-[13px] text-ink-3">
        <span>
          {t("access.signIn.new")}{" "}
          <Link href="/sign-up" className="font-medium">
            {t("access.signIn.create")}
          </Link>
        </span>
        <Link href="/reset" className="hit font-medium">
          {t("access.signIn.forgot")}
        </Link>
      </div>
    </AuthFrame>
  );
}
