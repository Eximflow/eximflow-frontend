"use client";

import { useState } from "react";
import { getApiMode } from "@/lib/api/core/config";
import { useMe } from "@/lib/api/me/use-me";
import type { SalesOrder } from "@/lib/api/sales";
import { useDecideCredit } from "@/lib/api/sales-orders/hooks";
import { useErrorText } from "@/lib/i18n/errors";
import { Button, Dialog, DialogBody } from "@/components/ui";
import { useSalesT } from "../shared";

export function CreditDecision({ order }: { order: Pick<SalesOrder, "id" | "ref" | "version" | "status" | "credit_hold"> }) {
  const t = useSalesT();
  const errorText = useErrorText();
  const me = useMe().data;
  const mutation = useDecideCredit();
  const [decision, setDecision] = useState<"approve" | "reject" | null>(null);
  if (getApiMode() !== "http" || me?.role !== "owner" || !["draft", "pi_issued"].includes(order.status) || order.credit_hold?.status !== "pending") return null;
  const label = decision === "approve" ? t("credit.approveOrder") : t("credit.rejectRequest");
  const close = () => {
    if (mutation.isPending) return;
    setDecision(null);
    mutation.reset();
  };
  return (
    <div className="flex flex-wrap gap-2">
      <Button variant="primary" onClick={() => setDecision("approve")}>{t("credit.approveOrder")}</Button>
      <Button variant="secondary" onClick={() => setDecision("reject")}>{t("credit.rejectRequest")}</Button>
      <Dialog open={!!decision} onClose={close} dismissible={!mutation.isPending} title={label} description={order.ref} footer={
        <>
          <Button variant="ghost" onClick={close} disabled={mutation.isPending}>{t("common.cancel")}</Button>
          <Button variant={decision === "approve" ? "primary" : "dangerSolid"} loading={mutation.isPending} disabled={mutation.isPending || mutation.isSuccess}
            onClick={() => decision && mutation.mutate({ id: order.id, version: order.version, decision }, { onSuccess: () => setDecision(null) })}>
            {label}
          </Button>
        </>
      }>
        <DialogBody>
          {order.credit_hold.reason === "fx_rate_missing" ? t("credit.heldFx") : t("credit.heldBody")}
          {mutation.error && <p role="alert">{errorText(mutation.error)}</p>}
        </DialogBody>
      </Dialog>
    </div>
  );
}
