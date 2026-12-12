"use client";

// ENQ-03: "From the lead (not verified)" — what a website form or marketplace sent, shown as plain text (never links
// or HTML) on an enquiry that has no buyer yet. "Set buyer" picks an existing party through the normal update
// (If-Match); "Create party from this lead" asks the member to check the details first and opens the new-party
// drawer. Nothing is sent to the lead.
import { useState } from "react";
import { isConflictError } from "@/lib/api/core/errors";
import { useUpdateEnquiry } from "@/lib/api/enquiries/hooks";
import { leadEntries } from "@/lib/api/lead-sources/logic";
import { useErrorText } from "@/lib/i18n/errors";
import { partyName } from "@/lib/api/parties/logic";
import type { Party } from "@/lib/api/parties/types";
import type { Requirement } from "@/lib/api/sales";
import { NewPartyDrawer } from "@/components/parties/new-party-drawer";
import { Button, Callout, Checkbox, Dialog, DialogBody, useToast } from "@/components/ui";
import { CustomerPicker } from "../pickers";
import { Section, useSalesAccess, useSalesT, useSalesTx } from "../shared";

type LeadEnquiry = Pick<Requirement, "id" | "version" | "customer_id" | "lead" | "lead_duplicates" | "lead_source_name" | "archived_at">;

