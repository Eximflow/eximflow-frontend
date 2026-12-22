"use client";

// POR-02…06 portal frame: the slim top bar (the sending company, the person and their company, language, sign
// out) and the tabs the person's kind may use. Access states (paused, ended) replace the page with no data.
import { useEffect, useState, type ReactNode } from "react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useQueryClient } from "@tanstack/react-query";
import { cn } from "@/lib/cn";
import { DropdownMenu, Select, Skeleton } from "@/components/ui";
import { IconClock, IconLock, IconUser } from "@/components/ui/icons";
import { ErrorPanel } from "@/components/patterns";
import { useT } from "@/lib/i18n";
import { supportsServiceRead } from "@/lib/api/core/service-availability";
import { getApiMode } from "@/lib/api/core/config";
import { ApiError, isApiError } from "@/lib/api/core/errors";
import { portalsKeys, setPortalMockViewer, usePortalSession, type ExternalUserKind, type PortalSession } from "@/lib/api/portals";
import { readPortalWorkspace, setPortalWorkspace, workspacesFrom } from "@/lib/api/portals/portal-workspace";
import { useSession } from "@/lib/auth/session-context";
import { ClerkOrgBridge } from "@/components/shell/access/clerk";
import { useClerkOrgApi } from "@/components/shell/access/clerk-org-api";
import { GoneState, LanguageSwitch, PoweredBy, PublicHeader, useViewerFormat } from "./kit";
import { PORTAL_HOME, PORTAL_SIGN_IN_PATH, portalSignInUrl } from "./portal-sign-in";
import { PortalWorkspaceChooser } from "./portal-workspace-chooser";

export type PortalTab = "shipments" | "orders" | "documents" | "invoices" | "purchase_orders";

const requiredReads: Record<PortalTab, string[]> = {
  orders: ["/portal/orders"],
  shipments: ["/portal/shipments"],
  documents: ["/portal/shipments", "/portal/shipments/{shipment_id}"],
  invoices: ["/portal/invoices"],
  purchase_orders: ["/portal/purchase-orders"],
};

export function tabsFor(s: PortalSession): PortalTab[] {
  const c = s.capabilities;
  const out: PortalTab[] = [];
  if (c.orders) out.push("orders");
  if (c.shipments) out.push("shipments");
  if (c.orders && c.shipments) out.push("documents");
  if (c.invoices) out.push("invoices");
  if (c.purchase_orders) out.push("purchase_orders");
  return out;
}

// A workspace can grant access before the corresponding record services ship.
export function availableTabsFor(s: PortalSession): PortalTab[] {
  return tabsFor(s).filter((tab) => requiredReads[tab].every(supportsServiceRead));
}

const KINDS: ExternalUserKind[] = ["forwarder", "cha", "buyer", "supplier"];

/** Mock mode only: look at the portal as another kind of outside person (the demo's stand-in for their sign-in). */
function ViewAs({ kind }: { kind: ExternalUserKind }) {
  const t = useT("portals");
  const router = useRouter();
  const qc = useQueryClient();
  return (
    <Select
      label={t("portal.viewAs")}
      labelHidden
      size="sm"
      value={kind}
      onChange={(v) => {
        document.cookie = `ef_portal_viewer=${v}; path=/; max-age=${60 * 60 * 24 * 30}; samesite=lax`;
        setPortalMockViewer(v as ExternalUserKind);
        void qc.resetQueries({ queryKey: ["portal"] });
        router.push("/portal");
      }}
      options={KINDS.map((k) => ({ value: k, label: t("portal.viewAsKind", { kind: t(`portal.kind.${k}`) }) }))}
      className="w-48 max-md:hidden"
    />
  );
}

/** Problem codes from `GET /portal/me` (backend app/core/portal.py; the mock answers the same). */
const SIGN_IN_REQUIRED = "portal_sign_in_required";
const NOT_INVITED = "portal_not_invited";
const WORKSPACE_REQUIRED = "portal_workspace_required";
const SUSPENDED = "portal_access_suspended";

