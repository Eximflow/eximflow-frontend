"use client";

// SET-04 Bank accounts: receiving accounts by currency, one default each, masked numbers unless the role may see them.
import { useQueryClient } from "@tanstack/react-query";
import { useMemo, useState } from "react";
import { currenciesWithoutDefault, maskTail, ROUTING_TYPES, refundStatusReset, ruleForAccount, type BankAccount, type RefundAccountRule } from "@/lib/api/bank-accounts";
import { useArchiveBankAccount, useBankAccounts, useCreateBankAccount, useRefundRulesFor, useUpdateBankAccount } from "@/lib/api/bank-accounts/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { DateText, ErrorPanel, SectionDrawer, ListEmpty } from "@/components/patterns";
import { Button, Callout, ConfirmDialog, DropdownMenu, Flag, Pill, IconButton, useToast } from "@/components/ui";
import { IconPlus, IconMore, IconEye, IconEyeOff, IconLock } from "@/components/ui/icons";
import { cn } from "@/lib/cn";
import { toneSoft } from "@/lib/tone";
import { Panel, ReadOnlyNote, SettingsPage, useHas, useRun, useSettingsT } from "../kit";
import { bankBody, bankInitial, bankPartyError, bankPartyPatch, useBankFields } from "./fields";
import { RefundStatusDialog } from "./refund-status-dialog"; // #366
import { useParty } from "@/lib/api/parties/hooks"; // #367
import { TariffsSheet } from "./tariffs"; // #364

