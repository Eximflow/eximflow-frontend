"use client";

// LIC-02 Licence record — import entitlement vs used; export obligation vs fulfilled; what is due next; closing. LIC-03 links tab.
import { useState } from "react";
import { RecordPage } from "@/components/patterns";
import { useBreadcrumb } from "@/components/shell/shell-context";
import { Button, Callout, ConfirmDialog, Pill, useToast } from "@/components/ui";
import { isOverEntitlement, licenceIsOpen, licenceObligationDone, licenceProgress, useDeleteLicenceLink, useLicence, useLicenceRelief, type Licence, type LicenceLink } from "@/lib/api/incentives";
import * as D from "@/lib/api/payments/decimal";
import { cn } from "@/lib/cn";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { Amount, Meter, StatusPill, useMoneyAccess, useMoneyT, useProceedsT, useWorkspaceDay } from "../shared";
import { DeclarationLinkDialog, LinkDialog, TransitionDialog } from "./licence-dialogs";
import { licenceTone, useNextDueText } from "./licences-screen";

type Acting = { kind: "link"; link: "import" | "export" } | { kind: "declaration" } | { kind: "transition"; to: "closure_applied" | "closed" } | null;

export function LicenceScreen({ id }: { id: string }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const q = useLicence(id);
  const l = q.data;
  const { canWrite } = useMoneyAccess();
  const { today } = useWorkspaceDay();
  const nextDueText = useNextDueText();
  const relief = useLicenceRelief(l);
  const [acting, setActing] = useState<Acting>(null);
  useBreadcrumb(l ? `${l.number} · ${l.programme_name}` : null);
  const p = l ? licenceProgress(l, today) : null;
  const allowed = l ? D.sum(l.items.map((i) => i.allowed_value)) : "0";
  const used = l ? D.sum(l.items.map((i) => i.used_value)) : "0";
  const open = !!l && licenceIsOpen(l);
  const canApply = !!l && open && l.status !== "closure_applied";
  const shown = !!l?.amounts_visible;

  return (
    <>
      <RecordPage
        screen="LIC-02"
        noun={t("licence.one")}
        loading={q.isLoading}
        error={q.error}
        onRetry={() => q.refetch()}
        back={{ label: t("licence.title"), href: "/licences" }}
        header={{
          ref: l?.number ?? "",
          title: l?.programme_name ?? "",
          status: l ? (
            <span className="flex flex-wrap items-center gap-1.5">
              <StatusPill tone={licenceTone(l.status)}>{tm(`licences.status.${l.status}`)}</StatusPill>
              {isOverEntitlement(l) && <Pill tone="warn">{tm("licences.overEntitlement")}</Pill>}
            </span>
          ) : null,
          facts:
            l && p
              ? [
                  { label: t("licence.importUsed"), value: shown ? `${p.importUsedPct}%` : <Amount amount={null} currency={l.currency} visible={false} /> },
                  { label: t("licence.eoFulfilled"), value: shown ? `${p.eoFulfilledPct}%` : <Amount amount={null} currency={l.currency} visible={false} /> },
                  { label: t("licence.eoRemaining"), value: <Amount amount={p.eoRemaining} currency={l.currency} visible={l.amounts_visible} /> },
                  {
                    label: t("licence.eoDue"),
                    value: (
                      <span className={cn(p.tone === "block" && "text-block-ink", p.tone === "warn" && "text-warn-ink")}>
                        {formatDate(l.eo_due_on, { day: "numeric", month: "short", year: "numeric" })}
                      </span>
                    ),
                  },
                  ...(nextDueText(l) ? [{ label: tm("licences.nextDueHeader"), value: nextDueText(l) }] : []),
                ]
              : [],
          primary:
            l && canWrite
              ? l.status === "closure_applied"
                ? { label: tm("licences.closure.close"), onClick: () => setActing({ kind: "transition", to: "closed" }) }
                : open
                  ? { label: t("licence.linkExport"), onClick: () => setActing({ kind: "link", link: "export" }) }
                  : null
              : null,
          secondary:
            l && canWrite
              ? [
                  ...(open
                    ? [
                        { label: t("licence.linkImport"), onClick: () => setActing({ kind: "link", link: "import" }), disabledReason: l.import_valid_until < today ? t("licence.importClosed") : null },
                        { label: tm("licences.fromDeclaration.title"), onClick: () => setActing({ kind: "declaration" }) },
                      ]
                    : []),
                  ...(canApply ? [{ label: tm("licences.closure.apply"), onClick: () => setActing({ kind: "transition" as const, to: "closure_applied" as const }) }] : []),
                ]
              : [],
        }}
        tabs={
          l
            ? [
                { id: "entitlement", label: t("licence.entitlement"), count: l.items.length, content: <Entitlement l={l} allowed={allowed} used={used} /> },
                { id: "obligation", label: t("licence.obligation"), content: <Obligation l={l} closing={relief?.closing ?? null} /> },
                { id: "links", label: t("licence.links"), count: l.links.length, content: <Links l={l} canWrite={canWrite && open} /> },
              ]
            : []
        }
        rail={
          l
            ? {
                deadlines: [
                  { id: "import", label: t("licence.importValidity"), at: `${l.import_valid_until}T23:59:00Z`, done: l.import_valid_until < today },
                  { id: "eo", label: t("licence.eoDue"), at: `${l.eo_due_on}T23:59:00Z`, done: licenceObligationDone(l) },
                  ...(l.closing_due_on ? [{ id: "closing", label: tm("licences.closingDue"), at: `${l.closing_due_on}T23:59:00Z`, done: l.status === "closed" }] : []),
                ],
              }
            : undefined
        }
      />
      {l && acting?.kind === "link" && <LinkDialog licence={l} kind={acting.link} onClose={() => setActing(null)} />}
      {l && acting?.kind === "declaration" && <DeclarationLinkDialog licence={l} onClose={() => setActing(null)} />}
      {l && acting?.kind === "transition" && <TransitionDialog licence={l} to={acting.to} onClose={() => setActing(null)} />}
    </>
  );
}

