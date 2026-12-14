/**
 * Leaf fakes for the access-screen tests (FE #10): `@clerk/nextjs`, `next/navigation` and the pickers. No app
 * imports, so `vi.mock(…, async () => (await import("./fakes")).<module>)` has no import cycle.
 */
import type { ReactNode } from "react";
import Link from "next/link";
import { vi } from "vitest";

/** Every step that matters for ordering assertions: "setActive:<org>", "clear", "push:<url>", "replace:<url>". */
export const order: string[] = [];

export const nav = {
  params: new URLSearchParams(),
  router: {
    push: vi.fn((url: string) => void order.push(`push:${url}`)),
    replace: vi.fn((url: string) => void order.push(`replace:${url}`)),
    prefetch: vi.fn(),
    back: vi.fn(),
    refresh: vi.fn(),
  },
};

export const navigationModule = {
  useRouter: () => nav.router,
  useSearchParams: () => nav.params,
  usePathname: () => "/",
};

interface FakeMembership {
  createdAt: Date;
  organization: { id: string };
  publicMetadata: Record<string, unknown>;
}

export const clerk = {
  isLoaded: true,
  isSignedIn: true,
  orgId: null as string | null,
  email: "tomas@lisboa.example" as string | null,
  memberships: [] as FakeMembership[],
  /** Rejections queued for the next setActive calls. */
  setActiveFailures: 0,
};

const clerkObject = {
  setActive: vi.fn(async ({ organization }: { organization: string }) => {
    order.push(`setActive:${organization}`);
    if (clerk.setActiveFailures > 0) {
      clerk.setActiveFailures -= 1;
      throw new Error("Clerk setActive failed");
    }
  }),
  signOut: vi.fn(async ({ redirectUrl }: { redirectUrl?: string }) => void order.push(`signOut:${redirectUrl}`)),
  user: {
    get primaryEmailAddress() {
      return clerk.email ? { emailAddress: clerk.email } : null;
    },
    /** Pages of `pageSize` (1-based `initialPage`), like Clerk. */
    getOrganizationMemberships: vi.fn(async ({ initialPage = 1, pageSize = 10 }: { initialPage?: number; pageSize?: number } = {}) => ({
      data: clerk.memberships.slice((initialPage - 1) * pageSize, initialPage * pageSize),
      total_count: clerk.memberships.length,
    })),
  },
};
export const clerkSignOut = clerkObject.signOut;
export const clerkMemberships = clerkObject.user.getOrganizationMemberships;
export const clerkSetActive = clerkObject.setActive;
const memberships = { revalidate: vi.fn(async () => {}) };

type WidgetProps = { forceRedirectUrl?: string; routing?: string; appearance?: unknown };
export const clerkModule = {
  ClerkProvider: vi.fn(({ children }: { children: ReactNode }) => <>{children}</>),
  SignIn: vi.fn((p: WidgetProps) => <div data-testid="clerk-sign-in" data-redirect={p.forceRedirectUrl} />),
  SignUp: vi.fn((p: WidgetProps) => <div data-testid="clerk-sign-up" data-redirect={p.forceRedirectUrl}><h1>Create your account</h1><Link href="/sign-in">Sign in</Link></div>),
  useAuth: () => ({ isLoaded: clerk.isLoaded, isSignedIn: clerk.isSignedIn, orgId: clerk.orgId }),
  useClerk: () => clerkObject,
  useOrganizationList: () => ({ userMemberships: memberships }),
};

function Picker({ label, value, onChange, error, options }: { label: string; value: string; onChange: (v: string) => void; error?: string | null; options: string[] }) {
  return (
    <label>
      {label}
      <select value={value} onChange={(e) => onChange(e.target.value)}>
        <option value="" />
        {options.map((o) => (
          <option key={o} value={o}>
            {o}
          </option>
        ))}
      </select>
      {error && <span>{error}</span>}
    </label>
  );
}
type PickerProps = { label: string; value: string; onChange: (v: string) => void; error?: string | null };
export const pickersModule = {
  CountryPicker: (p: PickerProps) => <Picker {...p} options={["PT", "IN", "AE"]} />,
  CurrencyPicker: (p: PickerProps) => <Picker {...p} options={["EUR", "USD", "INR"]} />,
};

