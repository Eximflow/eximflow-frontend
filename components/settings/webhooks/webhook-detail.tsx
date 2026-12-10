"use client";

// SET-20: one subscription's facts and actions, its deliveries (`list_webhook_deliveries`, newest first, paged,
// filtered by status) and one delivery's payload (as text) and attempt log, with Redeliver.
import { useState } from "react";
import { canSend, deliveryTone, DELIVERY_STATUSES, isLive, payloadText, stateOf, stateTone, type Webhook, type WebhookDelivery, type WebhookDeliveryStatus } from "@/lib/api/webhooks";
import { useRedeliverWebhook, useWebhookDeliveries, useWebhookDelivery } from "@/lib/api/webhooks/hooks";
import { formatDate, formatDateTime, formatNumber } from "@/lib/format";
import { useNow } from "@/lib/use-now";
import { ErrorPanel } from "@/components/patterns";
import { Button, Drawer, KeyValueList, Select } from "@/components/ui";
import { DATE_Y, DrawerBody, StatusLabel, useRun } from "../kit";
import { useEventLabel, useWebhooksT } from "./shared";

export interface DetailActions {
  onEdit: (w: Webhook) => void;
  onRotate: (w: Webhook) => void;
  onArchive: (w: Webhook) => void;
  onSetEnabled: (w: Webhook, enabled: boolean) => void;
  onTest: (w: Webhook) => void;
}

export function WebhookDetailDrawer({ webhook, onClose, canManage, actions }: { webhook: Webhook | null; onClose: () => void; canManage: boolean; actions: DetailActions }) {
  const { t, tx } = useWebhooksT();
  const eventLabel = useEventLabel();
  const [deliveryId, setDeliveryId] = useState<string | null>(null);
  const now = useNow(60_000);
  const close = () => {
    setDeliveryId(null);
    onClose();
  };
  const state = webhook ? stateOf(webhook) : null;
  return (
    <Drawer open={!!webhook} onClose={close} title={webhook?.description || webhook?.url || ""} description={webhook?.description ? webhook.url : undefined} size="md">
      {webhook && state && (
        <DrawerBody className="flex flex-col gap-6">
          {deliveryId ? (
            <DeliveryView id={deliveryId} webhook={webhook} canManage={canManage} onBack={() => setDeliveryId(null)} />
          ) : (
            <>
              <div className="flex flex-wrap items-center gap-2">
                <StatusLabel tone={stateTone(state)}>{tx(`state.${state}`)}</StatusLabel>
                {state === "failing" && webhook.failing_since && <span className="text-[12.5px] text-ink-4">{t("detail.failingSince", { date: formatDateTime(webhook.failing_since) })}</span>}
              </div>
              {canManage && isLive(webhook) && (
                <div className="flex flex-wrap gap-2">
                  <Button onClick={() => actions.onEdit(webhook)}>{t("actions.edit")}</Button>
                  {webhook.status === "active" ? <Button onClick={() => actions.onSetEnabled(webhook, false)}>{t("actions.disable")}</Button> : <Button onClick={() => actions.onSetEnabled(webhook, true)}>{t("actions.enable")}</Button>}
                  {canSend(webhook) && <Button onClick={() => actions.onTest(webhook)}>{t("actions.test")}</Button>}
                  <Button onClick={() => actions.onRotate(webhook)}>{t("actions.rotate")}</Button>
                  <Button variant="danger" onClick={() => actions.onArchive(webhook)}>
                    {t("actions.archive")}
                  </Button>
                </div>
              )}
              <section aria-label={t("detail.facts")}>
                <KeyValueList
                  items={[
                    { key: "url", label: t("col.url"), value: <bdi className="break-all">{webhook.url}</bdi>, mono: true, wide: true },
                    { key: "description", label: t("detail.description"), value: webhook.description || t("values.noDescription"), wide: true },
                    { key: "acts_as", label: t("col.actsAs"), value: webhook.acts_as.label || t("values.roleUnknown") },
                    { key: "secret", label: t("detail.secret"), value: webhook.secret_hint, mono: true },
                    ...(webhook.previous_secret_expires_at && new Date(webhook.previous_secret_expires_at).getTime() > now ? [{ key: "old", label: t("detail.secret"), value: t("detail.oldSecretUntil", { date: formatDateTime(webhook.previous_secret_expires_at) }), wide: true }] : []),
                    { key: "success", label: t("col.lastSuccess"), value: webhook.last_success_at ? formatDateTime(webhook.last_success_at) : t("values.never") },
                    { key: "failure", label: t("col.lastFailure"), value: webhook.last_failure_at ? formatDateTime(webhook.last_failure_at) : t("values.never") },
                    { key: "failures", label: t("detail.failures"), value: String(webhook.consecutive_failures) },
                    { key: "created", label: t("detail.created"), value: formatDate(webhook.created_at, DATE_Y) },
                  ]}
                />
              </section>
              <section aria-labelledby="webhook-events-h" className="flex min-w-0 flex-col gap-2">
                <h3 id="webhook-events-h" className="m-0 text-[14px] font-semibold text-ink">
                  {t("detail.eventsTitle")}
                </h3>
                <ul className="m-0 flex list-none flex-col gap-1 p-0 text-[13px]">
                  {webhook.event_types.map((e) => (
                    <li key={e} className="min-w-0">
                      <span className="text-ink-2">{eventLabel(e)}</span> <span className="mono text-[12px] text-ink-4">{e}</span>
                    </li>
                  ))}
                </ul>
              </section>
              <DeliveryLog id={webhook.id} onOpen={(d) => setDeliveryId(d.id)} />
            </>
          )}
        </DrawerBody>
      )}
    </Drawer>
  );
}

