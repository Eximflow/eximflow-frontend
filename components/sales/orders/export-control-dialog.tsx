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
  type ExportControlLine,
} from "@/lib/api/export-controls";
import { countryName } from "@/components/ui";
import { useSalesT, useSalesTx } from "../shared";

type YesNo = "yes" | "no";

export function ExportControlDialog({ orderId, line, regimeName, country, endUserId = null, canDecide, canWrite = true, onSaved, onClose }: { orderId: string; line: ExportControlLine; regimeName: string; country: string | null; endUserId?: string | null; canDecide: boolean; /** Without trade:write only an override of a flagged line is possible (backend require_any). */ canWrite?: boolean; onSaved?: () => void; onClose: () => void }) {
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
        const verdict = licenceVerdict(l, { regime: line.regime, country, endUserId, code: line.code, productId: line.product_id });
        const bal = balanceOf(l);
        const why = verdict.ok ? null : verdict.why === "country" ? tx("exportControl.dialog.why.country", { country: country ? countryName(country) : t("exportControl.dialog.countryUnknown") }) : tx(`exportControl.dialog.why.${verdict.why}`);
        const bits = [bal ? t("exportControl.dialog.balance", { amount: bal.unit.length === 3 ? formatMoney({ amount: bal.amount, currency: bal.unit }) : `${bal.amount} ${bal.unit}`.trim() }) : t("exportControl.dialog.balanceNone"), l.valid_to ? t("exportControl.dialog.validTo", { date: formatDate(`${l.valid_to}T00:00:00Z`, { day: "numeric", month: "short", year: "numeric" }, "UTC") }) : null, why].filter(Boolean);
        return { value: l.id, label: l.number, description: bits.join(" · "), disabled: !verdict.ok };
      }),
    [licences.items, line.regime, line.code, line.product_id, country, endUserId, t, tx],
  );

  const yes = anyCatchAllYes(Object.fromEntries(CATCH_ALL_QUESTIONS.map((k) => [k, answers[k] === "yes"])));
  const allAnswered = CATCH_ALL_QUESTIONS.every((k) => answers[k]);
  const blockedByRole = notListed && yes && !canDecide;
  // Only an approver can answer "yes"; someone without trade:write can only override what is already flagged.
  const flagged = line.status === "catch_all_flagged";
  const overrideOnly = !canWrite;
  const locked = overrideOnly; // the answers on file stay as they are

  const ready = notListed ? allAnswered && !blockedByRole && (!yes || reason.trim().length > 0) && (!overrideOnly || (flagged && yes)) : needLicence === "yes" ? !!licenceId : needLicence === "no" && reason.trim().length > 0;

  const submit = async () => {
    setError(null);
    try {
      if (notListed) {
        const catch_all = Object.fromEntries(CATCH_ALL_QUESTIONS.map((k) => [k, answers[k] === "yes"])) as never;
        const body = { licence_required: false, catch_all, reason: reason.trim() || null };
        if (!yes) await decide(line, { ...body, override: false });
        else {
          // The backend only takes an override on a line a "yes" already flagged: record the answers, then override.
          const recorded = flagged || overrideOnly ? line.decision : await decide(line, { ...body, override: false });
          await decide(line, { ...body, override: true }, recorded);
        }
      } else {
        await decide(line, { licence_required: needLicence === "yes", licence_id: needLicence === "yes" ? licenceId : null, override: false, reason: reason.trim() || null });
      }
      toast(t("exportControl.dialog.saved", { n: line.line_no }), { tone: "ok" });
      onSaved?.();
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
                disabled={locked}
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
