"use client";

// SET-19: one key's facts, its actions and its request log (`list_api_key_requests`, newest first, paged).
import { canEdit, canRevoke, canRotate, outcomeTone, stateTone, type ApiKey } from "@/lib/api/api-keys";
import { useApiKeyRequests } from "@/lib/api/api-keys/hooks";
import { formatDate, formatDateTime, formatRelative } from "@/lib/format";
import { ErrorPanel } from "@/components/patterns";
import { Button, Drawer, KeyValueList } from "@/components/ui";
import { DATE_Y, DrawerBody, StatusLabel } from "../kit";
import { MemberName, useApiKeysT, useScopeLabel } from "./shared";

export function KeyDetailDrawer({
  apiKey,
  onClose,
  canManage,
  onEdit,
  onRotate,
  onRevoke,
}: {
  apiKey: ApiKey | null;
  onClose: () => void;
  canManage: boolean;
  onEdit: (k: ApiKey) => void;
  onRotate: (k: ApiKey) => void;
  onRevoke: (k: ApiKey) => void;
}) {
  const { t, tx } = useApiKeysT();
  const scopeLabel = useScopeLabel();
  return (
    <Drawer open={!!apiKey} onClose={onClose} title={apiKey?.name ?? ""} description={apiKey?.hint} size="md">
      {apiKey && (
        <DrawerBody className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusLabel tone={stateTone(apiKey.state)}>{tx(`state.${apiKey.state}`)}</StatusLabel>
            {apiKey.state === "rotating" && apiKey.expires_at && <span className="text-[12.5px] text-ink-4">{t("detail.rotatingUntil", { date: formatDateTime(apiKey.expires_at) })}</span>}
          </div>
          {canManage && (
            <div className="flex flex-wrap gap-2">
              {canEdit(apiKey) && <Button onClick={() => onEdit(apiKey)}>{t("actions.edit")}</Button>}
              {canRotate(apiKey) && <Button onClick={() => onRotate(apiKey)}>{t("actions.rotate")}</Button>}
              {canRevoke(apiKey) && (
                <Button variant="danger" onClick={() => onRevoke(apiKey)}>
                  {t("actions.revoke")}
                </Button>
              )}
            </div>
          )}
          <section aria-label={t("detail.facts")}>
            <KeyValueList
              items={[
                { key: "key_id", label: t("col.keyId"), value: apiKey.key_id, mono: true },
                { key: "member", label: t("col.member"), value: <MemberName member={apiKey.member} /> },
                { key: "scopes", label: t("col.scopes"), value: apiKey.scopes.map(scopeLabel).join("; "), wide: true },
                { key: "ips", label: t("detail.ipAllowlist"), value: apiKey.ip_allowlist.length ? apiKey.ip_allowlist.join(", ") : t("values.anyIp"), mono: apiKey.ip_allowlist.length > 0 },
                { key: "rate", label: t("detail.rateLimit"), value: t("values.perMinute", { count: apiKey.rate_limit_per_minute }) },
                { key: "last", label: t("col.lastUsed"), value: apiKey.last_used_at ? formatRelative(apiKey.last_used_at) : t("values.neverUsed") },
                { key: "last_ip", label: t("detail.lastUsedFrom"), value: apiKey.last_used_ip, mono: true },
                { key: "expires", label: t("col.expires"), value: apiKey.expires_at ? formatDate(apiKey.expires_at, DATE_Y) : t("values.never") },
                { key: "created", label: t("detail.created"), value: formatDate(apiKey.created_at, DATE_Y) },
              ]}
            />
          </section>
          <RequestLog id={apiKey.id} />
        </DrawerBody>
      )}
    </Drawer>
  );
}

function RequestLog({ id }: { id: string }) {
  const { t, tx } = useApiKeysT();
  const log = useApiKeyRequests(id);
  return (
    <section aria-labelledby="api-key-log-h" className="flex min-w-0 flex-col gap-2">
      <h3 id="api-key-log-h" className="m-0 text-[14px] font-semibold text-ink">
        {t("detail.log")}
      </h3>
      {log.query.error ? (
        <ErrorPanel error={log.query.error} onRetry={() => log.query.refetch()} compact />
      ) : log.query.isPending ? (
        <div aria-busy="true" className="skeleton h-24 rounded-card" />
      ) : !log.items.length ? (
        <p className="m-0 text-[13px] text-ink-4">{t("detail.logEmpty")}</p>
      ) : (
        <>
          <div className="min-w-0 overflow-x-auto rounded-card border border-hairline">
            <table className="w-full min-w-[480px] border-collapse text-[12.5px]">
              <thead className="bg-subtle text-start text-ink-4">
                <tr>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.time")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.request")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.outcome")}</th>
                  <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.col.ip")}</th>
                </tr>
              </thead>
              <tbody>
                {log.items.map((r) => (
                  <tr key={r.id} className="border-t border-line-soft">
                    <td className="whitespace-nowrap px-3 py-2 text-ink-3">{formatDateTime(r.created_at)}</td>
                    <td className="mono px-3 py-2 text-ink-2">
                      <bdi>
                        {r.method} {r.path}
                      </bdi>
                    </td>
                    <td className="px-3 py-2">
                      <StatusLabel tone={outcomeTone(r.outcome)}>{tx(`outcome.${r.outcome}`)}</StatusLabel>
                    </td>
                    <td className="mono px-3 py-2 text-ink-3">{r.ip ?? ""}</td>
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
