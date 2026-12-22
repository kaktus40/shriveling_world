/**
 * @module src/main
 * Minimal application entry point; installs the dataset worker smoke hook when
 * `VITE_ENABLE_SMOKE_HOOK=true` (replaced/expanded by the Vue UI shell in L21).
 */

import { installDatasetSmokeHook } from "./workers/smoke-hook.js";

if (import.meta.env.VITE_ENABLE_SMOKE_HOOK === "true") {
  installDatasetSmokeHook();
}
