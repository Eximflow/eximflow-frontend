"use client";

// SET-16 Usage & credits: the workspace's AI credits on the real API (backend #710): balance, usage this month,
// how credits are counted, the ledger and a request for more. Needs `settings:manage`.
import { useState } from "react";
import { useCreditsOverview } from "@/lib/api/credits/hooks";
import { usePermissions } from "@/lib/permissions";
import { NoAccess } from "@/components/patterns";
import { Panel, QueryGate, SettingsPage, useSettingsT } from "../kit";
import { BalancePanel, LedgerPanel, RatesPanel, UsagePanel } from "./parts";
import { RequestCreditsDialog } from "./request-dialog";

export function CreditsScreen() {
  const { t } = useSettingsT();
  const { permissions, ready } = usePermissions();
  const canManage = permissions.includes("settings:manage");
  const noAccess = ready && !canManage;
  const q = useCreditsOverview({ enabled: canManage });
  const [requesting, setRequesting] = useState(false);
  return (
    <SettingsPage screen="SET-16" title={t("sections.billing.label")} description={t("credits.intro")}>
      {noAccess ? (
        <Panel>
          <NoAccess permission="settings:manage" />
        </Panel>
      ) : (
        <>
          <QueryGate query={q} skeleton={<div className="skeleton h-[420px] rounded-card" />}>
            {() => (
              <>
                <div className="grid gap-4 lg:grid-cols-[minmax(0,1fr)_minmax(0,1.4fr)]">
                  <BalancePanel status={q.data!} onRequest={() => setRequesting(true)} />
                  <UsagePanel o={q.data!} />
                </div>
                <RatesPanel o={q.data!} />
              </>
            )}
          </QueryGate>
          <LedgerPanel enabled={canManage} />
        </>
      )}
      <RequestCreditsDialog open={requesting} onClose={() => setRequesting(false)} />
    </SettingsPage>
  );
}
