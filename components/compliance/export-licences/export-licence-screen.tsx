"use client";

// ECL-02 Export licence: balances, validity, permitted countries and end users, drawdowns, end-user statements.
import { useShipment } from "@/lib/api/shipments/hooks";
import { useState, type ReactNode } from "react";
import { ErrorPanel, RecordPage } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import {
  Button,
  ConfirmDialog,
  DateInput,
  Dialog,
  EmptyState,
  FileDrop,
  Flag,
  IconFile,
  IconPlus,
  IconTrash,
  PartyPicker,
  Pill,
  Ring,
  Skeleton,
  countryName,
  useToast,
} from "@/components/ui";
import {
  ACCEPTED_TYPES,
  MAX_FILE_BYTES,
  uploadForm,
  useUploadFile,
} from "@/lib/api/files";
import {
  balancePct,
  balanceTone,
  useCreateEndUserStatement,
  useDeleteEndUserStatement,
  useEndUserStatements,
  useExportLicence,
  type Drawdown,
  type EndUserStatement,
  type ExportLicence,
} from "@/lib/api/export-controls";
import { etagOf } from "@/lib/api/core/etag";
import { useOpMutation } from "@/lib/api/core/hooks";
import { isConflictError } from "@/lib/api/core/errors";
import { getApiMode } from "@/lib/api/core/config";
import { useParty } from "@/lib/api/parties/hooks";
import { formatDate } from "@/lib/format";
import { useErrorText } from "@/lib/i18n/errors";
import { usePermission } from "@/lib/permissions";
import { cn } from "@/lib/cn";
import { StatusPill, capText, useRegimeName, useRisk } from "./shared";

const day = (d: string) =>
  formatDate(
    `${d.slice(0, 10)}T00:00:00Z`,
    { day: "numeric", month: "short", year: "numeric" },
    "UTC",
  );

export function ExportLicenceScreen({ id }: { id: string }) {
  const t = useRisk();
  const q = useExportLicence(id);
  const statements = useEndUserStatements(id);
  const regimeName = useRegimeName();
  const canWrite = usePermission("trade:write");
  const [adding, setAdding] = useState(false);
  const l = q.data;
  useBreadcrumb(l ? l.number : null);

  const validity = l
    ? l.valid_to
      ? `${l.valid_from ? day(l.valid_from) : "…"} – ${day(l.valid_to)}`
      : t("exportLicences.openEnded")
    : "";
  return (
    <>
      <RecordPage
        screen="ECL-02"
        noun={t("exportLicences.noun")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => void q.refetch()}
        back={{
          label: t("exportLicences.title"),
          href: "/compliance/export-licences",
        }}
        header={{
          ref: l?.number ?? "",
          title: l ? `${regimeName(l.regime)} · ${l.authority}` : "",
          status: l ? <StatusPill status={l.status} /> : null,
          facts: l
            ? [
                {
                  label: t("exportLicences.kindLabel"),
                  value:
                    t(`exportLicences.kind.${l.kind}`) +
                    (l.general_name ? ` · ${l.general_name}` : ""),
                },
                { label: t("exportLicences.validity"), value: validity },
                {
                  label: t("exportLicences.valueLeft"),
                  value:
                    l.value_balance != null
                      ? capText(l.value_balance, l.currency)
                      : t("exportLicences.noCap"),
                },
                {
                  label: t("exportLicences.quantityLeft"),
                  value:
                    l.quantity_balance != null
                      ? capText(l.quantity_balance, null, l.quantity_unit)
                      : t("exportLicences.noCap"),
                },
              ]
            : [],
          primary:
            l && canWrite
              ? {
                  label: t("exportLicences.statement.add"),
                  onClick: () => setAdding(true),
                }
              : null,
        }}
        tabs={
          l
            ? [
                {
                  id: "overview",
                  label: t("exportLicences.tabs.overview"),
                  content: <Overview l={l} />,
                },
                {
                  id: "drawdowns",
                  label: t("exportLicences.tabs.drawdowns"),
                  count: l.drawdowns.length,
                  content: <Drawdowns l={l} />,
                },
                {
                  id: "statements",
                  label: t("exportLicences.tabs.statements"),
                  count: statements.data?.items.length ?? null,
                  content: (
                    <Statements
                      licenceId={l.id}
                      q={statements}
                      canWrite={canWrite}
                      onAdd={() => setAdding(true)}
                    />
                  ),
                },
              ]
            : []
        }
      />
      {l && adding && (
        <AddStatementDialog licence={l} onClose={() => setAdding(false)} />
      )}
    </>
  );
}

