/**
 * @module src/compute/generators/terrestrial-corridor-surface/index
 * Generator entry point for `terrestrial-corridor-surface` (`REQ-GEN-027`).
 */

import type {
  Generator,
  GeneratorContext,
  GeneratorManifest,
} from "../../../contracts/index.js";
import manifestJson from "./manifest.json" with { type: "json" };

export const manifest = manifestJson as GeneratorManifest;

/** Creates a `terrestrial-corridor-surface` generator instance. */
export function createGenerator(): Generator {
  let ctx: GeneratorContext | null = null;

  return {
    manifest,
    init(context) {
      ctx = context;
      ctx.logger?.("init terrestrial-corridor-surface");
    },
    run() {
      if (!ctx) {
        throw new Error("terrestrial-corridor-surface not initialized");
      }
      return 0;
    },
    dispose() {
      ctx = null;
    },
  };
}
