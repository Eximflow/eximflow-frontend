import dynamic from "next/dynamic";
import type { ClerkOrgBridgeProps } from "./clerk-org-api";

/** Clerk is on when its publishable key is configured. Screens decide by `useSession().kind`; kept for other readers. */
export const clerkEnabled = Boolean(process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY);

/** Loaded on demand so demo and test builds never ship Clerk's UI. */
export const ClerkWidget = dynamic(() => import("./clerk-widgets"), { ssr: false });

/** Clerk organisations for the access screens (render-less). Render only when `useSession().kind === "clerk"`. */
export const ClerkOrgBridge = dynamic<ClerkOrgBridgeProps>(() => import("./clerk-org"), { ssr: false });