function LinkEndUser({ licence, index, close }: { licence: ExportLicence; index: number; close: () => void }) {
  const t = useRisk();
  const errorText = useErrorText();
  const [id,setId] = useState("");
  const party = useParty(id || null);
  const update = useOpMutation("update_export_licence", {invalidate:[["export-licences"]]});
  const saved = licence.end_users[index];
  const normalize = (value:unknown) => String(value ?? "").trim().toLowerCase();
  const p = party.data;
  const matches = p && p.id === id && !!normalize(saved.name) &&
    [p.legal_name,p.display_name].some(name=>normalize(name)===normalize(saved.name)) &&
    (!saved.country || p.country === saved.country);
  const conflict = isConflictError(update.error);
  function save() {
    if (!matches || !p || conflict || update.isPending) return;
    const end_users = licence.end_users.map((row,i)=>{
      if (typeof row.name !== "string") throw Error("Invalid licence end user");
      return {
        ...row, name:row.name,
        ...(index===i ? {party_id:p.id,country:p.country} : {}),
      };
    });
    update.mutate({path:{licence_id:licence.id}, ifMatch:etagOf(licence), body:{end_users}}, {onSuccess:close});
  }
  return <Dialog open onClose={close} dismissible={!update.isPending} title={t("exportLicences.linkExisting")}
    footer={<>
      <Button disabled={update.isPending} onClick={close}>{t("exportLicences.statement.cancel")}</Button>
      {conflict ? <Button onClick={()=>window.location.reload()}>{t("exportLicences.reloadLicence")}</Button> :
      <Button variant="primary" loading={update.isPending} disabled={!matches} onClick={save}>{t("exportLicences.saveLicence")}</Button>}
    </>}>
    <p>{String(saved.name)} · {String(saved.country ?? "")}</p>
    <PartyPicker label={t("exportLicences.linkedParty")} allowCreate={false} value={id} onChange={setId} disabled={update.isPending || conflict}/>
    <p>{t("exportLicences.matchParty")}</p>
    {party.error && <ErrorPanel error={party.error} onRetry={()=>void party.refetch()}/>}
    {update.error && <p role="alert">{conflict?t("exportLicences.changed"):errorText(update.error)}</p>}
  </Dialog>;
}

