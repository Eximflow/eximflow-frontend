"use client";

import { LineDrawing } from "@/components/ui";
import { useOiT } from "./reasons";

/** Without `master:write` (or after a 403): the imports are closed, and who to ask. */
export function ImportNoAccess() {
  const { tx } = useOiT();
  return (
    <div role="status" data-testid="onboarding-import-no-access" className="flex flex-col items-center gap-2 px-6 py-16 text-center">
      <LineDrawing name="doc" className="mb-2" />
      <div className="text-[15px] font-semibold text-ink">{tx("noAccess.title")}</div>
      <p className="m-0 max-w-sm text-[13px] text-ink-3">{tx("noAccess.body")}</p>
    </div>
  );
}