export function BankAccountsScreen() {
  const { t } = useSettingsT();
  const has = useHas();
  const canWrite = has("finance:write");
  const canReveal = has("bank:reveal");
  const q = useBankAccounts();
  const ws = useWorkspace();
  const create = useCreateBankAccount();
  const update = useUpdateBankAccount();
  const archive = useArchiveBankAccount();
  const run = useRun();
  const fields = useBankFields();
  const [editing, setEditing] = useState<BankAccount | "new" | null>(null);
  const [archiving, setArchiving] = useState<BankAccount | null>(null);
  // --- #364 agreed bank charges
  const [tariffsFor, setTariffsFor] = useState<BankAccount | null>(null);
  // --- end #364
  // --- #366 refund account status: nothing shows in a country whose pack has no such rule
  const toast = useToast();
  const { rulesFor } = useRefundRulesFor(q.data);
  const qc = useQueryClient();
  const [refunding, setRefunding] = useState<BankAccount | null>(null);
  // --- end #366

  const accounts = useMemo(() => q.data ?? [], [q.data]);
  const byCurrency = useMemo(() => {
    const m = new Map<string, BankAccount[]>();
    for (const a of [...accounts].sort((x, y) => Number(y.is_default) - Number(x.is_default) || x.label.localeCompare(y.label))) m.set(a.currency, [...(m.get(a.currency) ?? []), a]);
    return [...m.entries()].sort(([a], [b]) => (a === ws.data?.base_currency ? -1 : b === ws.data?.base_currency ? 1 : a.localeCompare(b)));
  }, [accounts, ws.data?.base_currency]);
  const missing = currenciesWithoutDefault(accounts);
  const r = editing === "new" ? null : editing;

  return (
    <SettingsPage
      screen="SET-04"
      title={t("sections.bank-accounts.label")}
      description={t("bank.intro")}
      actions={
        canWrite ? (
          <Button variant="primary" size="sm" icon={<IconPlus size={13} />} onClick={() => setEditing("new")}>
            {t("bank.add")}
          </Button>
        ) : null
      }
    >
      {!canWrite && <ReadOnlyNote>{t("bank.readOnly")}</ReadOnlyNote>}
      {missing.length > 0 && <Callout tone="warn">{t("bank.noDefault", { currencies: missing.join(", ") })}</Callout>}
      {q.error ? null : q.isPending ? (
        <div className="grid gap-3 md:grid-cols-2" aria-busy="true">
          {[0, 1, 2, 3].map((i) => (
            <div key={i} className="skeleton h-[168px] rounded-card" />
          ))}
        </div>
      ) : accounts.length === 0 ? (
        <Panel>
          <ListEmpty title={t("bank.empty.title")} body={t("bank.empty.body")} primary={canWrite ? { label: t("bank.add"), onClick: () => setEditing("new") } : undefined} />
        </Panel>
      ) : (
        <ul className="m-0 grid list-none gap-3 p-0 md:grid-cols-2 ultra:grid-cols-3">
          {byCurrency.flatMap(([, list]) => list).map((a, i) => (
            <li key={a.id} className="stagger" style={{ ["--i" as string]: i }}>
              <AccountCard
                account={a}
                canWrite={canWrite}
                canReveal={canReveal}
                onEdit={() => setEditing(a)}
                rule={ruleForAccount(rulesFor(a), a)} // #366
                onRefund={() => setRefunding(a)} // #366
                onArchive={() => setArchiving(a)}
                canReadTariffs={has("finance:read")} // #364
                onTariffs={() => setTariffsFor(a)} // #364
                onDefault={() => run(() => update.mutateAsync({ account: a, patch: { is_default: true } }), { success: t("bank.nowDefault", { name: a.label, currency: a.currency }) })}
              />
            </li>
          ))}
        </ul>
      )}
      {q.error ? <ErrorPanel error={q.error} onRetry={() => q.refetch()} /> : null}

      <SectionDrawer
        key={r?.id ?? String(editing)}
        open={!!editing}
        onClose={() => setEditing(null)}
        title={r ? t("bank.editTitle", { name: r.label }) : t("bank.add")}
        saveLabel={r ? t("common.save") : t("bank.addConfirm")}
        width={640}
        fields={fields}
        initial={bankInitial(r, { country: ws.data?.country ?? "", currency: ws.data?.base_currency ?? "" })}
        onSave={async (v) => {
          if (r) {
            const body = bankBody({ ...v, iban: v.iban || (r.masked ? r.iban : null), account_number: v.account_number || (r.masked ? r.account_number : null) });
            const patch = Object.fromEntries(Object.entries(body).filter(([k, val]) => (r as unknown as Record<string, unknown>)[k] !== val && !(r.masked && (k === "iban" || k === "account_number")) && k !== "country"));
            await update.mutateAsync({ account: r, patch: { ...patch, ...bankPartyPatch(v, r) } }).catch((e) => {
              throw bankPartyError(e, t("bank.errors.bankParty")); // #367
            });
            // #366: editing the identifying details sends a checked refund status back to "registered"; say so, and read the claims again.
            if (refundStatusReset(r, (await q.refetch()).data?.find((x) => x.id === r.id) ?? r)) {
              toast(t("bank.refund.recheck", { name: r.label }), { tone: "warn" });
              void qc.invalidateQueries({ queryKey: ["incentives"] });
            }
          } else
            await create.mutateAsync(bankBody(v)).catch((e) => {
              throw bankPartyError(e, t("bank.errors.bankParty")); // #367
            });
        }}
      />
      {/* --- #364 agreed bank charges */}
      <TariffsSheet account={tariffsFor} onClose={() => setTariffsFor(null)} />
      {/* --- end #364 */}
      {/* #366 */}
      {refunding && ruleForAccount(rulesFor(refunding), refunding) && <RefundStatusDialog key={refunding.id} account={refunding} rule={ruleForAccount(rulesFor(refunding), refunding)!} onClose={() => setRefunding(null)} />}
      {/* end #366 */}
      <ConfirmDialog
        open={!!archiving}
        onClose={() => setArchiving(null)}
        tone="danger"
        title={t("bank.archiveTitle", { name: archiving?.label ?? "" })}
        confirmLabel={t("bank.archiveConfirm")}
        onConfirm={async () => {
          const a = archiving!;
          setArchiving(null);
          await run(() => archive.mutateAsync(a), { success: t("common.archivedToast", { name: a.label }) });
          if (a.refund_account_status !== "none") void qc.invalidateQueries({ queryKey: ["incentives"] }); // #366: the server re-checks the open claims
        }}
      >
        {archiving?.is_default ? t("bank.archiveDefault", { currency: archiving.currency }) : t("bank.archiveBody")}
      </ConfirmDialog>
    </SettingsPage>
  );
}

