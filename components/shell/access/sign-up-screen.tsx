"use client";

// ACC-02 Sign up and create workspace: account, then company name, country (sets the home country pack) and base currency.
import { useQueryClient } from "@tanstack/react-query";
import Link from "next/link";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useRef, useState } from "react";
import { cn } from "@/lib/cn";
import { TextInput } from "@/components/ui/text-input";
import { useLocale } from "@/lib/i18n";
import { ApiError, callOp } from "@/lib/api/core";
import { useIdempotencyKey } from "@/lib/api/core/mutations";
import { useCreateWorkspace } from "@/lib/api/workspaces/hooks";
import { ShellIcon } from "../nav-icons";
import { DEMO_WORKSPACES, useSession as useAuth } from "@/lib/auth";
import { useT } from "../i18n";
import { ClerkOrgBridge, ClerkWidget } from "./clerk";
import { useClerkOrgApi } from "./clerk-org-api";
import { AuthCard, AuthFrame, AuthHeading, Notice, authPrimary, authSecondary, emailValid } from "./frame";
import { CountryPicker, CurrencyPicker } from "@/components/ui/pickers";
import { homeCurrency } from "./geo";

type Role = "exporter" | "importer" | "trader";

/** Server field (422 `loc`) → the form field that shows its message. */
const FIELD_OF: Record<string, string> = { name: "company", country: "country", base_currency: "currency", trade_roles: "roles" };

/** Failures worth retrying with the same Idempotency-Key (decision 5). */
function keepsKey(err: unknown): boolean {
  if (!(err instanceof ApiError)) return true;
  return err.kind === "network" || err.status === 429 || err.status === 503 || err.code === "workspace_creation_in_progress";
}

function regionName(code: string, locale: string): string {
  try {
    return new Intl.DisplayNames([locale.split("-X")[0]], { type: "region" }).of(code) ?? code;
  } catch {
    return code;
  }
}

function passwordScore(p: string): 0 | 1 | 2 | 3 {
  if (p.length < 10) return 0;
  let s = 1;
  if (/[A-Z]/.test(p) && /[a-z]/.test(p)) s++;
  if (/\d/.test(p) && /[^A-Za-z0-9]/.test(p)) s++;
  return Math.min(3, s) as 1 | 2 | 3;
}

