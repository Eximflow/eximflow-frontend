/**
 * #133: catalogues load per namespace. These tests run the browser path: NODE_ENV is not "test" while the i18n
 * modules load, so nothing is read synchronously and only the core namespaces ship (lib/i18n/catalogue.ts).
 */
import { act, cleanup, render, screen } from "@testing-library/react";
import { Component, Suspense, createElement, type ComponentType, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Every catalogue file the browser imported, as `locale/ns`. */
const loaded = vi.hoisted(() => [] as string[]);
/** A Spanish lc catalogue with one key translated and the rest missing (English fills them). */
const esLc = vi.hoisted(() => ({ register: { title: "Cartas de crédito" } }));

vi.mock("@/lib/i18n/loaders.gen", async (importOriginal) => {
  const { LOADERS } = await importOriginal<typeof import("@/lib/i18n/loaders.gen")>();
  const spied: typeof LOADERS = {};
  for (const [locale, files] of Object.entries(LOADERS)) {
    spied[locale] = Object.fromEntries(
      Object.entries(files).map(([ns, load]) => [
        ns,
        async () => {
          loaded.push(`${locale}/${ns}`);
          if (locale === "en" && ns === "risk") throw new Error("chunk failed to load");
          return locale === "es" && ns === "lc" ? { default: esLc } : load!();
        },
      ]),
    );
  }
  return { LOADERS: spied };
});
vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/",
  useParams: () => ({}),
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermission: () => true };
});
vi.setConfig({ testTimeout: 30_000 });

type Fresh = {
  I18nProvider: typeof import("@/lib/i18n/provider").I18nProvider;
  useT: typeof import("@/lib/i18n/provider").useT;
  catalogue: typeof import("@/lib/i18n/catalogue");
};

/** A fresh browser: new module instances, nothing loaded beyond the core. */
async function fresh(): Promise<Fresh> {
  vi.resetModules();
  vi.stubEnv("NODE_ENV", "development");
  const provider = await import("@/lib/i18n/provider");
  const catalogue = await import("@/lib/i18n/catalogue");
  vi.unstubAllEnvs();
  return { I18nProvider: provider.I18nProvider, useT: provider.useT, catalogue };
}

let warn: ReturnType<typeof vi.spyOn>;
beforeEach(() => {
  loaded.length = 0;
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  warn.mockRestore();
  vi.unstubAllEnvs();
});

/** i18n warnings (missing or unformattable keys) logged so far. */
const i18nWarnings = () => warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));

/** Renders inside an awaited act(), which lets React retry a component that suspended on a catalogue import. */
async function renderAsync(ui: ReactElement) {
  await act(async () => {
    render(ui);
  });
}

function inProvider(f: Fresh, locale: Parameters<Fresh["I18nProvider"]>[0]["locale"], children: ReactNode): ReactElement {
  const Provide = f.I18nProvider as unknown as ComponentType<{ locale: typeof locale; children?: ReactNode }>;
  return createElement(Provide, { locale }, createElement(Suspense, { fallback: createElement("p", null, "Loading…") }, children));
}

