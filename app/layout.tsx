import type { Metadata, Viewport } from "next";
import { Geist, Geist_Mono, Poppins } from "next/font/google";
import { htmlLang, localeDir, scriptFont } from "@/lib/i18n/config";
import { scriptFontClass } from "@/lib/i18n/fonts";
import { getLocale, loadMessages } from "@/lib/i18n/server";
import { CORE_NAMESPACES } from "@/lib/i18n/catalogue";
import { cookies } from "next/headers";
import { DEMO_ORG_COOKIE, DEMO_SUBJECT_COOKIE, isDemoSubject, resolveDemoSubject } from "@/lib/auth/demo-subjects";
import { DENSITY_COOKIE, THEME_COOKIE, THEME_COLOR, isDensity, isThemePreference } from "@/lib/theme/config";
import { ThemeScript } from "@/lib/theme/theme-script";
import { Providers } from "./providers";
import "./globals.css";

const geist = Geist({ variable: "--font-geist", subsets: ["latin", "latin-ext"], display: "swap" });
const geistMono = Geist_Mono({ variable: "--font-geist-mono", subsets: ["latin"], display: "swap" });
const poppins = Poppins({ variable: "--font-poppins", subsets: ["latin"], weight: "600", display: "swap", preload: false });

export const metadata: Metadata = {
  title: { default: "EximFlow", template: "%s · EximFlow" },
  description: "Run your trade back office with AI, with a person approving anything that leaves the company.",
  applicationName: "EximFlow",
  robots: { index: false, follow: false },
  icons: { icon: "/brand/eximflow-mark.png" },
};

export const viewport: Viewport = {
  themeColor: [
    { media: "(prefers-color-scheme: light)", color: THEME_COLOR.light },
    { media: "(prefers-color-scheme: dark)", color: THEME_COLOR.dark },
  ],
  colorScheme: "light dark",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover",
};

export default async function RootLayout({ children }: LayoutProps<"/">) {
  const locale = await getLocale();
  const messages = await loadMessages(locale, CORE_NAMESPACES); // #133: the rest load per screen
  const jar = await cookies();
  const themePref = jar.get(THEME_COOKIE)?.value;
  const theme = isThemePreference(themePref) ? themePref : "system";
  const densityPref = jar.get(DENSITY_COOKIE)?.value;
  const density = isDensity(densityPref) ? densityPref : "comfortable";
  const subject = jar.get(DEMO_SUBJECT_COOKIE)?.value;
  const demoOrg = jar.get(DEMO_ORG_COOKIE)?.value ?? null;
  const demo = { subject: isDemoSubject(subject) ? (demoOrg ? resolveDemoSubject(subject, demoOrg).subject : subject) : null, org: demoOrg };
  const fonts = [geist.variable, geistMono.variable, poppins.variable, scriptFontClass(scriptFont(locale))].filter(Boolean).join(" ");
  return (
    <html
      lang={htmlLang(locale)}
      dir={localeDir(locale)}
      data-theme={theme === "dark" ? "dark" : "light"}
      data-theme-pref={theme}
      data-density={density}
      suppressHydrationWarning
      className={fonts}
    >
      <head>
        {/* Resolves "system" and re-applies theme + density before first paint (no flash). */}
        <ThemeScript />
      </head>
      <body>
        <Providers locale={locale} messages={locale === "en" ? undefined : messages} theme={theme} density={density} demo={demo}>
          {children}
        </Providers>
      </body>
    </html>
  );
}
