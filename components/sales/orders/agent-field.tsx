"use client";

// SO-02a Sales representative on the order header: pick the representative (the matching commission agreement is
// chosen by the server), choose between agreements when several match, say when none does. AGT-01 sets the terms.
import { useMemo, useState } from "react";
import { useQueryClient } from "@tanstack/react-query";
import { Button, Callout, Combobox, Dialog, DialogBody, RadioGroup, useToast } from "@/components/ui";
import type { Option } from "@/components/ui/combobox";
import { NotStated, formatAbsolute } from "@/components/patterns";
import { usePermission } from "@/lib/permissions";
import { useErrorText } from "@/lib/i18n/errors";
import { ApiError } from "@/lib/api/core/errors";
import { useAgreement, useSetOrderAgent } from "@/lib/api/commissions/hooks";
import { candidatesOf, type AgreementCandidate } from "@/lib/api/commissions/types";
import { REPRESENTATIVE_ROLE } from "@/lib/api/parties/logic/party";
import { useParties } from "@/lib/api/parties/hooks";
import { SALES_ORDER_OPEN } from "@/lib/api/sales/states";
import type { SalesOrder } from "@/lib/api/sales/types";
import { useSalesT } from "../shared";

interface Chooser {
  agentId: string;
  /** The representative picked, by name: the order still carries the previous one until it is saved. */
  agentName: string;
  candidates: AgreementCandidate[];
}

export function AgentField({ so }: { so: SalesOrder }) {
  const t = useSalesT();
  const toast = useToast();
  const errorText = useErrorText();
  const canWrite = usePermission("trade:write");
  const editable = canWrite && !so.archived_at && (SALES_ORDER_OPEN as ReadonlySet<string>).has(so.status);
  const qc = useQueryClient();
  const set = useSetOrderAgent(so.id);
  const [q, setQ] = useState("");
  // Search only once the person opens the picker or types: the header shouldn't fetch representatives on every order.
  const [searching, setSearching] = useState(false);
  const search = useParties({ role: REPRESENTATIVE_ROLE, q: q.trim() || undefined }, { limit: 25, enabled: editable && searching });
  const agreement = useAgreement(so.commission_agreement_id);
  const [chooser, setChooser] = useState<Chooser | null>(null);
  const [pick, setPick] = useState<string | null>(null);
  const [conflict, setConflict] = useState(false);
  const options = useMemo<Option[]>(() => search.items.map((p) => ({ value: p.id, label: p.display_name || p.legal_name, hint: p.country })), [search.items]);

  const run = async (agentId: string | null, agentName: string | null, agreementId?: string) => {
    setConflict(false);
    try {
      await set.mutateAsync({ agentId, agreementId, version: so.version });
      setChooser(null);
      toast(agentId ? t("rep.saved", { ref: so.ref }) : t("rep.removed", { ref: so.ref }), { tone: "ok" });
    } catch (err) {
      if (err instanceof ApiError && err.code === "agreement_ambiguous" && agentId) {
        const candidates = candidatesOf(err.problem.details);
        setPick(candidates[0]?.id ?? null);
        setChooser({ agentId, agentName: agentName ?? "", candidates });
      } else if (err instanceof ApiError && err.kind === "precondition_failed") {
        setChooser(null);
        setConflict(true);
      } else {
        toast(errorText(err), { tone: "block" });
      }
    }
  };

  const name = so.agent_name;
  return (
    <div className="flex min-w-0 flex-col gap-1.5" data-testid="rep-field" onFocusCapture={() => setSearching(true)}>
      {editable ? (
        <Combobox
          label={t("rep.editLabel", { ref: so.ref })}
          labelHidden
          value={so.agent_id ?? ""}
          onChange={(v, option) => void run(v || null, option?.label ?? options.find((o) => o.value === v)?.label ?? null)}
          options={options}
          serverFiltered
          onQueryChange={(v) => {
            setSearching(true);
            setQ(v);
          }}
          loading={search.query.isFetching || set.isPending}
          selectedOption={so.agent_id && name ? { value: so.agent_id, label: name } : undefined}
          placeholder={t("rep.choose")}
          clearable
          disabled={set.isPending}
          className="min-w-52"
        />
      ) : name ? (
        <span dir="auto">{name}</span>
      ) : (
        <NotStated />
      )}
      {so.agent_id && so.commission_agreement_id && agreement.data && <span className="text-[12.5px] text-ink-4">{t("rep.agreement", { name: agreement.data.name })}</span>}
      {so.agent_id && !so.commission_agreement_id && <Callout tone="warn">{t("rep.noMatch")}</Callout>}
      {conflict && (
        <Callout tone="warn" action={<Button size="sm" variant="secondary" onClick={() => {
                setConflict(false);
                void qc.invalidateQueries({ queryKey: ["orders"] });
              }}>{t("rep.reload")}</Button>}>
          {t("rep.conflict")}
        </Callout>
      )}
      <Dialog
        open={!!chooser}
        onClose={() => setChooser(null)}
        size="sm"
        title={t("rep.chooserTitle")}
        footer={
          <>
            <Button variant="ghost" onClick={() => setChooser(null)}>
              {t("common.cancel")}
            </Button>
            <Button variant="primary" disabled={!pick} loading={set.isPending} onClick={() => chooser && pick && void run(chooser.agentId, chooser.agentName, pick)}>
              {t("rep.useAgreement")}
            </Button>
          </>
        }
      >
        <DialogBody className="flex flex-col gap-3">
          <p className="m-0 text-[13.5px] text-ink-2">{t("rep.chooserBody", { name: chooser?.agentName ?? "" })}</p>
          <RadioGroup
            label={t("rep.chooserTitle")}
            value={pick}
            onChange={setPick}
            options={(chooser?.candidates ?? []).map((c) => ({
              value: c.id,
              label: c.valid_to ? t("rep.candidateUntil", { name: c.name, from: formatAbsolute(c.valid_from), to: formatAbsolute(c.valid_to) }) : t("rep.candidate", { name: c.name, from: formatAbsolute(c.valid_from) }),
            }))}
          />
        </DialogBody>
      </Dialog>
    </div>
  );
}
