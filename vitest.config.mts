import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";

export default defineConfig({
  plugins: [react()],
  resolve: { tsconfigPaths: true },
  test: {
    environment: "jsdom",
    setupFiles: ["./tests/setup.ts"],
    include: ["tests/unit/**/*.test.{ts,tsx}", "**/__tests__/**/*.test.{ts,tsx}"],
    // Playwright specs are not unit tests; unit tests of e2e helpers (tests/e2e/**/__tests__) are.
    exclude: ["node_modules", "tests/e2e/**/*.spec.ts", ".next"],
    env: { NEXT_PUBLIC_MOCK_LATENCY_MS: "0" },
    // Component tests render whole screens; give slow CI runners room.
    testTimeout: 20_000,
  },
});
