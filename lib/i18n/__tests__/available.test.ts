import { setCurrentDemo } from "@/lib/auth/demo";
import { join } from "node:path";
import { createElement, type ComponentProps, type FunctionComponent, type ReactNode } from "react";
import { fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("next/navigation", () => ({ useRouter: () => ({ refresh: vi.fn(), push: vi.fn(), replace: vi.fn() }), usePathname: () => "/settings/profile", useSearchParams: () => new URLSearchParams() }));
vi.mock("@/components/shell/session", () => ({
  useShellSession: () => ({
    user: { name: "Asha Rao", email: "asha@example.test", initials: "AR", role: "owner", timeZone: "Asia/Kolkata" },
    workspace: { name: "Demo Exports" },
    workspaces: [],
  }),
  useSignOut: () => () => {},
}));
// Test double for the lazy loaders (#133): a ja fixture with two namespace files. The shipped ja catalogue (#83) is tested in ja-platform.test.tsx.
vi.mock("@/lib/i18n/loaders.gen", async (importOriginal) => {
  const { LOADERS } = await importOriginal<typeof import("@/lib/i18n/loaders.gen")>();
  const ja = { common: { actions: { save: "変更を保存" } }, shell: { userMenu: { language: "言語" } } };
  return { LOADERS: { ...LOADERS, ja: { common: async () => ({ default: ja.common }), shell: async () => ({ default: ja.shell }) } } };
});

import { AVAILABLE_LOCALES } from "@/lib/i18n/available.gen";
import { LOCALES, LOCALE_NAMES, PICKER_LOCALES, cookieLocale, isInProgress, isMachineTranslated, isOffered } from "@/lib/i18n/config";
import { enMessages, loadMessages, type Messages } from "@/lib/i18n/messages";
import { makeTranslator } from "@/lib/i18n/translator";
import { I18nProvider } from "@/lib/i18n/provider";
import { UserMenuBody } from "@/components/shell/user-menu";
import { ProfileScreen } from "@/components/shell/profile-screen";
import { LanguageSwitch } from "@/components/portals/kit";
import { Providers } from "@/components/ui/__tests__/helpers";
import { completeLocales, generate } from "@/scripts/gen-locales.mjs";

const NOTE = "Machine-translated — review in progress";
const IN_PROGRESS = "Translation in progress — some text in English";
// ja translates its own note (shell.language.inProgress); the English one shows only in en.
const JA_IN_PROGRESS = "翻訳中です。一部の文言は英語で表示されます";
const JA_NOTE = "機械翻訳です。確認作業を進めています";

// createElement takes children as arguments; these views of the wrappers make `children` optional in props.
const Wrap = Providers as unknown as FunctionComponent<{ children?: ReactNode }>;
const Provide = I18nProvider as unknown as FunctionComponent<Omit<ComponentProps<typeof I18nProvider>, "children"> & { children?: ReactNode }>;

function inLocale(locale: (typeof LOCALES)[number], messages: Messages, children: ReactNode) {
  return createElement(Wrap, null, createElement(Provide, { locale, messages }, children));
}

function optionNames(select: HTMLElement) {
  return within(select)
    .getAllByRole("option")
    .map((o) => o.textContent);
}

describe("AC3 the picker offers English and complete locales only", () => {
  it("computes complete locales from the file system: today es, fr and ar", () => {
    expect(completeLocales(join(process.cwd(), "messages"))).toEqual(["ar", "es", "fr"]);
    expect([...AVAILABLE_LOCALES]).toEqual(["ar", "es", "fr"]);
    expect(PICKER_LOCALES).toEqual(["en", "es", "fr", "ar"]);
    // available.gen.ts is what the generator would write now.
    const fresh = [...generate(process.cwd())].find(([path]) => path.endsWith("lib/i18n/available.gen.ts"))?.[1];
    expect(fresh).toContain('AVAILABLE_LOCALES: readonly Locale[] = ["ar", "es", "fr"];');
  });

  it("leaves out a locale with only some namespace files", () => {
    // fixture: en has common/shell/print; es has all three; ja only common and shell
    expect(completeLocales(join(process.cwd(), "lib/i18n/__tests__/fixtures/partial/messages"))).toEqual(["es"]);
  });

  it("lists English · Español · Français · العربية in the user menu", async () => {
    render(inLocale("en", enMessages, createElement(UserMenuBody, { onDone: () => {} })));
    expect(optionNames(screen.getByRole("combobox", { name: /Language/ }))).toEqual(["English", "Español", "Français", "العربية"]);
  });

  it("lists the same in Settings › Profile", () => {
    render(inLocale("en", enMessages, createElement(ProfileScreen)));
    expect(optionNames(screen.getByRole("combobox", { name: /^Language/ }))).toEqual(["English", "Español", "Français", "العربية"]);
  });

  it("still loads an unlisted, incomplete locale forced by cookie, with English filling the gaps", async () => {
    expect(cookieLocale("ja")).toBe("ja");
    const ja = await loadMessages("ja");
    expect(ja.common.actions.save).toBe("変更を保存");
    expect(ja.common.actions.cancel).toBe("キャンセル");
    expect(ja.shipments).toEqual(enMessages.shipments);
    // A namespace ja does not ship falls back to English through the translator too.
    expect((makeTranslator("shipments", "ja", ja) as unknown as (key: string, values?: Record<string, unknown>) => string)("paymentDays", { method: "X", days: 1 })).toBe("X, 1 days");
    const t = makeTranslator("common", "ja", ja);
    expect(t("actions.save")).toBe("変更を保存");
    expect(t("actions.cancel")).toBe("キャンセル");

    render(inLocale("ja", ja, createElement(UserMenuBody, { onDone: () => {} })));
    const picker = screen.getByRole("combobox", { name: /言語/ });
    expect(optionNames(picker)).not.toContain(LOCALE_NAMES.ja);
  });
});

describe("AC4 machine-translated locales say so", () => {
  it("marks every non-English locale machine-translated (messages/<locale>/_meta.json)", () => {
    expect(isMachineTranslated("en")).toBe(false);
    for (const l of ["es", "fr", "ar", "de", "zh-Hans", "zh-Hant", "pt-BR", "ja", "ko", "vi", "th", "id", "ms", "tr"] as const) expect(isMachineTranslated(l)).toBe(true);
  });

  it("shows the note under the language in the user menu", async () => {
    const { unmount } = render(inLocale("en", enMessages, createElement(UserMenuBody, { onDone: () => {} })));
    expect(screen.queryByText(NOTE)).toBeNull();
    unmount();

    const es = await loadMessages("es");
    render(inLocale("es", es, createElement(UserMenuBody, { onDone: () => {} })));
    expect(screen.getByText(es.shell.language.machineTranslated)).toBeInTheDocument();
    expect(es.shell.language.machineTranslated).not.toBe(NOTE); // translated, English in en
  });

  it("shows the note under Language in Settings › Profile", async () => {
    const { unmount } = render(inLocale("en", enMessages, createElement(ProfileScreen)));
    expect(screen.queryByText(NOTE)).toBeNull();
    unmount();

    const ja = await loadMessages("ja");
    render(inLocale("ja", ja, createElement(ProfileScreen)));
    // ja has no settings namespace yet: the English note shows.
    expect(await screen.findByText(NOTE)).toBeInTheDocument();
  });
});

function localeCookie() {
  return document.cookie.match(/(?:^|; )ef_locale=([^;]*)/)?.[1] ?? null;
}

function shownName(select: HTMLElement) {
  return (select as HTMLSelectElement).selectedOptions[0]?.textContent ?? null;
}

describe("AC3 a locale the picker doesn't offer still shows as the current one", () => {
  afterEach(() => setCurrentDemo(null));
  beforeEach(() => {
    setCurrentDemo("demo_owner");
    document.cookie = "ef_locale=; path=/; max-age=0";
  });

  it("tells offered, in-progress and pseudo-locales apart", () => {
    expect(isOffered("en")).toBe(true);
    expect(isOffered("es")).toBe(true);
    expect(isOffered("ja")).toBe(false);
    expect(isInProgress("ja")).toBe(true);
    expect(isInProgress("es")).toBe(false);
    expect(isInProgress("en-XA")).toBe(false);
  });

  it.each([
    ["user menu", () => createElement(UserMenuBody, { onDone: () => {} })],
    ["Settings › Profile", () => createElement(ProfileScreen)],
  ] as const)("%s: shows 日本語 (not English), marks it in progress, still doesn't list it, and switches back to English", async (_, view) => {
    const ja = await loadMessages("ja");
    render(inLocale("ja", ja, view()));
    const picker = screen.getAllByRole("combobox")[0] as HTMLSelectElement;
    expect(picker.value).toBe("ja");
    expect(shownName(picker)).toBe(LOCALE_NAMES.ja);
    expect(optionNames(picker)).toEqual(["English", "Español", "Français", "العربية"]);
    expect(screen.getByText(JA_IN_PROGRESS)).toBeInTheDocument();

    fireEvent.change(picker, { target: { value: "en" } });
    await waitFor(() => expect(localeCookie()).toBe("en"));
  });

  it("shows a pseudo-locale set by cookie as itself, without the in-progress note", () => {
    render(inLocale("en-XA", enMessages, createElement(UserMenuBody, { onDone: () => {} })));
    const picker = screen.getAllByRole("combobox")[0] as HTMLSelectElement;
    expect(picker.value).toBe("en-XA");
    expect(shownName(picker)).toBe(LOCALE_NAMES["en-XA"]);
    expect(screen.queryByText(IN_PROGRESS)).toBeNull();
  });

  it("an offered locale shows no in-progress note", () => {
    render(inLocale("en", enMessages, createElement(UserMenuBody, { onDone: () => {} })));
    const picker = screen.getByRole("combobox", { name: /Language/ }) as HTMLSelectElement;
    expect(shownName(picker)).toBe("English");
    expect(screen.queryByText(IN_PROGRESS)).toBeNull();
  });
});

describe("AC4 the note sits with each machine-translated name in the picker, before switching", () => {
  it.each([
    ["user menu", () => createElement(UserMenuBody, { onDone: () => {} }), /Language/],
    ["Settings › Profile", () => createElement(ProfileScreen), /^Language/],
  ] as const)("%s, in English: Español, Français and العربية are grouped under the note; English isn't", (_, view, name) => {
    render(inLocale("en", enMessages, view()));
    const picker = screen.getByRole("combobox", { name });
    const group = within(picker).getByRole("group", { name: NOTE });
    expect(within(group).getAllByRole("option").map((o) => o.textContent)).toEqual(["Español", "Français", "العربية"]);
    expect(optionNames(picker)[0]).toBe("English");
  });
});

describe("AC3 and AC4 in the portal language switch", () => {
  beforeEach(() => {
    document.cookie = "ef_locale=; path=/; max-age=0";
  });

  function openSwitch(locale: (typeof LOCALES)[number], messages: Messages) {
    render(inLocale(locale, messages, createElement(LanguageSwitch)));
    const button = screen.getByRole("combobox");
    fireEvent.click(button);
    return { button, options: within(screen.getByRole("listbox")).getAllByRole("option") };
  }

  it("offers English and the complete locales, the note under each machine-translated name", () => {
    const { button, options } = openSwitch("en", enMessages);
    expect(button).toHaveTextContent("English");
    expect(options.map((o) => o.textContent)).toEqual(["English", `Español${NOTE}`, `Français${NOTE}`, `العربية${NOTE}`]);
  });

  it("names an unoffered current locale on the button without listing it, and switches back to English", async () => {
    const ja = await loadMessages("ja");
    const { button, options } = openSwitch("ja", ja);
    expect(button).toHaveTextContent(LOCALE_NAMES.ja);
    // The note is written in the current locale (ja translates it, #83).
    expect(options.map((o) => o.textContent)).toEqual(["English", `Español${JA_NOTE}`, `Français${JA_NOTE}`, `العربية${JA_NOTE}`]);

    fireEvent.click(options[0]);
    expect(localeCookie()).toBe("en");
  });
});
