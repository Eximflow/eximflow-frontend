"use client";

// INC-04 (#366): customs pays an IGST refund only into a validated account, so say so above the upload when none is.
import Link from "next/link";
import { Callout } from "@/components/ui";
import { refundBannerStateAcrossEntities, ruleForAccount } from "@/lib/api/bank-accounts/refund";
import { useBankAccounts, useRefundRulesFor } from "@/lib/api/bank-accounts/hooks";
import { useProceedsT } from "../shared";

export function RefundAccountBanner() {
  const t = useProceedsT();
  const accounts = useBankAccounts();
  const { rulesFor } = useRefundRulesFor(accounts.data);
  // A role that can't read accounts, a failed read or a country without the rule: say nothing rather than guess.
  if (!accounts.data) return null;
  const state = refundBannerStateAcrossEntities(accounts.data, rulesFor);
  if (state === "none") return null;
  const bad = accounts.data.find((a) => a.refund_account_status === "not_validated" && ruleForAccount(rulesFor(a), a));
  const where = (bad ? ruleForAccount(rulesFor(bad), bad) : null)?.where_to_check ?? accounts.data.map((a) => rulesFor(a)[0]).find(Boolean)?.where_to_check ?? "";
  const link = (
    <Link href="/settings/bank-accounts" className="hit-y inline-flex items-center text-[13px] font-medium text-action hover:underline">
      {t("refundBanner.open")}
    </Link>
  );
  return state === "block" ? (
    <Callout tone="block" title={t("refundBanner.blockTitle")} action={link}>
      {t("refundBanner.blockBody", { where })}
    </Callout>
  ) : (
    <Callout tone="warn" action={link}>
      {t("refundBanner.warn")}
    </Callout>
  );
}
