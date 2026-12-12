"use client";

// #248: the order control ("Largest amount first" / "Most important first") and the AI's sentence under an item.
import { AiMark } from "@/components/ai/mark";
import { Segmented } from "@/components/ui";
import type { MoneyAtRiskAI, MoneyAtRiskLine, MoneyAtRiskOrder } from "@/lib/api/money-at-risk";
import { formatRelative } from "@/lib/format";
import { useMoneyT } from "./use-money-t";

/** `?order=ai` is the AI's order; anything else (or nothing) is the default order. */
export function orderFromParams(params: { get(name: string): string | null }): MoneyAtRiskOrder {
  return params.get("order") === "ai" ? "ai" : "default";
}

/** The current search string with `order` set (the default order leaves the parameter out); other parameters stay. */
export function paramsWithOrder(params: { toString(): string }, order: MoneyAtRiskOrder): string {
  const sp = new URLSearchParams(params.toString());
  if (order === "ai") sp.set("order", "ai");
  else sp.delete("order");
  return sp.toString();
}

/** Shown only when the server ranked the items (`ai` set) and the collections feature is on. */
export function OrderToggle({ order, ai, onChange }: { order: MoneyAtRiskOrder; ai: MoneyAtRiskAI; onChange: (order: MoneyAtRiskOrder) => void }) {
  const t = useMoneyT();
  return (
    <div data-order-toggle="" className="flex min-w-0 flex-col items-start gap-1">
      <Segmented
        label={t("ai.orderLabel")}
        value={order}
        onChange={onChange}
        items={[
          { key: "default", label: t("ai.orderDefault") },
          { key: "ai", label: t("ai.orderAi") },
        ]}
        className="max-w-full"
      />
      {order === "ai" && (
        <p data-ranked-by="" className="m-0 flex items-center gap-1.5 text-[12.5px] text-ink-3">
          <AiMark size={13} />
          <span>{t("ai.rankedBy", { when: formatRelative(ai.ranked_at) })}</span>
        </p>
      )}
    </div>
  );
}

/** The AI's one sentence about an item, marked as the AI's; the deterministic sentence above it always stays. */
export function AiSentence({ line }: { line: Pick<MoneyAtRiskLine, "ai_explanation"> }) {
  const t = useMoneyT();
  if (!line.ai_explanation) return null;
  return (
    <p data-ai-sentence="" className="m-0 flex items-start gap-1.5 text-[13px] leading-5 text-ink-2">
      <AiMark size={14} className="mt-[3px]" title={t("ai.suggestedBy")} />
      <span>{line.ai_explanation}</span>
    </p>
  );
}
