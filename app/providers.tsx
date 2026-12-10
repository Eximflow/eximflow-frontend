"use client";

import { QueryClientProvider } from "@tanstack/react-query";
import { useState, type ReactNode } from "react";
import { FindProvider } from "@/components/search/find";
import { ToastProvider } from "@/components/ui/toast";
import { makeQueryClient } from "@/lib/api/core/query-client";
import { MeSync } from "@/lib/api/me/sync";
import { StreamProvider } from "@/lib/api/stream/provider";
import { AuthProvider } from "@/lib/auth/provider";
import { SessionGuard } from "@/lib/auth/guard";
import { I18nProvider } from "@/lib/i18n/provider";
import { I18nSeedScripts } from "@/lib/i18n/seed-scripts";
import type { Messages } from "@/lib/i18n/messages";
import type { Locale } from "@/lib/i18n/config";
import type { DemoSubject } from "@/lib/auth/demo-subjects";
import type { Density, ThemePreference } from "@/lib/theme/config";
import { ThemeProvider } from "@/lib/theme/provider";

/**
 * App-wide providers, outermost first: theme → i18n → query cache → session (demo or Clerk) → toasts →
 * live updates → find bar. MeSync applies /me (workspace, zones, language) once signed in; SessionGuard sends
 * signed-out visitors of protected paths to /sign-in and handles expiry.
 */
export function Providers({
  children,
  locale = "en",
  messages,
  theme,
  density,
  demo,
}: {
  children: ReactNode;
  locale?: Locale;
  /** Core namespaces merged for a translated locale (English ships its core in the bundle); the rest load on demand. */
  messages?: Messages;
  /** From the request's cookies, so server and client render the same first frame. */
  theme?: ThemePreference;
  density?: Density;
  demo?: { subject: DemoSubject | null; org: string | null };
}) {
  const [client] = useState(makeQueryClient);
  return (
    <ThemeProvider initialTheme={theme} initialDensity={density}>
      <I18nProvider locale={locale} messages={messages}>
        <I18nSeedScripts />
        <QueryClientProvider client={client}>
          <AuthProvider demo={demo}>
            <MeSync />
            <ToastProvider>
              <StreamProvider>
                <FindProvider>
                  <SessionGuard>{children}</SessionGuard>
                </FindProvider>
              </StreamProvider>
            </ToastProvider>
          </AuthProvider>
        </QueryClientProvider>
      </I18nProvider>
    </ThemeProvider>
  );
}