function Entitlement({ l, allowed, used }: { l: Licence; allowed: string; used: string }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  return (
    <div className="flex flex-col gap-3">
      <p className="m-0 text-[13px] text-ink-3">
        {t("licence.entitlementSummary")} <Amount amount={used} currency={l.currency} visible={l.amounts_visible} className="text-[13px] font-medium" /> {t("licence.of")}{" "}
        <Amount amount={allowed} currency={l.currency} visible={l.amounts_visible} className="text-[13px] font-medium" />
      </p>
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft bg-panel p-0">
        {l.items.map((i) => {
          const pct = i.allowed_value != null && D.isPositive(i.allowed_value) ? Number(D.share(i.used_value ?? "0", i.allowed_value, 1)) : null;
          return (
            <li key={i.id} className="grid gap-2 px-4 py-3 sm:grid-cols-[minmax(0,1fr)_minmax(17rem,22rem)] sm:items-center sm:gap-6">
              <span className="flex min-w-0 flex-col gap-0.5">
                <span className="flex items-center gap-2">
                  <span className="truncate text-[13.5px] font-medium">{i.description}</span>
                  {isOverEntitlement(i) && (
                    <Pill tone="warn" className="shrink-0">
                      {tm("licences.overEntitlement")}
                    </Pill>
                  )}
                </span>
                <span className="text-[12px] text-ink-4">
                  {i.hs_code && <span className="mono">{i.hs_code}</span>}
                  {i.allowed_quantity && ` · ${t("licence.qtyUsed", { used: i.used_quantity, allowed: i.allowed_quantity, unit: i.unit })}`}
                </span>
              </span>
              <span className="flex flex-col gap-1">
                <span className="flex flex-wrap items-baseline justify-between gap-x-2 text-[12.5px]">
                  <Amount amount={i.used_value} currency={l.currency} visible={l.amounts_visible} className="text-[12.5px]" />
                  <span className="whitespace-nowrap text-ink-4">
                    {t("licence.of")} <Amount amount={i.allowed_value} currency={l.currency} visible={l.amounts_visible} className="text-[12.5px]" />
                  </span>
                </span>
                {pct !== null && l.amounts_visible && <Meter pct={pct} label={i.description} tone={pct > 100 || isOverEntitlement(i) ? "warn" : "info"} />}
              </span>
            </li>
          );
        })}
      </ul>
    </div>
  );
}

