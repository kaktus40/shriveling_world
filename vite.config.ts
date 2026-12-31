import { execSync } from "node:child_process";
import { readFileSync } from "node:fs";
import vue from "@vitejs/plugin-vue";
import { defineConfig } from "vitest/config";

const base = process.env.VITE_BASE_PATH ?? "/";
const pkg = JSON.parse(readFileSync("./package.json", "utf8")) as {
  version?: string;
};
let gitCommit = process.env.GITHUB_SHA?.slice(0, 7) ?? "";
if (!gitCommit) {
  try {
    gitCommit = execSync("git rev-parse --short HEAD", {
      encoding: "utf8",
    }).trim();
  } catch {
    gitCommit = "dev";
  }
}
const buildDate = new Date().toISOString().slice(0, 16).replace("T", " ");

export default defineConfig({
  base,
  define: {
    __APP_VERSION__: JSON.stringify(pkg.version ?? "0.1.0"),
    __APP_COMMIT__: JSON.stringify(gitCommit),
    __APP_BUILD_DATE__: JSON.stringify(buildDate),
  },
  plugins: [
    vue(),
    {
      name: "strip-smoke-hook-in-prod",
      enforce: "pre",
      load(id) {
        if (
          process.env.VITE_ENABLE_SMOKE_HOOK !== "true" &&
          id.endsWith("/src/workers/smoke-hook.ts")
        ) {
          return "export function installDatasetSmokeHook() {}";
        }
        return null;
      },
    },
    {
      name: "emit-version-json",
      transformIndexHtml(html) {
        return html.replaceAll("__SW_BUILD_COMMIT__", gitCommit);
      },
      generateBundle() {
        this.emitFile({
          type: "asset",
          fileName: "version.json",
          source: JSON.stringify(
            {
              version: pkg.version ?? "0.1.0",
              commit: gitCommit,
              buildDate,
            },
            null,
            2,
          ),
        });
      },
    },
  ],
  build: {
    rolldownOptions: {
      output: {
        manualChunks(id) {
          if (id.includes("node_modules/three")) return "vendor-three";
          if (id.includes("node_modules/@babylonjs")) return "vendor-babylon";
          if (id.includes("node_modules/vue")) return "vendor-vue";
          return undefined;
        },
      },
    },
  },
  server: {
    fs: {
      allow: [".."],
    },
  },
  test: {
    environment: "node",
    include: ["tests/**/*.test.ts"],
    coverage: {
      provider: "v8",
      reporter: ["text", "html", "json-summary"],
      reportsDirectory: "./coverage",
      include: [
        "src/contracts/**/*.ts",
        "src/core/**/*.ts",
        "src/geometry/**/*.ts",
        "src/compute/**/*.ts",
        "src/scene/**/*.ts",
        "src/workers/**/*.ts",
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
