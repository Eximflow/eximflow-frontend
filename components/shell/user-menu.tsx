"use client";

// SH-06 User menu: profile, language, theme, density, time zone, keyboard shortcuts, sign out.
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { LOCALE_NAMES, PICKER_LOCALES, isInProgress, isMachineTranslated, isOffered, useLocale, useSetLocale, type Locale } from "@/lib/i18n";
import { useTheme, type Density, type ThemePreference } from "@/lib/theme";
import { formatZoneName } from "@/lib/format";
import { ShellIcon, type ShellIconName } from "./nav-icons";
import { Popover } from "@/components/ui/overlay";
import { useShell } from "./shell-context";
import { Keys } from "./shortcuts";
import { useShellSession as useSession, useSignOut } from "./session";
import { useT } from "./i18n";

/**
 * The language `<option>`s for a native select: English and any reviewed locale, then the offered machine
 * translations grouped under "Machine-translated — review in progress", so the note sits with each name before
 * anyone switches. A current locale the picker doesn't offer (set by cookie, Accept-Language or /me) is a hidden
 * option: the select shows it instead of falling back to its first option, choosing English is a change, and the
 * list still offers only English and complete locales.
 */
export function LanguageOptions({ current }: { current: Locale }) {
  const t = useT();
  const option = (l: Locale) => (
    <option key={l} value={l}>
      {LOCALE_NAMES[l]}
    </option>
  );
  const machine = PICKER_LOCALES.filter(isMachineTranslated);
  return (
    <>
      {!isOffered(current) && (
        <option value={current} disabled hidden>
          {LOCALE_NAMES[current]}
        </option>
      )}
      {PICKER_LOCALES.filter((l) => !isMachineTranslated(l)).map(option)}
      {machine.length > 0 && <optgroup label={t("language.machineTranslated")}>{machine.map(option)}</optgroup>}
    </>
  );
}

/** The notes under a language select: some text still English (a locale not offered yet), machine-translated. */
export function LanguageNotes({ locale, className }: { locale: Locale; className: string }) {
  const t = useT();
  return (
    <>
      {isInProgress(locale) && <span className={className}>{t("language.inProgress")}</span>}
      {isMachineTranslated(locale) && <span className={className}>{t("language.machineTranslated")}</span>}
    </>
  );
}

export function Avatar({ initials, size = 28, className }: { initials: string; size?: number; className?: string }) {
  return (
    <span
      aria-hidden="true"
      style={{ width: size, height: size, fontSize: Math.max(10, Math.round(size * 0.39)) }}
      className={cn("flex shrink-0 items-center justify-center rounded-full bg-gradient-to-br from-[color-mix(in_oklab,var(--color-action)_18%,var(--color-panel))] to-[color-mix(in_oklab,var(--color-action)_8%,var(--color-panel))] font-semibold text-action ring-1 ring-inset ring-action/15", className)}
    >
      {initials}
    </span>
  );
}

function Seg<K extends string>({ label, value, items, onChange }: { label: string; value: K; items: { key: K; label: string; icon?: ShellIconName }[]; onChange: (k: K) => void }) {
  return (
    <div role="radiogroup" aria-label={label} className="grid auto-cols-fr grid-flow-col gap-0.5 rounded-[9px] bg-subtle p-0.5 ring-1 ring-inset ring-line">
      {items.map((it) => (
        <button
          key={it.key}
          type="button"
          role="radio"
          aria-checked={value === it.key}
          onClick={() => onChange(it.key)}
          className={cn(
            "flex h-7 items-center justify-center gap-1.5 rounded-[7px] px-2 text-[12px] font-medium transition-[background-color,color,box-shadow] touch:h-11",
            value === it.key ? "bg-panel text-ink shadow-raise" : "text-ink-4 hover:text-ink",
          )}
        >
          {it.icon && <ShellIcon name={it.icon} size={13} />}
          {it.label}
        </button>
      ))}
    </div>
  );
}

function Row({ icon, children, onClick, href, trailing }: { icon: ShellIconName; children: ReactNode; onClick?: () => void; href?: string; trailing?: ReactNode }) {
  const cls = "flex min-h-9 w-full items-center gap-2.5 rounded-control px-2.5 text-start text-[13px] text-ink-2 hover:bg-hover hover:text-ink focus-visible:bg-hover touch:min-h-11";
  const body = (
    <>
      <ShellIcon name={icon} size={15} className="shrink-0 text-ink-4" />
      <span className="flex-1">{children}</span>
      {trailing}
    </>
  );
  return href ? (
    <Link href={href} onClick={onClick} className={cls}>
      {body}
    </Link>
  ) : (
    <button type="button" onClick={onClick} className={cls}>
      {body}
    </button>
  );
}

