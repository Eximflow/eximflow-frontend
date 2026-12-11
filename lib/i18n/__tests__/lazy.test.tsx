/**
 * #133: catalogues load per namespace. These tests run the browser path: NODE_ENV is not "test" while the i18n
 * modules load, so nothing is read synchronously and only the core namespaces ship (lib/i18n/catalogue.ts).
 */
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { Component, Suspense, createElement, useState, type ComponentType, type ReactElement, type ReactNode } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

/** Every catalogue file the browser imported, as `locale/ns`. */
const loaded = vi.hoisted(() => [] as string[]);
/** useServerInsertedHTML callbacks registered during a server render (I18nSeedScripts). */
const inserted = vi.hoisted(() => [] as (() => unknown)[]);
/** The route usePathname reports. */
const route = vi.hoisted(() => ({ path: "/" }));
/** A Spanish lc catalogue with one key translated and the rest missing (English fills them). */
const esLc = vi.hoisted(() => ({ register: { title: "Cartas de crédito" } }));
/** The one locale/namespace file the mock leaves out on purpose: English fills it. Not tied to any shipped catalogue. */
const NO_FILE = vi.hoisted(() => ({ locale: "ko" as const, ns: "lc" }));

vi.mock("@/lib/i18n/loaders.gen", async (importOriginal) => {
  const { LOADERS } = await importOriginal<typeof import("@/lib/i18n/loaders.gen")>();
  const spied: typeof LOADERS = {};
  for (const [locale, files] of Object.entries(LOADERS)) {
    spied[locale] = Object.fromEntries(
      Object.entries(files)
        .filter(([ns]) => !(locale === NO_FILE.locale && ns === NO_FILE.ns))
        .map(([ns, load]) => [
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
  usePathname: () => route.path,
  useParams: () => ({}),
  useServerInsertedHTML: (callback: () => unknown) => {
    inserted.push(callback);
  },
}));
vi.mock("@/lib/permissions", async (orig) => {
  const real = await orig<typeof import("@/lib/permissions")>();
  return { ...real, usePermission: () => true, usePermissions: () => ({ permissions: ["settings:manage", "tenant:read"], role: "owner", ready: true }) };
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
  route.path = "/";
  warn = vi.spyOn(console, "warn").mockImplementation(() => {});
});
afterEach(() => {
  cleanup();
  warn.mockRestore();
  vi.unstubAllEnvs();
});

/** i18n warnings (missing or unformattable keys) logged so far. */
const i18nWarnings = (): string[] => warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"));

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
    // NO_FILE: the loader for this locale's lc is left out of the mock, so the lc file is not there to load.
    await renderAsync(inProvider(f, NO_FILE.locale, createElement(Lc)));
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

describe("non-React readers of a namespace no screen has loaded (fix round)", () => {
  it("tSetup loads settings in the background, warns once, then answers with the real copy", async () => {
    const f = await fresh();
    const { tSetup } = await import("@/lib/api/setup/copy");
    expect(f.catalogue.englishSync("settings")).toBeUndefined();
    expect(tSetup("logic.onboarding.product")).toBe("Product");
    expect(loaded).toEqual(["en/settings"]);
    expect(i18nWarnings().some((m) => m.includes('"settings" was read outside React'))).toBe(true);
    await f.catalogue.loadNamespace("en", "settings"); // the load already in flight
    expect(tSetup("logic.onboarding.product")).toBe("Choose what you ship.");
    expect(loaded).toEqual(["en/settings"]);
  });

  it("the setup mocks wait for the settings catalogue before answering", async () => {
    const f = await fresh();
    const { act: mockAct } = await import("@/lib/api/setup/mock-kit");
    const { tSetup } = await import("@/lib/api/setup/copy");
    expect(f.catalogue.englishSync("settings")).toBeUndefined();
    await expect(mockAct(() => tSetup("logic.onboarding.destination"))).resolves.toBe("Choose where it goes.");
  });

  it("a stream toast's makeTranslator('documents') loads documents and uses it on later calls", async () => {
    const f = await fresh();
    const { makeTranslator } = await import("@/lib/i18n/translator");
    const t = makeTranslator("documents", "en");
    t("stream.readyForReview");
    expect(loaded).toEqual(["en/documents"]);
    await f.catalogue.loadNamespace("en", "documents"); // the load already in flight
    expect(t("stream.readyForReview")).toBe("A document was read and needs your review");
    expect(f.catalogue.englishSync("documents")).toBeDefined();
  });

  for (const [locale, copy] of [
    ["en", "Choose what you ship."],
    ["es", "Elige qué envías."],
  ] as const) {
    it(`the onboarding lanes step loads settings with the screen, so its validation reads real copy (${locale})`, async () => {
      const f = await fresh();
      const { LanesStep } = await import("@/components/onboarding/steps");
      const { laneErrors } = await import("@/lib/api/onboarding");
      const { renderWithProviders } = await import("@/components/patterns/__tests__/utils");
      expect(f.catalogue.englishSync("settings")).toBeUndefined();
      await act(async () => {
        renderWithProviders(inProvider(f, locale, createElement(LanesStep)));
      });
      expect((await screen.findAllByText(locale === "en" ? "Product" : /Producto|Product/, { selector: "label, label *" }, { timeout: 10_000 })).length).toBeGreaterThan(0);
      // onboarding and settings were requested together, before either finished (usePreloadNamespaces).
      expect(loaded.filter((x) => x.endsWith("/onboarding") || x.endsWith("/settings")).length).toBeGreaterThanOrEqual(2);
      expect(laneErrors({ product_category: undefined, destination_country: "" })).toEqual({ product_category: copy, destination_country: locale === "en" ? "Choose where it goes." : "Elige adónde va." });
      expect(i18nWarnings().filter((m) => m.includes("outside React"))).toEqual([]);
    });
  }
});

describe("preloadNamespaces (fix round)", () => {
  it("starts sibling namespaces together instead of one suspension after another", async () => {
    const f = await fresh();
    const provider = await import("@/lib/i18n/provider");
    function Ai() {
      return createElement("p", null, f.useT("ai")("title" as never));
    }
    function Record() {
      provider.usePreloadNamespaces(["lc", "ai"]);
      const t = f.useT("lc");
      return createElement("div", null, createElement("h1", null, t("register.title")), createElement(Ai));
    }
    act(() => {
      render(inProvider(f, "en", createElement(Record)));
    });
    // Both imports started on the first render pass, before lc settled.
    expect(loaded.sort()).toEqual(["en/ai", "en/lc"]);
    await act(async () => {});
    expect(await screen.findByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
    expect(loaded.sort()).toEqual(["en/ai", "en/lc"]);
  });

  it("does nothing for namespaces already loaded", async () => {
    const f = await fresh();
    await f.catalogue.preloadNamespaces("en", ["common", "shell"]);
    expect(loaded).toEqual([]);
  });
});

describe("server render, seed scripts, hydration (fix round)", () => {
  for (const [locale, title] of [
    ["en", "Letters of credit"],
    ["es", "Cartas de crédito"],
  ] as const) {
    it(`hydrates ${locale} from the server's seed without loading, suspending or mismatching`, async () => {
      // --- the server: Node runtime, no window, catalogues read synchronously.
      inserted.length = 0;
      vi.resetModules();
      vi.stubEnv("NEXT_RUNTIME", "nodejs");
      vi.stubGlobal("window", undefined);
      const server = {
        provider: await import("@/lib/i18n/provider"),
        seeds: await import("@/lib/i18n/seed-scripts"),
        messages: await import("@/lib/i18n/messages"),
        catalogue: await import("@/lib/i18n/catalogue"),
      };
      const { renderToString, renderToStaticMarkup } = await import("react-dom/server");
      const core = await server.messages.loadMessages(locale, server.catalogue.CORE_NAMESPACES);
      const page = (p: { I18nProvider: Fresh["I18nProvider"]; useT: Fresh["useT"] }, Seeds: ComponentType | null, messages: unknown) => {
        function Title() {
          const t = p.useT("lc");
          return createElement("div", null, createElement("h1", null, t("register.title")), createElement("button", null, p.useT("common")("actions.save")));
        }
        const Provide = p.I18nProvider as unknown as ComponentType<{ locale: string; messages: unknown; children?: ReactNode }>;
        return createElement(Provide, { locale, messages }, Seeds ? createElement(Seeds) : null, createElement(Suspense, { fallback: createElement("p", null, "Loading…") }, createElement(Title)));
      };
      const html = renderToString(page(server.provider, server.seeds.I18nSeedScripts, core));
      const scripts = inserted.map((cb) => cb()).filter(Boolean) as ReactElement[];
      const head = renderToStaticMarkup(createElement("div", null, ...scripts));
      vi.unstubAllGlobals();
      vi.unstubAllEnvs();
      expect(html).toContain(title);
      expect(head).toContain("__efI18n");

      // --- the browser: a fresh module graph (core only), the seed scripts run ahead of hydration.
      const f = await fresh();
      const { hydrateRoot } = await import("react-dom/client");
      const holder = document.createElement("div");
      holder.innerHTML = head;
      for (const script of holder.querySelectorAll("script")) new Function(script.textContent ?? "")();
      const container = document.createElement("div");
      container.innerHTML = html;
      document.body.appendChild(container);
      const recoverable: unknown[] = [];
      const errors = vi.spyOn(console, "error").mockImplementation(() => {});
      let root: ReturnType<typeof hydrateRoot> | undefined;
      await act(async () => {
        root = hydrateRoot(container, page(f, null, structuredClone(core)), { onRecoverableError: (e) => void recoverable.push(e) });
      });
      expect(recoverable).toEqual([]);
      expect(errors).not.toHaveBeenCalled();
      expect(loaded).toEqual([]);
      expect(container.textContent).not.toContain("Loading…");
      expect(container.querySelector("h1")?.textContent).toBe(title);
      expect(container.innerHTML).toBe(html);
      errors.mockRestore();
      act(() => root?.unmount());
      container.remove();
      globalThis.__efI18n = undefined;
    });
  }
});

describe("once a screen is up, a namespace a later mount needs doesn't suspend (PR #329 e2e failures)", () => {
  it("a dialog opened from a focused button keeps the screen and the focus, then fills in", async () => {
    const f = await fresh();
    function LcDialog() {
      return createElement("div", { role: "dialog", "aria-label": "lc" }, createElement("h2", null, f.useT("lc")("register.title")));
    }
    function Screen() {
      const [open, setOpen] = useState(false);
      return createElement("div", null, createElement("button", { onClick: () => setOpen(true) }, f.useT("common")("actions.save")), open ? createElement(LcDialog) : null);
    }
    await renderAsync(inProvider(f, "en", createElement(Screen)));
    const button = screen.getByRole("button", { name: "Save changes" });
    button.focus();
    act(() => {
      fireEvent.click(button);
    });
    // Not suspended: the boundary's content stays visible and the trigger keeps focus.
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
    expect(loaded).toEqual(["en/lc"]);
    expect(await screen.findByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
    expect(document.activeElement).toBe(button);
    expect(i18nWarnings()).toEqual([]);
  });

  it("rows that arrive after the screen is up don't hide it either", async () => {
    const f = await fresh();
    let arrive: (() => void) | undefined;
    function Rows() {
      return createElement("li", null, f.useT("lc")("register.title"));
    }
    function Screen() {
      const [rows, setRows] = useState(false);
      arrive = () => setRows(true);
      return createElement("ul", { "aria-label": "list" }, createElement("li", null, f.useT("common")("actions.save")), rows ? createElement(Rows) : null);
    }
    await renderAsync(inProvider(f, "en", createElement(Screen)));
    act(() => arrive!());
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(screen.getByText("Save changes")).toBeVisible();
    expect(await screen.findByText("Letters of credit")).toBeInTheDocument();
  });

  it("a client navigation to a new route still suspends for its namespaces", async () => {
    const f = await fresh();
    function Lc() {
      return createElement("h1", null, f.useT("lc")("register.title"));
    }
    function Home() {
      return createElement("p", null, f.useT("common")("actions.save"));
    }
    const view = render(inProvider(f, "en", createElement(Home)));
    await act(async () => {});
    route.path = "/letters-of-credit";
    act(() => {
      view.rerender(inProvider(f, "en", createElement(Lc)));
    });
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(await screen.findByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
  });
});

describe("re-review: arriving state, locale switch, late failure", () => {
  it("a screen that suspended and unmounted before its load finished doesn't make later mounts suspend", async () => {
    const f = await fresh();
    function Lc() {
      return createElement("h1", null, f.useT("lc")("register.title"));
    }
    function Home() {
      const [open, setOpen] = useState(false);
      return createElement("div", null, createElement("button", { onClick: () => setOpen(true) }, f.useT("common")("actions.save")), open ? createElement(Ai) : null);
    }
    function Ai() {
      return createElement("div", { role: "dialog" }, f.useT("ai")("title" as never));
    }
    const view = render(inProvider(f, "en", createElement(Lc)));
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    // Switch away before lc arrives: the component that suspended is gone.
    act(() => {
      view.rerender(inProvider(f, "en", createElement(Home)));
    });
    await f.catalogue.loadNamespace("en", "lc");
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    const button = screen.getByRole("button", { name: "Save changes" });
    button.focus();
    act(() => {
      fireEvent.click(button);
    });
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(document.activeElement).toBe(button);
    expect(screen.getByRole("dialog")).toBeInTheDocument();
  });

  it("a locale switch on the same route suspends (the old screen stays up in the transition), then shows the new language", async () => {
    const f = await fresh();
    function Lc() {
      return createElement("h1", null, f.useT("lc")("register.title"));
    }
    const view = render(inProvider(f, "en", createElement(Lc)));
    expect(await screen.findByRole("heading", { name: "Letters of credit" })).toBeInTheDocument();
    await act(async () => {
      await new Promise((r) => setTimeout(r, 5));
    });
    vi.stubEnv("NODE_ENV", "development"); // the browser: es/lc can't be read synchronously
    act(() => {
      view.rerender(inProvider(f, "es", createElement(Lc)));
    });
    // Suspended rather than rendering empty strings (a sync rerender here shows the fallback; the app's refresh is a transition).
    expect(screen.getByText("Loading…")).toBeInTheDocument();
    expect(screen.queryByRole("heading", { name: "" })).toBeNull();
    expect(await screen.findByRole("heading", { name: "Cartas de crédito" })).toBeInTheDocument();
    expect(loaded).toContain("es/lc");
  });

  it("a namespace that fails to load after the screen is up reaches the error boundary", async () => {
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
      return createElement("div", { role: "dialog" }, f.useT("risk")("title" as never));
    }
    function Screen() {
      const [open, setOpen] = useState(false);
      return createElement("div", null, createElement("button", { onClick: () => setOpen(true) }, f.useT("common")("actions.save")), open ? createElement(Boundary, null, createElement(Risk)) : null);
    }
    await renderAsync(inProvider(f, "en", createElement(Screen)));
    act(() => {
      fireEvent.click(screen.getByRole("button", { name: "Save changes" }));
    });
    expect(screen.queryByText("Loading…")).toBeNull();
    expect(await screen.findByText("Failed: chunk failed to load")).toBeInTheDocument();
    errors.mockRestore();
  });
});
