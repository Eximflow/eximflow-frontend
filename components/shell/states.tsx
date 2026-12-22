"use client";

/**
 * System states (ST-01…ST-04) rendered inside the shell, plus the "coming soon" state for routes in the nav
 * whose module hasn't landed. Every state says what happened and offers a way forward.
 */
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { errorMessage, isApiError } from "@/lib/api/core";
import { SUPPORT_EMAIL, contactEmail, isAppHold, isPlatformHold, useWorkspaceAccess } from "@/lib/api/me/workspace-access";
import { accessPath, accessWhat, errorReference, errorReportMessage, supportPage, useCreateAccessRequest, useCreateSupportRequest } from "@/lib/api/support";
import { itemForPath } from "./nav";
import { ShellIcon, type ShellIconName } from "./nav-icons";
import { useShell } from "./shell-context";
import { adminsFor, useShellSession as useSession, useSignOut, type Permission } from "./session";
import { Avatar } from "./user-menu";
import { useT } from "./i18n";

export function StateScreen({
  icon,
  tone = "neutral",
  eyebrow,
  title,
  children,
  actions,
  className,
}: {
  icon: ShellIconName;
  tone?: "neutral" | "warn" | "block" | "action";
  eyebrow?: ReactNode;
  title: ReactNode;
  children?: ReactNode;
  actions?: ReactNode;
  className?: string;
}) {
  const ring = {
    neutral: "text-ink-4 bg-subtle ring-line",
    warn: "text-warn-ink bg-warn-tint ring-warn-line",
    block: "text-block-ink bg-block-tint ring-block-line",
    action: "text-action bg-action-tint ring-action-line",
  }[tone];
  return (
    <div className={cn("mx-auto flex min-h-[min(calc(var(--dvh)*0.7),640px)] w-full max-w-[560px] flex-col items-center justify-center gap-4 px-6 py-16 text-center", className)}>
      <span className={cn("flex size-12 items-center justify-center rounded-[14px] ring-1 ring-inset", ring)}>
        <ShellIcon name={icon} size={22} />
      </span>
      <div className="flex flex-col items-center gap-2">
        {eyebrow && <p className="m-0 text-[12px] font-medium uppercase tracking-[0.06em] text-ink-4">{eyebrow}</p>}
        <h1 className="m-0 text-[22px] font-semibold leading-[28px] tracking-[-0.015em] text-ink">{title}</h1>
        {children && <div className="max-w-[440px] text-[14px] leading-[21px] text-ink-3">{children}</div>}
      </div>
      {actions && <div className="mt-2 flex flex-wrap items-center justify-center gap-2">{actions}</div>}
    </div>
  );
}

export const primaryBtn = "press inline-flex h-9 items-center justify-center gap-2 rounded-[9px] bg-ink px-4 text-[13.5px] font-medium text-on-ink hover:bg-navy hover:text-on-ink touch:h-11";
export const secondaryBtn = "press inline-flex h-9 items-center justify-center gap-2 rounded-[9px] border border-control bg-panel px-4 text-[13.5px] font-medium text-ink-2 hover:bg-subtle hover:text-ink touch:h-11";

/** ST-01 inside the shell; for nav routes whose screen isn't built yet it says so instead. */
export function NotFoundState() {
  const t = useT("shell");
  const pathname = usePathname();
  const item = itemForPath(pathname);
  const planned = item && item.href !== "/" && pathname === item.href;
  if (planned)
    return (
      <StateScreen
        icon={item.icon}
        tone="action"
        eyebrow={t(`nav.group.${item.group}`)}
        title={t("states.soon.title", { page: t(`nav.${item.id}`) })}
        actions={
          <>
            <Link href="/" className={primaryBtn}>
              {t("states.backHome")}
            </Link>
          </>
        }
      >
        {t("states.soon.body")}
      </StateScreen>
    );
  return (
    <StateScreen
      icon="search"
      eyebrow={t("states.notFound.eyebrow")}
      title={t("states.notFound.title")}
      actions={
        <>
          <Link href="/" className={primaryBtn}>
            {t("states.backHome")}
          </Link>
          <SearchInstead />
        </>
      }
    >
      {t("states.notFound.body")}
    </StateScreen>
  );
}

function SearchInstead() {
  const t = useT("shell");
  const shell = useShell();
  return (
    <button type="button" onClick={() => shell.openPalette()} className={secondaryBtn}>
      <ShellIcon name="search" size={14} />
      {t("states.notFound.search")}
    </button>
  );
}

