"use client";

// PTY-03 Party record — one party with its contacts, addresses, bank accounts, terms, document rules, open work,
// money, files, messages, sanctions screenings and history; learned facts and the screening state in the rail.
import { useRouter, useSearchParams, usePathname } from "next/navigation";
import { useMemo, useState } from "react";
import { Flag, countryName, IconEdit, IconHistory, IconShield, IconSpark, useToast } from "@/components/ui";
import { CommentsPanel, HistoryDrawer, MoneyText, NotStated, RecordPage, type RecordTab } from "@/components/patterns";
import { useBreadcrumb, useShell } from "@/components/shell/shell-context";
import { useShortcut } from "@/components/shell/shortcuts";
import { useAiFeature } from "@/lib/api/me";
import { usePermission } from "@/lib/permissions";
import { formatRelative } from "@/lib/format";
import {
  useArchiveParty,
  useBankAccounts,
  useDocumentRequirements,
  useParty,
  usePartySummary,
  useRestoreParty,
} from "@/lib/api/parties";
import { canHaveDocumentRules, isCustomer, partyName, partyStatus, tradeDocumentIds } from "@/lib/api/parties/logic";
import type { Subject } from "@/lib/api/core/keys";
import { PartyOverview } from "./party-overview";
import { PartyContacts } from "./party-contacts";
import { PartyAddresses } from "./party-addresses";
import { PartyBank } from "./party-bank";
import { PartyTerms } from "./party-terms";
import { PartyCommission } from "./party-commission"; // #143
import { REPRESENTATIVE_ROLE } from "@/lib/api/parties/logic/party"; // #143
import { PartyDocuments } from "./party-documents";
import { PartyActivity } from "./party-activity";
import { PartyMoney } from "./party-money";
import { PartyMessages } from "./party-messages";
import { PartyFiles } from "./party-files";
import { PartyHistory } from "./party-history";
import { LearnedFacts } from "./learned-facts";
import { PartyScreenings, ScreeningCard, usePartyScreeningState, useScreenNow } from "./screening";
import { useT } from "@/lib/i18n";
import { EditPartyDrawer } from "./edit-party-drawer";
import { MergeDialog } from "./merge-dialog";
import { PartyStatusText, RoleChips, usePartiesT } from "./shared";


const SERVICE = new Set(["freight_forwarder", "customs_broker", "shipping_line", "trucker", "inspection_agency", "certifying_body", "insurer", "bank"]);