function AccountCard({ account: a, canWrite, canReveal, onEdit, onArchive, onDefault, rule, onRefund, canReadTariffs, onTariffs }: { account: BankAccount; canWrite: boolean; canReveal: boolean; onEdit: () => void; onArchive: () => void; onDefault: () => void; rule?: RefundAccountRule | null; onRefund?: () => void; canReadTariffs: boolean; onTariffs: () => void }) {
  const { t, tx } = useSettingsT();
  const [shown, setShown] = useState(false);
  const number = a.iban ?? a.account_number;
  const visible = shown && !a.masked ? number : maskTail(number) ?? (a.account_last4 ? `••••${a.account_last4}` : null);
  const routing = a.routing_type ? (ROUTING_TYPES[a.country]?.label ?? a.routing_type) : null;
  return (
    <Panel as="article" className={cn("flex h-full flex-col gap-3 p-4", a.is_default && "border-action/35")}>
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <span className="mono rounded-chip bg-subtle px-1.5 py-0.5 text-[11.5px] font-semibold text-ink-2">{a.currency}</span>
            <h3 className="m-0 truncate text-[14px] font-semibold text-ink">{a.label}</h3>
            {a.is_default && <Pill tone="ok">{t("common.default")}</Pill>}
          </div>
          <div className="mt-0.5 flex items-center gap-1.5 text-[12.5px] text-ink-4">
            <Flag country={a.country} size={13} />
            <span className="truncate">{a.bank_name}</span>
            <span aria-hidden="true">·</span>
            <span>{tx(`bank.kinds.${a.kind}`)}</span>
          </div>
        </div>
        {canWrite && (
          <DropdownMenu
            label={t("bank.actionsFor", { name: a.label })}
            trigger={<IconButton label={t("bank.actionsFor", { name: a.label })} noTooltip icon={<IconMore size={15} />} variant="ghost" size="sm" />}
            items={[
              { key: "edit", label: t("common.edit"), onSelect: onEdit },
              ...(!a.is_default ? [{ key: "default", label: t("bank.makeDefault", { currency: a.currency }), onSelect: onDefault }] : []),
              { kind: "separator" as const, key: "sep" },
              { key: "archive", label: t("common.archive"), tone: "danger" as const, onSelect: onArchive },
            ]}
          />
        )}
      </div>
      <dl className="m-0 grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-1.5 text-[13px]">
        <dt className="text-ink-4">{a.iban ? t("bank.fields.iban") : t("bank.fields.accountNumber")}</dt>
        <dd className="m-0 flex min-w-0 items-center gap-1.5">
          <span className="mono truncate text-ink">{visible ?? t("common.notStated")}</span>
          {number && canReveal && !a.masked ? (
            <button type="button" onClick={() => setShown((s) => !s)} aria-label={shown ? t("bank.hideNumber") : t("bank.showNumber")} className="flex size-6 items-center justify-center rounded-control text-ink-4 hover:bg-subtle hover:text-ink touch:size-11">
              {shown ? <IconEyeOff size={13} /> : <IconEye size={13} />}
            </button>
          ) : a.masked ? (
            <span title={t("bank.maskedHint")} className="text-ink-5">
              <IconLock size={12} />
            </span>
          ) : null}
        </dd>
        <dt className="text-ink-4">{t("bank.fields.holder")}</dt>
        <dd className="m-0 truncate text-ink-2">{a.account_holder}</dd>
        {a.swift_bic && (
          <>
            <dt className="text-ink-4">{t("bank.fields.swift")}</dt>
            <dd className="mono m-0 text-ink-2">{a.swift_bic}</dd>
          </>
        )}
        {routing && a.routing_code && (
          <>
            <dt className="text-ink-4">{routing}</dt>
            <dd className="mono m-0 text-ink-2">{a.routing_code}</dd>
          </>
        )}
        {a.ad_code && (
          <>
            <dt className="text-ink-4">{t("bank.fields.adCode")}</dt>
            <dd className="mono m-0 text-ink-2">{a.ad_code}</dd>
          </>
        )}
        {/* --- #367 bank advice chase */}
        {a.bank_party_id && (
          <>
            <dt className="text-ink-4">{t("bank.fields.bankPartyShort")}</dt>
            <dd className="m-0 truncate text-ink-2" data-bank-party={a.bank_party_id}>
              <BankPartyName id={a.bank_party_id} />
            </dd>
          </>
        )}
        {/* --- end #367 */}
        {a.intermediary_bank && (
          <>
            <dt className="text-ink-4">{t("bank.fields.intermediaryBank")}</dt>
            <dd className="m-0 truncate text-ink-2">
              {a.intermediary_bank} {a.intermediary_swift && <span className="mono text-ink-4">{a.intermediary_swift}</span>}
            </dd>
          </>
        )}
      </dl>
      {/* #366 refund account status: only for an account the pack's refund rule applies to */}
      {rule && !a.archived_at && <RefundStatusRow account={a} rule={rule} canWrite={canWrite} onRefund={onRefund} />}
      {/* end #366 */}
      {a.is_default && <p className="m-0 mt-auto text-[12px] text-ink-4">{t("bank.printsOn", { currency: a.currency })}</p>}
      {/* --- #364 agreed bank charges */}
      {canReadTariffs && (
        <div className={cn(!a.is_default && "mt-auto")}>
          <Button variant="secondary" size="sm" className="max-md:min-h-11" aria-label={t("bank.tariffs.openFor", { name: a.label })} onClick={onTariffs}>
            {t("bank.tariffs.open")}
          </Button>
        </div>
      )}
      {/* --- end #364 */}
    </Panel>
  );
}