/** ST-02 page error with retry and a reference to quote. */
export function ErrorScreen({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const t = useT("shell");
  const toast = useToast();
  const pathname = usePathname();
  const report = useCreateSupportRequest();
  const [reported, setReported] = useState<string | null>(null);
  const ref = errorReference(error);
  const send = () =>
    report.mutate(
      { kind: "error_report", message: errorReportMessage(error), error_reference: ref, page: supportPage(pathname) },
      {
        onSuccess: (res) => {
          setReported(res.reference);
          toast(t("states.error.reportedRef", { reference: res.reference, email: SUPPORT_EMAIL }));
        },
        onError: (err) => toast(isApiError(err, "rate_limited") ? t("states.requestsLimited") : errorMessage(err)),
      },
    );
  return (
    <div role="alert">
      <StateScreen
        icon="claims"
        tone="block"
        eyebrow={t("states.error.eyebrow")}
        title={t("states.error.title")}
        actions={
          <>
            <button type="button" onClick={reset} className={primaryBtn}>
              <ShellIcon name="refresh" size={14} />
              {t("states.error.retry")}
            </button>
            <button type="button" onClick={send} disabled={report.isPending || reported !== null} className={secondaryBtn}>
              {report.isPending ? t("states.error.reporting") : t("states.error.report")}
            </button>
          </>
        }
      >
        <p className="m-0">{t("states.error.body")}</p>
        {ref && <p className="mono m-0 mt-2 text-[12px] text-ink-4">{t("states.error.ref", { ref })}</p>}
        {reported && <p className="m-0 mt-2 text-[13px] text-ink-2">{t("states.error.reportedRef", { reference: reported, email: SUPPORT_EMAIL })}</p>}
      </StateScreen>
    </div>
  );
}

/** Human name of a permission ("trade:read" → "View trade records"). */
export function usePermissionLabel(): (p: Permission) => string {
  const t = useT("shell");
  return (p) => t(`permissions.${p.replace(":", "_")}`);
}

/** ST-03 No access: names the missing permission and who can grant it. */
export function NoAccess({ permission, what }: { permission: Permission; what?: string }) {
  const t = useT("shell");
  const label = usePermissionLabel();
  const session = useSession();
  const toast = useToast();
  const pathname = usePathname();
  const ask = useCreateAccessRequest();
  const [asked, setAsked] = useState(false);
  const admins = adminsFor().filter((a) => a.subject !== session.subject);
  return (
    <StateScreen
      icon="lock"
      tone="warn"
      eyebrow={t("states.noAccess.eyebrow")}
      title={what ? t("states.noAccess.titleWhat", { what }) : t("states.noAccess.title")}
      actions={
        <>
          <button
            type="button"
            disabled={asked || ask.isPending}
            onClick={() =>
              ask.mutate(
                { path: accessPath(pathname), what: accessWhat(what ?? label(permission)) },
                {
                  onSuccess: (res) => {
                    setAsked(true);
                    toast(res.already_requested ? t("states.noAccess.already") : t("states.noAccess.sentCount", { count: res.notified }));
                  },
                  onError: (err) => toast(isApiError(err, "rate_limited") ? t("states.requestsLimited") : errorMessage(err)),
                },
              )
            }
            className={primaryBtn}
          >
            {asked ? t("states.noAccess.asked") : ask.isPending ? t("states.noAccess.asking") : t("states.noAccess.ask")}
          </button>
          <Link href="/" className={secondaryBtn}>
            {t("states.backHome")}
          </Link>
        </>
      }
    >
      {session.user.role && (<p className="m-0">{t("states.noAccess.body", { role: t(`roles.${session.user.role}`) })}</p>)}
      <p className="m-0 mt-3 inline-flex items-center gap-1.5 rounded-[7px] bg-subtle px-2 py-1 text-[12.5px] text-ink-2 ring-1 ring-inset ring-line">
        <ShellIcon name="lock" size={12} className="text-ink-4" />
        {t("states.noAccess.needs")} <strong className="font-medium text-ink">{label(permission)}</strong>
      </p>
      {admins.length > 0 && (
        <div className="mt-5 text-start">
          <p className="m-0 mb-2 text-center text-[12px] font-medium text-ink-4">{t("states.noAccess.whoToAsk")}</p>
          <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
            {admins.map((a) => (
              <li key={a.subject} className="flex items-center gap-2.5 rounded-card border border-line bg-panel px-3 py-2">
                <Avatar initials={a.initials} size={28} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13px] font-medium text-ink">{a.name}</span>
                  <span className="block truncate text-[12px] text-ink-4">
                    {t(`roles.${a.role}`)} · {a.email}
                  </span>
                </span>
              </li>
            ))}
          </ul>
        </div>
      )}
    </StateScreen>
  );
}

