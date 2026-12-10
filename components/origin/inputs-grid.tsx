"use client";

// ORG-01 bill of materials (GridEditor): input, HS code (HS search), country of origin, value in the price currency.
import { useMemo } from "react";
import { GridEditor, type GridColumn, type PickerOption } from "@/components/patterns";
import { callOp } from "@/lib/api/core/ops";
import { useCountries } from "@/lib/api/reference";
import { useLooseT } from "@/components/products/shared";
import { useT } from "@/lib/i18n";
import { blankInputRow, isBlankRow, rowIssues, type InputRow } from "@/lib/api/origin";

export function InputsGrid({ rows, onChange, currency, readOnly }: { rows: InputRow[]; onChange: (rows: InputRow[]) => void; currency: string; readOnly: boolean }) {
  const t = useT("products");
  const lt = useLooseT("products");
  const countries = useCountries();

  const issue = (r: InputRow, col: "description" | "hs_code" | "value" | "origin") => {
    if (isBlankRow(r)) return null;
    const code = rowIssues(r)[col];
    return code ? lt(`origin.errors.${code}`) : null;
  };

  const columns = useMemo<GridColumn<InputRow>[]>(() => {
    const list = countries.data ?? [];
    return [
      { key: "description", header: t("origin.grid.description"), type: "text", width: 240, aliases: ["description", "input", "material", "item"], validate: (_v, r) => issue(r, "description") },
      {
        key: "hs_code",
        header: t("origin.grid.hs"),
        type: "picker",
        width: 190,
        placeholder: t("origin.grid.pickHs"),
        aliases: ["hs", "hs code", "hsn", "tariff"],
        picker: {
          search: async (q) => {
            const page = await callOp("search_hs", { query: { q: q.trim() || undefined, limit: 20 } });
            return (page.items ?? []).filter((h) => h.level !== "section").map<PickerOption>((h) => ({ value: h.code, label: h.code, hint: h.description }));
          },
          // Typed or pasted digits are kept as they are: the national code may be longer than the WCO list.
          resolve: (text) => (/^[\d.\s-]{4,16}$/.test(text.trim()) ? { value: text.replace(/[.\s-]/g, ""), label: text.trim() } : null),
          onPick: (_row, o) => ({ hs_code: o.value }),
          display: (r) => r.hs_code,
        },
        validate: (_v, r) => issue(r, "hs_code"),
      },
      {
        key: "origin",
        header: t("origin.grid.origin"),
        type: "picker",
        width: 150,
        placeholder: t("origin.grid.pickCountry"),
        aliases: ["origin", "country", "country of origin", "coo"],
        picker: {
          search: async (q) => {
            const s = q.trim().toLowerCase();
            return list.filter((c) => !s || `${c.iso2} ${c.iso3} ${c.name}`.toLowerCase().includes(s)).slice(0, 30).map<PickerOption>((c) => ({ value: c.iso2, label: c.name, hint: c.iso2 }));
          },
          resolve: (text) => {
            const c = list.find((x) => x.iso2 === text.trim().toUpperCase() || x.name.toLowerCase() === text.trim().toLowerCase());
            return c ? { value: c.iso2, label: c.name, hint: c.iso2 } : null;
          },
          onPick: (_row, o) => ({ origin: o.value }),
          display: (r) => r.origin,
        },
        validate: (_v, r) => issue(r, "origin"),
      },
      { key: "value", header: t("origin.grid.value", { currency }), type: "decimal", scale: 4, width: 150, min: "0", aliases: ["value", "amount", "cost", "price"], validate: (_v, r) => issue(r, "value") },
    ];
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t, lt, countries.data, currency]);

  return <GridEditor label={t("origin.grid.label")} columns={columns} rows={rows} onChange={onChange} newRow={() => blankInputRow(currency)} readOnly={readOnly} rowNoun={t("origin.grid.rowNoun")} minRows={3} />;
}
