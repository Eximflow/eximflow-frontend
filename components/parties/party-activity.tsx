"use client";

// PTY-03g Orders and shipments — enquiries, quotations, sales orders, purchase orders and shipments with this
// party (owned by the sales, purchasing and shipping modules; composed here with the party as the filter).
import { ButtonLink } from "@/components/ui";
import { IconPlus } from "@/components/ui/icons";
import { usePartySummary, type PartyDetail } from "@/lib/api/parties";
import { usePermission } from "@/lib/permissions";
import { LinkedRecords } from "./linked-records";
import { usePartiesT } from "./shared";

export function PartyActivity({ party: p }: { party: PartyDetail }) {
  const t = usePartiesT();
  const s = usePartySummary(p.id).data;
  const customer = p.roles.some((r) => r === "customer" || r === "consignee");
  const supplier = p.roles.includes("supplier");
  const archived = !!p.archived_at;
  const canCreate = usePermission("trade:write") && !archived;
  return (
    <div className="flex flex-col gap-5">
      {customer && (
        <>
          <LinkedRecords
            title={t("activity.enquiries")}
            op="list_requirements"
            init={{ query: { customer_id: p.id, limit: 6 } }}
            listHref={`/sales/enquiries?customer_id=${p.id}`}
            hrefOf={(r) => `/sales/enquiries/${r.id}`}
            emptyText={t("activity.noEnquiries")}
          />
          <LinkedRecords
            title={t("activity.quotations")}
            count={s?.open_quotations}
            op="list_quotations"
            init={{ query: { customer_id: p.id, limit: 6 } }}
            listHref={`/sales/quotations?customer_id=${p.id}`}
            hrefOf={(r) => `/sales/quotations/${r.id}`}
            emptyText={t("activity.noQuotations")}
            action={
              canCreate && (
                <ButtonLink size="sm" variant="ghost" href={`/sales/quotations?new=1&customer_id=${p.id}`} icon={<IconPlus size={13} />}>
                  {t("record.newQuotation")}
                </ButtonLink>
              )
            }
          />
          <LinkedRecords
            title={t("activity.salesOrders")}
            count={s?.open_sales_orders}
            op="list_sales_orders"
            init={{ query: { customer_id: p.id, limit: 6 } }}
            listHref={`/sales/orders?customer_id=${p.id}`}
            hrefOf={(r) => `/sales/orders/${r.id}`}
            emptyText={t("activity.noSalesOrders")}
          />
        </>
      )}
      {supplier && (
        <LinkedRecords
          title={t("activity.purchaseOrders")}
          count={s?.open_purchase_orders}
          op="list_purchase_orders"
          init={{ query: { supplier_id: p.id, limit: 6 } }}
          listHref={`/purchasing/orders?supplier_id=${p.id}`}
          hrefOf={(r) => `/purchasing/orders/${r.id}`}
          emptyText={t("activity.noPurchaseOrders")}
          action={
            canCreate && (
              <ButtonLink size="sm" variant="ghost" href={`/purchasing/orders/new?supplier_id=${p.id}`} icon={<IconPlus size={13} />}>
                {t("record.newPurchaseOrder")}
              </ButtonLink>
            )
          }
        />
      )}
      <LinkedRecords
        title={t("activity.shipments")}
        count={s?.active_shipments}
        op="list_shipments"
        init={{ query: { customer: p.id, limit: 6 } }}
        listHref={`/shipments?customer=${p.id}`}
        hrefOf={(r) => `/shipments/${r.ref}`}
        emptyText={t("activity.noShipments")}
      />
    </div>
  );
}
