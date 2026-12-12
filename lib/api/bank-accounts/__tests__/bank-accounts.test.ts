import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { ApiError, callOp, etagOf, setApiMode } from "@/lib/api/core";
import { resetSetupMocks, setMockActor } from "@/lib/api/setup/mock-kit";
import { bankAccountsMock as m, checkAba, checkBic, checkIban, checkIfsc, currenciesWithoutDefault, defaultFor, maskTail, validateBankAccountForm, withDefault } from "@/lib/api/bank-accounts";

async function fails(p: Promise<unknown>): Promise<ApiError> {
  try {
    await p;
  } catch (e) {
    return e as ApiError;
  }
  throw new Error("expected a failure");
}

const NEW = { label: "Standard Chartered (KES)", bank_name: "Standard Chartered Kenya", account_holder: "Demo Exports Ltd", country: "KE", currency: "KES", account_number: "0102 0300 4567 00", swift_bic: "SCBLKENXXXX" };

beforeEach(() => resetSetupMocks());
afterEach(() => setApiMode(null));

describe("bank account checks", () => {
  it("validates IBAN check digits and length", () => {
    expect(checkIban("DE89 3704 0044 0532 0130 00")).toEqual({ ok: true, value: "DE89370400440532013000" });
    expect(checkIban("DE88370400440532013000").ok).toBe(false);
    expect(checkIban("DE8937040044053201300").ok).toBe(false);
  });
  it("validates BIC format and country", () => {
    expect(checkBic("deutdeff").ok).toBe(true);
    expect(checkBic("DEUTDEFF", "FR").ok).toBe(false);
    expect(checkBic("DEU1DEFF").ok).toBe(false);
  });
  it("validates IFSC and ABA", () => {
    expect(checkIfsc("HDFC0000060").ok).toBe(true);
    expect(checkIfsc("HDFC1000060").ok).toBe(false);
    expect(checkAba("021000089").ok).toBe(true);
    expect(checkAba("021000088").ok).toBe(false);
  });
  it("masks like the server", () => {
    expect(maskTail("50200012345678")).toBe("••••5678");
    expect(maskTail("12345")).toBe("•••••");
    expect(maskTail(null)).toBeNull();
  });
  it("form check needs a number or IBAN", () => {
    expect(validateBankAccountForm({ ...NEW, account_number: "" }).account_number).toMatch(/account number or the IBAN/);
    expect(validateBankAccountForm(NEW)).toEqual({});
    expect(validateBankAccountForm({ ...NEW, iban: "DE00370400440532013000" }).iban).toMatch(/not valid/);
  });
  it("tracks defaults per currency", async () => {
    const rows = (await m.list()).items;
    expect(defaultFor(rows, "usd")?.label).toBe("HDFC EEFC (USD)");
    const citi = rows.find((a) => a.label.startsWith("Citibank"))!;
    const next = withDefault(rows, citi.id);
    expect(defaultFor(next, "USD")?.id).toBe(citi.id);
    expect(next.filter((a) => a.currency === "USD" && a.is_default)).toHaveLength(1);
    expect(currenciesWithoutDefault(next.map((a) => (a.currency === "EUR" ? { ...a, is_default: false } : a)))).toEqual(["EUR"]);
  });
});

describe("bank accounts mock adapter", () => {
  it("lists live accounts; archived only with records:archived", async () => {
    expect((await m.list()).items.every((a) => !a.archived_at)).toBe(true);
    expect((await m.list({ include_archived: true })).items.some((a) => a.archived_at)).toBe(true);
    setMockActor({ role: "sales" });
    expect((await fails(m.list({ include_archived: true }))).status).toBe(403);
  });

  it("masks numbers for people without bank:reveal", async () => {
    setMockActor({ role: "admin" });
    const a = (await m.list()).items.find((x) => x.currency === "INR")!;
    expect(a.masked).toBe(true);
    expect(a.account_number).toBe("••••5678");
    setMockActor({ role: "finance" });
    expect((await m.get(a.id)).account_number).toBe("50200012345678");
  });

  it("creates the first account of a currency as default, normalised", async () => {
    const a = await m.create(NEW);
    expect(a).toMatchObject({ account_number: "010203004567" + "00", is_default: true, version: 1, account_last4: "6700" });
  });

  it("rejects bad numbers with a field error", async () => {
    const e = await fails(m.create({ ...NEW, swift_bic: "SCBLUSXX" }));
    expect(e.status).toBe(422);
    expect(e.fieldErrors.swift_bic).toMatch(/is for US/);
    expect((await fails(m.create({ ...NEW, account_number: null }))).fieldErrors.account_number).toMatch(/account number or the IBAN/);
  });

  it("needs finance:write", async () => {
    setMockActor({ role: "admin" });
    const e = await fails(m.create(NEW));
    expect(e.status).toBe(403);
    expect(e.message).toMatch(/Record payments and change money settings/);
  });

  it("moves the default within a currency and enforces versions", async () => {
    const rows = (await m.list({ currency: "USD" })).items;
    const citi = rows.find((a) => !a.is_default)!;
    const updated = await m.update(citi.id, { is_default: true }, etagOf(citi));
    expect(updated.is_default).toBe(true);
    expect(updated.version).toBe(citi.version + 1);
    const after = (await m.list({ currency: "USD" })).items;
    expect(after.filter((a) => a.is_default).map((a) => a.id)).toEqual([citi.id]);
    expect((await fails(m.update(citi.id, { label: "x" }, etagOf(citi)))).status).toBe(412);
    expect((await fails(m.update(citi.id, { label: "x" }, ""))).status).toBe(428);
  });

  it("archives (clearing default) and refuses edits after", async () => {
    const eur = (await m.list({ currency: "EUR" })).items[0];
    await m.archive(eur.id, etagOf(eur));
    expect((await m.list({ currency: "EUR" })).items).toHaveLength(0);
    const archived = await m.get(eur.id);
    expect(archived.is_default).toBe(false);
    expect((await fails(m.update(eur.id, { label: "x" }, etagOf(archived)))).status).toBe(409);
  });

  it("answers the generated operations in mock mode", async () => {
    setApiMode("mock");
    const page = await callOp("list_bank_accounts", { query: { currency: "AED" } });
    expect(page.items[0].bank_name).toBe("Emirates NBD");
  });
});
