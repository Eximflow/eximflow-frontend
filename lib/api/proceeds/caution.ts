/**
 * The one caution bill the mocks share (BE #885/#998): the proceeds countdown, the alerts feed and money at risk all name
 * shipping bill 4410560 (declaration `cdId(61, 3)` in the proceeds mock, Veldhuis Pharma B.V.) with the limit 9 days away.
 * Kept free of mock state so any domain's fixtures may import it statically.
 */
export const CAUTION_BILL_N = 3;
export const CAUTION_BILL_ID = "00000000-0000-4000-8061-000000000003";
export const CAUTION_BILL_REF = "4410560";
export const CAUTION_DAYS = 9;
/** The backend's alert rule sentence (`export_proceeds_rules`), as the alert title carries it. */
export const CAUTION_RULE = "Further exports only against full advance payment or an irrevocable letter of credit";
/** The backend's `day_text`: `%d %b %Y`, e.g. "05 Jan 2027". */
export const cautionDate = (iso: string): string => new Date(`${iso}T00:00:00Z`).toLocaleDateString("en-GB", { day: "2-digit", month: "short", year: "numeric", timeZone: "UTC" });
