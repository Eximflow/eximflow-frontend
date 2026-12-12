"use client";

// ORG-01 new worksheet: the agreement and the price; the bill of materials is filled on the worksheet page.
import { ErrorPanel } from "@/components/patterns";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { Button, Callout, CurrencyPicker, Dialog, minorUnits, NumberInput, Select, useToast } from "@/components/ui";
import { useT } from "@/lib/i18n";
import { useCreateOriginWorksheet, useOriginAgreements } from "@/lib/api/origin/hooks";
import { useProduct } from "@/lib/api/products/hooks";
import { useWorkspace } from "@/lib/api/workspace/hooks";
import { changeAgreement, pairBody, type PriceBasis, type TradingPair } from "@/lib/api/origin";
import { useOriginProblem, type OriginProblem } from "./shared";
import { BasisField, EditionNote, TradingPairFields, usePairBlock, type PairErrors } from "./trading-pair";

export function NewWorksheetDialog({ productId, onClose }: { productId: string; onClose: () => void }) {
  const t = useT("products");
  const router = useRouter();
  const toast = useToast();
  const problemOf = useOriginProblem();
  const home = useWorkspace().data?.country;
  const product = useProduct(productId);
  const agreements = useOriginAgreements();
  const create = useCreateOriginWorksheet(productId);
  const [agreement, setAgreement] = useState("");
  const [basis, setBasis] = useState<PriceBasis>("FOB");
  const [price, setPrice] = useState("");
  const [currency, setCurrency] = useState("USD");
  const [submitted, setSubmitted] = useState(false);
  const [pair, setPair] = useState<TradingPair>({ exporting: "", importing: "" });
  const [validFrom, setValidFrom] = useState<string | null>(null);
  const [basisNote, setBasisNote] = useState<string | null>(null);
  const [error, setError] = useState<OriginProblem | null>(null);
  const picked = (agreements.data ?? []).find((a) => a.code === agreement);
  const block = usePairBlock(picked, pair);

  const chooseAgreement = (code: string) => {
    const next = (agreements.data ?? []).find((a) => a.code === code);
    const r = changeAgreement(next, { basis, pair }, home ?? null);
    setAgreement(code);
    setBasis(r.basis);
    setPair(r.pair);
    setBasisNote(r.basisChanged && next ? t("origin.pair.basisChanged", { basis: t(`origin.pair.basisWord.${r.basis}`), agreement: next.name }) : null);
    setError(null);
  };
  const fieldErrors: PairErrors = error?.field ? { [error.field]: error.text } : {};

  const submit = async () => {
    setSubmitted(true);
    setError(null);
    if (!agreement || block.blocked || !(Number(price) > 0) || (price.split(".")[1] ?? "").length > minorUnits(currency)) return;
    try {
      const w = await create.mutateAsync({ agreement_code: agreement, price_basis: basis, price_amount: price, price_currency: currency, inputs: [], ...pairBody(pair), ...(validFrom ? { valid_from: validFrom } : {}) });
      toast(t("origin.dialog.create"), { tone: "ok" });
      router.push(`/products/${productId}/origin/${w.id}`);
    } catch (err) {
      setError(problemOf(err, { agreement: picked, productHs: product.data?.hs_code ?? undefined, pair }));
    }
  };

  return (
    <Dialog
      open
      onClose={onClose}
      title={t("origin.dialog.title")}
      description={t("origin.dialog.hint")}
      footer={
        <>
          <Button variant="ghost" onClick={onClose}>
            {t("origin.dialog.cancel")}
          </Button>
          <Button variant="primary" loading={create.isPending} disabled={block.notInForce !== null} onClick={submit}>
            {t("origin.dialog.create")}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-4 px-5 py-4">
        {agreements.isError && <ErrorPanel compact error={agreements.error} onRetry={() => void agreements.refetch()} />}
        <Select
          label={t("origin.fields.agreement")}
          value={agreement}
          onChange={chooseAgreement}
          placeholder={t("origin.dialog.agreementPlaceholder")}
          options={(agreements.data ?? []).map((a) => ({ value: a.code, label: a.status === "to_verify" ? t("origin.dialog.toVerify", { name: a.name }) : a.name }))}
          error={submitted && !agreement ? t("origin.dialog.agreementRequired") : undefined}
        />
        <EditionNote agreement={picked} />
        <TradingPairFields agreement={picked} pair={pair} onPair={(p) => { setPair(p); setError(null); }} validFrom={validFrom} onValidFrom={(d) => { setValidFrom(d); setError(null); }} showRequired={submitted} errors={fieldErrors} />
        <BasisField agreement={picked} basis={basis} onBasis={setBasis} changedNote={basisNote} />
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2">
          <NumberInput label={t("origin.fields.price")} value={price} onChange={setPrice} scale={minorUnits(currency)} min="0" error={submitted && !(Number(price) > 0) ? t("origin.dialog.priceRequired") : undefined} />
          <CurrencyPicker label={t("origin.fields.currency")} value={currency} onChange={setCurrency} />
        </div>
        {error && (
          <Callout tone={error.code === "origin_hs_edition_changed" ? "warn" : "block"}>
            <span role="alert" data-testid="origin-error">
              {error.text}
            </span>
          </Callout>
        )}
      </div>
    </Dialog>
  );
}
