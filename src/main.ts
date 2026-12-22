/**
 * @module src/main
 * Application entry point mounting the Vue 3 UI shell (`L21-UI-SHELL`) and
 * installing the E2E smoke hook when `VITE_ENABLE_SMOKE_HOOK=true`.
 */

import { createApp } from "vue";
import App from "./App.vue";
import { installDatasetSmokeHook } from "./workers/smoke-hook.js";

if (import.meta.env.VITE_ENABLE_SMOKE_HOOK === "true") {
  installDatasetSmokeHook();
}

const mountEl = document.getElementById("app");
if (mountEl) {
  createApp(App).mount(mountEl);
}
