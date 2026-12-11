"use client";

// SH-01 App shell / SH-02 phone navigation: the frame every (app) screen renders inside.
import "./shell.css";
import { usePathname } from "next/navigation";
import { useEffect, type ReactNode } from "react";
import { useAiQueryParam } from "./ai-state";
import { AssistPanel } from "./assist-panel";
import { CommandPalette } from "./command-palette";
import { SupportDrawer } from "./help-menu";
import { MobileNav, WorkspacesDrawer } from "./mobile-nav";
import { itemForPath, permissionForPath } from "./nav";
import { NotificationsDrawer } from "./notifications";
import { PwaRegistrar } from "./pwa";
import { ShellActions } from "./shell-actions";
import { ShellContextProvider, useShell } from "./shell-context";
import { pushRecent } from "./shell-state";
import { ShortcutsDialog } from "./shortcuts-dialog";
import { useShortcutListener } from "./shortcuts";
import { Sidebar } from "./sidebar";
import { useShellSession as useSession } from "./session";
import { NoAccess, WorkspaceSuspended } from "./states";
import { ConnectionBanner, UnsavedWorkKeeper } from "./system-banners";
import { TopBar } from "./top-bar";
import { useT } from "./i18n";
import { HoldGate } from "./hold-gate";
// --- #264
import { CreditBanner } from "./credit-banner";
// --- end #264

/** Routes the demo billing/admin hold can still open (to fix billing or change your own settings). EximFlow's holds close every route. */
const SUSPENDED_OK = ["/settings/billing", "/settings/profile"];

function SkipLink() {
  const t = useT("shell");
  return (
    <a
      href="#main"
      className="fixed start-3 top-3 z-[200] -translate-y-20 rounded-control bg-ink px-3 py-2 text-[13px] font-medium text-on-ink shadow-lift motion-safe:transition-transform focus:translate-y-0 focus:text-on-ink"
    >
      {t("a11y.skip")}
    </a>
  );
}

/** Remember pages and named records for the palette's "Recent" section. */
function useRecents() {
  const pathname = usePathname();
  const { crumb } = useShell();
  useEffect(() => {
    const item = itemForPath(pathname);
    if (crumb) pushRecent({ href: pathname, label: crumb, kind: "record" });
    else if (item && item.href === pathname && !item.action) pushRecent({ href: pathname, label: item.id, labelKey: `nav.${item.id}`, kind: "page" });
  }, [pathname, crumb]);
}

export function Guard({ children }: { children: ReactNode }) {
  const pathname = usePathname();
  const session = useSession();
  const needed = permissionForPath(pathname);
  let page: ReactNode = children;
  if (session.workspace.status === "suspended" && !SUSPENDED_OK.some((p) => pathname.startsWith(p))) page = <WorkspaceSuspended />;
  else if (needed && !session.ready) page = null;
  else if (needed && !session.can(needed)) page = <NoAccess permission={needed} />;
  // EximFlow's holds close every route (HoldGate); the demo billing hold keeps SUSPENDED_OK open.
  return <HoldGate>{page}</HoldGate>;
}

function Chrome({ children }: { children: ReactNode }) {
  const shell = useShell();
  useShortcutListener();
  useRecents();
  return (
    <>
      <SkipLink />
      <ShellActions />
      <div className="flex min-h-dvh bg-canvas">
        <Sidebar />
        <div className="flex min-w-0 flex-1 flex-col">
          <TopBar />
          {/* #264: one sticky block under the top bar on desktop (so the two never slide over each other); `contents` on a phone, where the credit banner scrolls away */}
          <div className="z-[35] max-shell:contents shell:sticky shell:top-14">
            <ConnectionBanner />
            <CreditBanner />
          </div>
          <div className="flex min-w-0 flex-1 items-start gap-2 shell:pb-2 shell:pe-2">
            <main
              id="main"
              tabIndex={-1}
              className="flex min-h-[calc(var(--dvh)-56px)] min-w-0 flex-1 flex-col self-stretch bg-panel pb-[calc(64px+env(safe-area-inset-bottom))] outline-none shell:min-h-[calc(var(--dvh)-64px)] shell:rounded-panel shell:border shell:border-line shell:pb-0 shell:shadow-raise"
            >
              <Guard>{children}</Guard>
            </main>
            <AssistPanel />
          </div>
        </div>
      </div>
      <MobileNav />
      {shell.surface === "palette" && <CommandPalette />}
      <NotificationsDrawer />
      <ShortcutsDialog />
      <SupportDrawer />
      <WorkspacesDrawer />
      <UnsavedWorkKeeper />
      <PwaRegistrar />
    </>
  );
}

/** Demo switches (`?ai=`, `?workspace=`) apply before the hold check, so `?workspace=active` can lift a demo hold. */
function Frame({ children }: { children: ReactNode }) {
  useAiQueryParam();
  return <HoldGate>{children}</HoldGate>;
}

export function AppShell({ children }: { children: ReactNode }) {
  return (
    <ShellContextProvider>
      <Frame>
        <Chrome>{children}</Chrome>
      </Frame>
    </ShellContextProvider>
  );
}