export function LeadPanel({ enquiry, onReload }: { enquiry: LeadEnquiry; onReload?: () => void }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const access = useSalesAccess();
  const update = useUpdateEnquiry(enquiry.id);
  const [dialog, setDialog] = useState<null | "pick" | "confirm">(null);
  const [creating, setCreating] = useState(false);
  const [buyer, setBuyer] = useState("");
  const [buyerName, setBuyerName] = useState("");
  const [checked, setChecked] = useState(false);
  const [error, setError] = useState<{ text: string; stale: boolean } | null>(null);
  const lead = enquiry.lead;
  // The panel shows while the lead has no buyer; the dialogs stay mounted while open, so a save that sets the buyer
  // (optimistically) does not unmount the dialog under it.
  const showPanel = !!lead && !enquiry.customer_id;
  const entries = lead ? leadEntries(lead) : [];
  const canAct = access.canWrite && !enquiry.archived_at;
  const sourceName = lead?.source_name ?? enquiry.lead_source_name;
  const closePick = () => {
    setDialog(null);
    setBuyer("");
    setBuyerName("");
    setError(null);
  };
  const closeConfirm = () => {
    setDialog(null);
    setChecked(false);
  };
  const save = async () => {
    if (!buyer) return;
    setError(null);
    try {
      const saved = await update.mutateAsync({ body: { customer_id: buyer }, version: enquiry.version });
      const name = saved.customer_name ?? buyerName;
      toast(name ? t("lead.linked", { name }) : t("lead.linkedPlain"), { tone: "ok" });
      closePick();
    } catch (err) {
      setError(isConflictError(err) ? { text: t("lead.stale"), stale: true } : { text: errorText(err), stale: false });
    }
  };

  const linkCreated = async (party: Party) => {
    try {
      await update.mutateAsync({ body: { customer_id: party.id }, version: enquiry.version });
      toast(t("lead.linked", { name: partyName(party) }), { tone: "ok" });
    } catch (err) {
      // The party exists but is not linked: point at "Set buyer" so the member does not create a second one.
      toast(isConflictError(err) ? t("lead.linkedNotSet", { name: partyName(party) }) : errorText(err), { tone: "block" });
    }
  };

  return (
    <>
      {showPanel && lead && (
      <Section id="lead-panel" title={t("lead.title")} className="border-warn/40">
        <div className="flex flex-col gap-3">
          <p className="m-0 text-[13px] text-ink-3">{t("lead.note")}</p>
          {sourceName && <p className="m-0 text-[12.5px] text-ink-4">{t("lead.via", { source: sourceName })}</p>}
          <dl className="m-0 grid grid-cols-1 gap-x-6 gap-y-3 sm:grid-cols-2">
            {entries.map(({ field, value }) => (
              <div key={field} className={field === "message" ? "flex min-w-0 flex-col gap-0.5 sm:col-span-2" : "flex min-w-0 flex-col gap-0.5"}>
                <dt className="text-[12px] text-ink-4">{tx(`lead.field.${field}`)}</dt>
                {/* Plain text only: React escapes it; never a link, mailto or HTML. */}
                <dd className="m-0 min-w-0 whitespace-pre-line break-words text-[13.5px] text-ink">{value}</dd>
              </div>
            ))}
          </dl>
          {enquiry.lead_duplicates > 0 && <p className="m-0 text-[12.5px] text-warn-ink">{t("lead.duplicatesHint", { count: enquiry.lead_duplicates })}</p>}
          {canAct && (
            <div className="flex flex-wrap gap-2">
              <Button variant="primary" onClick={() => setDialog("pick")}>
                {t("lead.setBuyer")}
              </Button>
              <Button onClick={() => setDialog("confirm")}>{t("lead.createParty")}</Button>
            </div>
          )}
        </div>
      </Section>
      )}

      <Dialog
        open={dialog === "pick"}
        onClose={closePick}
        size="sm"
        title={t("lead.pickTitle")}
        description={t("lead.pickBody")}
        footer={
          <>
            <Button variant="secondary" onClick={closePick} disabled={update.isPending}>
              {t("lead.pickCancel")}
            </Button>
            <Button variant="primary" onClick={() => void save()} disabled={!buyer} loading={update.isPending}>
              {t("lead.pickConfirm")}
            </Button>
          </>
        }
      >
        <DialogBody className="flex flex-col gap-3">
          <CustomerPicker
            label={t("lead.pickLabel")}
            value={buyer}
            onChange={(id, c) => {
              setBuyer(id);
              setBuyerName(c?.name ?? "");
            }}
          />
          {error && (
            <Callout
              tone="block"
              action={
                error.stale && onReload ? (
                  <Button
                    size="sm"
                    onClick={() => {
                      onReload();
                      closePick();
                    }}
                  >
                    {t("lead.reload")}
                  </Button>
                ) : undefined
              }
            >
              {error.text}
            </Callout>
          )}
        </DialogBody>
      </Dialog>

      <Dialog
        open={dialog === "confirm"}
        onClose={closeConfirm}
        size="md"
        title={t("lead.confirmTitle")}
        description={t("lead.confirmBody")}
        footer={
          <>
            <Button variant="secondary" onClick={closeConfirm}>
              {t("lead.confirmCancel")}
            </Button>
            <Button
              variant="primary"
              disabled={!checked}
              onClick={() => {
                setDialog(null);
                setCreating(true);
              }}
            >
              {t("lead.confirmOpen")}
            </Button>
          </>
        }
      >
        <DialogBody className="flex flex-col gap-3">
          <dl className="m-0 flex flex-col gap-2">
            {entries
              .filter((e) => e.field !== "message" && e.field !== "product" && e.field !== "quantity" && e.field !== "source_ref")
              .map(({ field, value }) => (
                <div key={field} className="flex min-w-0 flex-col gap-0.5">
                  <dt className="text-[12px] text-ink-4">{tx(`lead.field.${field}`)}</dt>
                  <dd className="m-0 min-w-0 break-words text-[13.5px] text-ink">{value}</dd>
                </div>
              ))}
          </dl>
          <Checkbox checked={checked} onChange={setChecked} label={t("lead.confirmCheck")} />
        </DialogBody>
      </Dialog>

      {/* The lead's company, country, email and phone start the form; the new party is linked as the buyer (If-Match) and the member stays here. */}
      {creating && (
        <NewPartyDrawer
          open
          defaultRole="customer"
          initialName={lead?.company ?? lead?.contact_name ?? ""}
          initial={{ email: lead?.email, phone: lead?.phone, country: lead?.country, contactName: lead?.contact_name }}
          onCreated={(party) => void linkCreated(party)}
          onClose={() => {
            setCreating(false);
            setChecked(false);
          }}
        />
      )}
    </>
  );
}
