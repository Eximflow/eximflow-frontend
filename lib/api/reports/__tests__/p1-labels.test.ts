/** Every P1 enum code the catalogue can show has a translation in every locale (ticket #159, review B1). */
import { readdirSync, readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { FREIGHT_MODE_LABELS, LC_STATUSES, LICENCE_PROGRAMMES, LICENCE_STATUSES, SALES_CATEGORY_LABELS, VARIANCE_DRIVER_LABELS, reportDefinition } from "../catalogue";

const ROOT = join(process.cwd(), "messages");
const LOCALES = readdirSync(ROOT).filter((d) => !d.includes("."));
type Tree = { [k: string]: string | Tree };
const load = (l: string) => JSON.parse(readFileSync(join(ROOT, l, "reports.json"), "utf8")) as Tree;
const at = (t: Tree, path: string): unknown => path.split(".").reduce<unknown>((o, k) => (o && typeof o === "object" ? (o as Tree)[k] : undefined), t);

/** Where `useReportLabels().code` looks: the field's section, then `status.<code>`; licence types are keyed in lower case. */
const keys = [
  ...[...LC_STATUSES, ...LICENCE_STATUSES, ...Object.keys(VARIANCE_DRIVER_LABELS), ...Object.keys(FREIGHT_MODE_LABELS)].map((c) => `status.${c}`),
  ...Object.keys(SALES_CATEGORY_LABELS).map((c) => `productCategories.${c}`),
  ...Object.keys(LICENCE_PROGRAMMES.IN).map((c) => `licenceTypes.${c.toLowerCase()}`),
  // Columns the P1 catalogue entries add beyond the first build.
  "columns.lc.currency",
  "columns.sales.last_order",
  "columns.sales.unit",
  "viewer.notAvailable.packNone",
];

describe("P1 labels in every locale (#159)", () => {
  it("has sixteen locales", () => expect(LOCALES).toHaveLength(16));

  it.each(LOCALES)("%s translates every P1 code and column", (locale) => {
    const t = load(locale);
    // The lookup falls back from the section to `status.<code>` ("other" is a category and a status).
    const found = (k: string) => [k, `status.${k.split(".").pop()}`].some((x) => typeof at(t, x) === "string" && (at(t, x) as string).trim() !== "");
    const missing = keys.filter((k) => (k.startsWith("productCategories.") ? !found(k) : typeof at(t, k) !== "string" || !(at(t, k) as string).trim()));
    expect(missing).toEqual([]);
  });

  it("every P1 column the catalogue has is labelled in English (the source of the others)", () => {
    const en = load("en");
    for (const key of ["lc", "sales", "margin", "freight", "licences"]) {
      for (const c of reportDefinition(key)!.columns) expect(typeof at(en, `columns.${key}.${c.key}`), `columns.${key}.${c.key}`).toBe("string");
    }
  });
});
