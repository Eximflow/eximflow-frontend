"use client";

// ACC-04 Reset password. With Clerk: Clerk's prebuilt sign-in ("Forgot password?" → emailed code → new password);
// EximFlow has no reset endpoint. Demo only: ask for a link, then (from the "emailed" link, ?token=) choose a new
// password, both with a fake wait and no request.
import Link from "next/link";
import { TextInput } from "@/components/ui/text-input";
import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";
import { useSession } from "@/lib/auth";
import { ShellIcon } from "../nav-icons";
import { useT } from "../i18n";
import { ClerkWidget } from "./clerk";
import { AuthCard, AuthFrame, AuthHeading, Notice, authPrimary, authSecondary, emailValid } from "./frame";

/** Demo only: stands in for the email round trip. */
const wait = (ms: number) => new Promise((r) => setTimeout(r, ms));

function ClerkReset() {
  const t = useT("shell");
  return (
    <>
      <AuthHeading title={t("access.reset.title")} sub={t("access.reset.clerkSub")} />
      <AuthCard>
        <ClerkWidget kind="sign-in" redirectUrl="/" />
      </AuthCard>
      <p className="mt-6 text-center text-[13px]">
        <Link href="/sign-in" className="font-medium">
          {t("access.reset.back")}
        </Link>
      </p>
    </>
  );
}

function RequestLink() {
  const t = useT("shell");
  const [email, setEmail] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [sent, setSent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [cooldown, setCooldown] = useState(0);

  useEffect(() => {
    if (cooldown <= 0) return;
    const id = window.setTimeout(() => setCooldown((c) => c - 1), 1000);
    return () => window.clearTimeout(id);
  }, [cooldown]);

  const send = async (e?: React.FormEvent) => {
    e?.preventDefault();
    if (!emailValid(email)) return setError(t("access.signIn.emailInvalid"));
    setBusy(true);
    await wait(500);
    setBusy(false);
    setSent(true);
    setCooldown(30);
  };

  if (sent)
    return (
      <>
        <AuthHeading title={t("access.reset.sentTitle")} sub={t("access.reset.sentBody", { email: email.trim() })} />
        <AuthCard>
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-[10px] bg-action-tint text-action">
              <ShellIcon name="mail" size={16} />
            </span>
            <p className="m-0 text-[13px] leading-[19px] text-ink-3">{t("access.reset.sentHint")}</p>
          </div>
          <button type="button" onClick={() => send()} disabled={cooldown > 0 || busy} className={`${authSecondary} mt-4`}>
            {cooldown > 0 ? t("access.reset.resendIn", { seconds: cooldown }) : t("access.reset.resend")}
          </button>
        </AuthCard>
        <p className="mt-6 text-center text-[13px]">
          <Link href="/sign-in" className="font-medium">
            {t("access.reset.back")}
          </Link>
        </p>
      </>
    );

  return (
    <>
      <AuthHeading title={t("access.reset.title")} sub={t("access.reset.sub")} />
      <AuthCard>
        <form onSubmit={send} noValidate className="flex flex-col gap-4">
          <TextInput
            label={t("access.fields.email")}
            type="email"
            inputMode="email"
            autoComplete="email"
            value={email}
            onChange={(v: string) => {
              setEmail(v);
              setError(null);
            }}
            error={error}
          />
          <button type="submit" className={authPrimary} disabled={busy}>
            {busy ? t("access.reset.sending") : t("access.reset.send")}
          </button>
        </form>
      </AuthCard>
      <p className="mt-6 text-center text-[13px]">
        <Link href="/sign-in" className="font-medium">
          {t("access.reset.back")}
        </Link>
      </p>
    </>
  );
}

function ChoosePassword({ token }: { token: string }) {
  const t = useT("shell");
  const router = useRouter();
  const [pw, setPw] = useState("");
  const [confirm, setConfirm] = useState("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);

  if (token === "expired")
    return (
      <>
        <AuthHeading title={t("access.reset.expiredTitle")} sub={t("access.reset.expiredBody")} />
        <Link href="/reset" className={authPrimary}>
          {t("access.reset.newLink")}
        </Link>
      </>
    );

  const save = async (e: React.FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (pw.length < 10) errs.pw = t("access.signUp.passwordShort");
    if (confirm !== pw) errs.confirm = t("access.reset.mismatch");
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setBusy(true);
    await wait(500);
    router.push("/sign-in?reset=1");
  };

  return (
    <>
      <AuthHeading title={t("access.reset.chooseTitle")} sub={t("access.reset.chooseSub")} />
      <Notice>{t("access.reset.signedOutEverywhere")}</Notice>
      <AuthCard>
        <form onSubmit={save} noValidate className="flex flex-col gap-4">
          <TextInput label={t("access.reset.newPassword")} type="password" autoComplete="new-password" value={pw} onChange={(v: string) => setPw(v)} error={errors.pw} hint={t("access.signUp.passwordHint")} />
          <TextInput label={t("access.reset.confirm")} type="password" autoComplete="new-password" value={confirm} onChange={(v: string) => setConfirm(v)} error={errors.confirm} />
          <button type="submit" className={authPrimary} disabled={busy}>
            {busy ? t("access.reset.saving") : t("access.reset.save")}
          </button>
        </form>
      </AuthCard>
    </>
  );
}

export function ResetScreen() {
  const params = useSearchParams();
  const auth = useSession();
  const token = params.get("token");
  if (auth.kind === "clerk")
    return (
      <AuthFrame>
        <ClerkReset />
      </AuthFrame>
    );
  return <AuthFrame>{token ? <ChoosePassword token={token} /> : <RequestLink />}</AuthFrame>;
}
