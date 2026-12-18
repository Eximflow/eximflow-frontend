"use client";

// SH-07 Profile and preferences: name, phone, signature image, language, time zone, appearance, notifications.
import { useEffect, useMemo, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import { cn } from "@/lib/cn";
import { TextInput } from "@/components/ui/text-input";
import { errorMessage } from "@/lib/api/core";
import { formatDate, formatMoney, formatNumber, formatTime, formatZoneName, monthName, weekdayNames } from "@/lib/format";
import { isInProgress, isMachineTranslated, useT as useAppT, type Locale } from "@/lib/i18n";
import { useTheme, type Density, type ThemePreference } from "@/lib/theme";
import { useNow } from "@/lib/use-now";
import { toE164 } from "@/lib/api/parties/logic/contacts";
import { useMe, usePreferences, useUpdateMe } from "@/lib/api/me";
import { useNotificationPreferences, useSaveNotificationPreferences, useSignaturePreview, useUploadSignature, type NotificationPreferences } from "@/lib/api/profile";
import { useToast } from "@/components/ui/toast";
import { timeZones } from "./access/geo";
import { ShellIcon, type ShellIconName } from "./nav-icons";
import { PageBody, PageHeader } from "./panel";
import { usePushConfig } from "@/lib/api/push/push";
import { getPushState, PushStateError, subscribeToPush, syncPushSubscription, unsubscribeFromPush, type PushState } from "./pwa";
import { takeSavedDraft, useUnsavedWork } from "./system-banners";
import { Avatar, LanguageOptions } from "./user-menu";
import { useT } from "./i18n";

function Section({ id, title, body, children }: { id?: string; title: string; body?: string; children: ReactNode }) {
  return (
    <section id={id} aria-labelledby={`${id ?? title}-h`} className="grid scroll-mt-24 gap-4 border-b border-line-soft py-7 last:border-0 md:grid-cols-[minmax(0,280px)_minmax(0,1fr)] md:gap-10">
      <div>
        <h2 id={`${id ?? title}-h`} className="m-0 text-[15px] font-semibold text-ink">
          {title}
        </h2>
        {body && <p className="m-0 mt-1 text-[13px] leading-[19px] text-ink-4">{body}</p>}
      </div>
      <div className="min-w-0">{children}</div>
    </section>
  );
}

function Switch({ checked, onChange, label, disabled }: { checked: boolean; onChange: (v: boolean) => void; label: string; disabled?: boolean }) {
  return (
    <button
      type="button"
      role="switch"
      aria-checked={checked}
      aria-label={label}
      disabled={disabled}
      onClick={() => onChange(!checked)}
      className={cn(
        "relative inline-flex h-[22px] w-[38px] touch:h-6 touch:w-10 shrink-0 items-center rounded-full transition-colors duration-200 disabled:opacity-40 max-md:scale-110 touch:after:absolute touch:after:-inset-y-3 touch:after:-inset-x-1.5 touch:after:content-['']",
        checked ? "bg-action" : "bg-control",
      )}
    >
      <span className={cn("absolute top-[3px] touch:top-1 size-4 rounded-full bg-paper shadow-raise transition-[inset-inline-start] duration-200", checked ? "start-[19px] touch:start-[21px]" : "start-[3px]")} />
    </button>
  );
}

const saveBtn = "press inline-flex h-9 items-center gap-2 rounded-[9px] bg-ink px-4 text-[13px] font-medium text-on-ink hover:bg-navy disabled:opacity-40 touch:h-11";
const ghostBtn = "press inline-flex h-9 items-center gap-2 rounded-[9px] border border-control bg-panel px-3.5 text-[13px] font-medium text-ink-2 hover:bg-subtle disabled:opacity-40 touch:h-11";

type PersonalDraft = { full_name: string; phone: string };
// Survive a route remount in this tab. Only session expiry copies work to sessionStorage.
const personalDrafts = new Map<string, PersonalDraft>();

function PersonalSection() {
  const { data } = useMe();
  const id = data?.tenant?.id && data.user_id ? `profile-personal:${data.tenant.id}:${data.user_id}` : "";
  return <PersonalEditor key={id} draftId={id} />;
}

function PersonalEditor({ draftId }: { draftId: string }) {
  const t = useT("shell");
  const toast = useToast();
  const q = useMe();
  const save = useUpdateMe();
  const [form, setForm] = useState<PersonalDraft | null>(() => personalDrafts.get(draftId) ?? null);
  useEffect(() => {
    if (!draftId) return;
    const saved = takeSavedDraft<PersonalDraft>(draftId);
    if (saved && typeof saved.full_name === "string" && typeof saved.phone === "string") {
      queueMicrotask(() => setForm((current) => current ?? saved));
    }
  }, [draftId]);
  const p = q.data;
  const value = form ?? { full_name: p?.full_name ?? "", phone: p?.phone ?? "" };
  const dirty = !!p && !!form && (form.full_name !== p.full_name || form.phone !== (p.phone ?? ""));
  const nameError = form && !form.full_name.trim() ? t("access.signUp.nameRequired") : null;
  const ui = useAppT("ui");
  const phone = toE164(value.phone);
  const phoneError = form?.phone.trim() && !phone ? ui("phone.invalid") : null;
  useUnsavedWork(draftId, draftId && dirty ? form : null);
  useEffect(() => {
    if (!draftId) return;
    if (dirty && form) personalDrafts.set(draftId, form);
    else personalDrafts.delete(draftId);
  }, [draftId, dirty, form]);
  function clearPersonal() {
    personalDrafts.delete(draftId);
    if (draftId) takeSavedDraft(draftId);
    setForm(null);
  }

  if (q.isPending)
    return (
      <div className="flex flex-col gap-4" aria-busy="true">
        {[0, 1, 2].map((i) => (
          <div key={i} className="h-[68px] animate-pulse rounded-control bg-subtle" />
        ))}
      </div>
    );
  if (q.isError) return <p className="m-0 text-[13px] text-block-ink">{errorMessage(q.error)}</p>;

  return (
    <form
      noValidate
      onSubmit={(e) => {
        e.preventDefault();
        if (!dirty || nameError || phoneError || !form) return;
        save.mutate(
          { body: { full_name: form.full_name.trim(), phone } },
          { onSuccess: () => (clearPersonal(), toast(t("profile.saved"))), onError: (err) => toast(errorMessage(err), { tone: "block" }) },
        );
      }}
      className="flex max-w-[520px] flex-col gap-4"
    >
      <div className="flex items-center gap-3">
        <Avatar initials={(value.full_name || "?").split(/\s+/).map((w) => w[0]).slice(0, 2).join("").toUpperCase()} size={44} />
        <div className="min-w-0">
          <p className="m-0 truncate text-[14px] font-medium text-ink">{value.full_name || t("profile.noName")}</p>
          <p className="m-0 truncate text-[12.5px] text-ink-4">{p?.email}</p>
        </div>
      </div>
      <TextInput label={t("access.fields.name")} value={value.full_name} autoComplete="name" onChange={(v: string) => setForm({ ...value, full_name: v })} error={nameError} />
      <TextInput label={t("access.fields.email")} value={p?.email ?? ""} readOnly disabled onChange={() => {}} hint={t("profile.emailHint")} />
      <TextInput label={t("profile.phone")} type="tel" autoComplete="tel" inputMode="tel" value={value.phone} onChange={(v: string) => setForm({ ...value, phone: v })} error={phoneError} hint={t("profile.phoneHint")} />
      <div className="flex items-center gap-2">
        <button type="submit" className={saveBtn} disabled={!dirty || !!nameError || !!phoneError || save.isPending}>
          {save.isPending ? t("profile.saving") : t("profile.save")}
        </button>
        {dirty && (
          <button type="button" className={ghostBtn} onClick={clearPersonal}>
            {t("profile.discard")}
          </button>
        )}
      </div>
    </form>
  );
}

function SignatureSection() {
  const t = useT("shell");
  const toast = useToast();
  const q = useMe();
  const upload = useUploadSignature();
  const sig = useSignaturePreview();
  const input = useRef<HTMLInputElement>(null);
  const [error, setError] = useState<string | null>(null);
  const preview = sig.data;
  const pick = (f: File | undefined) => {
    if (!f) return;
    if (!["image/png", "image/jpeg"].includes(f.type)) return setError(t("profile.signatureType"));
    if (f.size > 256 * 1024) return setError(t("profile.signatureSize"));
    setError(null);
    upload.mutate(f, { onSuccess: () => toast(t("profile.signatureSaved")), onError: (e) => setError(errorMessage(e)) });
  };
  return (
    <div className="flex max-w-[520px] flex-col gap-3">
      <div
        onDragOver={(e) => e.preventDefault()}
        onDrop={(e) => {
          e.preventDefault();
          pick(e.dataTransfer.files[0]);
        }}
        className={cn("flex h-32 items-center justify-center rounded-card border border-dashed bg-subtle", error ? "border-block" : "border-ink-6")}
      >
        {upload.isPending ? (
          <span aria-hidden="true" className="size-5 animate-spin rounded-full border-2 border-line border-t-action" />
        ) : preview ? (
          // eslint-disable-next-line @next/next/no-img-element
          <img src={preview} alt={t("profile.signatureAlt")} className="max-h-24 max-w-[80%] rounded bg-paper object-contain p-2" />
        ) : q.data?.has_signature ? (
          <span className="inline-flex items-center gap-2 text-[13px] text-ink-3">
            <ShellIcon name="check" size={14} className="text-ok" />
            {t("profile.signatureOnFile")}
          </span>
        ) : (
          <span className="text-[13px] text-ink-4">{t("profile.signatureDrop")}</span>
        )}
      </div>
      <input ref={input} type="file" accept="image/png,image/jpeg" className="sr-only" tabIndex={-1} aria-hidden="true" onChange={(e) => pick(e.target.files?.[0])} />
      <div className="flex flex-wrap items-center gap-3">
        <button type="button" onClick={() => input.current?.click()} className={ghostBtn}>
          <ShellIcon name="download" size={14} className="rotate-180" />
          {q.data?.has_signature ? t("profile.signatureReplace") : t("profile.signatureUpload")}
        </button>
        <span className="text-[12.5px] text-ink-4">{t("profile.signatureHint")}</span>
      </div>
      {error && (
        <p role="alert" className="m-0 text-[12.5px] text-block-ink">
          {error}
        </p>
      )}
    </div>
  );
}

const subscribeDevice = () => () => {};

function RegionSection() {
  const t = useT("shell");
  const tSettings = useAppT("settings");
  const toast = useToast();
  const { prefs, setLocale, setTimeZone, setWeekStart, saving } = usePreferences();
  const locale = prefs.locale;
  // Node and browser ICU can disagree about both zone names and the device zone.
  const mounted = useSyncExternalStore(subscribeDevice, () => true, () => false);
  const zones = useMemo(() => mounted ? timeZones() : [], [mounted]);
  const now = useNow(30_000);
  const device = useMemo(() => {
    if (!mounted) return "UTC";
    try {
      return Intl.DateTimeFormat().resolvedOptions().timeZone;
    } catch {
      return "UTC";
    }
  }, [mounted]);
  const zone = prefs.timeZone || device;
  const changeZone = (z: string) => {
    setTimeZone(z, {
      onSuccess: () => toast(t("profile.zoneSaved", { zone: formatZoneName(z) })),
      onError: (err) => toast(errorMessage(err), { tone: "block" }),
    });
  };
  return (
    <div className="flex max-w-[520px] flex-col gap-5">
      <label className="flex flex-col gap-1.5">
        <span className="text-[13px] font-medium text-ink-2">{t("userMenu.language")}</span>
        <select
          disabled={!mounted || saving}
          value={locale}
          onChange={(e) => setLocale(e.target.value as Locale, (err) => toast(errorMessage(err), { tone: "block" }))}
          className="h-10 rounded-control border border-control bg-panel px-3 text-[14px] text-ink outline-none focus:border-action touch:h-11"
        >
          <LanguageOptions current={locale} />
        </select>
        {isInProgress(locale) && <span className="text-[12.5px] font-medium text-ink-3">{t("language.inProgress")}</span>}
        {isMachineTranslated(locale) && <span className="text-[12.5px] font-medium text-ink-3">{tSettings("language.machineTranslated")}</span>}
        <span className="text-[12.5px] text-ink-4">{t("profile.languageHint")}</span>
      </label>
      <div id="time-zone" className="flex scroll-mt-24 flex-col gap-1.5">
        <label htmlFor="tz" className="text-[13px] font-medium text-ink-2">
          {t("userMenu.timeZone")}
        </label>
        <select disabled={!mounted || saving} id="tz" value={zone} onChange={(e) => changeZone(e.target.value)} className="h-10 rounded-control border border-control bg-panel px-3 text-[14px] text-ink outline-none focus:border-action touch:h-11">
          {(zones.includes(zone) ? zones : [zone, ...zones]).map((z) => (
            <option key={z} value={z}>
              {z.replace(/_/g, " ")}
            </option>
          ))}
        </select>
        <span className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[12.5px] text-ink-4">
          <span suppressHydrationWarning>
            {t("profile.localTime", { time: formatTime(new Date(now).toISOString(), zone), zone: formatZoneName(zone) })}
          </span>
          {mounted && zone !== device && (
            <button type="button" onClick={() => changeZone(device)} className="hit-y font-medium text-action hover:underline">
              {t("profile.useDevice", { zone: device.replace(/_/g, " ") })}
            </button>
          )}
        </span>
      </div>
      <WeekStartField disabled={!mounted || saving} value={prefs.weekStart} workspaceDay={prefs.workspaceFirstDayOfWeek} onChange={setWeekStart} />
      <FormatsSample locale={prefs.formatLocale} fiscalMonth={prefs.fiscalYearStartMonth} currency={prefs.baseCurrency} />
    </div>
  );
}

/** ISO weekday (1 Monday … 7 Sunday) → its long name in the UI language. */
function dayName(iso: number): string {
  return weekdayNames("long", 1)[iso - 1];
}

function WeekStartField({ disabled, value, workspaceDay, onChange }: { disabled: boolean; value: number | null; workspaceDay: number; onChange: (day: number | null) => void }) {
  const t = useT("shell");
  const toast = useToast();
  return (
    <label className="flex flex-col gap-1.5">
      <span className="text-[13px] font-medium text-ink-2">{t("profile.weekStart")}</span>
      <select
        disabled={disabled}
        value={value ?? ""}
        onChange={(e) => {
          const day = e.target.value ? Number(e.target.value) : null;
          onChange(day);
          toast(t("profile.weekStartSaved", { day: dayName(day ?? workspaceDay) }));
        }}
        className="h-10 rounded-control border border-control bg-panel px-3 text-[14px] text-ink outline-none focus:border-action max-md:h-11"
      >
        <option value="">{t("profile.weekStartWorkspace", { day: dayName(workspaceDay) })}</option>
        {[1, 6, 7].map((d) => (
          <option key={d} value={d}>
            {dayName(d)}
          </option>
        ))}
      </select>
      <span className="text-[12.5px] text-ink-4">{t("profile.weekStartHint")}</span>
    </label>
  );
}

/** What the workspace's formats look like (numbers, money, dates, fiscal year): set per workspace, shown here. */
function FormatsSample({ locale, fiscalMonth, currency }: { locale: string; fiscalMonth: number; currency: string }) {
  const t = useT("shell");
  const sample = "2026-12-04T09:30:00Z";
  const month = monthName(fiscalMonth);
  return (
    <div data-testid="formats-sample" className="flex flex-col gap-1.5 rounded-card border border-hairline bg-subtle px-3.5 py-3">
      <span className="text-[13px] font-medium text-ink-2">{t("profile.formats")}</span>
      <dl className="m-0 grid grid-cols-[auto_1fr] gap-x-4 gap-y-1 text-[13px]">
        <dt className="text-ink-4">{t("profile.formatsSample")}</dt>
        <dd className="m-0 flex flex-wrap gap-x-3 gap-y-0.5 text-ink">
          <span className="mono tabular" dir="ltr">{formatNumber("1234567.89", 2, locale)}</span>
          <span className="mono tabular" dir="ltr">{formatMoney({ amount: "1234567.89", currency: currency || "USD" }, { locale })}</span>
          <span className="tabular">{formatDate(sample, { day: "numeric", month: "short", year: "numeric" }, undefined, locale)}</span>
        </dd>
      </dl>
      <span className="text-[12.5px] text-ink-4">{t("profile.formatsHint", { locale, month })}</span>
    </div>
  );
}

function ThemeCard({ value, current, onPick, label, icon }: { value: ThemePreference; current: ThemePreference; onPick: (v: ThemePreference) => void; label: string; icon: ShellIconName }) {
  const dark = value === "dark";
  const split = value === "system";
  const active = value === current;
  return (
    <button
      type="button"
      role="radio"
      aria-checked={active}
      onClick={() => onPick(value)}
      className={cn("flex flex-col gap-2 rounded-card border p-2 text-start transition-[border-color,box-shadow]", active ? "border-action shadow-[0_0_0_3px_color-mix(in_oklab,var(--color-action)_14%,transparent)]" : "border-line hover:border-ink-6")}
    >
      <span aria-hidden="true" className="relative block h-16 overflow-hidden rounded-[8px] ring-1 ring-inset ring-line">
        <span className="absolute inset-0 sw-canvas-light" />
        {(dark || split) && <span className={cn("absolute inset-y-0 end-0 sw-canvas-dark", split ? "start-1/2" : "start-0")} />}
        <span className={cn("absolute start-2 top-2 h-2 w-8 rounded-full", dark ? "sw-bar-dark" : "sw-bar-light")} />
        <span className={cn("absolute inset-x-2 bottom-2 top-6 rounded-[5px]", dark ? "sw-panel-dark" : "sw-panel-light")} />
        {split && <span className="absolute inset-y-6 bottom-2 end-2 start-1/2 rounded-e-[5px] sw-panel-dark" />}
      </span>
      <span className="inline-flex items-center gap-1.5 px-0.5 text-[13px] font-medium text-ink">
        <ShellIcon name={icon} size={13} className="text-ink-4" />
        {label}
      </span>
    </button>
  );
}

function AppearanceSection() {
  const t = useT("shell");
  const theme = useTheme();
  return (
    <div className="flex max-w-[520px] flex-col gap-5">
      <div role="radiogroup" aria-label={t("userMenu.theme")} className="grid grid-cols-3 gap-2.5">
        <ThemeCard value="system" current={theme.theme} onPick={theme.setTheme} label={t("userMenu.themeSystem")} icon="monitor" />
        <ThemeCard value="light" current={theme.theme} onPick={theme.setTheme} label={t("userMenu.themeLight")} icon="sun" />
        <ThemeCard value="dark" current={theme.theme} onPick={theme.setTheme} label={t("userMenu.themeDark")} icon="moon" />
      </div>
      <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
        <legend className="mb-1.5 text-[13px] font-medium text-ink-2">{t("userMenu.density")}</legend>
        {(["comfortable", "compact"] as Density[]).map((d) => (
          <label key={d} className={cn("flex min-h-12 cursor-pointer items-center gap-3 rounded-card border px-3.5 py-2.5", theme.density === d ? "border-action bg-action-tint/40" : "border-line hover:border-ink-6")}>
            <input type="radio" name="density" checked={theme.density === d} onChange={() => theme.setDensity(d)} className="size-4 accent-[var(--color-action)]" />
            <span className="flex-1">
              <span className="block text-[13.5px] font-medium text-ink">{t(`userMenu.${d}`)}</span>
              <span className="block text-[12.5px] text-ink-4">{t(`profile.density.${d}`)}</span>
            </span>
          </label>
        ))}
      </fieldset>
    </div>
  );
}

const notificationDrafts = new Map<string, NotificationPreferences>();

export function NotificationsSection() {
  const { data } = useMe();
  const id = data?.tenant?.id && data.user_id ? `profile-notifications:${data.tenant.id}:${data.user_id}` : "";
  return <NotificationEditor key={id} draftId={id} />;
}

function NotificationEditor({ draftId }: { draftId: string }) {
  const t = useT("shell");
  const toast = useToast();
  const q = useNotificationPreferences();
  const save = useSaveNotificationPreferences();
  const [draft, setDraft] = useState<NotificationPreferences | null>(() => notificationDrafts.get(draftId) ?? null);
  useEffect(() => {
    if (!draftId) return;
    // Retain the original version so a concurrent save still triggers If-Match.
    const saved = takeSavedDraft<NotificationPreferences>(draftId);
    if (saved && Number.isInteger(saved.version) && Array.isArray(saved.kinds)
      && saved.kinds.every((k) => k && typeof k.kind === "string" && typeof k.in_app === "boolean" && typeof k.email === "boolean")
      && typeof saved.daily_digest === "boolean" && Number.isInteger(saved.digest_hour)) {
      queueMicrotask(() => setDraft((current) => current ?? saved));
    }
  }, [draftId]);
  useEffect(() => {
    if (!draftId) return;
    if (draft) notificationDrafts.set(draftId, draft);
    else notificationDrafts.delete(draftId);
  }, [draftId, draft]);
  function clearNotificationDraft() {
    notificationDrafts.delete(draftId);
    if (draftId) takeSavedDraft(draftId);
    setDraft(null);
  }
  const prefs = draft ?? q.data;
  const dirty = !!draft;
  useUnsavedWork(draftId, draftId ? draft : null);
  if (q.isPending || !prefs) return <div className="h-64 animate-pulse rounded-card bg-subtle" aria-busy="true" />;
  const set = (kind: string, channel: "in_app" | "email" | "push", v: boolean) =>
    setDraft({ ...prefs, kinds: prefs.kinds.map((k) => (k.kind === kind ? { ...k, [channel]: v } : k)) });
  return (
    <div className="flex flex-col gap-4">
      <div className="overflow-hidden rounded-card border border-line">
        <table className="w-full border-collapse text-[13px]">
          <thead>
            <tr className="bg-subtle text-[12px] text-ink-4">
              <th scope="col" className="px-3.5 py-2 text-start font-medium">
                {t("profile.notifyWhat")}
              </th>
              <th scope="col" className="w-20 px-2 py-2 text-center max-md:w-14 max-md:px-0.5 break-words hyphens-auto font-medium">
                {t("profile.inApp")}
              </th>
              <th scope="col" className="w-20 px-2 py-2 text-center max-md:w-14 max-md:px-0.5 break-words hyphens-auto font-medium">
                {t("profile.email")}
              </th>
              {prefs.push_available && (
                <th scope="col" className="w-20 px-2 py-2 text-center max-md:w-14 max-md:px-0.5 break-words hyphens-auto font-medium">
                  {t("profile.pushColumn")}
                </th>
              )}
            </tr>
          </thead>
          <tbody>
            {prefs.kinds.map((k) => (
              <tr key={k.kind} className="border-t border-line-soft">
                <th scope="row" className="px-3.5 py-2.5 text-start font-normal text-ink-2">
                  {t(`profile.kinds.${k.kind}`)}
                </th>
                <td className="px-2 py-2.5 text-center max-md:px-0.5">
                  <Switch checked={k.in_app} onChange={(v) => set(k.kind, "in_app", v)} label={t("profile.inAppFor", { what: t(`profile.kinds.${k.kind}`) })} />
                </td>
                <td className="px-2 py-2.5 text-center max-md:px-0.5">
                  <Switch checked={k.email} disabled={!prefs.email_available} onChange={(v) => set(k.kind, "email", v)} label={t("profile.emailFor", { what: t(`profile.kinds.${k.kind}`) })} />
                </td>
                {prefs.push_available && (
                  <td className="px-2 py-2.5 text-center max-md:px-0.5">
                    <Switch checked={k.push} onChange={(v) => set(k.kind, "push", v)} label={t("profile.pushFor", { what: t(`profile.kinds.${k.kind}`) })} />
                  </td>
                )}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="flex flex-wrap items-center gap-3 rounded-card border border-line px-3.5 py-3">
        <Switch checked={prefs.daily_digest} onChange={(v) => setDraft({ ...prefs, daily_digest: v })} label={t("profile.digest")} />
        <span className="min-w-0 flex-1 text-[13px] text-ink-2">{t("profile.digest")}</span>
        <label className="flex items-center gap-2 text-[12.5px] text-ink-4">
          {t("profile.digestAt")}
          <select
            value={prefs.digest_hour}
            disabled={!prefs.daily_digest}
            onChange={(e) => setDraft({ ...prefs, digest_hour: Number(e.target.value) })}
            className="h-8 rounded-control border border-control bg-panel px-2 text-[13px] text-ink disabled:opacity-40 touch:h-11"
          >
            {Array.from({ length: 24 }, (_, h) => (
              <option key={h} value={h}>
                {String(h).padStart(2, "0")}:00
              </option>
            ))}
          </select>
        </label>
      </div>
      <PushRow />
      <div className="flex items-center gap-2">
        <button
          type="button"
          className={saveBtn}
          disabled={!dirty || save.isPending}
          onClick={() => draft && save.mutate(draft, { onSuccess: () => (clearNotificationDraft(), toast(t("profile.notifySaved"))), onError: (e) => toast(errorMessage(e), { tone: "block" }) })}
        >
          {save.isPending ? t("profile.saving") : t("profile.saveNotifications")}
        </button>
        {dirty && (
          <button type="button" className={ghostBtn} onClick={clearNotificationDraft}>
            {t("profile.discard")}
          </button>
        )}
      </div>
    </div>
  );
}

export function PushRow() {
  const t = useT("shell");
  const toast = useToast();
  const [state, setState] = useState<PushState | null>(null);
  const [busy, setBusy] = useState(false);
  const config = usePushConfig();
  useEffect(() => {
    let live = true;
    getPushState().then((s) => live && setState(s));
    return () => {
      live = false;
    };
  }, []);
  const synced = useRef(false);
  const pushConfig = config.data;
  // Once the server's config is known, a browser subscription made with an old key is dropped and a current one is re-stored.
  useEffect(() => {
    if (!pushConfig || state !== "on" || synced.current) return;
    synced.current = true;
    syncPushSubscription(pushConfig).then(setState, () => undefined);
  }, [pushConfig, state]);
  if (state === null) return null;
  // Push is off for this workspace, or the server could not say: the switch stays off and nothing is asked of the browser.
  const unavailable = state === "unavailable" || (state !== "unsupported" && (config.isError || config.data?.enabled === false));
  const toggle = async () => {
    setBusy(true);
    try {
      const next = state === "on" ? await unsubscribeFromPush() : await subscribeToPush(config.data);
      synced.current = true; // just stored or removed here: nothing to bring in line
      setState(next);
      toast(next === "on" ? t("profile.pushOn") : next === "denied" ? t("profile.pushDenied") : next === "unavailable" ? t("profile.pushUnavailable") : t("profile.pushOff"), { tone: next === "denied" ? "block" : "ok" });
    } catch (e) {
      toast(e instanceof PushStateError ? t("profile.pushStateError") : errorMessage(e), { tone: "block" });
    } finally {
      setBusy(false);
    }
  };
  return (
    <div className="flex flex-wrap items-center gap-3 rounded-card border border-line px-3.5 py-3">
      <Switch checked={state === "on"} disabled={busy || state === "unsupported" || state === "denied" || (unavailable && state !== "on")} onChange={toggle} label={t("profile.push")} />
      <span className="min-w-0 flex-1">
        <span className="block text-[13px] text-ink-2">{t("profile.push")}</span>
        <span className="block text-[12px] text-ink-4">{state === "unsupported" ? t("profile.pushUnsupported") : state === "denied" ? t("profile.pushBlocked") : unavailable ? t("profile.pushUnavailable") : t("profile.pushHint")}</span>
      </span>
    </div>
  );
}

export function ProfileScreen() {
  const t = useT("shell");
  return (
    <>
      <PageHeader title={t("nav.profile")} />
      <PageBody width="narrow" className="gap-0 pt-2">
        <Section title={t("profile.personal")} body={t("profile.personalBody")}>
          <PersonalSection />
        </Section>
        <Section title={t("profile.signature")} body={t("profile.signatureBody")}>
          <SignatureSection />
        </Section>
        <Section id="region" title={t("profile.region")} body={t("profile.regionBody")}>
          <RegionSection />
        </Section>
        <Section title={t("profile.appearance")} body={t("profile.appearanceBody")}>
          <AppearanceSection />
        </Section>
        <Section id="notifications" title={t("profile.notifications")} body={t("profile.notificationsBody")}>
          <NotificationsSection />
        </Section>
      </PageBody>
    </>
  );
}
