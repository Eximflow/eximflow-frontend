"use client";

/**
 * Clerk's sign-in for outside people (#95). Loaded with next/dynamic from ./portal-sign-in.tsx and rendered only in
 * Clerk mode, inside the app's single ClerkProvider (lib/auth/clerk-session.tsx), so demo builds never ship Clerk.
 * Unlike the member widget it signs up in place (`withSignUp`): the member /sign-up creates a workspace, and a
 * person with a workspace never opens the portal (backend ADR 0410 §5).
 */
import { SignIn } from "@clerk/nextjs";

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

export default function PortalClerkSignIn({ redirectUrl }: { redirectUrl: string }) {
  return <SignIn routing="hash" withSignUp forceRedirectUrl={redirectUrl} signUpForceRedirectUrl={redirectUrl} appearance={appearance} />;
}
