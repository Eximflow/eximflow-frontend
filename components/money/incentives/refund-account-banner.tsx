"use client";

// INC-04 (#366): customs pays an IGST refund only into a validated account, so say so above the upload when none is.
import Link from "next/link";
import { Callout } from "@/components/ui";
import { refundBannerState, ruleForAccount } from "@/lib/api/bank-accounts/refund";
import { useBankAccounts, useRefundAccountRules } from "@/lib/api/bank-accounts/hooks";
import { useProceedsT } from "../shared";

export function RefundAccountBanner() {
  const t = useProceedsT();
  const rules = useRefundAccountRules();
  const accounts = useBankAccounts();
  // A role that can't read accounts, a failed read or a country without the rule: say nothing rather than guess.
  if (!rules.data?.length || !accounts.data) return null;
  const state = refundBannerState(accounts.data, rules.data);
  if (state === "none") return null;
  const bad = accounts.data.find((a) => a.refund_account_status === "not_validated");
  const where = (bad ? ruleForAccount(rules.data, bad) : null)?.where_to_check ?? rules.data[0].where_to_check;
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
