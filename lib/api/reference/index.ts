"use client";

/**
 * Reference data and lookups behind the domain pickers.
 *
 * - Reference lists (`/reference/*`: countries, currencies, Incoterms, units, package types, ISO 6346 size-types,
 *   ports, HS) are this module's: the http adapter is the typed operation, the mock adapter serves the generated
 *   datasets in `data/` (loaded lazily, so big tables never sit in a route bundle).
 * - Party, contact, product, member, payment-term and record search call the owning domain's real endpoints.
 *   In mock mode they use that domain's mock operation once it registers one (`defineMockOp`), and until then
 *   the small synthetic set in `fixtures.ts`.
 */
import { keepPreviousData, useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { components } from "@/lib/api/schema";
import { callOp, defineMockOp, getApiMode, hasMockOp, mockPage, mockResponse, opKey, type OperationId, type OpInit, type OpResult } from "@/lib/api/core";
import { PICKER_CONTACTS, PICKER_MEMBERS, PICKER_PARTIES, PICKER_PAYMENT_TERMS, PICKER_PRODUCTS, PICKER_RECORDS, type PartyRead, type PartyRole } from "./fixtures";

type S = components["schemas"];
export type CountryRead = S["CountryRead"];
export type CurrencyRead = S["CurrencyRead"];
export type IncotermRead = S["IncotermRead"];
export type UnitRead = S["UnitRead"];
export type UnitKind = S["UnitKind"];
export type PackageTypeRead = S["PackageTypeRead"];
export type ContainerTypeRead = S["ContainerTypeRead"];
export type PortRead = S["PortRead"];
export type HsEntryRead = S["HsEntryRead"];
export type HsLevel = S["HsLevel"];
export type TariffLineRead = S["TariffLineRead"];
export type { ContactRead, MemberRead, PartyRead, PartyRole, PaymentTermRead, ProductRead, SearchHitRead } from "./fixtures";
export type SubjectType = S["SubjectType"];

/* ---------------------------------------------------------------- search */

/** Every word of `q` appears in one of the fields (case- and accent-insensitive). */
export function matchesQuery(q: string | null | undefined, ...fields: (string | null | undefined)[]): boolean {
  const words = fold(q ?? "").split(/\s+/).filter(Boolean);
  if (!words.length) return true;
  const hay = fold(fields.filter(Boolean).join(" "));
  return words.every((w) => hay.includes(w));
}

export function fold(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
}

/** Exact code matches first, then prefix, then the rest (stable). */
export function rankByCode<T>(items: T[], q: string, code: (t: T) => string, name: (t: T) => string): T[] {
  const f = fold(q.trim());
  if (!f) return items;
  const score = (t: T) => {
    const c = fold(code(t));
    const n = fold(name(t));
    if (c === f) return 0;
    if (c.startsWith(f)) return 1;
    if (n.startsWith(f)) return 2;
    return 3;
  };
  return items.map((t, i) => [t, score(t), i] as const).sort((a, b) => a[1] - b[1] || a[2] - b[2]).map(([t]) => t);
}

/* ---------------------------------------------------- mock: /reference/* */

const data = {
  countries: () => import("./data/countries").then((m) => m.COUNTRIES),
  currencies: () => import("./data/currencies").then((m) => m.CURRENCIES),
  incoterms: () => import("./data/incoterms").then((m) => m.INCOTERMS),
  units: () => import("./data/units").then((m) => m.UNITS),
  packages: () => import("./data/package-types").then((m) => m.PACKAGE_TYPES),
  containers: () => import("./data/container-types").then((m) => m.CONTAINER_TYPES),
  ports: () => import("./data/ports").then((m) => m.PORTS),
  hs: () => import("./data/hs").then((m) => m.HS_ENTRIES),
};

let registered = false;

/** Registers the mock adapter for the reference operations (idempotent). */
export function registerReferenceMocks(): void {
  if (registered) return;
  registered = true;
  defineMockOp("list_countries", async () => mockResponse(await data.countries()));
  defineMockOp("list_currencies", async () => mockResponse(await data.currencies()));
  defineMockOp("list_incoterms", async () => mockResponse(await data.incoterms()));
  defineMockOp("list_units", async ({ query }) => {
    const all = await data.units();
    return mockResponse(query?.kind ? all.filter((u) => u.kind === query.kind) : all);
  });
  defineMockOp("list_package_types", async () => mockResponse(await data.packages()));
  defineMockOp("list_container_types", async () => mockResponse(await data.containers()));
  defineMockOp("list_ports", async ({ query }) => {
    const all = await data.ports();
    // Like the server: spaces collapse; the folded name contains the phrase, or the code starts with it; ordered by name, then code.
    const q = (query?.q ?? "").split(/\s+/).filter(Boolean).join(" ");
    const phrase = fold(q);
    const hits = all
      .filter((p) => (!query?.country || p.country_code === query.country.toUpperCase()) && (!query?.function || p.functions.includes(query.function)) && (!q || fold(p.name).includes(phrase) || p.unlocode.startsWith(q.toUpperCase())))
      .sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : a.unlocode < b.unlocode ? -1 : a.unlocode > b.unlocode ? 1 : 0));
    await mockResponse(null);
    return mockPage(hits, { cursor: query?.cursor, limit: query?.limit ?? 50 });
  });
  defineMockOp("get_port", async ({ path }) => {
    const p = (await data.ports()).find((x) => x.unlocode === path?.unlocode?.toUpperCase());
    if (!p) throw new Error(`Port ${path?.unlocode} was not found`);
    return mockResponse(p);
  });
  defineMockOp("search_hs", async ({ query }) => {
    const all = await data.hs();
    const q = (query?.q ?? "").trim();
    const digits = q.replace(/[\s.]/g, "");
    const hits = all.filter((h) => (!query?.level || h.level === query.level) && (/^\d+$/.test(digits) ? h.code.startsWith(digits) : matchesQuery(q, h.code, h.description)));
    await mockResponse(null);
    return mockPage(hits, { cursor: query?.cursor, limit: query?.limit ?? 50 });
  });
  defineMockOp("search_tariff", async ({ path, query }) => {
    const hs = await data.hs();
    // Synthetic national lines: two 8-digit lines per matching heading (structure only; real tariffs come from the pack).
    const q = (query?.q ?? "").replace(/[\s.]/g, "");
    const heads = hs.filter((h) => h.level === "heading" && (/^\d+$/.test(q) ? h.code.startsWith(q.slice(0, 4)) : matchesQuery(query?.q, h.description))).slice(0, 15);
    const lines: TariffLineRead[] = heads.flatMap((h) => ["1000", "9000"].map((tail) => {
      const code = `${h.code}${tail}`;
      return { code, country: path?.country ?? "", description: `${h.description}${tail === "9000" ? " — other" : ""}`, edition: "2026", formatted: `${code.slice(0, 4)}.${code.slice(4, 6)}.${code.slice(6)}`, hs6: code.slice(0, 6), schedule: "National tariff", unit: "KGM" };
    }));
    await mockResponse(null);
    return mockPage(lines, { cursor: query?.cursor, limit: query?.limit ?? 50 });
  });
}

