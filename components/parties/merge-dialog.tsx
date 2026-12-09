"use client";

// PTY-09 Merge duplicates — pick the record that stays, choose field by field which value wins; roles, ids and
// email domains are combined, contacts, addresses, bank accounts and open work move over, the duplicate is archived.
import { useRouter } from "next/navigation";
import { useMemo, useState } from "react";
import { Button, Callout, Flag, Dialog, DialogBody, PartyPicker, RadioGroup, Skeleton, useToast } from "@/components/ui";
import { ErrorPanel, NotStated } from "@/components/patterns";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate } from "@/lib/format";
import { useMergeParties, useMergePreview, useParties, useParty, usePartyActor, type MergeableField, type Party } from "@/lib/api/parties";
import { compareForMerge, defaultTakeFromDuplicate, findDuplicates, mergeRefusal, mergedParty, partyName } from "@/lib/api/parties/logic";
import { usePartiesT, type PartiesT } from "./shared";

const FIELD_KEY: Record<MergeableField, Parameters<PartiesT>[0]> = {
  legal_name: "fields.legalName",
  display_name: "fields.displayName",
  website: "fields.website",
  default_currency: "fields.currency",
  default_incoterm: "fields.incoterm",
  default_incoterm_place: "fields.incotermPlace",
  payment_terms_days: "fields.paymentTerms",
  preferred_channel: "fields.channel",
  language: "fields.language",
  notes: "fields.notes",
};

function show(v: unknown) {
  return v === null || v === undefined || v === "" ? <NotStated /> : <span className="break-words">{String(v)}</span>;
}

