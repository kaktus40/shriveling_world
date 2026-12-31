/**
 * @module src/core/orchestrator/resource-registry
 * Named resource registry managing declared generator inputs/outputs,
 * atomic versioned handle publication, and scope-based release.
 */

import type {
  ComputeProfile,
  CoreLogger,
  DataScope,
  ExecutionMode,
  GeneratorContext,
  GeneratorManifest,
  GpuFrameworkService,
  OpaqueResourceHandle,
  ResourceRef,
} from "../../contracts/index.js";

interface RegisteredEntry {
  readonly ref: ResourceRef;
  handle: OpaqueResourceHandle;
  payload: unknown;
}

/**
 * Manages named CPU/GPU/shared resources declared by generator manifests.
 */
export class ResourceRegistry {
  private readonly entries = new Map<string, RegisteredEntry>();

  /**
   * Registers a declared resource reference if not already present.
   *
   * @param ref - Resource reference from a validated manifest.
   */
  register(ref: ResourceRef): void {
    if (this.entries.has(ref.name)) {
      return;
    }
    this.entries.set(ref.name, {
      ref,
      handle: {
        name: ref.name,
        location: ref.location,
        version: 0,
      },
      payload: undefined,
    });
  }

  /**
   * Resolves an opaque handle for a registered resource.
   *
   * @param name - Logical resource name.
   * @returns Current opaque resource handle.
   */
  resolve(name: string): OpaqueResourceHandle {
    const entry = this.entries.get(name);
    if (!entry) {
      throw new Error(`Undeclared resource "${name}"`);
    }
    return entry.handle;
  }

  /**
   * Atomically publishes a new payload for a registered resource and increments its version.
   *
   * @param name - Logical resource name.
   * @param payload - New resource payload or GPU handle.
   * @returns Updated opaque handle.
   */
  publish(name: string, payload: unknown): OpaqueResourceHandle {
    const entry = this.entries.get(name);
    if (!entry) {
      throw new Error(`Cannot publish undeclared resource "${name}"`);
    }
    const nextHandle: OpaqueResourceHandle = {
      name: entry.ref.name,
      location: entry.ref.location,
      version: entry.handle.version + 1,
    };
    entry.handle = nextHandle;
    entry.payload = payload;
    return nextHandle;
  }

  /**
   * Returns the current payload associated with a registered resource.
   *
   * @param name - Logical resource name.
   * @returns Current payload or `undefined`.
   */
  getPayload(name: string): unknown {
    return this.entries.get(name)?.payload;
  }

  /**
   * Releases payloads for all resources matching the given invalidation scope.
   *
   * @param scope - Scope to release (`dataset`, `topology`, `on-demand`, `ephemeral`).
   */
  releaseScope(scope: DataScope): void {
    for (const entry of this.entries.values()) {
      if (entry.ref.scope === scope) {
        entry.payload = undefined;
      }
    }
  }

  /**
   * Returns a read-only map of publishable resource handles.
   *
   * @returns Record of published resource handles keyed by resource name.
   */
  getPublishedHandles(): Readonly<Record<string, OpaqueResourceHandle>> {
    const result: Record<string, OpaqueResourceHandle> = {};
    for (const [name, entry] of this.entries.entries()) {
      if (entry.ref.publish) {
        result[name] = entry.handle;
      }
    }
    return result;
  }
}

/**
 * Creates a `GeneratorContext` wired to `ResourceRegistry`, replay staging
 * overlay, and orchestrator parameter store.
 */
export function createGeneratorContext(options: {
  readonly profile: ComputeProfile;
  readonly mode: ExecutionMode;
  readonly manifest: GeneratorManifest;
  readonly gpuFramework: GpuFrameworkService;
  readonly registry: ResourceRegistry;
  readonly stagingOverlay: Map<string, unknown>;
  readonly parameters: Map<string, unknown>;
  readonly replayState: { active: boolean };
  readonly readbackOutputsSink?: Set<string>;
  readonly logger?: CoreLogger;
}): GeneratorContext {
  const {
    profile,
    mode,
    manifest,
    gpuFramework,
    registry,
    stagingOverlay,
    parameters,
    replayState,
    readbackOutputsSink,
    logger,
  } = options;
  return {
    profile,
    mode,
    manifest,
    gpuFramework,
    logger,
    getResource: (name) => registry.resolve(name),
    getInputPayload: <T = unknown>(name: string) =>
      (stagingOverlay.has(name)
        ? stagingOverlay.get(name)
        : registry.getPayload(name)) as T | undefined,
    setOutput: (name, payload) => {
      if (replayState.active) {
        stagingOverlay.set(name, payload);
        return;
      }
      registry.register({
        name,
        type: "unknown",
        scope: "on-demand",
        lifetime: "persistent",
        location: "cpu",
        optional: true,
        publish: true,
      });
      registry.publish(name, payload);
    },
    getParameter: <T = unknown>(name: string) =>
      parameters.get(name) as T | undefined,
    shouldReadbackOutput: (name: string) => {
      if (!replayState.active || !readbackOutputsSink) return true;
      return readbackOutputsSink.has(name);
    },
  };
}
