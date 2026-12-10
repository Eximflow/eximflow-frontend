import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { localeDir, matchAcceptLanguage, matchLocale, htmlLang, scriptFont, NAMESPACES } from "@/lib/i18n/config";
import { enMessages, loadMessages, mergeMessages } from "@/lib/i18n/messages";
import { pseudoMessage } from "@/lib/i18n/pseudo";
import { makeTranslator } from "@/lib/i18n/translator";
import { I18nProvider, useT, useDir } from "@/lib/i18n/provider";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn() }), usePathname: () => "/" }));

describe("locale matching", () => {
  it("matches exact, case-insensitive and by language", () => {
    expect(matchLocale("es")).toBe("es");
    expect(matchLocale("es-MX")).toBe("es");
    expect(matchLocale("EN-xa")).toBe("en-XA");
    expect(matchLocale("sw")).toBe("en");
    expect(matchLocale(undefined)).toBe("en");
  });
  it("ranks Accept-Language by q", () => {
    expect(matchAcceptLanguage("sw;q=0.9, fr-CA;q=0.8, en;q=0.5")).toBe("fr");
    expect(matchAcceptLanguage("en-GB,en;q=0.9,de;q=0.8")).toBe("en");
    expect(matchAcceptLanguage("")).toBe("en");
  });
  it("knows direction, html lang and script fonts", () => {
    expect(localeDir("ar")).toBe("rtl");
    expect(localeDir("he")).toBe("rtl");
    expect(localeDir("ar-XB")).toBe("rtl");
    expect(localeDir("en-XA")).toBe("ltr");
    expect(htmlLang("en-XA")).toBe("en");
    expect(scriptFont("ja")).toBe("jp");
    expect(scriptFont("hi")).toBe("devanagari");
    expect(scriptFont("de")).toBeNull();
  });
  it("has a catalogue for every namespace", () => {
    for (const ns of NAMESPACES) expect(enMessages).toHaveProperty([ns]);
  });
});

describe("pseudo-locale", () => {
  it("accents letters, pads and brackets", () => {
    const p = pseudoMessage("Save changes");
    expect(p.startsWith("[Šáṽé çĥáñĝéš")).toBe(true);
    expect(p.endsWith("~]")).toBe(true);
  });
  it("keeps ICU arguments, plurals and tags intact", () => {
    expect(pseudoMessage("Hello {name}")).toMatch(/^\[Ĥéļļó \{name\} ~+\]$/);
    const plural = pseudoMessage("{count, plural, one {# item} other {# items}}");
    expect(plural).toContain("{count, plural, one {# íţéɱ} other {# íţéɱš}}");
    expect(pseudoMessage("Read <b>this</b>")).toContain("<b>ţĥíš</b>");
    expect(pseudoMessage("Due {at, date, short}")).toContain("{at, date, short}");
  });
  it("still formats through the translator", async () => {
    const xa = await loadMessages("en-XA");
    const t = makeTranslator("common", "en-XA", xa);
    expect(t("count.items", { count: 2 })).toMatch(/^\[2 íţéɱš ~+\]$/);
  });
});

describe("translator", () => {
  it("formats ICU plurals", () => {
    const t = makeTranslator("common");
    expect(t("count.items", { count: 0 })).toBe("No items");
    expect(t("count.items", { count: 1 })).toBe("1 item");
    expect(t("count.items", { count: 1200 })).toBe("1,200 items");
  });
  it("falls back to English, then to a readable key, without throwing", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const partial = mergeMessages(enMessages as never, { common: { actions: { save: "Guardar cambios" } } }) as typeof enMessages;
    const broken = { ...partial, common: { ...partial.common, actions: { save: "Guardar cambios" } } } as unknown as typeof enMessages;
    const t = makeTranslator("common", "es", broken);
    expect(t("actions.save")).toBe("Guardar cambios");
    expect(t("actions.cancel")).toBe("Cancel");
    const loose = t as unknown as (k: string) => string;
    expect(loose("actions.somethingNew")).toBe("Something new");
    warn.mockRestore();
  });
  it("merges catalogues key by key", () => {
    const merged = mergeMessages({ a: { b: "B", c: "C" } }, { a: { b: "Bé" } });
    expect(merged).toEqual({ a: { b: "Bé", c: "C" } });
  });
});

function Probe() {
  const t = useT("common");
  const dir = useDir();
  return (
    <p>{`${t("actions.save")} · ${dir}`}</p>
  );
}

describe("useT", () => {
  it("reads English without a provider", () => {
    render(<Probe />);
    expect(screen.getByText("Save changes · ltr")).toBeInTheDocument();
  });
  it("follows the provider's locale and direction", async () => {
    const xa = await loadMessages("en-XA");
    render(
      <I18nProvider locale="ar-XB" messages={xa}>
        <Probe />
      </I18nProvider>,
    );
    expect(screen.getByText(/Šáṽé çĥáñĝéš.*rtl/)).toBeInTheDocument();
  });
});