function DeliveryLog({ id, onOpen }: { id: string; onOpen: (d: WebhookDelivery) => void }) {
  const { t, tx } = useWebhooksT();
  const [status, setStatus] = useState<WebhookDeliveryStatus | "">("");
  const log = useWebhookDeliveries(id, status || null);
  const options = [{ value: "", label: t("detail.allStatuses") }, ...DELIVERY_STATUSES.map((s) => ({ value: s, label: tx(`status.${s}`) }))];
  return (
    <section aria-labelledby="webhook-log-h" className="flex min-w-0 flex-col gap-2">
      <div className="flex flex-wrap items-end justify-between gap-2">
        <h3 id="webhook-log-h" className="m-0 text-[14px] font-semibold text-ink">
          {t("detail.deliveries")}
        </h3>
        <div className="w-48">
          <Select label={t("detail.statusFilter")} value={status} onChange={(v) => setStatus(v as WebhookDeliveryStatus | "")} options={options} size="sm" />
        </div>
      </div>
      {log.query.error ? (
        <ErrorPanel error={log.query.error} onRetry={() => log.query.refetch()} compact />
      ) : log.query.isPending ? (
        <div aria-busy="true" className="skeleton h-24 rounded-card" />
      ) : !log.items.length ? (
        <p className="m-0 text-[13px] text-ink-4">{t("detail.deliveriesEmpty")}</p>
      ) : (
        <>
          <div className="min-w-0 overflow-x-auto rounded-card border border-hairline">
            <table aria-label={t("detail.deliveriesLabel")} className="w-full min-w-[520px] border-collapse text-[12.5px]">
              <thead className="bg-subtle text-start text-ink-4">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.time")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.event")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.status")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.attempts")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.response")}</th>
                </tr>
              </thead>
              <tbody>
                {log.items.map((d) => (
                  <tr key={d.id} className="border-t border-line-soft">
                    <td className="whitespace-nowrap px-3 py-2 text-ink-3">{formatDateTime(d.created_at)}</td>
                    <td className="px-3 py-2">
                      <button type="button" className="mono inline-flex items-center text-start text-action hover:underline max-md:min-h-11" aria-label={t("detail.open", { event: d.event_type })} onClick={() => onOpen(d)}>
                        {d.event_type}
                      </button>
                      {d.source !== "event" && <span className="ms-2 text-ink-4">{tx(`source.${d.source}`)}</span>}
                    </td>
                    <td className="px-3 py-2">
                      <StatusLabel tone={deliveryTone(d.status)}>{tx(`status.${d.status}`)}</StatusLabel>
                      {d.status === "retrying" && d.next_attempt_at && <div className="mt-0.5 text-[11.5px] text-ink-4">{t("detail.nextRetry", { date: formatDateTime(d.next_attempt_at) })}</div>}
                    </td>
                    <td className="px-3 py-2 text-ink-3">{d.attempts}</td>
                    <td className="px-3 py-2 text-ink-3">
                      <bdi>{[d.last_status_code, d.last_error && d.last_error !== `HTTP ${d.last_status_code}` ? d.last_error : null].filter(Boolean).join(" · ")}</bdi>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {log.hasMore && (
            <Button size="sm" className="self-start" loading={log.isLoadingMore} onClick={() => void log.loadMore()}>
              {t("detail.loadMore")}
            </Button>
          )}
        </>
      )}
    </section>
  );
}

function DeliveryView({ id, webhook, canManage, onBack }: { id: string; webhook: Webhook; canManage: boolean; onBack: () => void }) {
  const { t, tx } = useWebhooksT();
  const run = useRun();
  const q = useWebhookDelivery(id);
  const redeliver = useRedeliverWebhook();
  const d = q.data;
  return (
    <section aria-labelledby="webhook-delivery-h" className="flex min-w-0 flex-col gap-4">
      <Button size="sm" variant="ghost" className="self-start" onClick={onBack}>
        {t("delivery.back")}
      </Button>
      {q.error ? (
        <ErrorPanel error={q.error} onRetry={() => q.refetch()} compact />
      ) : !d ? (
        <div aria-busy="true" className="skeleton h-40 rounded-card" />
      ) : (
        <>
          <div className="flex flex-wrap items-center gap-2">
            <h3 id="webhook-delivery-h" className="m-0 text-[14px] font-semibold text-ink">
              <span className="mono">{d.event_type}</span>
            </h3>
            <StatusLabel tone={deliveryTone(d.status)}>{tx(`status.${d.status}`)}</StatusLabel>
            <span className="text-[12.5px] text-ink-4">{tx(`source.${d.source}`)}</span>
            <span className="text-[12.5px] text-ink-4">{t("detail.attemptsCount", { count: d.attempts })}</span>
          </div>
          <p className="m-0 text-[12.5px] text-ink-4">
            {formatDateTime(d.created_at)}
            {d.delivered_at && <> · {t("delivery.deliveredAt", { date: formatDateTime(d.delivered_at) })}</>}
            {d.status === "retrying" && d.next_attempt_at && <> · {t("detail.nextRetry", { date: formatDateTime(d.next_attempt_at) })}</>}
            {d.redelivery_of_id && <> · {t("delivery.redeliveryOf")}</>}
          </p>
          {canManage && canSend(webhook) && (
            <div className="flex flex-wrap items-center gap-2">
              <Button loading={redeliver.isPending} onClick={() => void run(() => redeliver.redeliver(d.id), { success: t("toast.redelivered") })}>
                {t("delivery.redeliver")}
              </Button>
              <span className="text-[12.5px] text-ink-4">{t("delivery.redeliverHelp")}</span>
            </div>
          )}
          <div className="flex min-w-0 flex-col gap-1.5">
            <h4 id="webhook-payload-h" className="m-0 text-[13px] font-semibold text-ink-2">
              {t("delivery.payload")}
            </h4>
            {/* Payload JSON as text in a code block: React escapes it; never rendered as HTML. */}
            <pre aria-labelledby="webhook-payload-h" data-payload="" className="mono m-0 max-h-80 min-w-0 overflow-auto whitespace-pre rounded-control border border-hairline bg-subtle p-3 text-[12px] text-ink-2">
              {payloadText(d.payload)}
            </pre>
          </div>
          <div className="flex min-w-0 flex-col gap-1.5">
            <h4 className="m-0 text-[13px] font-semibold text-ink-2">{t("delivery.attempts")}</h4>
            {!d.attempt_log.length ? (
              <p className="m-0 text-[13px] text-ink-4">{t("delivery.attemptsEmpty")}</p>
            ) : (
              <div className="min-w-0 overflow-x-auto rounded-card border border-hairline">
                <table aria-label={t("delivery.attempts")} className="w-full min-w-[480px] border-collapse text-[12.5px]">
                  <thead className="bg-subtle text-ink-4">
                    <tr>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t("delivery.col.no")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t("delivery.col.time")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t("delivery.col.result")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t("delivery.col.duration")}</th>
                      <th scope="col" className="px-3 py-2 text-start font-medium">{t("delivery.col.response")}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {d.attempt_log.map((a) => (
                      <tr key={a.attempt_no} className="border-t border-line-soft">
                        <td className="px-3 py-2 text-ink-3">{a.attempt_no}</td>
                        <td className="whitespace-nowrap px-3 py-2 text-ink-3">{formatDateTime(a.created_at)}</td>
                        <td className="px-3 py-2">
                          <StatusLabel tone={a.succeeded ? "ok" : "block"}>{a.succeeded ? t("delivery.ok") : t("delivery.failed")}</StatusLabel>
                          <span className="ms-2 text-ink-3">{[a.status_code, a.error && a.error !== `HTTP ${a.status_code}` ? a.error : null].filter(Boolean).join(" · ")}</span>
                        </td>
                        <td className="px-3 py-2 text-ink-3">{a.duration_ms != null ? t("delivery.durationMs", { ms: formatNumber(a.duration_ms) }) : ""}</td>
                        <td className="mono px-3 py-2 text-ink-3">
                          <bdi className="break-all">{a.response_excerpt ?? ""}</bdi>
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            )}
          </div>
        </>
      )}
    </section>
  );
}