export function MergeDialog({ open, onClose, survivorId, duplicateId }: { open: boolean; onClose: () => void; survivorId: string; duplicateId?: string }) {
  const t = usePartiesT();
  const toast = useToast();
  const router = useRouter();
  const errorText = useErrorText();
  const actor = usePartyActor();
  const merge = useMergeParties();
  const [otherId, setOtherId] = useState(duplicateId ?? "");
  const [keep, setKeep] = useState<"a" | "b">("a");
  const a = useParty(survivorId);
  const b = useParty(otherId || null);
  const survivor = (keep === "a" ? a.data : b.data) as Party | undefined;
  const duplicate = (keep === "a" ? b.data : a.data) as Party | undefined;
  const rows = useMemo(() => (survivor && duplicate ? compareForMerge(survivor, duplicate) : []), [survivor, duplicate]);
  const [take, setTake] = useState<Set<MergeableField> | null>(null);
  const picks = take ?? new Set(defaultTakeFromDuplicate(rows));
  const combined = survivor && duplicate ? mergedParty(survivor, duplicate, [...picks]) : null;
  const refusal = survivor && duplicate && actor ? mergeRefusal(duplicate, survivor, actor) : null;
  // What the backend says moves, conflicts or blocks, for exactly these two records and picks (not asked when the merge is refused here).
  const preview = useMergePreview(duplicate?.id, survivor?.id, [...picks], !refusal);
  const [reverify, setReverify] = useState(false);
  // Likely duplicates of this record (same registration, name or email domain), offered before the search.
  const token = a.data?.legal_name.split(/[\s,.\-–]+/).find((w) => w.length >= 3) ?? "";
  const all = useParties({ q: token }, { limit: 50, enabled: open && !duplicateId && !!token });
  const likely = useMemo(() => (a.data && !duplicateId ? findDuplicates(a.data, all.items as Party[]).slice(0, 3) : []), [a.data, all.items, duplicateId]);

  const run = async () => {
    if (!survivor || !duplicate || refusal) return;
    try {
      const fields = Object.fromEntries([...picks].map((f) => [f, "source" as const]));
      const r = await merge.mutateAsync({ partyId: duplicate.id, body: { into_party_id: survivor.id, fields, reverify_bank_accounts: reverify } });
      toast(t("merge.doneMoved", { records: r.moves.reduce((n, m) => n + m.count, 0), name: partyName(r.target) }), { tone: "ok" });
      onClose();
      router.push(`/parties/${r.target.id}`);
    } catch (err) {
      toast(errorText(err), { tone: "block" });
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      size="lg"
      title={t("merge.title")}
      description={t("merge.description")}
      footer={
        <>
          <Button variant="secondary" onClick={onClose}>
            {t("form.cancel")}
          </Button>
          <Button variant="primary" loading={merge.isPending} disabled={!survivor || !duplicate || !!refusal || !preview.data || preview.data.blockers.length > 0} onClick={() => void run()}>
            {survivor && duplicate ? t("merge.submit", { from: partyName(duplicate), into: partyName(survivor) }) : t("merge.submitEmpty")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4" >
      <div data-screen="PTY-09" className="flex flex-col gap-4">
        {!duplicateId && likely.length > 0 && !otherId && (
          <div className="flex flex-col gap-2">
            <p className="m-0 text-[12.5px] font-medium text-ink-3">{t("merge.likely")}</p>
            <ul className="m-0 flex list-none flex-col gap-2 p-0">
              {likely.map((m) => (
                <li key={m.party.id}>
                  <button
                    type="button"
                    onClick={() => setOtherId(m.party.id)}
                    className="flex min-h-11 w-full items-center gap-3 rounded-card border border-hairline bg-panel px-3.5 py-2.5 text-start transition-colors duration-150 hover:border-line hover:bg-hover focus-visible:shadow-[0_0_0_3px_var(--color-action-tint)] focus-visible:outline-none"
                  >
                    <Flag country={m.party.country} size={16} className="shrink-0" />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate text-[13.5px] font-medium text-ink">{partyName(m.party)}</span>
                      <span className="block truncate text-[12.5px] text-ink-4">{m.reasons.map((r) => t(`merge.duplicateReasons.${r}`)).join(" · ")}</span>
                    </span>
                    <span className="shrink-0 text-[12.5px] font-medium text-action">{t("merge.useThis")}</span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
        {!duplicateId && (
          <PartyPicker label={t("merge.pickDuplicate")} value={otherId} allowCreate={false} onChange={(v) => setOtherId(v)} />
        )}
        {a.isLoading || (otherId && b.isLoading) ? (
          <Skeleton className="h-40" />
        ) : a.data && b.data ? (
          <>
            <RadioGroup
              label={t("merge.keep")}
              variant="cards"
              value={keep}
              onChange={(v) => {
                setKeep(v);
                setTake(null);
              }}
              options={[
                { value: "a", label: partyName(a.data), description: `${a.data.legal_name} · ${t("merge.created", { date: formatDate(a.data.created_at, { day: "numeric", month: "short", year: "numeric" }) })}` },
                { value: "b", label: partyName(b.data), description: `${b.data.legal_name} · ${t("merge.created", { date: formatDate(b.data.created_at, { day: "numeric", month: "short", year: "numeric" }) })}` },
              ]}
            />
            {refusal && <Callout tone="block">{t(`merge.refusals.${refusal}`)}</Callout>}
            <Callout tone="warn">{t("merge.irreversible")}</Callout>
            {preview.data?.blockers.map((b) => (
              <Callout key={b} tone="block">
                {b}
              </Callout>
            ))}
            {preview.data?.conflicts.map((c) => (
              <Callout key={c.code + c.message} tone="warn">
                {c.message}
              </Callout>
            ))}
            {preview.error && <ErrorPanel error={preview.error} onRetry={() => void preview.refetch()} compact />}
            <div className="overflow-x-auto rounded-card border border-hairline">
              <table className="w-full min-w-[520px] border-collapse text-[13px]">
                <caption className="sr-only">{t("merge.fieldsCaption")}</caption>
                <thead>
                  <tr className="bg-subtle text-[11.5px] uppercase tracking-[0.05em] text-ink-4">
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t("merge.field")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t("merge.keeps")}
                    </th>
                    <th scope="col" className="px-3 py-2 text-start font-medium">
                      {t("merge.from")}
                    </th>
                  </tr>
                </thead>
                <tbody>
                  {rows
                    .filter((r) => r.conflict || r.fillFromDuplicate)
                    .map((r) => {
                      const fromDup = picks.has(r.field);
                      const set = (v: boolean) => {
                        const next = new Set(picks);
                        if (v) next.add(r.field);
                        else next.delete(r.field);
                        setTake(next);
                      };
                      return (
                        <tr key={r.field} className="border-t border-line-soft align-top">
                          <th scope="row" className="px-3 py-2.5 text-start font-medium text-ink-2">
                            {t(FIELD_KEY[r.field])}
                          </th>
                          <td className="px-3 py-2.5">
                            <label className="flex cursor-pointer items-start gap-2">
                              <input type="radio" name={`m-${r.field}`} checked={!fromDup} onChange={() => set(false)} className="mt-1 accent-action" />
                              {show(r.survivor)}
                            </label>
                          </td>
                          <td className="px-3 py-2.5">
                            <label className="flex cursor-pointer items-start gap-2">
                              <input type="radio" name={`m-${r.field}`} checked={fromDup} onChange={() => set(true)} className="mt-1 accent-action" />
                              {show(r.duplicate)}
                            </label>
                          </td>
                        </tr>
                      );
                    })}
                  {rows.every((r) => !r.conflict && !r.fillFromDuplicate) && (
                    <tr>
                      <td colSpan={3} className="px-3 py-3 text-ink-4">
                        {t("merge.noDifferences")}
                      </td>
                    </tr>
                  )}
                </tbody>
              </table>
            </div>
            {combined && (
              <div className="rounded-card border border-hairline bg-subtle px-3.5 py-3 text-[13px] text-ink-3">
                <p className="m-0 font-medium text-ink">{t("merge.combined")}</p>
                <p className="m-0 mt-1">{t("merge.combinedRoles", { roles: combined.roles.map((r) => t(`roles.${r}`)).join(", ") })}</p>
                <p className="m-0">{t("merge.combinedIds", { ids: combined.tax_ids.map((x) => `${x.type} ${x.value}`).join(", ") || "–" })}</p>
                <p className="m-0 mt-2 font-medium text-ink">{t("merge.movesTitle", { name: duplicate ? partyName(duplicate) : "" })}</p>
                {preview.isLoading ? (
                  <Skeleton className="mt-1 h-10" />
                ) : preview.data?.moves.length ? (
                  <ul className="m-0 mt-1 flex list-none flex-col gap-0.5 p-0" data-testid="merge-moves">
                    {preview.data.moves.map((m) => (
                      <li key={`${m.table}.${m.column}`} className="flex justify-between gap-3">
                        <span>{m.label}</span>
                        <span className="tabular">{m.count}</span>
                      </li>
                    ))}
                  </ul>
                ) : preview.data ? (
                  <p className="m-0 mt-1">{t("merge.noMoves")}</p>
                ) : null}
                {!!preview.data?.bank_accounts_to_reverify && (
                  <label className="mt-2 flex cursor-pointer items-start gap-2">
                    <input type="checkbox" checked={reverify} onChange={(e) => setReverify(e.target.checked)} className="mt-1 accent-action" />
                    {t("merge.reverifyBank", { count: preview.data.bank_accounts_to_reverify })}
                  </label>
                )}
              </div>
            )}
          </>
        ) : null}
      </div>
      </DialogBody>
    </Dialog>
  );
}
