import { defineConfig } from "vitest/config";
import { TEST_DATABASE_URL } from "./tests/test-database-url";

export default defineConfig({
  test: {
    include: ["tests/**/*.test.ts"],
    globalSetup: ["tests/global-setup.ts"],
    setupFiles: ["tests/setup-mocks.ts"],
    env: { DATABASE_URL: TEST_DATABASE_URL, ADMIN_EMAILS: "admin@watchlane.test", EMAIL_REPORTS_FROM_ADDRESS: "reports@watchlane.test" },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