function Overview({ l }: { l: ExportLicence }) {
  const t = useRisk();
  const canWrite = usePermission("trade:write");
  const [linking,setLinking] = useState<{licence:ExportLicence;index:number}|null>(null);
  const valuePct = balancePct(l.value_cap, l.value_balance);
  const qtyPct = balancePct(l.quantity_cap, l.quantity_balance);
  return (
    <div className="flex flex-col gap-4">
      <section
        aria-label={t("exportLicences.balances")}
        className="grid gap-4 rounded-card border border-hairline bg-panel p-4 sm:grid-cols-2 md:p-5"
      >
        <BalanceRing
          label={t("exportLicences.valueLeft")}
          pct={valuePct}
          left={capText(l.value_balance, l.currency)}
          cap={capText(l.value_cap, l.currency)}
        />
        <BalanceRing
          label={t("exportLicences.quantityLeft")}
          pct={qtyPct}
          left={capText(l.quantity_balance, null, l.quantity_unit)}
          cap={capText(l.quantity_cap, null, l.quantity_unit)}
        />
      </section>
      <div className="grid gap-4 md:grid-cols-2">
        <Panel title={t("exportLicences.countries")}>
          {l.countries.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-4">
              {t("exportLicences.anyCountry")}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-wrap gap-2 p-0">
              {l.countries.map((c) => (
                <li
                  key={c}
                  className="inline-flex items-center gap-1.5 rounded-full border border-line-soft px-2.5 py-1 text-[12.5px]"
                >
                  <Flag country={c} size={14} />
                  {countryName(c)}
                </li>
              ))}
            </ul>
          )}
        </Panel>
        {l.document_id && (
          <a className="hit-y flex items-center gap-2 text-action underline" href={`/documents/${encodeURIComponent(l.document_id)}`}>
            <IconFile size={16} />
            {t("exportLicences.openDocument")}
          </a>
        )}
        {l.items.length > 0 && (
          <Panel title={t("exportLicences.permittedItems")}>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {l.items.map((item, i) => (
                <li key={i} className="flex flex-wrap gap-2 text-[13px] [overflow-wrap:anywhere]">
                  {typeof item.code === "string" && <bdi className="mono">{item.code}</bdi>}
                  {typeof item.product_id === "string" && (
                    <a className="text-action underline" href={`/products/${encodeURIComponent(item.product_id)}`}>
                      <bdi>{item.product_id}</bdi>
                    </a>
                  )}
                </li>
              ))}
            </ul>
          </Panel>
        )}
        {canWrite && linking && <LinkEndUser {...linking} close={()=>setLinking(null)}/>}
        <Panel title={t("exportLicences.endUsers")}>
          {l.end_users.length === 0 ? (
            <p className="m-0 text-[13px] text-ink-4">
              {t("exportLicences.anyEndUser")}
            </p>
          ) : (
            <ul className="m-0 flex list-none flex-col gap-1.5 p-0">
              {l.end_users.map((u, i) => (
                <li key={i} className="flex items-center gap-2 text-[13px]">
                  {typeof u.country === "string" && (
                    <Flag country={u.country} size={14} />
                  )}
                  {typeof u.party_id === "string" ? (
                    <a className="text-action underline" href={`/parties/${encodeURIComponent(u.party_id)}`}>{String(u.name ?? "")}</a>
                  ) : <><span>{String(u.name ?? "")}</span>
                    {canWrite && !l.archived_at && getApiMode()!=="mock" && l.end_users.every(row=>typeof row.name==="string") &&
                      <Button size="sm" onClick={()=>setLinking({licence:l,index:i})}>{t("exportLicences.linkExisting")}</Button>}
                  </>}
                </li>
              ))}
            </ul>
          )}
        </Panel>
      </div>
    </div>
  );
}

function Panel({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="flex min-w-0 flex-col gap-3 rounded-card border border-hairline bg-panel p-4 md:p-5">
      <h2 className="m-0 text-[14px] font-semibold text-ink">{title}</h2>
      {children}
    </section>
  );
}

function BalanceRing({
  label,
  pct,
  left,
  cap,
}: {
  label: string;
  pct: number | null;
  left: string | null;
  cap: string | null;
}) {
  const t = useRisk();
  return (
    <div className="flex items-center gap-4" data-balance={label}>
      {pct === null ? (
        <span
          aria-hidden="true"
          className="flex size-[76px] items-center justify-center rounded-full border border-dashed border-line text-[12px] text-ink-4"
        >
          ∞
        </span>
      ) : (
        <Ring
          pct={pct}
          tone={balanceTone(pct)}
          label={t("exportLicences.balanceLabel", { what: label, pct })}
        />
      )}
      <div className="flex min-w-0 flex-col gap-0.5">
        <span className="text-[12px] text-ink-4">{label}</span>
        {left === null ? (
          <span className="text-[14px] text-ink-3">
            {t("exportLicences.noCap")}
          </span>
        ) : (
          <span className="tabular-nums text-[16px] font-semibold text-ink">
            {left}
          </span>
        )}
        {cap && (
          <span className="text-[12px] text-ink-4">
            {t("exportLicences.ofCap", { cap })}
          </span>
        )}
      </div>
    </div>
  );
}

function DrawdownShipment({ entry }: { entry: Drawdown }) {
  const t = useRisk();
  const shipment = useShipment(entry.shipment_id);
  return (
    <a className="hit-y block text-action underline" href={`/shipments/${encodeURIComponent(entry.shipment_id)}`}>
      {t(entry.source === "clearance" ? "exportLicences.drawdown.clearance" : "exportLicences.drawdown.manual")} · <bdi>{shipment.data?.ref ?? entry.shipment_id}</bdi>
    </a>
  );
}

