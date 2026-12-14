import { homeCurrency } from "@/components/shell/access/geo";

export function companyCountry(address: string | undefined | null, home: string): string {
  return [address, home].find((value) => value && value !== "ZZ") ?? "";
}

export function companyDefaults(country: string): Partial<Record<"base_currency" | "fiscal_year_start_month" | "timezone", string>> {
  if (!country || country === "ZZ") return {};
  return {
    base_currency: homeCurrency(country),
    ...(country === "IN" ? { fiscal_year_start_month: "4", timezone: "Asia/Kolkata" } : {}),
  };
}