function Obligation({ l, closing }: { l: Licence; closing: string | null }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const pct = l.eo_required_value != null && D.isPositive(l.eo_required_value) ? Number(D.share(l.eo_fulfilled_value ?? "0", l.eo_required_value, 1)) : 0;
  const exports = l.links.filter((x) => x.kind === "export");
  return (
    <div className="flex flex-col gap-4">
      <div className="rounded-card border border-line-soft bg-panel p-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <div className="text-[12px] font-medium text-ink-4">{t("licence.eoFulfilled")}</div>
            <Amount amount={l.eo_fulfilled_value} currency={l.currency} size="lg" visible={l.amounts_visible} />
          </div>
          <div className="text-end text-[12.5px] text-ink-4">
            {t("licence.eoRequired")} <Amount amount={l.eo_required_value} currency={l.currency} visible={l.amounts_visible} className="text-[12.5px]" />
          </div>
        </div>
        {l.amounts_visible && <Meter className="mt-3" pct={pct} label={t("licence.eoFulfilled")} tone={pct >= 100 ? "ok" : "info"} />}
        {l.duty_saved != null && D.isPositive(l.duty_saved) && (
          <p className="m-0 mt-3 text-[12.5px] text-ink-4">
            {tm("licences.dutySaved")}: <Amount amount={l.duty_saved} currency={l.currency} visible={l.amounts_visible} className="text-[12.5px]" />
          </p>
        )}
        {closing && <p className="m-0 mt-2 text-[12.5px] text-ink-3">{tm("licences.closure.closing", { closing })}</p>}
        {l.eodc_ref && <p className="m-0 mt-2 text-[12.5px] text-ink-3">{tm("licences.closure.recorded", { ref: l.eodc_ref })}{l.closed_on && l.status === "closed" ? ` · ${tm("licences.closure.closedOn", { date: formatDate(l.closed_on) })}` : ""}</p>}
      </div>
      {exports.length === 0 ? <p className="m-0 text-[13px] text-ink-4">{t("licence.noExports")}</p> : <LinkList l={l} links={exports} canWrite={false} />}
    </div>
  );
}

/** LIC-03: every link with where it came from; a claim's link is read-only, the others can be removed while the licence is open. */
function Links({ l, canWrite }: { l: Licence; canWrite: boolean }) {
  const t = useProceedsT();
  if (!l.links.length) return <p className="m-0 py-8 text-center text-[13px] text-ink-4">{t("licence.noLinks")}</p>;
  return <LinkList l={l} links={[...l.links].sort((a, b) => b.created_at.localeCompare(a.created_at))} canWrite={canWrite} />;
}

function LinkList({ l, links, canWrite }: { l: Licence; links: LicenceLink[]; canWrite: boolean }) {
  const t = useProceedsT();
  const tm = useMoneyT();
  const errorText = useErrorText();
  const toast = useToast();
  const remove = useDeleteLicenceLink();
  const [removing, setRemoving] = useState<LicenceLink | null>(null);
  const [error, setError] = useState<string | null>(null);
  return (
    <>
      {error && <Callout tone="block">{error}</Callout>}
      <ul className="m-0 flex list-none flex-col divide-y divide-line-soft rounded-card border border-line-soft bg-panel p-0">
        {links.map((x) => (
          <li key={x.id} className="flex flex-wrap items-center justify-between gap-3 px-4 py-2.5 text-[13px]">
            <span className="flex min-w-0 flex-col">
              <span className="mono font-medium">{x.document_ref}</span>
              <span className="text-[12px] text-ink-4">
                {t("licence.lineOn", { line: x.line_no, date: formatDate(x.document_date) })} · {tm(`licences.source.${x.source}`)}
              </span>
              {x.source === "claim" && <span className="text-[12px] text-ink-4">{tm("licences.claimReadOnly")}</span>}
            </span>
            <span className="flex items-center gap-3">
              <Amount amount={x.value} currency={l.currency} visible={l.amounts_visible} />
              {canWrite && x.source !== "claim" && (
                <Button variant="ghost" size="sm" onClick={() => setRemoving(x)}>
                  {tm("licences.removeLink.action")}
                </Button>
              )}
            </span>
          </li>
        ))}
      </ul>
      <ConfirmDialog
        open={!!removing}
        onClose={() => setRemoving(null)}
        title={tm("licences.removeLink.title")}
        confirmLabel={tm("licences.removeLink.confirm")}
        tone="danger"
        busy={remove.isPending}
        onConfirm={async () => {
          if (!removing) return;
          setError(null);
          try {
            await remove.mutateAsync({ id: l.id, version: l.version, linkId: removing.id });
            toast(tm("licences.removeLink.removed"), { tone: "ok" });
          } catch (e) {
            setError(errorText(e));
          }
          setRemoving(null);
        }}
      >
        {removing && tm("licences.removeLink.body", { ref: removing.document_ref, line: removing.line_no, number: l.number })}
      </ConfirmDialog>
    </>
  );
}
