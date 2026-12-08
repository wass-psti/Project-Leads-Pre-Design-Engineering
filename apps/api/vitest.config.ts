import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    environment: "node",
    // The integration suites share global configuration and one disposable database.
    // Keep files isolated in CI; explicit concurrent HTTP requests inside tests remain parallel.
    fileParallelism: !(process.env.CI === "true" && Boolean(process.env.DATABASE_URL)),
    include: ["src/**/*.spec.ts"]
  }
});