export function SignUpScreen() {
  const t = useT("shell");
  const router = useRouter();
  const params = useSearchParams();
  const locale = useLocale();
  const client = useQueryClient();
  const auth = useAuth();
  const isClerk = auth.kind === "clerk";
  const adding = params.get("new") === "1" && auth.status === "signed-in";
  const [demoStep, setStep] = useState<1 | 2>(adding ? 2 : 1);
  // Clerk: step 1 is Clerk's widget, which resolves any membership before offering a new workspace; step 2 follows the session.
  const step: 1 | 2 = isClerk ? (adding ? 2 : 1) : demoStep;
  const { org, onReady } = useClerkOrgApi();
  const createWorkspace = useCreateWorkspace();
  const idem = useIdempotencyKey();
  const [failure, setFailure] = useState<{ text: string; signedOut?: boolean } | null>(null);
  const failed = useRef(false);
  /** The org of a workspace the backend already created (201): a retry only activates it, never POSTs again. */
  const createdOrg = useRef<{ org: string; tenant: string } | null>(null);
  const [name, setName] = useState("");
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [company, setCompany] = useState("");
  const [country, setCountry] = useState("");
  const [currency, setCurrency] = useState("");
  const [roles, setRoles] = useState<Role[]>(["exporter"]);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const navigationTimer = useRef<number | undefined>(undefined);
  useEffect(() => () => window.clearTimeout(navigationTimer.current), []);
  const score = passwordScore(password);

  const nextStep = (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!name.trim()) errs.name = t("access.signUp.nameRequired");
    if (!emailValid(email)) errs.email = t("access.signIn.emailInvalid");
    if (score === 0) errs.password = t("access.signUp.passwordShort");
    setErrors(errs);
    if (!Object.keys(errs).length) setStep(2);
  };

  const create = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!company.trim()) errs.company = t("access.signUp.companyRequired");
    if (!country) errs.country = t("access.signUp.countryRequired");
    if (!roles.length) errs.roles = t("access.signUp.rolesRequired");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    if (isClerk) return createInClerk();
    // Demo only: the backend's fake-token auth can't create a Clerk organisation, so demo step 2 makes no request.
    await new Promise((r) => setTimeout(r, 600));
    client.clear();
    auth.signInDemo(adding && auth.subject ? auth.subject : "demo_owner", DEMO_WORKSPACES[0].org);
    router.push("/onboarding");
  };

  /** ACC-02 / ACC-05 with Clerk: the backend creates the workspace and its Clerk organisation (ADR 0457). */
  const createInClerk = async () => {
    setFailure(null);
    try {
      if (!createdOrg.current) {
        const body = { name: company.trim(), country, base_currency: currency || "USD", trade_roles: roles };
        const ws = await createWorkspace.mutateAsync({ body, idempotencyKey: idem.key() });
        createdOrg.current = { org: ws.external_org_id, tenant: ws.tenant_id };
      }
      if (!org) throw new Error("Organisation bridge unavailable");
      const target = createdOrg.current;
      const controller = new AbortController();
      let timer: number | undefined;
      try {
        const timeout = new Promise<never>((_, reject) => {
          timer = window.setTimeout(() => reject(new Error("Activation timed out")), 15000);
        });
        await Promise.race([org.setActiveOrg(target.org), timeout]);
        // setActive may resolve before the API sees a token for the new organisation.
        // Never open onboarding against the previously selected tenant.
        for (let attempt = 0; ; attempt++) {
          const me = await Promise.race([callOp("me", { signal: controller.signal }), timeout]);
          if (me.tenant.id === target.tenant) break;
          if (attempt >= 5) throw new Error("Workspace selection not reflected in session");
          await Promise.race([new Promise((resolve) => window.setTimeout(resolve, 300)), timeout]);
        }
      } finally {
        controller.abort();
        window.clearTimeout(timer);
      }
      client.clear();
      router.push("/onboarding");
      // A Clerk session refresh can interrupt an in-flight Next navigation.
      // Only fall back while the person is still on this creation screen.
      navigationTimer.current = window.setTimeout(() => {
        if (window.location.pathname === "/sign-up") window.location.replace("/onboarding");
      }, 5000);
      failed.current = false;
      idem.reset();
    } catch (err) {
      failed.current = true;
      if (err instanceof ApiError && err.code === "idempotency_key_reused") idem.reset();
      else if (!keepsKey(err)) idem.reset();
      setFailure(createdOrg.current ? { text: t("access.signUp.errors.openFailed") } : failureOf(err));
      if (err instanceof ApiError && err.status === 422 && err.code !== "auth_provider_refused") {
        const fields: Record<string, string> = {};
        for (const [k, msg] of Object.entries(err.fieldErrors)) {
          const field = FIELD_OF[k.split(".")[0]];
          if (field) fields[field] ??= msg;
        }
        setErrors(fields);
      }
      setBusy(false);
    }
  };

  const failureOf = (err: unknown): { text: string; signedOut?: boolean } => {
    if (!(err instanceof ApiError)) return { text: t("access.signUp.errors.generic") };
    if (err.status === 401) return { text: t("access.signUp.errors.signedOut"), signedOut: true };
    if (err.code === "jurisdiction_restricted") return { text: t("access.signUp.errors.jurisdictionRestricted") };
    if (err.code === "workspace_limit") return { text: t("access.signUp.errors.limit") };
    if (err.code === "workspace_creation_in_progress") return { text: t("access.signUp.errors.inProgress") };
    if (err.code === "auth_provider_refused") return { text: t("access.signUp.errors.providerRefused") };
    if (err.status === 503 || err.code === "auth_provider_unavailable") return { text: t("access.signUp.errors.providerUnavailable") };
    if (err.status === 429) return { text: t("access.signUp.errors.tooMany") };
    if (err.status === 422) return { text: t("access.signUp.errors.fields") };
    return { text: t("access.signUp.errors.generic") };
  };

  /** A changed form after a failure is a different request: it gets a new Idempotency-Key. */
  const edited = () => {
    // Once the workspace exists, edits don't make a new one: a retry only activates it.
    if (!failed.current || createdOrg.current) return;
    failed.current = false;
    idem.reset();
  };

  const toggleRole = (r: Role) => {
    edited();
    setRoles((cur) => (cur.includes(r) ? cur.filter((x) => x !== r) : [...cur, r]));
  };

  return (
    <AuthFrame>
      {(!isClerk || step !== 1) && <AuthHeading
        eyebrow={adding ? undefined : t("access.signUp.step", { step, total: 2 })}
        title={step === 1 ? t("access.signUp.title") : adding ? t("access.signUp.addTitle") : t("access.signUp.companyTitle")}
        sub={step === 1 ? t("access.signUp.sub") : t("access.signUp.companySub")}
      />}
      {isClerk && <ClerkOrgBridge onReady={onReady} />}
      {isClerk && auth.status === "loading" ? (
        <div aria-busy="true" className="h-48 animate-pulse rounded-panel bg-hover" />
      ) : isClerk && step === 1 ? (
        <AuthCard>
          <ClerkWidget kind="sign-up" redirectUrl="/sign-in?continue=1&next=%2Fonboarding" />
        </AuthCard>
      ) : step === 1 ? (
        <AuthCard>
          <form onSubmit={nextStep} noValidate className="flex flex-col gap-4">
            <TextInput label={t("access.fields.name")} autoComplete="name" value={name} onChange={(v: string) => setName(v)} error={errors.name} />
            <TextInput label={t("access.fields.workEmail")} type="email" inputMode="email" autoComplete="email" value={email} onChange={(v: string) => setEmail(v)} error={errors.email} />
            <div>
              <TextInput
                label={t("access.fields.password")}
                type="password"
                autoComplete="new-password"
                value={password}
                onChange={(v: string) => setPassword(v)}
                error={errors.password}
                hint={t("access.signUp.passwordHint")}
              />
              <div className="mt-2 flex items-center gap-2" aria-live="polite">
                <div className="grid flex-1 grid-cols-3 gap-1" aria-hidden="true">
                  {[1, 2, 3].map((i) => (
                    <span key={i} className={cn("h-1 rounded-full transition-colors", score >= i ? (score === 1 ? "bg-warn" : "bg-ok") : "bg-line")} />
                  ))}
                </div>
                {password && <span className="text-[12px] text-ink-4">{t(`access.signUp.strength.${score}`)}</span>}
              </div>
            </div>
            <button type="submit" className={authPrimary}>
              {t("access.signUp.continue")}
            </button>
            <p className="m-0 text-center text-[12px] leading-[18px] text-ink-4">{t("access.signUp.terms")}</p>
          </form>
        </AuthCard>
      ) : (
        <AuthCard>
          {failure && (
            <Notice tone="block">
              {failure.text}
              {failure.signedOut && (
                <>
                  {" "}
                  <Link href="/sign-in" className="font-medium">
                    {t("access.signUp.signIn")}
                  </Link>
                </>
              )}
            </Notice>
          )}
          <form onSubmit={create} noValidate className="flex flex-col gap-4">
            <TextInput
              label={t("access.fields.company")}
              autoComplete="organization"
              value={company}
              onChange={(v: string) => {
                edited();
                setCompany(v);
              }}
              error={errors.company}
            />
            <CountryPicker
              label={t("access.fields.country")}
              value={country}
              onChange={(v) => {
                edited();
                setCountry(v);
                if (v) setCurrency(homeCurrency(v));
              }}
              error={errors.country}
              hint={t("access.signUp.countryHint")}
              placeholder={t("access.signUp.countryPick")}
            />
            <CurrencyPicker
              label={t("access.fields.currency")}
              value={currency || "USD"}
              onChange={(v) => {
                edited();
                setCurrency(v);
              }}
              error={errors.currency}
              hint={t("access.signUp.currencyHint")}
            />
            <fieldset className="m-0 flex flex-col gap-2 border-0 p-0">
              <legend className="mb-1.5 text-[13px] font-medium text-ink-2">{t("access.signUp.rolesLabel")}</legend>
              <div className="grid grid-cols-3 gap-1.5">
                {(["exporter", "importer", "trader"] as Role[]).map((r) => (
                  <label key={r} className={cn("flex min-h-11 cursor-pointer items-center gap-2 rounded-control border px-3 text-[13px] transition-colors", roles.includes(r) ? "border-action bg-action-tint text-ink" : "border-control text-ink-2 hover:border-ink-6")}>
                    <input type="checkbox" checked={roles.includes(r)} onChange={() => toggleRole(r)} className="size-4 accent-[var(--color-action)]" />
                    {t(`access.signUp.role.${r}`)}
                  </label>
                ))}
              </div>
              {errors.roles && <p className="m-0 text-[12.5px] text-block-ink">{errors.roles}</p>}
            </fieldset>
            {country && (
              <Notice>
                <span className="inline-flex items-start gap-2">
                  <ShellIcon name="globe" size={14} className="mt-0.5 shrink-0 text-ink-4" />
                  {t("access.signUp.packNote", { country: regionName(country, locale) })}
                </span>
              </Notice>
            )}
            <div className="flex gap-2">
              {!adding && (
                <button type="button" onClick={() => setStep(1)} className={cn(authSecondary, "w-auto px-4")}>
                  {t("common.back")}
                </button>
              )}
              <button type="submit" className={authPrimary} disabled={busy || (isClerk && !org)}>
                {busy ? t("access.signUp.creating") : t("access.signUp.create", { company: company.trim() || t("access.signUp.workspace") })}
              </button>
            </div>
          </form>
        </AuthCard>
      )}
      {!adding && !isClerk && (
        <p className="mt-6 text-center text-[13px] text-ink-3">
          {t("access.signUp.have")}{" "}
          <Link href="/sign-in" className="font-medium">
            {t("access.signUp.signIn")}
          </Link>
        </p>
      )}
    </AuthFrame>
  );
}
