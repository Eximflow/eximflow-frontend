"use client";

// #95: the outside person is invited by more than one company (`409 portal_workspace_required`): pick whose portal
// to open. The choice is remembered in this browser (`ef_portal_ws`) and sent as X-Portal-Workspace on /portal/* only.
import { useT } from "@/lib/i18n";
import { IconChevronRight } from "@/components/ui/icons";
import type { PortalWorkspaceOption } from "@/lib/api/portals/portal-workspace";
import { CompanyMark } from "./kit";

export function PortalWorkspaceChooser({ workspaces, onChoose, onSignOut }: { workspaces: PortalWorkspaceOption[]; onChoose: (id: string) => void; onSignOut: () => void }) {
  const t = useT("portals");
  return (
    <main className="mx-auto flex w-full max-w-[480px] flex-1 flex-col gap-5 px-4 py-10 md:py-16">
      <div className="flex flex-col gap-1.5">
        <h1 className="m-0 text-[22px] font-semibold tracking-[-0.015em] text-ink">{t("portal.chooser.title")}</h1>
        <p className="m-0 text-[14px] leading-6 text-ink-3">{t("portal.chooser.body")}</p>
      </div>
      <ul aria-label={t("portal.chooser.listLabel")} className="m-0 flex list-none flex-col divide-y divide-hairline overflow-hidden rounded-card border border-hairline bg-panel p-0 shadow-raise">
        {workspaces.map((w) => (
          <li key={w.id}>
            <button type="button" onClick={() => onChoose(w.id)} className="press flex min-h-14 w-full items-center gap-3 px-4 py-3 text-start hover:bg-subtle">
              <CompanyMark name={w.name} />
              <span className="min-w-0 flex-1 truncate text-[14px] font-medium text-ink">{w.name}</span>
              <IconChevronRight size={16} aria-hidden="true" className="shrink-0 text-ink-4 rtl:-scale-x-100" />
            </button>
          </li>
        ))}
      </ul>
      <button type="button" onClick={onSignOut} className="press inline-flex h-10 items-center justify-center self-center rounded-control px-4 text-[13.5px] text-ink-3 hover:bg-subtle hover:text-ink touch:h-11">
        {t("portal.signOut")}
      </button>
    </main>
  );
}
