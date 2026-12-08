"use client";

/**
 * Clerk's prebuilt sign-in / sign-up, themed to our tokens. Loaded only in Clerk mode (see access/clerk.ts), inside
 * the app's single ClerkProvider (lib/auth/clerk-session.tsx); a second provider here would throw.
 */
import { SignIn, SignUp } from "@clerk/nextjs";

const appearance = {
  variables: {
    colorPrimary: "var(--color-action)",
    colorText: "var(--color-ink)",
    colorTextSecondary: "var(--color-ink-3)",
    colorBackground: "var(--color-panel)",
    colorInputBackground: "var(--color-panel)",
    colorInputText: "var(--color-ink)",
    borderRadius: "8px",
    fontFamily: "var(--font-sans)",
  },
  elements: { card: { boxShadow: "none", border: "0" }, rootBox: { width: "100%" } },
};

/** `redirectUrl` becomes Clerk's `forceRedirectUrl`: where the person lands after signing in or up. */
export default function ClerkWidget({ kind, redirectUrl }: { kind: "sign-in" | "sign-up"; redirectUrl: string }) {
  return kind === "sign-in" ? (
    <SignIn routing="hash" signUpUrl="/sign-up" forceRedirectUrl={redirectUrl} appearance={appearance} />
  ) : (
    <SignUp routing="hash" signInUrl="/sign-in" forceRedirectUrl={redirectUrl} appearance={appearance} />
  );
}
