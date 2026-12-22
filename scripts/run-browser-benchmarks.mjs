/**
 * @module scripts/run-browser-benchmarks
 * Launches a real browser (Chromium via Playwright CDP by default, or system
 * Firefox / any browser via `?benchPort=` HTTP callback) against the production
 * preview build, executes B1 (`DS-PARITY-20`), B2 (`DS-PERF-5000`), and B3
 * (`O7 vs Exhaustive`), and prints both a readable summary and the full JSON report.
 *
 * Env options:
 * - `BENCH_BROWSER=chromium|firefox|system` (default: `chromium`)
 * - `PLAYWRIGHT_EXECUTABLE_PATH=/path/to/browser` (optional override)
 * - `BENCH_HEADLESS=1` (chromium only; defaults to headed real window)
 */

import { spawn } from "node:child_process";
import { mkdir, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { chromium } from "@playwright/test";

const PORT = Number(process.env.BENCH_PORT ?? 4174);
const CALLBACK_PORT = PORT + 1;
const BASE_URL = `http://127.0.0.1:${PORT}`;
const BROWSER_KIND = (process.env.BENCH_BROWSER ?? "chromium").toLowerCase();
const HEADLESS = process.env.BENCH_HEADLESS === "1";

function runSyncLike(cmd, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(cmd, args, {
      stdio: "inherit",
      env: { ...process.env, ...env },
    });
    child.on("exit", (code) => {
      if (code === 0) resolve();
      else reject(new Error(`${cmd} ${args.join(" ")} exited with ${code}`));
    });
  });
}

async function waitForServer(url, timeoutMs = 20_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // retry
    }
    await new Promise((r) => setTimeout(r, 250));
  }
  throw new Error(`Preview server did not respond at ${url}`);
}

async function runViaExternalBrowser(executablePath) {
  let server;
  let child;
  try {
    const resultsPromise = new Promise((resolve, reject) => {
      const timeout = setTimeout(() => {
        reject(new Error("Timed out waiting for browser benchmark results"));
      }, 60_000);

      server = http.createServer((req, res) => {
        res.setHeader("Access-Control-Allow-Origin", "*");
        if (req.method === "POST" && req.url === "/bench-result") {
          let body = "";
          req.on("data", (chunk) => {
            body += chunk;
          });
          req.on("end", () => {
            res.writeHead(200, { "Content-Type": "text/plain" });
            res.end("ok");
            clearTimeout(timeout);
            try {
              resolve(JSON.parse(body));
            } catch (e) {
              reject(e);
            }
          });
          return;
        }
        res.writeHead(404);
        res.end();
      });

      server.listen(CALLBACK_PORT, "127.0.0.1", () => {
        const targetUrl = `${BASE_URL}/?benchPort=${CALLBACK_PORT}`;
        const args =
          BROWSER_KIND === "firefox" ? ["--new-tab", targetUrl] : [targetUrl];
        child = spawn(executablePath, args, {
          stdio: "ignore",
          detached: true,
        });
        child.unref();
      });
    });

    return await resultsPromise;
  } finally {
    if (server) server.close();
  }
}

async function main() {
  console.log("[bench:browser] Building production bundle with smoke hooks...");
  await runSyncLike("npm", ["run", "build"], {
    VITE_ENABLE_SMOKE_HOOK: "true",
  });

  const preview = spawn(
    "npx",
    ["vite", "preview", "--host", "127.0.0.1", "--port", String(PORT)],
    { stdio: "ignore", detached: false },
  );

  let browser;
  try {
    await waitForServer(BASE_URL);

    let results;
    if (BROWSER_KIND === "chromium") {
      browser = await chromium.launch({
        headless: HEADLESS,
        executablePath:
          process.env.PLAYWRIGHT_EXECUTABLE_PATH ?? "/usr/bin/chromium",
        args: ["--enable-unsafe-webgpu"],
      });
      const page = await browser.newPage();
      await page.goto(BASE_URL);
      results = await page.evaluate(async () => {
        const w = window;
        const b3 = await w.__swConeParityBenchSmoke();
        const b1 = await w.__swParity20Smoke();
        const b2 = await w.__swPerf5000Smoke();
        return {
          userAgent: navigator.userAgent,
          timestamp: new Date().toISOString(),
          b3ConeParityBench: b3,
          b1Parity20: b1,
          b2Perf5000: b2,
        };
      });
    } else {
      const exe =
        process.env.PLAYWRIGHT_EXECUTABLE_PATH ??
        (BROWSER_KIND === "firefox" ? "/usr/bin/firefox" : "xdg-open");
      results = await runViaExternalBrowser(exe);
    }

    await mkdir(path.join(process.cwd(), "test-results"), { recursive: true });
    const outFile = path.join(
      process.cwd(),
      "test-results",
      "browser-benchmarks.json",
    );
    await writeFile(outFile, `${JSON.stringify(results, null, 2)}\n`);

    console.log("\n=== Browser Benchmark Summary ===");
    console.log(`Browser: ${BROWSER_KIND} (${results.userAgent})`);
    console.log(
      `B3 (O7 vs Exhaustive): WebGPU=${results.b3ConeParityBench.webgpuSupported} (mismatches=${results.b3ConeParityBench.webgpuMismatches}, exh=${results.b3ConeParityBench.webgpuExhaustiveMs.toFixed(2)}ms, o7=${results.b3ConeParityBench.webgpuO7Ms.toFixed(2)}ms) | WebGL2 (mismatches=${results.b3ConeParityBench.webgl2Mismatches}, exh=${results.b3ConeParityBench.webgl2ExhaustiveMs.toFixed(2)}ms, o7=${results.b3ConeParityBench.webgl2O7Ms.toFixed(2)}ms)`,
    );
    console.log(
      `B1 (DS-PARITY-20, 10 yrs): WebGPU coneMismatches=${results.b1Parity20.webgpuConeMismatches}, curveErr=${results.b1Parity20.webgpuCurveMaxErr.toFixed(2)}m | WebGL2 coneMismatches=${results.b1Parity20.webgl2ConeMismatches}, curveErr=${results.b1Parity20.webgl2CurveMaxErr.toFixed(2)}m`,
    );
    console.log(
      `B2 (DS-PERF-5000, 5000 cities): WebGPU median=${results.b2Perf5000.webgpu.medianMs.toFixed(2)}ms (cold=${results.b2Perf5000.webgpu.coldStartMs.toFixed(2)}ms, <100ms=${results.b2Perf5000.webgpu.below100msTarget}) | WebGL2 median=${results.b2Perf5000.webgl2.medianMs.toFixed(2)}ms (cold=${results.b2Perf5000.webgl2.coldStartMs.toFixed(2)}ms, <100ms=${results.b2Perf5000.webgl2.below100msTarget})`,
    );
    console.log(`JSON report saved to: ${outFile}`);
    console.log("\n=== Full JSON Report ===");
    console.log(JSON.stringify(results, null, 2));
  } finally {
    if (browser) await browser.close();
    preview.kill("SIGTERM");
  }
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
