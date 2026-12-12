"use client";

// #366: where a refund blocker is fixed. The message comes from the server; this only adds the "Fix it" link.
import Link from "next/link";
import type { Incentive } from "@/lib/api/incentives";
import { cn } from "@/lib/cn";
import { useProceedsT } from "../shared";

type Blocker = Incentive["blockers"][number];

/** The page that fixes a blocker, or null when the blocker has none here (the codes arrive as plain strings). */
export function blockerFixHref(claim: Pick<Incentive, "declaration_date">, blocker: Pick<Blocker, "code"> & { message?: string }): string | null {
  if (blocker.code === "refund_bank_not_validated") return "/settings/bank-accounts";
  if (blocker.code === "tax_return_mismatch" || blocker.code === "tax_return_missing") {
    // The server words the return's period as YYYY-MM (the invoice month first, then the declaration's): trust it over the declaration date.
    const month = /\b\d{4}-(0[1-9]|1[0-2])\b/.exec(blocker.message ?? "")?.[0] ?? claim.declaration_date?.slice(0, 7);
    return month && /^\d{4}-\d{2}$/.test(month) ? `/payments/incentives/igst-check?period=${month}` : "/payments/incentives/igst-check";
  }
  return null;
}

export function BlockerFixLink({ claim, blocker, className }: { claim: Pick<Incentive, "declaration_date">; blocker: Pick<Blocker, "code"> & { message?: string }; className?: string }) {
  const t = useProceedsT();
  const href = blockerFixHref(claim, blocker);
  if (!href) return null;
  return (
    <Link href={href} onClick={(e) => e.stopPropagation()} className={cn("hit-y inline-flex items-center text-[12.5px] font-medium text-action hover:underline", className)}>
      {t("incentive.fixIt")}
    </Link>
  );
}