describe("AC2 a namespace loads on first use", () => {
  it("ships only the core, then loads lc when a screen asks for it and renders it", async () => {
    const f = await fresh();
    expect(f.catalogue.englishSync("common")).toBeDefined();
    expect(f.catalogue.englishSync("lc")).toBeUndefined();
    function Title() {
      const t = f.useT("lc");
      return createElement("h1", null, t("register.title"));
    }
    await renderAsync(inProvider(f, "en", createElement(Title)));
    expect(await screen.findByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
    expect(loaded).toEqual(["en/lc"]);
    expect(i18nWarnings()).toEqual([]);
  });

  it("core namespaces render on the first pass, without loading", async () => {
    const f = await fresh();
    function Save() {
      return createElement("button", null, f.useT("common")("actions.save"));
    }
    render(inProvider(f, "en", createElement(Save)));
    expect(screen.getByRole("button", { name: "Save changes" })).toBeInTheDocument();
    expect(loaded).toEqual([]);
  });

  it("takes namespaces the server rendered with from the page instead of loading them", async () => {
    const f = await fresh();
    globalThis.__efI18n = [{ locale: "en", namespaces: { lc: { register: { title: "Letters of credit" } } } }];
    function Title() {
      return createElement("h1", null, f.useT("lc")("register.title"));
    }
    render(inProvider(f, "en", createElement(Title)));
    expect(screen.getByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
    expect(loaded).toEqual([]);
    globalThis.__efI18n = undefined;
  });
});

describe("a catalogue that fails to download", () => {
  it("reaches the error boundary instead of retrying forever", async () => {
    const f = await fresh();
    const errors = vi.spyOn(console, "error").mockImplementation(() => {});
    class Boundary extends Component<{ children: ReactNode }, { error?: Error }> {
      state: { error?: Error } = {};
      static getDerivedStateFromError(error: Error) {
        return { error };
      }
      render() {
        return this.state.error ? createElement("p", null, `Failed: ${this.state.error.message}`) : this.props.children;
      }
    }
    function Risk() {
      return createElement("h1", null, f.useT("risk")("title" as never));
    }
    await renderAsync(createElement(Boundary, null, inProvider(f, "en", createElement(Risk))));
    expect(await screen.findByText("Failed: chunk failed to load")).toBeInTheDocument();
    expect(loaded).toEqual(["en/risk"]);
    errors.mockRestore();
  });
});

describe("AC3 locale fallback is unchanged", () => {
  it("a key missing in es/lc.json renders English; a present one renders Spanish", async () => {
    const f = await fresh();
    function Lc() {
      const t = f.useT("lc");
      return createElement("div", null, createElement("h1", null, t("register.title")), createElement("p", null, t("register.new")));
    }
    await renderAsync(inProvider(f, "es", createElement(Lc)));
    expect(await screen.findByRole("heading", { name: "Cartas de crédito" })).toBeInTheDocument();
    expect(screen.getByText("Add letter of credit")).toBeInTheDocument();
    expect(loaded.sort()).toEqual(["en/lc", "es/lc"]);
  });

  it("a locale without the namespace's file renders English", async () => {
    const f = await fresh();
    function Lc() {
      return createElement("h1", null, f.useT("lc")("register.title"));
    }
    await renderAsync(inProvider(f, "de", createElement(Lc)));
    expect(await screen.findByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
    expect(loaded).toEqual(["en/lc"]);
  });
});

describe("AC5 pseudo-locale per namespace", () => {
  it("en-XA renders lc accented and lengthened", async () => {
    const f = await fresh();
    function Lc() {
      return createElement("h1", null, f.useT("lc")("register.title"));
    }
    await renderAsync(inProvider(f, "en-XA", createElement(Lc)));
    expect((await screen.findByRole("heading")).textContent).toMatch(/^\[Ļéţţéŕš óƒ çŕéðíţ ~+\]$/);
    expect(loaded).toEqual(["en/lc"]);
  });
});

describe("AC4 no raw keys on first render of representative routes", () => {
  const routes: { path: string; load: () => Promise<ComponentType>; heading: string | RegExp }[] = [
    { path: "/", load: async () => (await import("@/components/operations/home-screen")).HomeScreen, heading: "My tasks due" },
    { path: "/shipments", load: async () => (await import("@/components/shipments/list/shipments-screen")).ShipmentsScreen, heading: "Shipments" },
    { path: "/sales/quotations", load: async () => (await import("@/components/sales/quotations/quotations-screen")).QuotationsScreen, heading: "Quotations" },
    { path: "/settings/company", load: async () => (await import("@/components/settings/company/company-screen")).CompanyScreen, heading: "Company" },
    { path: "/letters-of-credit", load: async () => (await import("@/components/lc/lc-register")).LcRegister, heading: "Letters of credit" },
  ];

  for (const route of routes) {
    it(`${route.path} resolves its namespaces and renders translated text`, async () => {
      const f = await fresh();
      const Screen = await route.load();
      const { renderWithProviders } = await import("@/components/patterns/__tests__/utils");
      await act(async () => {
        renderWithProviders(inProvider(f, "en", createElement(Screen)));
      });
      expect(await screen.findByRole("heading", { name: route.heading, ...(route.path === "/" ? {} : { level: 1 }) }, { timeout: 10_000 })).toBeInTheDocument();
      await act(async () => {});
      expect(screen.queryByText("Loading…")).toBeNull();
      expect(i18nWarnings()).toEqual([]);
      // Only the namespaces the screen uses, never the whole catalogue.
      expect(loaded.length).toBeGreaterThan(0);
      expect(loaded.length).toBeLessThan(12);
    });
  }
});
