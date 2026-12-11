// The not-for-your-role state of the Purser composer. Kept apart from purser-roles.tsx: that file reads the roles list
// (and so loads the roles and members mocks), while this one is mounted in the app shell on every page.
"use client";

import { cn } from "@/lib/cn";
import { useT } from "@/lib/i18n";
import { usePermission } from "@/lib/permissions";
import { ButtonLink } from "@/components/ui";

/** Shown in place of the question box when the person's role isn't switched on for Purser. */
export function PurserNotForRole({ compact }: { compact?: boolean }) {
  const t = useT("purser");
  const canManage = usePermission("settings:manage");
  return (
    <div role="status" data-testid="purser-not-for-role" className={cn("flex flex-wrap items-center justify-between gap-3 rounded-card border border-line bg-subtle text-[13px] text-ink-3", compact ? "px-3 py-2.5" : "px-4 py-3")}>
      <span className="min-w-0 flex-1">{t("access.notForRole")}</span>
      {canManage && (
        <ButtonLink href="/settings/ai" variant="secondary" size="sm">
          {t("common.aiSettings")}
        </ButtonLink>
      )}
    </div>
  );
}