// --- #366
const REFUND_TONE = { none: "neutral", registered: "neutral", validated: "ok", not_validated: "block" } as const;

function RefundStatusRow({ account: a, rule, canWrite, onRefund }: { account: BankAccount; rule: RefundAccountRule; canWrite: boolean; onRefund?: () => void }) {
  const { t } = useSettingsT();
  const status = a.refund_account_status;
  const label = status === "none" ? t("bank.refund.chip.none", { label: rule.label }) : t(`bank.refund.chip.${status}` as "bank.refund.chip.validated");
  return (
    <div data-testid="refund-status" className="flex flex-wrap items-center gap-x-3 gap-y-1.5">
      {/* a chip that wraps: the pack's rule label can be long, and the card is narrow on a phone */}
      <span className={cn("inline-flex min-w-0 max-w-full items-start rounded-chip px-2 py-0.5 text-start text-[11.5px] font-semibold leading-4 [overflow-wrap:anywhere]", toneSoft[REFUND_TONE[status]])}>{label}</span>
      {(status === "validated" || status === "not_validated") && a.refund_account_checked_on && <span className="text-[12px] text-ink-4">{t("bank.refund.checkedOn")} <DateText value={a.refund_account_checked_on} /></span>}
      {canWrite && (
        <Button variant="ghost" size="sm" onClick={onRefund} className="max-md:min-h-11" aria-label={t("bank.refund.actionFor", { name: a.label })}>
          {t("bank.refund.action")}
        </Button>
      )}
    </div>
  );
}
// --- end #366

// --- #367 bank advice chase
/** The linked bank's name; one cached party read per bank (cards with the same bank share it). */
function BankPartyName({ id }: { id: string }) {
  const { t } = useSettingsT();
  const q = useParty(id);
  const p = q.data;
  return <>{p ? (p.display_name ?? p.legal_name) : q.isError ? t("common.notStated") : null}</>;
}
// --- end #367