/** ST-04 Workspace suspended: billing or admin hold. The person can still switch workspaces or sign out. */
export function WorkspaceSuspended() {
  const session = useSession();
  const hold = session.workspace.hold;
  if (isAppHold(hold)) return <WorkspaceHeld hold={hold} />;
  return <DemoHold />;
}

/**
 * ST-04 for EximFlow's holds (#268): sign-up under review, paused or declined. Title, message and contact come from
 * `GET /workspace/access` (one place for the copy); if that read fails the catalogue's fallback shows with the
 * support email. Sign out always works; Switch workspace when the person has others.
 */
export function WorkspaceHeld({ hold }: { hold: string }) {
  const t = useT("shell");
  const session = useSession();
  const shell = useShell();
  const signOut = useSignOut();
  const client = useQueryClient();
  const access = useWorkspaceAccess();
  const data = access.data && access.data.hold ? access.data : null;
  // A hold this build doesn't know yet reads as "paused" until the API's own copy arrives.
  const known = isPlatformHold(hold) ? hold : "suspended";
  const title = data?.title || t(`states.hold.${known}.title`);
  const message = data?.message || t(`states.hold.${known}.body`);
  const email = contactEmail(data?.contact_email);
  const lifted = access.isSuccess && !access.data?.hold;
  const refreshMe = () => client.invalidateQueries({ queryKey: ["me", "me"] }, { cancelRefetch: false });
  // EximFlow lifted the hold: /me drops workspace_hold and the page comes back.
  useEffect(() => {
    if (lifted) void refreshMe();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lifted, access.dataUpdatedAt]);
  const checkAgain = () => {
    void access.refetch();
    void refreshMe();
  };
  return (
    <StateScreen
      icon="pause"
      tone={hold === "pending_approval" ? "action" : "warn"}
      eyebrow={t("states.hold.eyebrow")}
      title={title}
      actions={
        <>
          <a href={`mailto:${email}`} className={primaryBtn}>
            {t("states.hold.email", { email })}
          </a>
          {session.workspaces.length > 1 && (
            <button type="button" onClick={() => shell.open("workspaces")} className={secondaryBtn}>
              {t("states.suspended.switch")}
            </button>
          )}
          <button type="button" onClick={checkAgain} className={secondaryBtn}>
            {t("states.hold.checkAgain")}
          </button>
          <button type="button" onClick={signOut} className={secondaryBtn}>
            {t("states.hold.signOut")}
          </button>
        </>
      }
    >
      <p className="m-0 break-words">{message}</p>
      {known === "suspended" && <p className="m-0 mt-2 text-[13px] text-ink-4">{t("states.suspended.safe")}</p>}
    </StateScreen>
  );
}

/** The demo's billing or admin hold (`?workspace=suspended`). */
function DemoHold() {
  const t = useT("shell");
  const session = useSession();
  const shell = useShell();
  const ws = session.workspace;
  const owner = session.can("tenant:manage");
  return (
    <StateScreen
      icon="pause"
      tone="warn"
      eyebrow={t("states.suspended.eyebrow")}
      title={t("states.suspended.title", { name: ws.name })}
      actions={
        <>
          {owner && ws.hold === "billing" ? (
            <Link href="/settings/billing" className={primaryBtn}>
              {t("states.suspended.billing")}
            </Link>
          ) : null}
          {session.workspaces.length > 1 && (
            <button type="button" onClick={() => shell.open("workspaces")} className={owner && ws.hold === "billing" ? secondaryBtn : primaryBtn}>
              {t("states.suspended.switch")}
            </button>
          )}
        </>
      }
    >
      <p className="m-0">{ws.hold === "billing" ? t("states.suspended.bodyBilling") : t("states.suspended.bodyAdmin")}</p>
      <p className="m-0 mt-2 text-[13px] text-ink-4">{t("states.suspended.safe")}</p>
    </StateScreen>
  );
}
