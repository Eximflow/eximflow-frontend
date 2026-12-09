// Pure checks and text for specification parameters (PRD-06), shared by the tab, the editor and the CoA screens.
import type { ProductSpec } from "@/lib/api/products";
import { cmp, tryDec } from "@/lib/api/products/decimal";
import type { IssueLike } from "../shared";

/** The checks (mirror the mock's, PRD-06): a parameter, a limit, and max not below min. */
export function checkSpecDraft(s: { parameter: string; min_value: string; max_value: string; text_limit: string }): IssueLike[] {
  const out: IssueLike[] = [];
  if (!s.parameter.trim()) out.push({ code: "parameter_required", field: "parameter" });
  if (!s.min_value && !s.max_value && !s.text_limit.trim()) out.push({ code: "limit_required", field: "min_value" });
  const lo = s.min_value ? tryDec(s.min_value) : null;
  const hi = s.max_value ? tryDec(s.max_value) : null;
  if (lo && hi && cmp(lo, hi) > 0) out.push({ code: "limits_order", field: "max_value" });
  return out;
}

export function limitText(s: Pick<ProductSpec, "min_value" | "max_value" | "text_limit" | "unit">, t: (k: "specs.between" | "specs.atLeast" | "specs.atMost", p: Record<string, string>) => string): string {
  const u = s.unit ? ` ${s.unit}` : "";
  if (s.min_value && s.max_value) return t("specs.between", { min: s.min_value, max: s.max_value, unit: u });
  if (s.min_value) return t("specs.atLeast", { min: s.min_value, unit: u });
  if (s.max_value) return t("specs.atMost", { max: s.max_value, unit: u });
  return s.text_limit ?? "";
}
