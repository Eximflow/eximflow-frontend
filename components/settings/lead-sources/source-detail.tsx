"use client";

// LEAD-01: one source's facts, its intake URL with a Copy button, its field mapping and its actions. The signing
// secret is never here (it is shown once, when made or rotated).
import { intakeUrl, isLive, stateOf, LEAD_FIELDS, type LeadSource } from "@/lib/api/lead-sources/logic";
import { formatDate, formatDateTime } from "@/lib/format";
import { useMembers } from "@/lib/api/members/hooks";
import { Button, Drawer, KeyValueList } from "@/components/ui";
import { DATE_Y, DrawerBody, StatusLabel } from "../kit";
import { CopyField, useKindLabel, useLeadT } from "./shared";

export interface DetailActions {
  onEdit: (s: LeadSource) => void;
  onRotate: (s: LeadSource) => void;
  onArchive: (s: LeadSource) => void;
  onSetEnabled: (s: LeadSource, enabled: boolean) => void;
  onCopied: () => void;
}

export function SourceDetailDrawer({ source, onClose, canManage, actions }: { source: LeadSource | null; onClose: () => void; canManage: boolean; actions: DetailActions }) {
  const { t } = useLeadT();
  const kindLabel = useKindLabel();
  const members = useMembers();
  const owner = source?.default_owner_id ? (members.data ?? []).find((m) => m.user_id === source.default_owner_id)?.full_name ?? null : null;
  const state = source ? stateOf(source) : null;
  return (
    <Drawer open={!!source} onClose={onClose} title={source?.name ?? ""} description={source ? kindLabel(source) : undefined} size="md">
      {source && state && (
        <DrawerBody className="flex flex-col gap-6">
          <div className="flex flex-wrap items-center gap-2">
            <StatusLabel tone={state === "active" ? "ok" : "neutral"}>{t(`state.${state}`)}</StatusLabel>
          </div>
          {canManage && isLive(source) && (
            <div className="flex flex-wrap gap-2">
              <Button onClick={() => actions.onEdit(source)}>{t("actions.edit")}</Button>
              <Button onClick={() => actions.onSetEnabled(source, !source.enabled)}>{source.enabled ? t("actions.disable") : t("actions.enable")}</Button>
              {source.auth_mode === "hmac" && <Button onClick={() => actions.onRotate(source)}>{t("actions.rotate")}</Button>}
              <Button variant="danger" onClick={() => actions.onArchive(source)}>
                {t("actions.archive")}
              </Button>
            </div>
          )}
          <section aria-label={t("detail.facts")} className="flex flex-col gap-4">
            {isLive(source) && (
              <div className="flex flex-col gap-1">
                <CopyField id="lead-detail-url" label={t("detail.intakeUrl")} value={intakeUrl(source)} copyLabel={t("detail.copy")} failedText={t("secret.copyFailed")} onCopied={actions.onCopied} />
                <p className="m-0 text-[12.5px] text-ink-4">{t("detail.intakeHelp")}</p>
              </div>
            )}
            <KeyValueList
              items={[
                { key: "auth", label: t("detail.authMode"), value: t(`form.auth.${source.auth_mode}`) },
                { key: "owner", label: t("detail.owner"), value: owner ?? (source.default_owner_id ? "" : t("values.unassigned")) },
                { key: "last", label: t("detail.lastLead"), value: source.last_lead_at ? formatDateTime(source.last_lead_at) : t("values.never") },
                { key: "created", label: t("detail.created"), value: formatDate(source.created_at, DATE_Y) },
              ]}
            />
            <p className="m-0 text-[12.5px] text-ink-4">{source.auth_mode === "hmac" ? t("detail.secretNote") : t("detail.tokenNote")}</p>
          </section>
          <section aria-labelledby="lead-map-h" className="flex min-w-0 flex-col gap-2">
            <h3 id="lead-map-h" className="m-0 text-[14px] font-semibold text-ink">
              {t("detail.mapping")}
            </h3>
            <div className="min-w-0 overflow-x-auto rounded-card border border-hairline">
              <table aria-label={t("detail.mapping")} className="w-full min-w-[320px] border-collapse text-[12.5px]">
                <thead className="bg-subtle text-ink-4">
                  <tr>
                    <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.ours")}</th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">{t("detail.theirs")}</th>
                  </tr>
                </thead>
                <tbody>
                  {LEAD_FIELDS.filter((f) => source.field_map[f]).map((f) => (
                    <tr key={f} className="border-t border-line-soft">
                      <td className="px-3 py-2 text-ink-2">{t(`field.${f}`)}</td>
                      <td className="mono px-3 py-2 text-ink-3">
                        <bdi className="break-all">{source.field_map[f]}</bdi>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
        </DrawerBody>
      )}
    </Drawer>
  );
}
