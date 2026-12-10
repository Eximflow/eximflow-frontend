"use client";

/** Export-control decision for one order line under one regime (BE #116): licence or none, or the catch-all questions. */
import { useMemo, useState } from "react";
import { Callout, Button, Dialog, DialogBody, RadioGroup, Skeleton, Textarea, useToast } from "@/components/ui";
import { useErrorText } from "@/lib/i18n/errors";
import { formatDate, formatMoney } from "@/lib/format";
import {
  CATCH_ALL_QUESTIONS,
  anyCatchAllYes,
  balanceOf,
  licenceVerdict,
  useDecideOrderLine,
  useExportLicences,
  type CatchAllKey,
  type ExportControlDecisionBody,
  type ExportControlLine,
} from "@/lib/api/export-controls";
import { countryName } from "@/components/ui";
import { useSalesT, useSalesTx } from "../shared";

type YesNo = "yes" | "no";

export function ExportControlDialog({ orderId, line, regimeName, country, canDecide, onClose }: { orderId: string; line: ExportControlLine; regimeName: string; country: string | null; canDecide: boolean; onClose: () => void }) {
  const t = useSalesT();
  const tx = useSalesTx();
  const toast = useToast();
  const errorText = useErrorText();
  const { decide, isPending } = useDecideOrderLine(orderId);
  const prev = line.decision;
  const notListed = line.not_listed === true;

  const [needLicence, setNeedLicence] = useState<YesNo | null>(prev ? (prev.licence_required ? "yes" : "no") : null);
  const [licenceId, setLicenceId] = useState<string | null>(prev?.licence_id ?? null);
  const [reason, setReason] = useState(prev?.reason ?? "");
  const [answers, setAnswers] = useState<Partial<Record<CatchAllKey, YesNo>>>(() => Object.fromEntries(Object.entries(prev?.catch_all ?? {}).map(([k, v]) => [k, v ? "yes" : "no"])));
  const [error, setError] = useState<string | null>(null);

  const licences = useExportLicences({ regime: line.regime });
  const options = useMemo(
    () =>
      licences.items.map((l) => {
        const verdict = licenceVerdict(l, line.regime, country);
        const bal = balanceOf(l);
        const why = verdict.ok ? null : verdict.why === "country" ? tx("exportControl.dialog.why.country", { country: country ? countryName(country) : t("exportControl.dialog.countryUnknown") }) : tx(`exportControl.dialog.why.${verdict.why}`);
        const bits = [bal ? t("exportControl.dialog.balance", { amount: bal.unit.length === 3 ? formatMoney({ amount: bal.amount, currency: bal.unit }) : `${bal.amount} ${bal.unit}`.trim() }) : t("exportControl.dialog.balanceNone"), l.valid_to ? t("exportControl.dialog.validTo", { date: formatDate(`${l.valid_to}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC") }) : null, why].filter(Boolean);
        return { value: l.id, label: l.number, description: bits.join(" · "), disabled: !verdict.ok };
      }),
    [licences.items, line.regime, country, t, tx],
  );

  const yes = anyCatchAllYes(Object.fromEntries(CATCH_ALL_QUESTIONS.map((k) => [k, answers[k] === "yes"])));
  const allAnswered = CATCH_ALL_QUESTIONS.every((k) => answers[k]);
  const blockedByRole = notListed && yes && !canDecide;

  const ready = notListed ? allAnswered && !blockedByRole && (!yes || reason.trim().length > 0) : needLicence === "yes" ? !!licenceId : needLicence === "no" && reason.trim().length > 0;

  const submit = async () => {
    setError(null);
    const body: ExportControlDecisionBody = notListed
      ? { licence_required: false, catch_all: Object.fromEntries(CATCH_ALL_QUESTIONS.map((k) => [k, answers[k] === "yes"])) as never, override: yes, reason: reason.trim() || null }
      : { licence_required: needLicence === "yes", licence_id: needLicence === "yes" ? licenceId : null, override: false, reason: reason.trim() || null };
    try {
      await decide(line, body);
      toast(t("exportControl.dialog.saved", { n: line.line_no }), { tone: "ok" });
      onClose();
    } catch (err) {
      setError(errorText(err));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      size="md"
      title={t("exportControl.dialog.title", { n: line.line_no })}
      description={t("exportControl.dialog.subtitle", { regime: regimeName, code: line.code ?? t("exportControl.dialog.notListed") })}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("common.cancel")}
          </Button>
          <Button variant="primary" disabled={!ready} loading={isPending} onClick={() => void submit()}>
            {t("exportControl.dialog.save")}
          </Button>
        </>
      }
    >
      <DialogBody className="flex flex-col gap-4">
        {notListed ? (
          <>
            <p className="m-0 text-[13px] text-ink-3">{t("exportControl.dialog.catchAllIntro", { country: country ? countryName(country) : t("exportControl.dialog.countryUnknown") })}</p>
            {CATCH_ALL_QUESTIONS.map((k) => (
              <RadioGroup<YesNo>
                key={k}
                label={t(`exportControl.dialog.questions.${k}`)}
                orientation="horizontal"
                value={answers[k] ?? null}
                onChange={(v) => setAnswers((a) => ({ ...a, [k]: v }))}
                options={[
                  { value: "no", label: t("common.no") },
                  { value: "yes", label: t("common.yes") },
                ]}
              />
            ))}
            {yes && (
              <>
                {canDecide ? <p className="m-0 text-[12.5px] text-ink-3">{t("exportControl.dialog.overrideNote")}</p> : <Callout tone="warn">{t("exportControl.dialog.needsApprover")}</Callout>}
                <Textarea label={t("exportControl.dialog.overrideReason")} required value={reason} onChange={setReason} disabled={!canDecide} />
              </>
            )}
          </>
        ) : (
          <>
            <RadioGroup<YesNo>
              label={t("exportControl.dialog.needLicence")}
              value={needLicence}
              onChange={setNeedLicence}
              options={[
                { value: "yes", label: t("exportControl.dialog.licenceYes") },
                { value: "no", label: t("exportControl.dialog.licenceNo") },
              ]}
            />
            {needLicence === "yes" &&
              (licences.query.isLoading ? (
                <Skeleton className="h-16 w-full" />
              ) : options.length === 0 ? (
                <Callout tone="info">{t("exportControl.dialog.noLicences", { regime: regimeName })}</Callout>
              ) : (
                <RadioGroup<string> label={t("exportControl.dialog.pickLicence")} variant="cards" value={licenceId} onChange={setLicenceId} options={options} />
              ))}
            {needLicence === "no" && <Textarea label={t("exportControl.dialog.reason")} required value={reason} onChange={setReason} />}
          </>
        )}
        {error && (
          <p role="alert" className="m-0 text-[13px] text-block-ink">
            {error}
          </p>
        )}
      </DialogBody>
    </Dialog>
  );
}
