"use client";

// LEAD-01 lead sources: the namespace translator and the small pieces the dialogs share.
import { useState } from "react";
import { useT } from "@/lib/i18n";
import { Button, IconCopy } from "@/components/ui";
import type { LeadSource } from "@/lib/api/lead-sources/logic";
import type { Tx } from "../kit";

/** The settings catalogue, keys under `leadSources.`: `t("title")` for typed keys, `tx` for keys built at run time. */
export function useLeadT() {
  const base = useT("settings");
  const t = (key: string, values?: Record<string, string | number>) => (base as unknown as Tx)(`leadSources.${key}`, values);
  return { t, tx: t };
}

/** "Website" / "Marketplace · indiamart" / "Other". */
export function useKindLabel() {
  const { t } = useLeadT();
  return (s: Pick<LeadSource, "kind" | "marketplace">) => (s.kind === "marketplace" && s.marketplace ? t("marketplaceName", { name: s.marketplace }) : t(`kind.${s.kind}`));
}

/** A read-only value with a Copy button; if the clipboard refuses, the text stays selectable and a note says so. */
export function CopyField({ id, label, value, copyLabel, failedText, onCopied }: { id: string; label: string; value: string; copyLabel: string; failedText: string; onCopied: () => void }) {
  const [failed, setFailed] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setFailed(false);
      onCopied();
    } catch {
      // No logging: the error could carry the text we tried to copy.
      setFailed(true);
    }
  };
  return (
    <div className="flex flex-col gap-1.5">
      <span id={`${id}-label`} className="text-[12px] text-ink-4">
        {label}
      </span>
      <div className="flex items-stretch gap-2 max-md:flex-col">
        <code aria-labelledby={`${id}-label`} data-copy-value={id} className="mono min-w-0 flex-1 select-all break-all rounded-control border border-line bg-subtle px-3 py-2 text-[12.5px] text-ink">
          {value}
        </code>
        <Button icon={<IconCopy size={14} />} onClick={() => void copy()}>
          {copyLabel}
        </Button>
      </div>
      {failed && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {failedText}
        </p>
      )}
    </div>
  );
}