registerReferenceMocks();

/* ---------------------------------------------- other domains (fallback) */

/** Call the real operation (http, or a mock the owning domain registered); otherwise run the local fallback. */
async function callOr<K extends OperationId>(id: K, init: OpInit<K>, fallback: () => Promise<OpResult<K>>): Promise<OpResult<K>> {
  if (getApiMode() === "http" || hasMockOp(id)) return (callOp as unknown as (id: K, init: OpInit<K>) => Promise<OpResult<K>>)(id, init);
  return fallback();
}

const localParties: PartyRead[] = [...PICKER_PARTIES];

/* ----------------------------------------------------------------- hooks */

const FOREVER = { staleTime: Infinity, gcTime: Infinity } as const;

function useRef<K extends OperationId>(id: K, init?: OpInit<K>) {
  return useQuery({
    queryKey: opKey(id, init),
    queryFn: ({ signal }) => (callOp as unknown as (id: K, init?: OpInit<K>) => Promise<OpResult<K>>)(id, { ...init, signal } as OpInit<K>),
    ...FOREVER,
  });
}

export const useCountries = () => useRef("list_countries");
export const useCurrencies = () => useRef("list_currencies");
export const useIncoterms = () => useRef("list_incoterms");
export const useUnits = (kind?: UnitKind) => useRef("list_units", kind ? { query: { kind } } : undefined);
export const usePackageTypes = () => useRef("list_package_types");
export const useContainerTypes = () => useRef("list_container_types");

