/**
 * @module src/main
 * Application entry point mounting the Vue 3 UI shell (`L21-UI-SHELL`) and
 * installing the E2E smoke hook when `VITE_ENABLE_SMOKE_HOOK=true`.
 */

import { createApp } from "vue";
import App from "./App.vue";
import { installDatasetSmokeHook } from "./workers/smoke-hook.js";

if (typeof window !== "undefined") {
  const reloadOnceOnStaleChunk = () => {
    const key = "sw_stale_chunk_reload";
    if (sessionStorage.getItem(key) === "1") return;
    sessionStorage.setItem(key, "1");
    const url = new URL(window.location.href);
    url.searchParams.set("v", String(Date.now()));
    window.location.replace(url.toString());
  };
  window.addEventListener("vite:preloadError", reloadOnceOnStaleChunk);
  window.addEventListener("unhandledrejection", (event) => {
    const msg =
      event.reason instanceof Error
        ? event.reason.message
        : String(event.reason ?? "");
    if (msg.includes("Failed to fetch dynamically imported module")) {
      reloadOnceOnStaleChunk();
    }
  });
}

if (import.meta.env.VITE_ENABLE_SMOKE_HOOK === "true") {
  installDatasetSmokeHook();
}

const mountEl = document.getElementById("app");
if (mountEl) {
  createApp(App).mount(mountEl);
}
