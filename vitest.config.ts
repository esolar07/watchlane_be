import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./tests/test-database-url";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup-mocks.ts"],
    env: { DATABASE_URL: TEST_DATABASE_URL, ADMIN_EMAILS: "admin@watchlane.test", EMAIL_REPORTS_FROM_ADDRESS: "reports@watchlane.test", CRON_SECRET: "cron-secret-for-tests", STRIPE_PRICE_STARTER: "price_test_starter", STRIPE_PRICE_PRO: "price_test_pro", STRIPE_PRICE_PRO_PLUS: "price_test_pro_plus" },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
