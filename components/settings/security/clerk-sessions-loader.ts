import dynamic from "next/dynamic";
import type { ClerkSessionsBridgeProps } from "./clerk-sessions-api";

/** Clerk sessions for Security (render-less), loaded on demand. Render only when `useSession().kind === "clerk"`. */
export const ClerkSessionsBridge = dynamic<ClerkSessionsBridgeProps>(() => import("./clerk-sessions"), { ssr: false });
