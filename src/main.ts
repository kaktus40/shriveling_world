/**
 * Minimal L1 application entry point.
 * Keeps the Vite static build functional during the contract/TDD scaffold phase.
 * No scientific computation or renderer initialization occurs here.
 */
import type { SessionApi } from "./contracts/session";

/** Placeholder session factory; real core/session implementation lands in later lots. */
export function createScaffoldSession(): SessionApi | null {
  return null;
}

const root: HTMLElement | null = document.querySelector("#app");
if (root) {
  root.textContent = "Shriveling World — L1 contract scaffold";
}

if (import.meta.env.VITE_ENABLE_SMOKE_HOOK === "true") {
  void import("./workers/smoke-hook").then((module) => {
    module.installDatasetSmokeHook();
  });
}