export function usePortSearch(q: string, opts: { country?: string; enabled?: boolean; limit?: number } = {}) {
  const init = { query: { q: q.trim() || undefined, country: opts.country, limit: opts.limit ?? 30 } } as OpInit<"list_ports">;
  return useQuery({
    queryKey: opKey("list_ports", init),
    queryFn: ({ signal }) => callOp("list_ports", { ...init, signal }),
    enabled: opts.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: 5 * 60_000,
  });
}

export function usePort(unlocode: string | null | undefined) {
  return useQuery({
    queryKey: opKey("get_port", { path: { unlocode: unlocode ?? "" } }),
    queryFn: ({ signal }) => callOp("get_port", { path: { unlocode: unlocode! }, signal }),
    enabled: !!unlocode,
    ...FOREVER,
  });
}

export function useHsSearch(q: string, opts: { level?: HsLevel; enabled?: boolean } = {}) {
  const init = { query: { q: q.trim() || undefined, level: opts.level, limit: 40 } } as OpInit<"search_hs">;
  return useQuery({
    queryKey: opKey("search_hs", init),
    queryFn: ({ signal }) => callOp("search_hs", { ...init, signal }),
    enabled: opts.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
  });
}

export function useTariffSearch(country: string | null | undefined, q: string) {
  const init = { path: { country: country ?? "" }, query: { q: q.trim() || undefined, limit: 30 } } as OpInit<"search_tariff">;
  return useQuery({
    queryKey: opKey("search_tariff", init),
    queryFn: ({ signal }) => callOp("search_tariff", { path: { country: country ?? "" }, query: init.query, signal }),
    enabled: !!country && q.trim().length >= 2,
    placeholderData: keepPreviousData,
    staleTime: 10 * 60_000,
  });
}

type PartyPage = { items: PartyRead[]; next_cursor: string | null };

export function usePartySearch(q: string, opts: { role?: PartyRole; country?: string; enabled?: boolean } = {}) {
  const init = { query: { q: q.trim() || undefined, role: opts.role, country: opts.country, limit: 25 } } as OpInit<"list_parties">;
  return useQuery({
    queryKey: opKey("list_parties", init),
    queryFn: async ({ signal }) => {
      const res = (await callOr("list_parties", { ...init, signal }, async () =>
        mockResponse(mockPage(localParties.filter((p) => (!opts.role || p.roles.includes(opts.role)) && (!opts.country || p.country === opts.country) && matchesQuery(q, p.legal_name, p.display_name, p.country, ...p.tax_ids.map((t) => t.value))), { limit: 25 })) as Promise<OpResult<"list_parties">>,
      )) as unknown as PartyPage;
      return res.items ?? [];
    },
    enabled: opts.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useParty(id: string | null | undefined) {
  return useQuery({
    queryKey: opKey("get_party", { path: { party_id: id ?? "" } }),
    queryFn: ({ signal }) =>
      callOr("get_party", { path: { party_id: id! }, signal }, async () => {
        const p = localParties.find((x) => x.id === id);
        if (!p) throw new Error("Party not found");
        return mockResponse(p) as Promise<OpResult<"get_party">>;
      }),
    enabled: !!id,
    staleTime: 60_000,
  });
}

/** Create a party inline from a picker ("Add “Acme GmbH” as a customer"). */
export function useCreateParty() {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: { legal_name: string; country: string; roles: PartyRole[] }) =>
      callOr("create_party", { body } as OpInit<"create_party">, async () => {
        const created: PartyRead = { ...PICKER_PARTIES[0], id: `pty_${Date.now().toString(36)}`, legal_name: body.legal_name, display_name: null, country: body.country, roles: body.roles, tax_ids: [], default_currency: null, language: null };
        localParties.unshift(created);
        return mockResponse(created) as Promise<OpResult<"create_party">>;
      }),
    onSuccess: () => client.invalidateQueries({ queryKey: ["parties"] }),
  });
}

