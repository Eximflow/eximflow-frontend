import type { NextConfig } from "next";
import { assertProductionBuildConfig } from "./lib/deploy";

// #6: a production build (NEXT_PUBLIC_DEPLOY_TARGET=production) fails closed unless it is wired to the real API
// and Clerk. Throws "Production build refused: …" listing every failed rule.
assertProductionBuildConfig(process.env);

const nextConfig: NextConfig = {
  // The Docker image (Dockerfile) sets NEXT_OUTPUT=standalone; local dev, CI and `next start` keep the default.
  output: process.env.NEXT_OUTPUT === "standalone" ? "standalone" : undefined,
  poweredByHeader: false,
  typedRoutes: false,
  async headers() {
    return [
      {
        source: "/:path*",
        headers: [
          { key: "X-Frame-Options", value: "DENY" },
          { key: "X-Content-Type-Options", value: "nosniff" },
          { key: "Referrer-Policy", value: "strict-origin-when-cross-origin" },
        ],
      },
    ];
  },
};

export default nextConfig;
