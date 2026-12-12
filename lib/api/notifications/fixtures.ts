import { DAY, HOUR, MIN, fromNow } from "@/lib/api/core/mock";
import type { Schema } from "@/lib/api/core/typed";

export type NotificationRead = Schema<"NotificationRead">;
export type NotificationKind = Schema<"NotificationKind">;

/** Synthetic notifications for the demo workspace. Times are relative to now so "2 min ago" stays true. */
export function seedNotifications(): NotificationRead[] {
  const n = (
    id: string,
    kind: NotificationKind,
    kind_label: string,
    title: string,
    body: string | null,
    agoMs: number,
    subject: [string, string] | null,
    read = false,
  ): NotificationRead => ({
    id,
    kind,
    kind_label,
    title,
    body,
    created_at: fromNow(-agoMs),
    read_at: read ? fromNow(-agoMs + MIN) : null,
    actor_id: null,
    subject_type: subject?.[0] ?? null,
    subject_id: subject?.[1] ?? null,
  });
  return [
    n("ntf-01", "cutoff_near", "Cut-off near", "SI cut-off for EXP-0418 in 18 h", "Hapag-Lloyd · Northern Star 0471W from Nhava Sheva. The DG declaration is still unconfirmed.", 4 * MIN, ["shipment", "EXP-0418"]),
    n("ntf-02", "approval_waiting", "Waiting for you", "Chaser to Demo BlueWave Logistics is ready to send", "Asks the forwarder to confirm the DG declaration before the cut-off.", 12 * MIN, ["approval", "apr-0418-dg-chaser"]),
    n("ntf-03", "mention", "Mention", "Kiran Shah mentioned you on QT-26-114", "“Can you check the freight on the Hamburg leg before I send this to Demo Nordtex?”", 38 * MIN, ["quotation", "QT-26-114"]),
    n("ntf-04", "shipment_alert", "Shipment alert", "BL draft for EXP-0409 disagrees with the invoice", "Consignee address and net weight differ. Demo Textile Co. · ONE Kota Ratu 112E.", 1.6 * HOUR, ["document", "doc-bl-0409"]),
    n("ntf-05", "task_assigned", "Task assigned", "Priya Nair assigned you “Book courier for originals”", "EXP-0397 · Demo Porto Santos Bombas, Brazil. Due tomorrow.", 3 * HOUR, ["shipment", "EXP-0397"]),
    n("ntf-06", "payment_overdue", "Payment overdue", "Jeddah Home Décor balance is 3 days overdue", "USD 47,600.00 on EXP-0384. A second reminder is waiting for your approval.", 5 * HOUR, ["shipment", "EXP-0384"]),
    n("ntf-07", "task_reminder", "Reminder", "VGM for EXP-0418 is due in 26 h", null, 9 * HOUR, ["shipment", "EXP-0418"], true),
    n("ntf-08", "export_ready", "Export ready", "Your shipment register export is ready", "CSV · 214 rows · available for 7 days.", 1 * DAY, null, true),
    n("ntf-09", "shipment_alert", "Shipment alert", "EXP-0391 arrives in Antwerp tomorrow", "Antwerp Polymers NV, Belgium · Bremen Express 0412W.", 1.2 * DAY, ["shipment", "EXP-0391"], true),
    n("ntf-10", "mention", "Mention", "Meera Iyer mentioned you on the Demo Noor receipt", "“Short-paid by USD 120.00 — bank charges? Let me know before I close it.”", 2 * DAY, ["party", "al-noor-foodstuff"], true),
    n("ntf-11", "task_assigned", "Task assigned", "Arjun Pillai assigned you “Confirm cargo-ready date with Demo Deccan Fine Chem”", "PO-26-031 · EXP-0415.", 3 * DAY, ["shipment", "EXP-0415"], true),
    n("ntf-12", "cutoff_near", "Cut-off near", "Gate-in for EXP-0409 closes in 44 h", "Chennai · ONE Kota Ratu 112E.", 3.5 * DAY, ["shipment", "EXP-0409"], true),
  ];
}
