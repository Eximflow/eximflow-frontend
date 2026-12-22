"use client";

import { useState, type ReactNode } from "react";
import { Button, Dialog, DialogBody, HSCodePicker, Textarea, useToast } from "@/components/ui";
import { formatHs, isFullIndianCode, normalizeHs, type HsRun } from "@/lib/api/products";
import type { useDecideHs } from "@/lib/api/products/hs-review-hooks";
import { useT } from "@/lib/i18n";

interface DecisionDialogProps {
  run: HsRun | null;
  /** The saved classification's version, null when nothing is saved. */
  version: number | null;
  /** The classification date the decision is for. */
  on: string;
  decide: ReturnType<typeof useDecideHs>;
  problem: ReactNode;
  onClose: () => void;
  /** The decision is saved. */
  onDone: () => void;
}

const REASON_MAX = 1000;

/** "Choose another code": any full tariff code, with the reason it is right. The server checks it is in force. */
export function CorrectDialog({ run, version, on, decide, problem, onClose, onDone, country }: DecisionDialogProps & { country: string }) {
  const t = useT("products");
  const toast = useToast();
  const [code, setCode] = useState("");
  const [reason, setReason] = useState("");
  const full = isFullIndianCode(code);
  const save = async () => {
    try {
      const { decision } = await decide.mutateAsync({ outcome: "corrected", run_id: run?.id ?? null, on, code, reason: reason.trim(), version });
      toast(t("hsReview.correctedToast", { code: decision.formatted ?? formatHs(code) }), { tone: "ok" });
      onDone();
    } catch {
      /* `problem` shows it */
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!decide.isPending}
      title={t("hsReview.chooseAnother")}
      description={t("hsReview.correctHint")}
      footer={<Actions onClose={onClose} busy={decide.isPending} disabled={!full || !reason.trim()} label={t("hsReview.saveCode")} onConfirm={save} />}
    >
      <DialogBody className="flex flex-col gap-4">
        {problem}
        <HSCodePicker
          label={t("classification.exportCode")}
          required
          country={country}
          value={code}
          onChange={(v) => {
            setCode(normalizeHs(v));
            decide.reset();
          }}
          error={code && !full ? t("hsReview.fullCodeNeeded") : undefined}
        />
        <Textarea label={t("hsReview.reason")} required value={reason} onChange={setReason} maxLength={REASON_MAX} />
      </DialogBody>
    </Dialog>
  );
}

export function RejectDialog({ run, version, on, decide, problem, onClose, onDone }: DecisionDialogProps & { run: HsRun }) {
  const t = useT("products");
  const toast = useToast();
  const [reason, setReason] = useState("");
  const reject = async () => {
    try {
      await decide.mutateAsync({ outcome: "rejected", run_id: run.id, on, reason: reason.trim(), version });
      toast(t("hsReview.rejectedToast"), { tone: "ok" });
      onDone();
    } catch {
      /* `problem` shows it */
    }
  };
  return (
    <Dialog
      open
      onClose={onClose}
      dismissible={!decide.isPending}
      title={t("hsReview.reject")}
      description={t("hsReview.rejectHint")}
      footer={<Actions onClose={onClose} busy={decide.isPending} disabled={!reason.trim()} label={t("hsReview.reject")} onConfirm={reject} />}
    >
      <DialogBody className="flex flex-col gap-4">
        {problem}
        <Textarea label={t("hsReview.reason")} required value={reason} onChange={setReason} maxLength={REASON_MAX} />
      </DialogBody>
    </Dialog>
  );
}

function Actions({ onClose, busy, disabled, label, onConfirm }: { onClose: () => void; busy: boolean; disabled: boolean; label: string; onConfirm: () => Promise<void> }) {
  const t = useT("products");
  return (
    <>
      <Button variant="ghost" disabled={busy} onClick={onClose}>
        {t("form.cancel")}
      </Button>
      <Button variant="primary" loading={busy} disabled={disabled} onClick={() => void onConfirm()}>
        {label}
      </Button>
    </>
  );
}
