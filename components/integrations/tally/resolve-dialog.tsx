"use client";

// TLY-01 read-back: link one Tally name EximFlow couldn't match on its own. Several possible matches: pick one of
// the candidates or search for another record. No longer in Tally: pick the name it has in the latest names from Tally.
import { useState } from "react";
import { masterOptions } from "@/lib/api/tally/logic";
import type { MasterName, TallyReview } from "@/lib/api/tally";
import { useResolveTallyReview } from "@/lib/api/tally/hooks";
import { isApiError } from "@/lib/api/core/errors";
import { useErrorText } from "@/lib/i18n/errors";
import { useT } from "@/lib/i18n";
import { Button, Combobox, Dialog, DialogBody, RadioGroup } from "@/components/ui";
import { PartyPicker, ProductPicker } from "@/components/ui/pickers";
import type { Tx } from "@/components/settings/kit";

/** The plain-words text for a failed resolve (the server's code picks it; anything else falls back to the shared error text). */
export function useReviewErrorText(): (err: unknown) => string {
  const t = useT("data");
  const tx = t as unknown as Tx;
  const errorText = useErrorText();
  return (err) => {
    if (isApiError(err)) {
      if (err.status === 403) return tx("tally.reviews.errors.noPermission");
      if (err.code === "review_closed") return tx("tally.reviews.errors.closed");
      if (err.code === "party_already_linked" || err.code === "product_already_linked") return tx("tally.reviews.errors.alreadyLinked");
      if (err.code === "ledger_already_linked" || err.code === "stock_item_already_linked") return tx("tally.reviews.errors.nameTaken");
      if (err.code === "tally_name_unknown") return tx("tally.reviews.errors.nameUnknown");
    }
    return errorText(err);
  };
}

export function ResolveDialog({ review, ledgerNames, onClose, onDone }: { review: TallyReview | null; ledgerNames: readonly MasterName[]; onClose: () => void; onDone: (message: string) => void }) {
  const t = useT("data");
  const resolve = useResolveTallyReview();
  const errorText = useReviewErrorText();
  const [target, setTarget] = useState<{ id: string; name: string } | null>(null);
  const [tallyName, setTallyName] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const close = () => {
    setTarget(null);
    setTallyName(null);
    setError(null);
    onClose();
  };
  const r = review;
  const missing = r?.reason === "missing";
  const isLedger = r?.kind === "ledger";
  const noNames = missing && ledgerNames.length === 0;
  const ready = missing ? !!tallyName : !!target;

  async function submit() {
    if (!r) return;
    setError(null);
    try {
      if (missing) {
        await resolve.mutateAsync({ id: r.id, body: { action: "link", tally_name: tallyName } });
        onDone(t("tally.reviews.linkedTo", { name: tallyName ?? "" }));
      } else {
        await resolve.mutateAsync({ id: r.id, body: { action: "link", ...(isLedger ? { party_id: target!.id } : { product_id: target!.id }) } });
        onDone(t("tally.reviews.linkedTo", { name: target!.name }));
      }
      close();
    } catch (err) {
      if (isApiError(err) && err.code === "review_closed") {
        // Someone else got there first: the list refreshes, so say so and let the dialog go.
        onDone(errorText(err));
        close();
        return;
      }
      setError(errorText(err));
    }
  }

  return (
    <Dialog
      open={!!r}
      onClose={close}
      title={t("tally.reviews.linkTitle", { name: r?.tally_name ?? "" })}
      size="md"
      footer={
        <>
          <Button variant="secondary" onClick={close}>
            {t("tally.reviews.cancel")}
          </Button>
          <Button variant="primary" disabled={!ready || noNames} loading={resolve.isPending} onClick={submit}>
            {t("tally.reviews.link")}
          </Button>
        </>
      }
    >
      {r && (
        <DialogBody className="flex flex-col gap-4">
          {missing ? (
            <>
              <p className="m-0 text-[13px] text-ink-2">{t("tally.reviews.missingHelp")}</p>
              {noNames ? (
                <p className="m-0 text-[12.5px] text-ink-4">{t("tally.reviews.refreshFirst")}</p>
              ) : (
                <Combobox label={t("tally.reviews.tallyName")} value={tallyName ?? ""} options={masterOptions(ledgerNames).map((n) => ({ value: n, label: n }))} onChange={(v) => setTallyName(v || null)} />
              )}
            </>
          ) : (
            <>
              {r.candidates.length > 0 && (
                <RadioGroup
                  label={t("tally.reviews.candidates")}
                  value={r.candidates.some((c) => c.id === target?.id) ? (target?.id ?? null) : null}
                  onChange={(id) => setTarget({ id, name: r.candidates.find((c) => c.id === id)?.name ?? "" })}
                  options={r.candidates.map((c) => ({ value: c.id, label: c.name }))}
                />
              )}
              {isLedger ? (
                <PartyPicker label={t("tally.reviews.searchParty")} value={target && !r.candidates.some((c) => c.id === target.id) ? target.id : ""} allowCreate={false} onChange={(id, o) => setTarget(id ? { id, name: String(o?.label ?? "") } : null)} />
              ) : (
                <ProductPicker label={t("tally.reviews.searchProduct")} value={target && !r.candidates.some((c) => c.id === target.id) ? target.id : ""} onChange={(id, o) => setTarget(id ? { id, name: String(o?.label ?? "") } : null)} />
              )}
            </>
          )}
          {error && (
            <p role="alert" className="m-0 text-[12.5px] text-block-ink">
              {error}
            </p>
          )}
        </DialogBody>
      )}
    </Dialog>
  );
}
