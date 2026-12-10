"use client";

import Link from "next/link";
import { IconShield } from "@/components/ui";
import { usePermission } from "@/lib/permissions";
import { useRisk } from "./shared";

/** A link card on the compliance calendar to the export-licence register (the shell nav has no entry for it yet). */
export function ExportLicencesLinkCard() {
  const t = useRisk();
  const allowed = usePermission("trade:read");
  if (!allowed) return null;
  return (
    <Link href="/compliance/export-licences" data-testid="export-licences-link" className="mb-4 flex items-center gap-3 rounded-card border border-hairline bg-panel px-4 py-3 text-ink transition-colors hover:bg-subtle max-md:min-h-14">
      <span aria-hidden="true" className="flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3">
        <IconShield size={16} />
      </span>
      <span className="flex min-w-0 flex-col">
        <span className="text-[13.5px] font-medium">{t("exportLicences.linkCard.title")}</span>
        <span className="text-[12px] text-ink-4">{t("exportLicences.linkCard.body")}</span>
      </span>
    </Link>
  );
}
