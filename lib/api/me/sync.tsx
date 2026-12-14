"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useRef } from "react";
import { isPortalPath } from "@/lib/auth/config";
import { setTenantId } from "@/lib/auth/token";
import { useSession } from "@/lib/auth/session-context";
import { LOCALE_COOKIE, isLocale, matchLocale } from "@/lib/i18n/config";
import { useLocale } from "@/lib/i18n/provider";
import { setLocaleContext } from "@/lib/locale-context";
import { readCookie } from "@/lib/theme/config";
import { useMe } from "./index";
import { readWeekStart } from "./preferences";

/**
 * Applies /me to the app once it loads: the workspace the request layer sends (the workspace header, via `tenantHeaders()`, currently off), the user's and
 * workspace's time zones, the workspace's format locale, base currency and fiscal year, the person's week start, and — when the person set a
 * language in their profile and hasn't picked one in this browser — the UI language.
 */
export function MeSync() {
  const { status } = useSession();
  // Outside people on /portal are not members: the backend refuses member /me for them, so never ask (#440).
  const onPortal = isPortalPath(usePathname());
  const me = useMe({ enabled: status === "signed-in" && !onPortal });
  const locale = useLocale();
  const router = useRouter();
  const switched = useRef(false);

  // Hidden on portal paths (even when cached from a member page) so the effect below never re-applies member settings there.
  const data = onPortal ? undefined : me.data;
  useEffect(() => {
    if (!data) return;
    setTenantId(data.tenant.id);
    setLocaleContext({
      timeZone: data.timezone || data.tenant.timezone,
      workspaceTimeZone: data.tenant.timezone,
      formatLocale: data.tenant.locale,
      baseCurrency: data.tenant.base_currency,
      fiscalYearStartMonth: data.tenant.fiscal_year_start_month,
      // The person's own week start (Settings › Profile), else the workspace locale's (lib/format getFirstDayOfWeek).
      firstDayOfWeek: readWeekStart() ?? undefined,
    });
    const preferred = data.language ? matchLocale(data.language) : null;
    if (preferred && isLocale(preferred) && preferred !== locale && !readCookie(LOCALE_COOKIE) && !switched.current) {
      switched.current = true;
      document.cookie = `${LOCALE_COOKIE}=${encodeURIComponent(preferred)}; path=/; max-age=31536000; SameSite=Lax`;
      router.refresh();
    }
  }, [data, locale, router]);

  return null;
}