export function PortalFrame({ active: activeProp, children, title }: { active?: PortalTab | "auto"; children: (session: PortalSession) => ReactNode; title?: string }) {
  const t = useT("portals");
  const params = useSearchParams();
  const router = useRouter();
  const pathname = usePathname() ?? PORTAL_HOME;
  const qc = useQueryClient();
  const auth = useSession();
  const clerk = auth.kind === "clerk";
  const { org: clerkApi, onReady } = useClerkOrgApi();
  const mock = getApiMode() === "mock";
  // Wait for the sign-in provider: a call before it has a token reads as "signed out".
  const q = usePortalSession({ enabled: mock || auth.status !== "loading" });
  const [signedOut, setSignedOut] = useState(false);
  const s = q.data;
  useViewerFormat(s?.user.language);

  const code = q.error && isApiError(q.error) ? q.error.code : undefined;
  const unauthenticated = !mock && !!q.error && (code === SIGN_IN_REQUIRED || isApiError(q.error, "unauthenticated"));
  // Signed out → the portal's own sign-in, then back here. If Clerk still says signed in, the API refused the token:
  // offer "sign in again" instead of bouncing between the two pages. Clerk's own state is read through the bridge,
  // not `useSession().status`: the session provider's `expired` flag is set by any 401 and never cleared, so after
  // the first refusal it says "expired" even once the person has signed in again. Neither decision is taken while
  // the session is being fetched again (a cached 401 from before signing in must not flash "Sign in again").
  const settled = unauthenticated && !q.isFetching;
  const stuck = settled && clerk && clerkApi?.isSignedIn === true;
  const redirect = settled && !stuck && (!clerk || clerkApi !== null);
  useEffect(() => {
    if (!redirect) return;
    // Forget the refusal so the page we come back to after signing in asks again instead of showing it.
    qc.removeQueries({ queryKey: portalsKeys.me() });
    router.replace(portalSignInUrl(pathname + window.location.search));
  }, [redirect, router, pathname, qc]);

  const signOut = async () => {
    setPortalWorkspace(null);
    if (mock) {
      document.cookie = "ef_portal_viewer=; path=/; max-age=0";
      setSignedOut(true);
      return;
    }
    // Nothing of this person's stays in the cache (as the session provider's own sign-out).
    qc.clear();
    if (clerk && clerkApi) return clerkApi.signOut(PORTAL_SIGN_IN_PATH);
    await auth.signOut();
    setSignedOut(true);
  };
  const choose = (id: string | null) => {
    setPortalWorkspace(id);
    void qc.resetQueries({ queryKey: portalsKeys.portal });
  };
  const bridge = clerk && !mock ? <ClerkOrgBridge onReady={onReady} /> : null;
  // A company was chosen in this browser: the person may be refused by that one and invited by another.
  const chosen = readPortalWorkspace() !== null;
  const actionClass = "press inline-flex h-10 items-center justify-center rounded-control border border-control bg-panel px-4 text-[13.5px] font-medium text-ink-2 hover:bg-subtle hover:text-ink touch:h-11";
  const stateActions = (
    <div className="flex flex-wrap items-center justify-center gap-2">
      {chosen && (
        <button type="button" onClick={() => choose(null)} className={actionClass}>
          {t("portal.chooser.switch")}
        </button>
      )}
      <button type="button" onClick={() => void signOut()} className={actionClass}>
        {t("portal.signOut")}
      </button>
    </div>
  );
  const stateWith = (state: ReactNode) => (
    <div className="flex min-h-dvh flex-col" data-screen="POR-02">
      {bridge}
      <main className="flex flex-1 flex-col items-center pb-6">
        {state}
        {stateActions}
      </main>
      <PoweredBy />
    </div>
  );

  if (signedOut)
    return (
      <div className="flex min-h-dvh flex-col" data-screen="POR-02">
        <GoneState icon={<IconUser size={20} />} title={t("portal.signedOutTitle")} body={t("portal.signedOutBody")} />
        <PoweredBy />
      </div>
    );

  if (q.error && !unauthenticated) {
    if (code === WORKSPACE_REQUIRED) {
      const workspaces = workspacesFrom(q.error instanceof ApiError ? q.error.problem.details : null);
      if (workspaces.length > 0)
        return (
          <div className="flex min-h-dvh flex-col" data-screen="POR-02">
            {bridge}
            <PortalWorkspaceChooser workspaces={workspaces} onChoose={choose} onSignOut={() => void signOut()} />
            <PoweredBy />
          </div>
        );
    }
    if (code === NOT_INVITED) return stateWith(<GoneState inline icon={<IconLock size={20} />} title={t("portal.notInvitedTitle")} body={t("portal.notInvited")} />);
    if (code === SUSPENDED) return stateWith(<GoneState inline icon={<IconClock size={20} />} title={t("portal.suspendedTitle")} body={t("portal.suspended")} />);
    return (
      <div className="flex min-h-dvh flex-col" data-screen="POR-02">
        {bridge}
        <main className="mx-auto flex w-full max-w-[720px] flex-col gap-4 px-4 py-16">
          <h1 className="sr-only">{t("portal.title")}</h1>
          <ErrorPanel error={q.error} onRetry={() => q.refetch()} />
          {stateActions}
        </main>
        <PoweredBy />
      </div>
    );
  }

  if (stuck) return stateWith(<GoneState inline icon={<IconUser size={20} />} title={t("portal.signInAgainTitle")} body={t("portal.signInAgain")} />);

  if (!s)
    return (
      <div className="flex min-h-dvh flex-col" aria-busy="true">
        {bridge}
        <PublicHeader company="…" />
        <main className="mx-auto flex w-full max-w-[1080px] flex-col gap-4 px-4 py-6 md:px-6">
          <h1 className="sr-only">{t("portal.title")}</h1>
          <Skeleton className="h-10 w-72" />
          <Skeleton className="h-64" rounded="card" />
        </main>
      </div>
    );

  const tabs = availableTabsFor(s);
  const requested = params.get("tab") as PortalTab | null;
  const active = activeProp === "auto" ? (requested && tabs.includes(requested) ? requested : tabs[0]) : activeProp;
  return (
    <div className="flex min-h-dvh flex-col">
      {bridge}
      <PublicHeader company={s.workspace.name} country={s.workspace.country} logo={s.workspace.logo_url} subtitle={t("portal.subtitle", { kind: t(`portal.kind.${s.user.kind}`), company: s.party.name })}>
        {mock && <ViewAs kind={s.user.kind} />}
        <LanguageSwitch className="max-sm:w-28" />
        <DropdownMenu
          label={t("portal.account")}
          trigger={
            <button type="button" aria-label={t("portal.accountOf", { name: s.user.name })} className="press flex size-8 items-center justify-center rounded-full bg-subtle text-[12px] font-semibold text-ink-2 hover:bg-line touch:size-11">
              {s.user.name
                .split(/\s+/)
                .slice(0, 2)
                .map((w) => w[0])
                .join("")}
            </button>
          }
          items={[
            { key: "who", kind: "label", label: `${s.user.name} · ${s.party.name}` },
            { key: "email", kind: "label", label: s.user.email },
            { key: "sep", kind: "separator" },
            ...(chosen ? [{ key: "switch", label: t("portal.chooser.switch"), onSelect: () => choose(null) }] : []),
            { key: "out", label: t("portal.signOut"), onSelect: () => void signOut() },
          ]}
        />
      </PublicHeader>
      {tabs.length > 1 && (
        <nav aria-label={t("portal.navLabel")} className="border-b border-hairline bg-panel">
          <ul className="mx-auto m-0 flex w-full max-w-[1080px] list-none gap-1 overflow-x-auto px-4 p-0 [scrollbar-width:none] md:px-6">
            {tabs.map((tab) => (
              <li key={tab}>
                <Link
                  href={`/portal?tab=${tab}`}
                  aria-current={active === tab ? "page" : undefined}
                  className={cn(
                    "relative inline-flex h-11 items-center whitespace-nowrap px-3 text-[13.5px] transition-colors",
                    active === tab ? "font-medium text-ink after:absolute after:inset-x-3 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ink" : "text-ink-3 hover:text-ink",
                  )}
                >
                  {t(`portal.nav.${tab === "purchase_orders" ? "purchaseOrders" : tab}`)}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
      )}
      <main className="mx-auto flex w-full max-w-[1080px] flex-1 flex-col gap-4 px-4 py-6 md:px-6 md:py-8">
        {title && <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{title}</h1>}
        {children(s)}
      </main>
      <PoweredBy />
    </div>
  );
}
