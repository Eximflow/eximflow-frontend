"use client";

// ACC-05 Workspace switcher: switch between companies the person belongs to (GET /me/workspaces). Clerk mode activates
// the workspace's Clerk organisation (the backend reads the tenant from the token's org); demo re-signs into the demo org.
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { cn } from "@/lib/cn";
import { useToast } from "@/components/ui/toast";
import { hasUnsavedWork } from "./system-banners";
import { ShellIcon } from "./nav-icons";
import { Popover } from "@/components/ui/overlay";
import { menuKeyDown } from "./menu-keys";
import { useShellSession as useSession, useSwitchWorkspace, type ShellWorkspace as Workspace } from "./session";
import { useT } from "./i18n";
import { uiLanguage } from "@/lib/format";
import { useSession as useAuthSession } from "@/lib/auth/session-context";
import { resolveDemoSubject } from "@/lib/auth/demo-subjects";
import { DEMO_IDENTITIES } from "@/lib/auth/demo";
import { ClerkOrgBridge } from "./access/clerk";
import { useClerkOrgApi } from "./access/clerk-org-api";

/** "Germany", "Allemagne", "ألمانيا": the country in the viewer's language (pseudo-locales read English). */
function regionName(code: string): string {
  try {
    return new Intl.DisplayNames([uiLanguage(), "en"], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

export function WorkspaceMark({ ws, size = 20 }: { ws: Pick<Workspace, "initial" | "id">; size?: number }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.round(size * 0.5) }}
      data-initial={ws.initial}
      className="before:content-[attr(data-initial)] flex shrink-0 items-center justify-center rounded-[6px] bg-brand-navy font-semibold text-paper ring-1 ring-inset ring-paper/10"
    />
  );
}

/** The list itself, used in the sidebar popover and the phone "More" sheet. */
export function WorkspaceList({ onDone }: { onDone?: () => void }) {
  const t = useT("shell");
  const session = useSession();
  // The backend picks the workspace from the Clerk token's organisation, so Clerk mode activates that organisation.
  const auth = useAuthSession();
  const clerkMode = auth.kind === "clerk";
  const { org, onReady } = useClerkOrgApi();
  const client = useQueryClient();
  const router = useRouter();
  const toast = useToast();
  const switchWorkspace = useSwitchWorkspace();
  const notReady = clerkMode && !org;
  const choose = async (ws: Workspace) => {
    if (notReady) return;
    if (ws.id === session.workspace.id) return onDone?.();
    if (hasUnsavedWork() && !window.confirm(t("workspace.discardAndSwitch", { name: ws.name }))) {
      onDone?.();
      return;
    }
    if (clerkMode) {
      try {
        if (!ws.org || !org) throw new Error("No Clerk organisation for this workspace.");
        await org.setActiveOrg(ws.org);
      } catch {
        onDone?.();
        toast(t("workspace.switchFailed", { name: ws.name }), { tone: "block" });
        return;
      }
      // Everything cached belongs to the old workspace: drop it all to its initial state (nothing from the old
      // workspace stays on screen) and refetch what's mounted with the new organisation's token, even on "/".
      void client.resetQueries();
      router.push("/");
      onDone?.();
      toast(t("workspace.switched", { name: ws.name }));
      return;
    }
    onDone?.();
    // Everything cached belongs to the old workspace.
    client.removeQueries();
    // Demo: a person who is not in the other workspace signs in as its owner; say so.
    const wanted = auth.kind === "demo" && ws.org ? auth.subject : null;
    const fell = wanted && ws.org ? resolveDemoSubject(wanted, ws.org).fellBack : false;
    switchWorkspace(ws);
    router.push("/");
    toast(t("workspace.switched", { name: ws.name }));
    if (fell && wanted) toast(t("workspace.demoFallback", { role: t(`roles.${DEMO_IDENTITIES[wanted].role}`) }), { tone: "warn" });
  };
  return (
    <div role="menu" aria-label={t("workspace.switch")} onKeyDown={menuKeyDown}>
      {clerkMode && <ClerkOrgBridge onReady={onReady} />}
      <div className="px-3 pb-1.5 pt-2.5 text-[11.5px] font-medium text-ink-4">{t("workspace.yours")}</div>
      <ul className="m-0 flex list-none flex-col gap-px p-1 pt-0">
        {session.workspaces.map((ws) => {
          const current = ws.id === session.workspace.id;
          return (
            <li key={ws.id}>
              <button
                type="button"
                role="menuitemradio"
                aria-checked={current}
                aria-disabled={notReady || undefined}
                onClick={() => void choose(ws)}
                className="flex min-h-11 w-full items-center gap-2.5 rounded-control px-2 py-1.5 text-start hover:bg-hover focus-visible:bg-hover shell:min-h-10"
              >
                <WorkspaceMark ws={ws} size={26} />
                <span className="min-w-0 flex-1">
                  <span className="block truncate text-[13.5px] font-medium text-ink">{ws.name}</span>
                  <span className="block truncate text-[12px] text-ink-4">
                    {[ws.country && ws.country !== "ZZ" ? regionName(ws.country) : "", ws.baseCurrency === "XXX" ? "" : ws.baseCurrency].filter(Boolean).join(" · ")}
                    {ws.status === "suspended" && <span className="text-warn-ink"> · {t("workspace.onHold")}</span>}
                  </span>
                </span>
                {current && <ShellIcon name="check" size={15} className="shrink-0 text-action" />}
              </button>
            </li>
          );
        })}
      </ul>
      <div className="border-t border-line p-1">
        <Link href="/sign-up?new=1" onClick={onDone} role="menuitem" className="flex min-h-11 items-center gap-2.5 rounded-control px-2 text-[13px] text-ink-2 hover:bg-hover hover:text-ink shell:min-h-9 pointer-coarse:min-h-11">
          <span className="flex size-[26px] items-center justify-center rounded-[6px] border border-dashed border-ink-6 text-ink-4">
            <ShellIcon name="plus" size={13} />
          </span>
          {t("workspace.create")}
        </Link>
      </div>
    </div>
  );
}

export function WorkspaceSwitcher({ variant = "sidebar", hideLabelClass }: { variant?: "sidebar" | "compact"; hideLabelClass?: string }) {
  const t = useT("shell");
  const session = useSession();
  const [open, setOpen] = useState(false);
  const ws = session.workspace;
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side="bottom"
      align="start"
      label={t("workspace.switch")}
      className="w-[280px] p-0"
      trigger={
      <button
          type="button"
          aria-haspopup="menu"
          aria-expanded={open}
          aria-label={t("workspace.label", { name: ws.name })}
          data-tip={ws.name}
          className={cn(
            "press flex h-9 w-full touch:h-11 items-center gap-2 rounded-control px-1.5 text-start transition-colors hover:bg-hover",
            variant === "sidebar" && "group-data-[c=true]/sb:justify-center group-data-[c=true]/sb:px-0 max-[1279.98px]:group-data-[c=auto]/sb:justify-center max-[1279.98px]:group-data-[c=auto]/sb:px-0",
            open && "bg-hover",
          )}
        >
          <WorkspaceMark ws={ws} size={22} />
          <span className={cn("min-w-0 flex-1 truncate text-[13.5px] font-medium text-ink", hideLabelClass)}>{ws.name}</span>
          <ShellIcon name="chevronUpDown" size={14} className={cn("shrink-0 text-ink-4", hideLabelClass)} />
        </button>
      }
    >
      <WorkspaceList onDone={() => setOpen(false)} />
    </Popover>
  );
}
