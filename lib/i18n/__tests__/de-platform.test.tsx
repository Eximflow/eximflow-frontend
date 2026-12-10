/**
 * #125 AC3: the German platform catalogues render the shell and the settings screens with German text, and no
 * key falls back to English or shows as a raw key. The provider gets the de namespaces directly (no lazy loading).
 */
import { cleanup, render, screen } from "@testing-library/react";
import Link from "next/link";
import { createElement, type ComponentType, type ReactNode } from "react";
import { afterEach, describe, expect, it, vi } from "vitest";
import deCommon from "@/messages/de/common.json";
import deSettings from "@/messages/de/settings.json";
import deShell from "@/messages/de/shell.json";
import enCommon from "@/messages/en/common.json";
import enSettings from "@/messages/en/settings.json";
import enShell from "@/messages/en/shell.json";
import { I18nProvider, useT } from "@/lib/i18n/provider";
import type { Messages } from "@/lib/i18n/messages";

vi.mock("next/navigation", () => ({
  useSearchParams: () => new URLSearchParams(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn(), refresh: vi.fn() }),
  usePathname: () => "/settings",
  useParams: () => ({}),
  useServerInsertedHTML: () => {},
}));

const deMessages = { common: deCommon, shell: deShell, settings: deSettings } as unknown as Messages;

function Shell() {
  const t = useT("shell");
  const c = useT("common");
  return (
    <nav aria-label={t("nav.primary")}>
      <Link href="/settings">{t("nav.settingsHome")}</Link>
      <Link href="/inbox">{t("nav.inbox")}</Link>
      <Link href="/tasks">{t("nav.tasks")}</Link>
      <button type="button">{t("topbar.askPurser")}</button>
      <button type="button">{c("actions.signOut")}</button>
    </nav>
  );
}

function SettingsHome() {
  const t = useT("settings");
  const c = useT("common");
  return (
    <main>
      <h1>{t("home.title")}</h1>
      <p>{t("home.intro")}</p>
      <h2>{t("sections.company.label")}</h2>
      <h2>{t("sections.users.label")}</h2>
      <h2>{t("sections.integrations.label")}</h2>
      <button type="button">{c("actions.save")}</button>
    </main>
  );
}

function inDe(children: ReactNode) {
  const Provide = I18nProvider as unknown as ComponentType<{ locale: "de"; messages: Messages; children?: ReactNode }>;
  return createElement(Provide, { locale: "de", messages: deMessages }, children);
}

afterEach(() => cleanup());

describe("AC3 de shell and settings render in German", () => {
  it("the shell navigation and actions show German text", () => {
    render(inDe(<Shell />));
    expect(screen.getByRole("navigation", { name: "Hauptnavigation" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Einstellungen" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Posteingang" })).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "Meine Aufgaben" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Purser fragen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Abmelden" })).toBeInTheDocument();
  });

  it("the settings home shows German headings and copy", () => {
    render(inDe(<SettingsHome />));
    expect(screen.getByRole("heading", { level: 1, name: "Einstellungen" })).toBeInTheDocument();
    expect(screen.getByText(/Alles, was die Arbeitsweise Ihres Arbeitsbereichs prägt/)).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Unternehmen" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Benutzer" })).toBeInTheDocument();
    expect(screen.getByRole("heading", { name: "Integrationen" })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Änderungen speichern" })).toBeInTheDocument();
  });

  it("no raw key paths or English fallbacks appear on the rendered screens", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const { container } = render(inDe(<><Shell /><SettingsHome /></>));
    const text = container.textContent ?? "";
    expect(text).not.toMatch(/\b(nav|home|sections|topbar|actions)\.[a-zA-Z.]+/);
    expect(text).not.toContain("Settings");
    expect(text).not.toContain("Inbox");
    expect(warn.mock.calls.map((c: unknown[]) => String(c[0])).filter((m: string) => m.startsWith("[i18n]"))).toEqual([]);
    warn.mockRestore();
  });

  it("the English source keys used above exist in the German files", () => {
    for (const [key, ns] of [
      ["nav.primary", "shell"],
      ["nav.settingsHome", "shell"],
      ["topbar.askPurser", "shell"],
      ["home.title", "settings"],
      ["sections.company.label", "settings"],
      ["sections.integrations.label", "settings"],
    ] as const) {
      const en = ns === "shell" ? enShell : enSettings;
      const de = ns === "shell" ? deShell : deSettings;
      const read = (tree: Record<string, unknown>, path: string) => path.split(".").reduce<unknown>((o, k) => (o as Record<string, unknown>)?.[k], tree);
      expect(read(en, key)).toBeTypeOf("string");
      expect(read(de, key)).toBeTypeOf("string");
    }
    expect(enCommon).toBeDefined();
  });
});
