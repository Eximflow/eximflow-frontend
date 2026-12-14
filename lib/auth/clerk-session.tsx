"use client";

/**
 * Clerk adapter (production): organisations = workspaces. Loaded only when NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY is
 * set (lib/auth/provider.tsx imports it lazily), so the demo build never ships Clerk's client.
 */
import { arSA, enUS, esES, frFR } from "@clerk/localizations";
import { useLocale } from "@/lib/i18n/provider";
import { ClerkProvider, useAuth, useClerk } from "@clerk/nextjs";
import { useQueryClient } from "@tanstack/react-query";
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { CLERK_PUBLISHABLE_KEY, SIGN_IN_PATH } from "./config";
import { onUnauthenticated, setTokenSource } from "./token";
import { SessionContext, type SessionValue } from "./session-context";

/** Resolves once Clerk has loaded; requests made before that wait for it instead of going out with no token. */
function loadGate(): { ready: Promise<void>; open: () => void } {
  let open = () => {};
  const ready = new Promise<void>((resolve) => {
    open = resolve;
  });
  return { ready, open };
}

function Bridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken } = useAuth();
  const clerk = useClerk();
  const qc = useQueryClient();
  const [expired, setExpired] = useState(false);
  const [gate] = useState(loadGate);
  const auth = useRef({ isSignedIn, getToken });

  // Keep the latest Clerk state where the token source can read it, and open the gate once Clerk has loaded.
  useLayoutEffect(() => {
    auth.current = { isSignedIn, getToken };
    if (isLoaded) gate.open();
  }, [isLoaded, isSignedIn, getToken, gate]);

  // Registered in a layout effect: those run before any passive effect, so before the first query a child screen
  // starts. Each request waits for Clerk to load, so none goes out without its bearer and comes back 401.
  useLayoutEffect(
    () =>
      setTokenSource(async () => {
        await gate.ready;
        const { isSignedIn: signedIn, getToken: token } = auth.current;
        return signedIn ? await token() : null;
      }),
    [gate],
  );

  // A 401 ends the session only for someone who is signed in; a signed-out visitor is simply signed out.
  useEffect(
    () =>
      onUnauthenticated(() => {
        if (auth.current.isSignedIn) setExpired(true);
      }),
    [],
  );

  const value = useMemo<SessionValue>(
    () => ({
      kind: "clerk",
      status: !isLoaded ? "loading" : expired ? "expired" : isSignedIn ? "signed-in" : "signed-out",
      subject: null,
      signInDemo: () => {},
      signOut: async () => {
        qc.clear();
        await clerk.signOut({ redirectUrl: SIGN_IN_PATH });
      },
      expire: () => setExpired(true),
    }),
    [isLoaded, isSignedIn, expired, clerk, qc],
  );
  return <SessionContext.Provider value={value}>{children}</SessionContext.Provider>;
}

// The Arabic Clerk catalogue leaves these common sign-in errors untranslated.
const arabic = {
  ...arSA,
  unstable__errors: {
    ...arSA.unstable__errors,
    form_password_incorrect: "كلمة المرور غير صحيحة. حاول مرة أخرى.",
    form_code_incorrect: "رمز التحقق غير صحيح. حاول مرة أخرى.",
  },
};

export default function ClerkSession({ children }: { children: ReactNode }) {
  const locale = useLocale();
  const localization = locale === "ar" ? arabic : locale === "fr" ? frFR : locale === "es" ? esES : enUS;
  return (
    <ClerkProvider localization={localization} publishableKey={CLERK_PUBLISHABLE_KEY} signInUrl={SIGN_IN_PATH}>
      <Bridge>{children}</Bridge>
    </ClerkProvider>
  );
}