export function useContacts(partyId: string | null | undefined) {
  return useQuery({
    queryKey: opKey("list_contacts", { path: { party_id: partyId ?? "" } }),
    queryFn: ({ signal }) => callOr("list_contacts", { path: { party_id: partyId! }, signal }, () => mockResponse(PICKER_CONTACTS.filter((c) => c.party_id === partyId)) as Promise<OpResult<"list_contacts">>),
    enabled: !!partyId,
    staleTime: 60_000,
  });
}

export function useProductSearch(q: string, opts: { enabled?: boolean } = {}) {
  const init = { query: { q: q.trim() || undefined, limit: 25 } } as OpInit<"list_products">;
  return useQuery({
    queryKey: opKey("list_products", init),
    queryFn: async ({ signal }) => {
      const res = (await callOr("list_products", { ...init, signal }, () =>
        mockResponse(mockPage(PICKER_PRODUCTS.filter((p) => matchesQuery(q, p.sku, p.name, p.hs_code, p.cas_number)), { limit: 25 })) as Promise<OpResult<"list_products">>,
      )) as unknown as { items: S["ProductRead"][] };
      return res.items ?? [];
    },
    enabled: opts.enabled ?? true,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

export function useMembers() {
  return useQuery({
    queryKey: opKey("list_members"),
    queryFn: ({ signal }) => callOr("list_members", { signal }, () => mockResponse(PICKER_MEMBERS) as Promise<OpResult<"list_members">>),
    staleTime: 5 * 60_000,
  });
}

export function usePaymentTerms() {
  const init = { query: { limit: 100 } } as OpInit<"list_payment_terms">;
  return useQuery({
    queryKey: opKey("list_payment_terms", init),
    queryFn: async ({ signal }) => (await callOr("list_payment_terms", { ...init, signal }, () => mockResponse(mockPage(PICKER_PAYMENT_TERMS, { limit: 100 })) as Promise<OpResult<"list_payment_terms">>)).items,
    staleTime: 5 * 60_000,
  });
}

export function useRecordSearch(q: string, opts: { types?: SubjectType[]; enabled?: boolean } = {}) {
  const init = { query: { q: q.trim(), types: opts.types, limit: 20 } } as OpInit<"search_records">;
  return useQuery({
    queryKey: opKey("search_records", init),
    queryFn: async ({ signal }) =>
      (
        await callOr("search_records", { ...init, signal }, () =>
          mockResponse(mockPage(PICKER_RECORDS.filter((h) => (!opts.types?.length || opts.types.includes(h.subject_type)) && matchesQuery(q, h.subject.label, h.matched_text, h.subject.type_label)), { limit: 20 })) as Promise<OpResult<"search_records">>,
        )
      ).items,
    enabled: (opts.enabled ?? true) && q.trim().length >= 1,
    placeholderData: keepPreviousData,
    staleTime: 30_000,
  });
}

/* ---------------------------------------------------- sync helpers (Intl) */

/** ISO 4217 minor units from the platform (JPY 0, BHD 3, USD 2). */
export function minorUnits(currency: string): number {
  try {
    return new Intl.NumberFormat("en", { style: "currency", currency }).resolvedOptions().maximumFractionDigits ?? 2;
  } catch {
    return 2;
  }
}

const displayNames = new Map<string, Intl.DisplayNames>();

/** Localised region / currency / language name ("DE" → "Germany", "Deutschland" in de). */
export function displayName(type: "region" | "currency" | "language", code: string, locale = "en"): string {
  const key = `${type}:${locale}`;
  let dn = displayNames.get(key);
  if (!dn) {
    try {
      dn = new Intl.DisplayNames([locale], { type });
      displayNames.set(key, dn);
    } catch {
      return code;
    }
  }
  try {
    return dn.of(code) ?? code;
  } catch {
    return code;
  }
}
