"use client";

import { useRef, useState } from "react";
import { ApplyAdvance } from "./apply-advance";
import { intact } from "@/lib/api/receipts/application";
import { Button } from "@/components/ui";
import { getApiMode } from "@/lib/api/core/config";
import type { PaymentDetail } from "@/lib/api/receipts/api";
import { canReserve, matchesAdvance } from "@/lib/api/receipts/advance";
import { useHoldAdvance } from "@/lib/api/receipts/hooks";
import { useSalesOrders } from "@/lib/api/sales-orders/hooks";
import { usePermission } from "@/lib/permissions";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { formatMoney } from "@/lib/format";
import { useMoneyAccess, useMoneyT } from "../shared";

export function OrderAdvance({ payment }: { payment: PaymentDetail }) {
  const { canRead, canWrite } = useMoneyAccess();
  const trade = usePermission("trade:read");
  const t = useMoneyT();
  const common = useT("common");
  const [open, setOpen] = useState(false);
  if (!canRead || !trade) return null;
  const allowed = canWrite && getApiMode() === "http" && canReserve(payment);
  return <>
    {payment.advances?.map((a) => a.amounts_visible && a.remaining_amount && a.status !== "released" &&
      <section key={a.id + ":" + a.version}>
        <p className="text-sm">{t("receipt.orderAdvance")} · {a.sales_order_ref} · {formatMoney({ amount: a.remaining_amount, currency: a.currency }, { display: "code" })} · {a.status_label}</p>
        {canWrite && getApiMode() === "http" && a.payment_id === payment.id && a.customer_id === payment.payer_party_id &&
          a.currency === payment.currency && intact(a) && <ApplyAdvance advance={a} />}
      </section>)}
    {allowed && <section className="flex flex-col items-start gap-2">
      <Button aria-expanded={open} onClick={() => setOpen(!open)}>{open ? common("actions.close") : t("receipt.reserve")}</Button>
      {open && <OrderChoices payment={payment} />}
    </section>}
  </>;
}

function OrderChoices({ payment }: { payment: PaymentDetail }) {
  const t = useMoneyT();
  const common = useT("common");
  const errorText = useErrorText();
  const orders = useSalesOrders({ customer_id: payment.payer_party_id!, limit: 100 });
  const [selected, select] = useState("");
  const hold = useHoldAdvance();
  const busy = useRef(false);
  const matches = orders.items.filter((o) => matchesAdvance(payment, o));
  const order = matches.find((o) => o.id === selected);
  if (orders.query.isPending) return <p>{common("states.loading")}</p>;
  if (orders.query.isError) return <p role="alert">{errorText(orders.query.error)}</p>;
  if (!order) return <>
    {!matches.length && <p>{t("receipt.noOrder")}</p>}
    {matches.map((o) => <Button key={o.id} onClick={() => select(o.id)}>{o.ref} · {o.customer_name} · {formatMoney({ amount: payment.unallocated_amount, currency: payment.currency }, { display: "code" })}</Button>)}
    {orders.hasMore && <Button disabled={orders.isLoadingMore} onClick={() => orders.loadMore()}>{common("actions.loadMore")}</Button>}
  </>;
  return <>
    <p className="text-sm">{t("receipt.reserveConfirm", {
      amount: formatMoney({ amount: payment.unallocated_amount, currency: payment.currency }, { display: "code" }),
      order: order.ref,
      buyer: order.customer_name ?? payment.payer_name ?? order.customer_id,
    })}</p>
    {hold.isError && <p role="alert">{errorText(hold.error)}</p>}
    {hold.data === null && <p role="alert">{t("receipt.noOrder")}</p>}
    <Button disabled={hold.isPending || hold.isSuccess} onClick={async () => {
      if (busy.current) return;
      busy.current = true;
      try { await hold.mutateAsync({ payment, order }); }
      catch { /* Render the mutation error inline. */ }
      finally { busy.current = false; }
    }}>{t("receipt.reserve")}</Button>
    <Button disabled={hold.isPending} onClick={() => { hold.reset(); select(""); }}>{common("actions.cancel")}</Button>
  </>;
}
