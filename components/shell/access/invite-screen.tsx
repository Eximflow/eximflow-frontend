"use client";

// ACC-03 Accept invitation: shows the workspace and role (real preview_invitation), then joins. With Clerk, Clerk's
// prebuilt sign-up / sign-in takes the invitation ticket from the URL (`__clerk_ticket`, `__clerk_status`) and comes
// back to `?joined=1`, where the invited workspace is made active. The demo keeps its own join form.
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { TextInput } from "@/components/ui/text-input";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { formatDate } from "@/lib/format";
import { DEMO_IDENTITIES, DEMO_SUBJECTS, DEMO_WORKSPACES, useSession } from "@/lib/auth";
import { useInvitationPreview } from "@/lib/api/workspaces/hooks";
import { initialsOf } from "../session";
import { Avatar } from "../user-menu";
import { WorkspaceMark } from "../workspace-switcher";
import { useT } from "../i18n";
import { ClerkOrgBridge, ClerkWidget } from "./clerk";
import { maskEmail, useClerkOrgApi } from "./clerk-org-api";
import { AuthCard, AuthFrame, AuthHeading, Notice, authPrimary, authSecondary } from "./frame";

function Busy({ title, sub }: { title: string; sub?: string }) {
  return (
    <AuthFrame>
      <div aria-busy="true">
        <AuthHeading title={title} sub={sub} />
        <span aria-hidden="true" className="block size-5 animate-spin rounded-full border-2 border-line border-t-action" />
      </div>
    </AuthFrame>
  );
}

