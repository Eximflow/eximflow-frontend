"use client";

// The Review tab: what EximFlow proposes, kind by kind, to accept, link, edit or reject (FE #250). Needs master:write.
import { usePermissions } from "@/lib/permissions";
import type { OnboardingImport } from "@/lib/api/onboarding-import";
import { ImportNoAccess } from "./no-access";
import { useOiT } from "./reasons";
import { ReviewList } from "./review/review-list";

export function ReviewPanel({ batch }: { batch: OnboardingImport }) {
  const { tx } = useOiT();
  const { permissions } = usePermissions();
  return (
    <section aria-label={tx("tabs.review")} className="flex flex-col gap-3">
      {permissions.includes("master:write") ? <ReviewList batch={batch} /> : <ImportNoAccess />}
    </section>
  );
}
