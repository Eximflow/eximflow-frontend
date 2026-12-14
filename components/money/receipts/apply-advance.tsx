"use client";

import { useRef, useState } from "react";
import { Button } from "@/components/ui";
import { useAdvancePreview, useApplyAdvance } from "@/lib/api/receipts/hooks";
import type { Advance } from "@/lib/api/receipts/application";
import { useT } from "@/lib/i18n";
import { useErrorText } from "@/lib/i18n/errors";
import { formatMoney } from "@/lib/format";
import { useMoneyT } from "../shared";

export function ApplyAdvance({ advance }: { advance: Advance }) {
  const [open, setOpen] = useState(false);
  const t = useMoneyT();
  const common = useT("common");
  const errorText = useErrorText();
  const busy = useRef(false);
  const preview = useAdvancePreview(advance, open);
  const apply = useApplyAdvance();
  const money = (amount: string) => formatMoney({ amount, currency: advance.currency }, { display: "code" });
  if (apply.data) return <p role="status">{apply.data.advance.status_label}</p>;
  if (!open) return <Button onClick={() => setOpen(true)}>{t("receipt.match")}</Button>;
  const plan = preview.data;
  return <div className="flex flex-col items-start gap-2 text-sm">
    {preview.isFetching ? <p>{common("states.loading")}</p>
      : preview.isError ? <p role="alert">{errorText(preview.error)}</p>
      : !plan || apply.data === null ? <p role="alert">{t("receipt.noSplit")}</p>
      : <>
        {plan.map((line) => <div key={line.id}>
          <strong>{line.ref}</strong> · {t("allocate.outstanding")} {money(line.outstanding)} · {t("allocate.amount")} {money(line.amount)}
        </div>)}
        <Button disabled={apply.isPending || apply.isSuccess} onClick={async () => {
          if (busy.current) return;
          busy.current = true;
          try { await apply.mutateAsync({ advance, plan }); }
          catch { /* Display the server error below. */ }
          finally { busy.current = false; }
        }}>{t("allocate.confirm")}</Button>
      </>}
    {apply.isError && <p role="alert">{errorText(apply.error)}</p>}
    <Button disabled={apply.isPending} onClick={() => { apply.reset(); setOpen(false); }}>{common("actions.cancel")}</Button>
  </div>;
}