export function InviteScreen({ token }: { token: string }) {
  const t = useT("shell");
  const router = useRouter();
  const params = useSearchParams();
  const client = useQueryClient();
  const auth = useSession();
  const isClerk = auth.kind === "clerk";
  const { org, onReady } = useClerkOrgApi();
  const q = useInvitationPreview(token);
  const [name, setName] = useState("");
  const [password, setPassword] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const inv = q.data;

  // Read, never stored: Clerk's widget reads the ticket from the URL itself.
  const clerkStatus = params.get("__clerk_status");
  const joined = params.get("joined") === "1" || clerkStatus === "complete";
  // Decision 7: finish when back from Clerk (`?joined=1`) or Clerk says the ticket is used; or when signed in to the
  // invited account and the invitation is pending or accepted (except a pending one where Clerk asks for a sign-in,
  // which accepts the ticket for the current session). Expired, revoked and unknown links show their state.
  const signedIn = isClerk && org?.isSignedIn === true;
  const live = inv?.status === "pending" || inv?.status === "accepted";
  const sameAccount = Boolean(inv && org?.email && maskEmail(org.email) === inv.email_masked);
  const finishing = signedIn && (joined || (live && sameAccount && !(inv?.status === "pending" && clerkStatus === "sign_in")));
  const otherAccount = signedIn && !joined && live && !sameAccount;
  const started = useRef(false);

  useEffect(() => {
    if (!finishing || !org || started.current) return;
    started.current = true;
    void (async () => {
      try {
        const orgId = await org.orgForInvitation(token);
        if (orgId) {
          await org.setActiveOrg(orgId);
          client.clear();
        }
      } catch {
        // No match to activate: home, with Clerk's active workspace left as it is.
      } finally {
        router.replace("/");
      }
    })();
  }, [finishing, org, token, client, router]);

  const join = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = t("access.signUp.nameRequired");
    if (password.length < 10) errs.password = t("access.signUp.passwordShort");
    setErrors(errs);
    if (Object.keys(errs).length || !inv) return;
    setBusy(true);
    // Demo only: no request; signs in the demo person with the invited role.
    await new Promise((r) => setTimeout(r, 500));
    client.clear();
    const person = DEMO_SUBJECTS.find((s) => DEMO_IDENTITIES[s].role === inv.role) ?? "demo_owner";
    auth.signInDemo(person, DEMO_WORKSPACES[0].org);
    router.push("/");
  };

  const bridge = isClerk ? <ClerkOrgBridge onReady={onReady} /> : null;

  if (finishing || (isClerk && joined && !org))
    return (
      <>
        {bridge}
        <Busy title={t("access.invite.joining")} sub={t("access.invite.finishing")} />
      </>
    );

  if (q.isPending)
    return (
      <AuthFrame>
        {bridge}
        <div aria-busy="true" className="flex flex-col gap-3">
          <div className="h-8 w-2/3 animate-pulse rounded bg-hover" />
          <div className="h-4 w-full animate-pulse rounded bg-hover" />
          <div className="mt-4 h-48 animate-pulse rounded-panel bg-hover" />
        </div>
      </AuthFrame>
    );

  if (!inv)
    return (
      <AuthFrame>
        {bridge}
        <AuthHeading eyebrow={t("access.invite.eyebrow")} title={t("access.invite.missingTitle")} sub={t("access.invite.missingBody")} />
        <Link href="/sign-in" className={authPrimary}>
          {t("access.invite.toSignIn")}
        </Link>
      </AuthFrame>
    );

  const role = inv.role_label;
  const by = inv.invited_by;
  const joinUrl = `/invite/${encodeURIComponent(token)}?joined=1`;
  return (
    <AuthFrame>
      {bridge}
      <AuthHeading eyebrow={t("access.invite.eyebrow")} title={t("access.invite.title", { workspace: inv.workspace_name })} sub={by ? t("access.invite.sub", { name: by, role }) : undefined} />
      <AuthCard className="mb-4">
        <div className="flex items-center gap-3">
          <WorkspaceMark ws={{ id: token, initial: inv.workspace_initial }} size={40} />
          <div className="min-w-0 flex-1">
            <p className="m-0 truncate text-[15px] font-semibold text-ink">{inv.workspace_name}</p>
            <p className="m-0 text-[12.5px] text-ink-4">{t("access.invite.as", { role, email: inv.email_masked })}</p>
          </div>
        </div>
        <div className="mt-4 flex items-center gap-2 border-t border-line pt-3 text-[12.5px] text-ink-3">
          {by && (
            <>
              <Avatar initials={initialsOf(by)} size={22} />
              <span className="min-w-0 flex-1 truncate">{t("access.invite.from", { name: by })}</span>
            </>
          )}
          <span className={by ? "shrink-0 text-ink-4" : "min-w-0 flex-1 text-ink-4"}>
            {inv.status === "expired" ? t("access.invite.expiredOn", { date: formatDate(inv.expires_at) }) : t("access.invite.expires", { date: formatDate(inv.expires_at) })}
          </span>
        </div>
      </AuthCard>
      {otherAccount && org ? (
        <>
          <Notice tone="warn">{t("access.invite.otherAccount", { email: org.email ? maskEmail(org.email) : "***", invited: inv.email_masked })}</Notice>
          <button type="button" className={authPrimary} onClick={() => void org.signOut(window.location.pathname + window.location.search)}>
            {t("access.invite.signOut")}
          </button>
        </>
      ) : inv.status === "expired" ? (
        <>
          <Notice tone="warn">{by ? t("access.invite.expiredBody", { name: by }) : t("access.invite.expiredBodyNoName")}</Notice>
          <Link href="/sign-in" className={authSecondary}>
            {t("access.invite.toSignIn")}
          </Link>
        </>
      ) : inv.status === "revoked" ? (
        <>
          <Notice tone="warn">{by ? t("access.invite.revokedBody", { name: by }) : t("access.invite.revokedBodyNoName")}</Notice>
          <Link href="/sign-in" className={authSecondary}>
            {t("access.invite.toSignIn")}
          </Link>
        </>
      ) : inv.status === "accepted" ? (
        <>
          <Notice tone="ok">{t("access.invite.usedBody")}</Notice>
          <Link href={`/sign-in?next=/`} className={authPrimary}>
            {t("access.invite.toSignIn")}
          </Link>
        </>
      ) : isClerk ? (
        <AuthCard>
          <ClerkWidget kind={clerkStatus === "sign_in" ? "sign-in" : "sign-up"} redirectUrl={joinUrl} />
        </AuthCard>
      ) : (
        <AuthCard>
          <form onSubmit={join} noValidate className="flex flex-col gap-4">
            <TextInput label={t("access.fields.email")} value={inv.email_masked} readOnly disabled onChange={() => {}} />
            <TextInput label={t("access.fields.name")} autoComplete="name" value={name} onChange={(v: string) => setName(v)} error={errors.name} />
            <TextInput label={t("access.fields.password")} type="password" autoComplete="new-password" value={password} onChange={(v: string) => setPassword(v)} error={errors.password} hint={t("access.signUp.passwordHint")} />
            <button type="submit" className={authPrimary} disabled={busy}>
              {busy ? t("access.invite.joining") : t("access.invite.join", { workspace: inv.workspace_name })}
            </button>
            <p className="m-0 text-center text-[12.5px] text-ink-4">
              {t("access.invite.haveAccount")}{" "}
              <Link href={`/sign-in?next=${encodeURIComponent(`/invite/${token}`)}`} className="font-medium">
                {t("access.signUp.signIn")}
              </Link>
            </p>
          </form>
        </AuthCard>
      )}
    </AuthFrame>
  );
}
