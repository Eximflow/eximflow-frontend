"use client";

// PO-01 Open demand and the sales order's procurement panel: clear a row's "needs review" flag. Purchase orders never change.
import { useState } from "react";
import { Button, Dialog, Textarea } from "@/components/ui";
import { isApiError } from "@/lib/api/core/errors";
import { useT } from "@/lib/i18n";
import type { DemandRow } from "@/lib/api/purchasing/demand";
import { useClearDemandReview } from "@/lib/api/purchasing/hooks";
import { useApiErrorText } from "@/components/products/shared";

export function DemandReviewDialog({ row, onClose }: { row: Pick<DemandRow, "id" | "sales_order_ref">; onClose: () => void }) {
  const t = useT("purchasing");
  const errorText = useApiErrorText("purchasing");
  const clear = useClearDemandReview();
  const [note, setNote] = useState("");
  const [error, setError] = useState<string | null>(null);
  return (
    <Dialog
      open
      onClose={onClose}
      title={t("demand.reviewTitle", { order: row.sales_order_ref })}
      description={t("demand.reviewHint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button
            variant="primary"
            loading={clear.isPending}
            onClick={async () => {
              setError(null);
              try {
                await clear.mutateAsync({ id: row.id, note: note.trim() || null });
                onClose();
              } catch (e) {
                // Someone else cleared it first: the list refetches and the flag is gone.
                if (isApiError(e) && e.code === "demand_not_flagged") onClose();
                else setError(errorText(e));
              }
            }}
          >
            {t("demand.markReviewed")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3 px-5 py-4">
        <Textarea label={t("demand.reviewNote")} optional value={note} onChange={(v) => setNote(v.slice(0, 500))} maxLength={500} />
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
