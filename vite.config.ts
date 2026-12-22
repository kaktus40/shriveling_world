import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

const base = process.env.VITE_BASE_PATH ?? "/";

export default defineConfig({
  base,
  plugins: [vue()],
  server: {
    fs: {
      allow: [".."],
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    passWithNoTests: true,
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "./coverage",
      include: [
        "src/contracts/**/*.ts",
        "src/core/**/*.ts",
        "src/geometry/**/*.ts",
        "src/compute/**/*.ts",
        "src/workers/dataset-worker.ts",
        "src/workers/dataset-client.ts",
      ],
      thresholds: {
        "src/contracts/**/*.ts": {
          lines: 100,
          functions: 100,
          branches: 100,
          statements: 100,
        },
      },
    },
  },
});