export function PartyRecordScreen({ id }: { id: string }) {
  const t = usePartiesT();
  const toast = useToast();
  const router = useRouter();
  const pathname = usePathname();
  const params = useSearchParams();
  const party = useParty(id);
  const summary = usePartySummary(id);
  const bank = useBankAccounts(id);
  const memory = useAiFeature("memory");
  const screenState = usePartyScreeningState(id);
  const screenNow = useScreenNow(id);
  const rt = useT("risk");
  const p = party.data;
  const rules = useDocumentRequirements(p && canHaveDocumentRules(p) ? id : null);
  const archive = useArchiveParty();
  const restore = useRestoreParty();
  const canWrite = usePermission("master:write");
  const canRestore = usePermission("records:archived");
  const [history, setHistory] = useState(false);
  const [merging, setMerging] = useState(false);
  const editing = params.get("edit") === "1";
  useBreadcrumb(p ? partyName(p) : null);

  const setEditing = (on: boolean) => {
    const next = new URLSearchParams(params.toString());
    if (on) next.set("edit", "1");
    else next.delete("edit");
    const qs = next.toString();
    router.replace(qs ? `${pathname}?${qs}` : pathname, { scroll: false });
  };

  const subject: Subject = { type: "party", id };
  const shell = useShell();
  const purser = useAiFeature("purser");
  useShortcut(p && canWrite && !p.archived_at ? { id: "party-edit", keys: "e", group: "records", label: t("record.edit"), run: () => setEditing(true) } : null);
  const archived = !!p?.archived_at;
  const readOnly = !canWrite || archived;
  const unverified = (bank.data ?? []).filter((a) => !a.archived_at && a.verification_status !== "verified").length;

  const tabs = useMemo<RecordTab[]>(() => {
    if (!p) return [];
    return [
      { id: "overview", label: t("tabs.overview"), content: <PartyOverview party={p} readOnly={readOnly} /> },
      { id: "contacts", label: t("tabs.contacts"), count: p.contacts.length || null, content: <PartyContacts party={p} readOnly={readOnly} /> },
      { id: "addresses", label: t("tabs.addresses"), count: p.addresses.length || null, content: <PartyAddresses party={p} readOnly={readOnly} /> },
      { id: "bank", label: unverified ? t("tabs.bankUnverified") : t("tabs.bank"), count: bank.data ? bank.data.filter((a) => !a.archived_at).length || null : null, content: <PartyBank party={p} /> },
      { id: "terms", label: t("tabs.terms"), content: <PartyTerms party={p} readOnly={readOnly} /> },
      { id: "commission", label: t("tabs.commission"), hidden: !p.roles.includes(REPRESENTATIVE_ROLE), content: <PartyCommission party={p} readOnly={readOnly} /> }, // #143
      { id: "documents", label: t("tabs.documents"), count: rules.data?.filter((r) => !r.archived_at).length || null, hidden: !canHaveDocumentRules(p), content: <PartyDocuments party={p} readOnly={readOnly} /> },
      { id: "activity", label: t("tabs.activity"), content: <PartyActivity party={p} /> },
      { id: "money", label: t("tabs.money"), content: <PartyMoney party={p} /> },
      { id: "files", label: t("tabs.files"), content: <PartyFiles party={p} readOnly={readOnly} /> },
      { id: "messages", label: t("tabs.messages"), content: <PartyMessages party={p} /> },
      { id: "screenings", label: rt("screening.tab.title"), content: <PartyScreenings partyId={p.id} partyName={partyName(p)} readOnly={readOnly} /> },
      { id: "history", label: t("tabs.history"), content: <PartyHistory party={p} /> },
    ];
  }, [p, t, rt, readOnly, unverified, bank.data, rules.data]);

  const canTrade = usePermission("trade:write");
  const primary = useMemo(() => {
    if (!p) return null;
    // New quotation / purchase order need trade rights; a viewer gets no primary action for them.
    if (isCustomer(p)) return !canTrade ? null : { label: t("record.newQuotation"), href: `/sales/quotations?new=1&customer_id=${p.id}` };
    if (p.roles.includes("supplier")) return !canTrade ? null : { label: t("record.newPurchaseOrder"), href: `/purchasing/orders/new?supplier_id=${p.id}` };
    if (p.roles.some((r) => SERVICE.has(r))) return { label: t("record.message"), href: `/inbox?compose=1&party_id=${p.id}` };
    return null;
  }, [p, t, canTrade]);

  const firstId = p ? tradeDocumentIds(p.country, p.tax_ids)[0] : undefined;

  return (
    <>
      <RecordPage
        screen="PTY-03"
        noun={t("record.noun")}
        loading={party.isLoading}
        error={party.error}
        onRetry={() => void party.refetch()}
        back={{ label: t("list.title"), href: "/parties" }}
        header={
          p
            ? {
                ref: firstId?.value ?? p.legal_name,
                title: (
                  <span dir="auto" className="break-words">
                    {partyName(p)}
                  </span>
                ),
                status: (
                  <span className="flex items-center gap-3">
                    <PartyStatusText status={partyStatus(p)} />
                    {screenState === "held" || screenState === "confirmed" ? (
                      <span className={screenState === "confirmed" ? "inline-flex items-center gap-1 text-[12.5px] font-medium text-block-ink" : "inline-flex items-center gap-1 text-[12.5px] font-medium text-warn-ink"}>
                        <IconShield size={13} aria-hidden="true" />
                        {rt(`screening.partyState.${screenState}`)}
                      </span>
                    ) : null}
                  </span>
                ),
                tracks: (
                  <div className="-mt-1 flex flex-wrap items-center gap-x-3 gap-y-1.5 text-[13px] text-ink-3">
                    <span className="inline-flex items-center gap-1.5">
                      <Flag country={p.country} size={15} />
                      {countryName(p.country)}
                    </span>
                    {p.display_name && p.display_name !== p.legal_name && (
                      <span className="text-ink-4" dir="auto">
                        {p.legal_name}
                      </span>
                    )}
                    <RoleChips roles={p.roles} max={4} />
                  </div>
                ),
                facts: [
                  { label: t("keyFacts.currency"), value: p.default_currency ?? <NotStated /> },
                  { label: t("keyFacts.incoterm"), value: p.default_incoterm ? [p.default_incoterm, p.default_incoterm_place].filter(Boolean).join(" ") : <NotStated /> },
                  { label: t("keyFacts.paymentTerms"), value: p.payment_terms_days !== null ? t("values.days", { count: p.payment_terms_days }) : <NotStated /> },
                  {
                    label: t("keyFacts.creditLimit"),
                    value: p.credit_limit_amount && p.credit_limit_currency ? <MoneyText value={{ amount: p.credit_limit_amount, currency: p.credit_limit_currency }} /> : <NotStated />,
                  },
                  { label: t("keyFacts.lastContact"), value: summary.data?.last_contact_at ? <span title={summary.data.last_contact_at}>{formatRelative(summary.data.last_contact_at)}</span> : <NotStated /> },
                ],
                primary: primary ? { ...primary, hidden: archived } : null,
                secondary: [
                  { label: t("record.edit"), icon: <IconEdit size={14} />, hidden: readOnly, onClick: () => setEditing(true), shortcut: "E" },
                  { label: t("record.history"), icon: <IconHistory size={14} />, onClick: () => setHistory(true) },
                ],
                more: [
                  ...(purser.enabled ? [{ id: "ask", label: t("record.askPurser"), icon: <IconSpark size={14} />, onSelect: () => shell.openAssist("purser") }] : []),
                  { id: "merge", label: t("record.merge"), onSelect: () => setMerging(true), disabled: readOnly },
                  { id: "screening", label: rt("screening.actions.screenNow"), icon: <IconShield size={14} />, onSelect: () => void screenNow.screen(partyName(p)), disabled: readOnly || screenNow.pending },
                ],
              }
            : { ref: "", title: "" }
        }
        archive={
          p && canWrite
            ? {
                noun: t("record.noun"),
                reasons: [t("archive.reasons.duplicate"), t("archive.reasons.stopped"), t("archive.reasons.closed")],
                onConfirm: () => archive.mutateAsync({ partyId: p.id, version: p.version }),
                onDone: () => toast(t("archive.done", { name: partyName(p) }), { tone: "ok" }),
              }
            : undefined
        }
        archived={p?.archived_at ? { at: p.archived_at, canRestore, onRestore: () => restore.mutateAsync(p.id) } : null}
        banners={
          p && !p.is_active && !archived ? (
            <div role="status" className="rounded-control border border-line bg-subtle px-3 py-2 text-[13px] text-ink-3">
              {t("record.inactiveBanner")}
            </div>
          ) : undefined
        }
        tabs={tabs}
        rail={
          p
            ? {
                // Learned facts lead the rail (they wait for a person), then screening, then comments.
                extra: (
                  <>
                    {memory.enabled && <LearnedFacts partyId={p.id} canDecide={canWrite && !archived} />}
                    <ScreeningCard partyId={p.id} partyName={partyName(p)} readOnly={readOnly} />
                    <section aria-label={t("record.comments")} className="flex flex-col gap-2.5 px-4 py-4">
                      <h2 className="m-0 text-[11.5px] font-semibold uppercase tracking-[0.06em] text-ink-4">{t("record.comments")}</h2>
                      <CommentsPanel subject={subject} compact readOnly={archived} />
                    </section>
                  </>
                ),
              }
            : undefined
        }
      />
      {p && <HistoryDrawer open={history} onClose={() => setHistory(false)} subject={subject} title={t("record.historyOf", { name: partyName(p) })} />}
      {p && editing && !readOnly && <EditPartyDrawer party={p} open onClose={() => setEditing(false)} />}
      {p && merging && <MergeDialog open onClose={() => setMerging(false)} survivorId={p.id} />}
    </>
  );
}
