"use client";

// SCR-01 Screen a party (by hand, screen_party): pick a party, screen it against every list now, open the result.
import { useState } from "react";
import { Button, Combobox, Dialog, DialogBody, Flag, useToast, type Option } from "@/components/ui";
import { useResetOnOpen } from "../kit";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { useRunScreening, useScreeningLists } from "@/lib/api/risk";
import { coverageIncomplete, screenedName } from "@/lib/api/risk/logic";
import { usePartySearch } from "@/lib/api/risk/lookups";

export function ScreenPartyDialog({ open, onClose, onScreened, partyId }: { open: boolean; onClose: () => void; onScreened: (screeningId: string) => void; partyId?: string }) {
  const t = useT("risk");
  const toast = useToast();
  const errorText = useErrorText();
  const [q, setQ] = useState("");
  const [value, setValue] = useState(partyId ?? "");
  const [picked, setPicked] = useState<Option | undefined>(undefined);
  const [error, setError] = useState<string | null>(null);
  const parties = usePartySearch(q);
  const run = useRunScreening();
  const sources = useScreeningLists();
  useResetOnOpen(open, () => {
      setValue(partyId ?? "");
      setError(null);
      setQ("");
  });

  const options = (parties.data ?? []).map((p) => ({ value: p.id, label: p.name, hint: p.country, leading: <Flag country={p.country} size={14} /> }));

  const submit = async () => {
    if (!value) {
      setError(t("screening.screenDialog.partyRequired"));
      return;
    }
    setError(null);
    try {
      const s = await run.mutateAsync({ partyId: value });
      const party = screenedName(s);
      if (s.status === "clear" && coverageIncomplete(s, sources.data?.lists)) toast(t("screening.partial"), { tone: "warn" });
      else toast(s.status === "clear" ? t("screening.screenDialog.clearToast", { party }) : t("screening.screenDialog.matchToast", { party, count: s.pending_count }), { tone: s.status === "clear" ? "ok" : "warn" });
      onClose();
      onScreened(s.id);
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open={open}
      onClose={onClose}
      title={t("screening.screenDialog.title")}
      description={t("screening.screenDialog.body")}
      dismissible={!run.isPending}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={run.isPending}>
            {t("kit.cancel")}
          </Button>
          <Button variant="primary" loading={run.isPending} onClick={submit}>
            {t("screening.actions.screenNow")}
          </Button>
        </>
      }
    >
      <DialogBody>
        <form
          noValidate
          onSubmit={(e) => {
            e.preventDefault();
            void submit();
          }}
        >
          <Combobox
            label={t("screening.col.party")}
            value={value}
            onChange={(v, o) => {
              setValue(v);
              setPicked(o);
            }}
            selectedOption={picked}
            options={options}
            onQueryChange={setQ}
            serverFiltered
            loading={parties.isFetching}
            placeholder={t("screening.screenDialog.placeholder")}
            required
            error={error ?? undefined}
            listMinWidth={360}
          />
        </form>
      </DialogBody>
    </Dialog>
  );
}