function Drawdowns({ l }: { l: ExportLicence }) {
  const t = useRisk();
  if (l.drawdowns.length === 0) {
    return (
      <EmptyState drawing="doc" title={t("exportLicences.drawdown.emptyTitle")}>
        {t("exportLicences.drawdown.emptyBody")}
      </EmptyState>
    );
  }
  return (
    <div className="overflow-x-auto rounded-card border border-hairline bg-panel">
      <table className="w-full min-w-[34rem] border-collapse text-[13px]">
        <caption className="sr-only">
          {t("exportLicences.drawdown.caption")}
        </caption>
        <thead>
          <tr className="border-b border-line-soft text-start text-[12px] text-ink-4">
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {t("exportLicences.drawdown.date")}
            </th>
            <th scope="col" className="px-4 py-2 text-start font-medium">
              {t("exportLicences.drawdown.note")}
            </th>
            <th scope="col" className="px-4 py-2 text-end font-medium">
              {t("exportLicences.drawdown.value")}
            </th>
            <th scope="col" className="px-4 py-2 text-end font-medium">
              {t("exportLicences.drawdown.quantity")}
            </th>
          </tr>
        </thead>
        <tbody>
          {l.drawdowns.map((d: Drawdown) => (
            <tr
              key={d.id}
              className={cn(
                "border-b border-line-soft last:border-0",
                d.reversed_at && "text-ink-4 line-through decoration-ink-6",
              )}
            >
              <td className="px-4 py-2.5">{day(d.created_at)}</td>
              <td className="px-4 py-2.5">
                <DrawdownShipment entry={d} />
                {d.note}
                {d.reversed_at && (
                  <span className="block text-[12px] no-underline">
                    {t("exportLicences.drawdown.reversed", {
                      reason: d.reversal_reason ?? "",
                    })}
                  </span>
                )}
              </td>
              <td className="px-4 py-2.5 text-end tabular-nums">
                {capText(d.value, d.currency) ?? ""}
              </td>
              <td className="px-4 py-2.5 text-end tabular-nums">
                {capText(d.quantity, null, l.quantity_unit) ?? ""}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}

function PartyName({ id }: { id: string }) {
  const p = useParty(id);
  if (!p.data) return <Skeleton className="h-4 w-32" />;
  return <>{p.data.display_name ?? p.data.legal_name}</>;
}

function Statements({
  licenceId,
  q,
  canWrite,
  onAdd,
}: {
  licenceId: string;
  q: ReturnType<typeof useEndUserStatements>;
  canWrite: boolean;
  onAdd: () => void;
}) {
  const t = useRisk();
  const toast = useToast();
  const errorText = useErrorText();
  const remove = useDeleteEndUserStatement();
  const [removing, setRemoving] = useState<EndUserStatement | null>(null);
  const today = new Date().toISOString().slice(0, 10);
  if (q.error)
    return <ErrorPanel error={q.error} onRetry={() => void q.refetch()} />;
  if (q.isLoading) return <Skeleton className="h-24 w-full" />;
  const items = q.data?.items ?? [];
  if (items.length === 0) {
    return (
      <EmptyState
        drawing="doc"
        title={t("exportLicences.statement.emptyTitle")}
        action={
          canWrite ? (
            <Button
              size="sm"
              variant="secondary"
              icon={<IconPlus size={14} />}
              onClick={onAdd}
            >
              {t("exportLicences.statement.add")}
            </Button>
          ) : undefined
        }
      >
        {t("exportLicences.statement.emptyBody")}
      </EmptyState>
    );
  }
  return (
    <>
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-hairline bg-panel p-0">
        {items.map((s: EndUserStatement) => (
          <li
            key={s.id}
            className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 md:px-5"
          >
            <span className="flex min-w-0 items-center gap-3">
              <span
                aria-hidden="true"
                className="flex size-9 shrink-0 items-center justify-center rounded-control bg-subtle text-ink-3"
              >
                <IconFile size={16} />
              </span>
              <span className="flex min-w-0 flex-col">
                <span className="truncate text-[13.5px] font-medium text-ink">
                  <PartyName id={s.party_id} />
                </span>
                <span className="truncate text-[12px] text-ink-4">
                  {[
                    t("exportLicences.statement.document"),
                    s.signed_on
                      ? t("exportLicences.statement.signed", {
                          date: day(s.signed_on),
                        })
                      : null,
                    s.valid_to
                      ? t("exportLicences.statement.until", {
                          date: day(s.valid_to),
                        })
                      : null,
                  ]
                    .filter(Boolean)
                    .join(" · ")}
                </span>
              </span>
            </span>
            <span className="flex items-center gap-2">
              {s.valid_to && s.valid_to < today && (
                <Pill tone="block">
                  {t("exportLicences.statement.expired")}
                </Pill>
              )}
              {canWrite && (
                <Button
                  size="sm"
                  variant="ghost"
                  icon={<IconTrash size={14} />}
                  onClick={() => setRemoving(s)}
                >
                  {t("exportLicences.statement.remove")}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      {removing && (
        <ConfirmDialog
          open
          onClose={() => setRemoving(null)}
          title={t("exportLicences.statement.removeTitle")}
          confirmLabel={t("exportLicences.statement.removeConfirm")}
          tone="danger"
          busy={remove.isPending}
          onConfirm={async () => {
            try {
              await remove.mutateAsync({
                path: { licence_id: licenceId, statement_id: removing.id },
              });
              toast(t("exportLicences.statement.removed"), { tone: "ok" });
              setRemoving(null);
            } catch (err) {
              toast(errorText(err), { tone: "block" });
            }
          }}
        >
          {t("exportLicences.statement.removeBody")}
        </ConfirmDialog>
      )}
    </>
  );
}

function AddStatementDialog({
  licence,
  onClose,
}: {
  licence: ExportLicence;
  onClose: () => void;
}) {
  const t = useRisk();
  const toast = useToast();
  const errorText = useErrorText();
  const upload = useUploadFile();
  const create = useCreateEndUserStatement();
  const [party, setParty] = useState("");
  const [signedOn, setSignedOn] = useState<string | null>(null);
  const [validTo, setValidTo] = useState<string | null>(null);
  const [file, setFile] = useState<File | null>(null);
  const [submitted, setSubmitted] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const busy = upload.isPending || create.isPending;

  const save = async () => {
    setSubmitted(true);
    setError(null);
    if (!party || !file) return;
    try {
      // The statement is stored as a document on the end user's record, then attached to the licence.
      const up = (await upload.mutateAsync({
        form: uploadForm(
          { type: "party", id: party },
          file,
          t("exportLicences.statement.uploadLabel", { number: licence.number }),
        ),
      } as never)) as { document_id: string };
      await create.mutateAsync({
        path: { licence_id: licence.id },
        body: {
          party_id: party,
          document_id: up.document_id,
          signed_on: signedOn,
          valid_to: validTo,
        },
      });
      toast(t("exportLicences.statement.added"), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!busy}
      title={t("exportLicences.statement.title")}
      description={t("exportLicences.statement.hint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={busy}>
            {t("exportLicences.statement.cancel")}
          </Button>
          <Button variant="primary" loading={busy} onClick={() => void save()}>
            {t("exportLicences.statement.save")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        <PartyPicker
          label={t("exportLicences.statement.party")}
          value={party}
          onChange={setParty}
          allowCreate={false}
          error={
            submitted && !party
              ? t("exportLicences.statement.partyRequired")
              : undefined
          }
        />
        <div className="grid gap-4 sm:grid-cols-2">
          <DateInput
            label={t("exportLicences.statement.signedOn")}
            value={signedOn}
            onChange={setSignedOn}
            optional
          />
          <DateInput
            label={t("exportLicences.statement.validTo")}
            value={validTo}
            onChange={setValidTo}
            optional
          />
        </div>
        <FileDrop
          onFiles={(fs) => setFile(fs[0] ?? null)}
          accept={ACCEPTED_TYPES.join(",")}
          multiple={false}
          maxSize={MAX_FILE_BYTES}
          title={file ? file.name : t("exportLicences.statement.drop")}
          hint={t("exportLicences.statement.dropHint")}
          compact
        />
        {submitted && !file && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {t("exportLicences.statement.fileRequired")}
          </p>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </div>
    </Dialog>
  );
}
