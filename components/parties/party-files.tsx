"use client";

// PTY-03i Files and KYC — registration certificates, licences and KYC documents kept on the party (W-07 files on
// the party subject). Uploads, previews, versions and relabelling come from the shared files panel.
import { PartyKyc } from "./party-kyc";
import { FilesPanel } from "@/components/patterns";
import type { PartyDetail } from "@/lib/api/parties";
import { Section, usePartiesT } from "./shared";

export function PartyFiles({ party, readOnly }: { party: PartyDetail; readOnly: boolean }) {
  const t = usePartiesT();
  return (
    <Section title={t("tabs.files")} description={t("files.description")}>
      <div className="space-y-4 p-4 md:p-5">
        <FilesPanel subject={{ type: "party", id: party.id }} readOnly={readOnly} />
        <PartyKyc key={party.id} id={party.id} readOnly={readOnly} />
      </div>
    </Section>
  );
}
