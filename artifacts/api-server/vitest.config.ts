import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts"],
    environment: "node",
    // Each test file gets its own in-memory database and the demo model.
    env: {
      AGENTFORGE_DATA_DIR: "memory://",
      AGENTFORGE_DEMO: "1",
      AGENTFORGE_ENCRYPTION_KEY: "0f".repeat(32),
      DATABASE_URL: "",
      CLERK_SECRET_KEY: "",
      CLERK_PUBLISHABLE_KEY: "",
      LOG_LEVEL: "silent",
    },
    testTimeout: 20_000,
    hookTimeout: 30_000,
  },
});