/** The menu body; also rendered inside the phone "More" sheet. */
export function UserMenuBody({ onDone }: { onDone: () => void }) {
  const t = useT("shell");
  const session = useSession();
  const shell = useShell();
  const theme = useTheme();
  const locale = useLocale();
  const setLocale = useSetLocale();
  const zone = session.user.timeZone;
  const doSignOut = useSignOut();

  const signOut = () => {
    onDone();
    doSignOut();
  };

  return (
    <div className="flex flex-col">
      <div className="flex items-center gap-3 px-3.5 pb-3 pt-3.5">
        <Avatar initials={session.user.initials} size={36} />
        <div className="min-w-0 flex-1">
          <div className="truncate text-[13.5px] font-semibold text-ink">{session.user.name}</div>
          <div className="truncate text-[12px] text-ink-4">{session.user.email}</div>
          <div className="mt-1 flex items-center gap-1.5 text-[11.5px] text-ink-3">
            <span className="rounded-[5px] bg-subtle px-1.5 py-px font-medium ring-1 ring-inset ring-line">{t(`roles.${session.user.role}`)}</span>
            <span className="truncate">{session.workspace.name}</span>
          </div>
        </div>
      </div>
      <div className="border-t border-line p-1.5">
        <Row icon="user" href="/settings/profile" onClick={onDone}>
          {t("userMenu.profile")}
        </Row>
        <Row icon="keyboard" onClick={() => (onDone(), shell.openShortcuts())} trailing={<Keys keys="?" />}>
          {t("userMenu.shortcuts")}
        </Row>
      </div>
      <div className="flex flex-col gap-2.5 border-t border-line px-3.5 py-3">
        <div className="flex flex-col gap-1.5">
          <span className="text-[11.5px] font-medium text-ink-4">{t("userMenu.theme")}</span>
          <Seg<ThemePreference>
            label={t("userMenu.theme")}
            value={theme.theme}
            onChange={theme.setTheme}
            items={[
              { key: "system", label: t("userMenu.themeSystem"), icon: "monitor" },
              { key: "light", label: t("userMenu.themeLight"), icon: "sun" },
              { key: "dark", label: t("userMenu.themeDark"), icon: "moon" },
            ]}
          />
        </div>
        <div className="flex flex-col gap-1.5">
          <span className="text-[11.5px] font-medium text-ink-4">{t("userMenu.density")}</span>
          <Seg<Density>
            label={t("userMenu.density")}
            value={theme.density}
            onChange={theme.setDensity}
            items={[
              { key: "comfortable", label: t("userMenu.comfortable") },
              { key: "compact", label: t("userMenu.compact") },
            ]}
          />
        </div>
        <label className="flex flex-col gap-1.5">
          <span className="text-[11.5px] font-medium text-ink-4">{t("userMenu.language")}</span>
          <span className="relative">
            <ShellIcon name="globe" size={14} className="pointer-events-none absolute start-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
            <select
              value={locale}
              onChange={(e) => setLocale(e.target.value as Locale)}
              className="h-8 w-full appearance-none rounded-control border border-control bg-panel pe-8 ps-8 text-[13px] text-ink outline-none focus:border-action touch:h-11"
            >
              <LanguageOptions current={locale} />
            </select>
            <ShellIcon name="chevronDown" size={13} className="pointer-events-none absolute end-2.5 top-1/2 -translate-y-1/2 text-ink-4" />
          </span>
          <LanguageNotes locale={locale} className="text-[11.5px] text-ink-4" />
        </label>
        <Link href="/settings/profile#time-zone" onClick={onDone} className="flex items-center gap-2 rounded-control text-[12.5px] text-ink-3 hover:text-ink">
          <ShellIcon name="clock" size={14} className="text-ink-4" />
          <span className="min-w-0 flex-1 truncate">
            {t("userMenu.timeZone")} · <span className="text-ink-2">{formatZoneName(zone)}</span>
          </span>
          <span className="text-[12px] font-medium text-action">{t("userMenu.change")}</span>
        </Link>
      </div>
      <div className="border-t border-line p-1.5">
        {session.workspaces.length > 1 && (
          <Row icon="building" onClick={() => (onDone(), shell.open("workspaces"))}>
            {t("userMenu.switchWorkspace")}
          </Row>
        )}
        <Row icon="signOut" onClick={signOut}>
          {t("userMenu.signOut")}
        </Row>
      </div>
    </div>
  );
}

export function UserMenu() {
  const t = useT("shell");
  const session = useSession();
  const [open, setOpen] = useState(false);
  return (
    <Popover
      open={open}
      onOpenChange={setOpen}
      side="bottom"
      align="end"
      label={t("userMenu.title")}
      className="w-[300px] p-0"
      trigger={
        <button
          type="button"
          aria-label={`${t("userMenu.label", { name: session.user.name })} – ${session.user.initials}`}
          className="hit flex size-9 items-center justify-center rounded-full transition-shadow hover:ring-4 hover:ring-hover max-shell:size-11 pointer-coarse:size-11"
        >
          <Avatar initials={session.user.initials} size={28} />
        </button>
      }
    >
      <UserMenuBody onDone={() => setOpen(false)} />
    </Popover>
  );
}
