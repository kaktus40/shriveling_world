/**
 * Generator execution contracts for the core orchestrator.
 * Lifecycle is `init(context)`, `run()`, `dispose()`: only `init` receives a
 * context with manifest bindings and profile services; `run`/`dispose` take no
 * parameters. Generated outputs are emitted into orchestrator staging during
 * `run()` and published atomically only after the whole replay succeeds.
 */

import type { CoreError } from "../../contracts/errors";
import type { GeneratorManifest, ResourceRef } from "../../contracts/manifest";
import type { ResolvedProfile, RuntimeMode } from "./orchestrator";
import type { ResourceBinding } from "./resource-registry";

/** Minimal profile GPU service port; concrete WebGPU/WebGL2 `GpuCompute` lands in L18/L19. */
export interface GpuComputePort {
  readonly profile: ResolvedProfile;
  /** Returns true only when test/debug readback hooks are allowed. */
  readonly readbackAllowed: boolean;
}

/** Immutable context injected once into `Generator.init(context)`. */
export interface GeneratorContext {
  readonly manifest: GeneratorManifest;
  readonly profile: ResolvedProfile;
  readonly mode: RuntimeMode;
  readonly bindings: readonly ResourceBinding[];
  readonly gpuCompute?: GpuComputePort;
  /** Resolves a declared resource by name (read-only declaration). */
  readonly resolve: (name: string) => ResourceRef | undefined;
  /** Emits one declared output handle into the current replay staging area. */
  readonly emitOutput: (name: string, handle: unknown) => void;
}

/** Profile-neutral generator lifecycle contract. */
export interface Generator {
  /** Initializes local state from the manifest and bound resources. */
  init(context: GeneratorContext): void;
  /** Executes using prepared local state only; takes no parameters. */
  run(): void | Promise<void>;
  /** Releases generator-local resources; takes no parameters. */
  dispose(): void;
}

/** Factory creating one generator instance from its validated manifest. */
export type GeneratorFactory = (manifest: GeneratorManifest) => Generator;

/** Outcome of one replay pass; errors are surfaced as structured `CoreError`. */
export interface ReplayResult {
  readonly executed: readonly string[];
  readonly published: boolean;
  readonly publicationId: number;
  readonly error?: CoreError;
}
