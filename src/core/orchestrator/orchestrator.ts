/**
 * Profile-bound core orchestrator (L3 replay).
 * Owns manifest registration, DAG validation, named resource bindings,
 * 10-frame coalescing, minimal-subgraph replay, and atomic output publication.
 * Framework-independent: no Vue, DOM, renderer, or scientific formulas here.
 */

import type { CoreError } from "../../contracts/errors";
import type { GeneratorManifest } from "../../contracts/manifest";
import type { ComputeProfile } from "../../contracts/session";
import { buildDag, collectDirtySubgraph, type DependencyGraph } from "./dag";
import { OrchestratorError } from "./errors";
import type {
  Generator,
  GeneratorContext,
  GeneratorFactory,
  GpuComputePort,
  ReplayResult,
} from "./generator";
import { executeReplaySubgraph } from "./replay-runner";
import {
  type FrameClock,
  type PendingReplay,
  ReplayScheduler,
} from "./replay-scheduler";
import { ResourceRegistry } from "./resource-registry";

/** Resolved concrete compute profile (never `auto`). */
export type ResolvedProfile = "webgpu" | "webgl2";

/** Runtime mode; production forbids GPU readback for render data. */
export type RuntimeMode = "production" | "test" | "debug";

/** Capability probe used when resolving an `auto` profile request. */
export interface ProfileCapabilities {
  readonly webgpu: boolean;
  readonly webgl2: boolean;
}

/** Configuration for creating an orchestrator instance. */
export interface OrchestratorConfig {
  readonly profile: ComputeProfile;
  readonly manifests: readonly GeneratorManifest[];
  readonly mode?: RuntimeMode;
  /** Injected capability probe; defaults to reporting both profiles available. */
  readonly probe?: () => ProfileCapabilities;
  readonly generators?:
    | ReadonlyMap<string, Generator>
    | Readonly<Record<string, GeneratorFactory>>;
  readonly gpuCompute?: GpuComputePort;
  readonly clock?: FrameClock;
  readonly frameWindow?: number;
}

const defaultProbe = (): ProfileCapabilities => ({
  webgpu: true,
  webgl2: true,
});

function resolveProfile(
  requested: ComputeProfile,
  probe: () => ProfileCapabilities,
): ResolvedProfile {
  const capabilities = probe();
  if (requested === "auto") {
    if (capabilities.webgpu) return "webgpu";
    if (capabilities.webgl2) return "webgl2";
    throw new OrchestratorError(
      "RUNTIME_PROFILE_UNAVAILABLE",
      "No compute profile available",
      {
        details: { requested, capabilities },
        fatal: true,
      },
    );
  }
  if (!capabilities[requested]) {
    throw new OrchestratorError(
      "RUNTIME_PROFILE_UNAVAILABLE",
      `Compute profile unavailable: ${requested}`,
      {
        details: { requested, capabilities },
        fatal: true,
      },
    );
  }
  return requested;
}

/** Profile-bound orchestrator: changing profile requires creating a new instance. */
export class Orchestrator {
  readonly profile: ResolvedProfile;
  readonly mode: RuntimeMode;
  readonly dag: DependencyGraph;
  readonly resources: ResourceRegistry;
  readonly scheduler: ReplayScheduler;
  private readonly generators = new Map<string, Generator>();
  private readonly gpuCompute?: GpuComputePort;
  private readonly dirty = new Set<string>();
  private activeStaging: Record<string, unknown> | undefined;
  private _lastError: CoreError | null = null;
  private _lastAppliedParams: Readonly<Record<string, unknown>> = {};
  private _viewInteractionCount = 0;
  private disposed = false;

  /** Builds an orchestrator for one resolved profile, registers resources and generators. */
  constructor(config: OrchestratorConfig) {
    if (config.profile !== "webgpu" && config.profile !== "webgl2") {
      throw new OrchestratorError(
        "MANIFEST_INVALID",
        `Invalid resolved profile: ${String(config.profile)}`,
        {
          fatal: true,
        },
      );
    }
    this.profile = config.profile;
    this.mode = config.mode ?? "production";
    this.gpuCompute = config.gpuCompute;
    this.dag = buildDag(config.manifests);
    this.resources = new ResourceRegistry();
    // Producers own resource declarations; consumer inputs only declare external roots.
    for (const manifest of config.manifests) {
      for (const output of manifest.outputs) this.resources.register(output);
    }
    for (const manifest of config.manifests) {
      for (const input of manifest.inputs) {
        if (!this.resources.resolve(input.name)) this.resources.register(input);
      }
    }
    this.scheduler = new ReplayScheduler({
      frameWindow: config.frameWindow,
      clock: config.clock,
    });

    if (config.generators instanceof Map) {
      for (const [id, generator] of config.generators)
        this.registerGenerator(id, generator);
    } else if (config.generators) {
      for (const [id, factory] of Object.entries(config.generators)) {
        const manifest = this.dag.manifests.get(id);
        if (!manifest) {
          throw new OrchestratorError(
            "MANIFEST_INVALID",
            `Generator factory without manifest: ${id}`,
            { fatal: true },
          );
        }
        this.registerGenerator(id, factory(manifest));
      }
    }
  }

  /** True after `dispose()`; a disposed orchestrator cannot be reused. */
  get isDisposed(): boolean {
    return this.disposed;
  }

  /** Currently dirty named resources. */
  get dirtyResources(): ReadonlySet<string> {
    return this.dirty;
  }

  /** Last explicit runtime/validation error, or `null` after a successful replay. */
  get lastError(): CoreError | null {
    return this._lastError;
  }

  /** Parameter values applied by the most recent coalesced replay (read-only). */
  get lastAppliedParams(): Readonly<Record<string, unknown>> {
    return this._lastAppliedParams;
  }

  /** Count of view-only interactions, which never trigger scientific replay. */
  get viewInteractionCount(): number {
    return this._viewInteractionCount;
  }

  /** Registers one generator implementation and initializes it with a bound context. */
  registerGenerator(id: string, generator: Generator): void {
    this.assertActive();
    const manifest = this.dag.manifests.get(id);
    if (!manifest) {
      throw new OrchestratorError(
        "MANIFEST_INVALID",
        `Unknown generator id: ${id}`,
        { fatal: true },
      );
    }
    if (this.generators.has(id)) {
      throw new OrchestratorError(
        "MANIFEST_INVALID",
        `Duplicate generator implementation: ${id}`,
        { fatal: true },
      );
    }
    const context: GeneratorContext = Object.freeze({
      manifest,
      profile: this.profile,
      mode: this.mode,
      bindings: this.resources.bindingsFor(manifest),
      gpuCompute: this.gpuCompute,
      resolve: (name: string) => this.resources.resolve(name),
      emitOutput: (name: string, handle: unknown) => {
        if (!this.activeStaging) {
          throw new OrchestratorError(
            "RUNTIME_FAILURE",
            `emitOutput called outside replay: ${name}`,
            { fatal: true },
          );
        }
        this.activeStaging[name] = handle;
      },
    });
    generator.init(context);
    this.generators.set(id, generator);
  }

  /** Marks named resources dirty and returns the minimal topological plan (no execution). */
  markDirty(resourceNames: readonly string[]): readonly string[] {
    this.assertActive();
    for (const name of resourceNames) this.dirty.add(name);
    return collectDirtySubgraph(this.dag, [...this.dirty]);
  }

  /** Records a coalesced model/scene change (10-frame window, latest params win). */
  queueReplay(
    reason: string,
    dirtyResources: readonly string[],
    params?: Record<string, unknown>,
  ): readonly string[] {
    this.assertActive();
    this.scheduler.schedule(reason, dirtyResources, params);
    return collectDirtySubgraph(this.dag, [...this.dirty, ...dirtyResources]);
  }

  /** Called each frame; executes a pending coalesced replay when its window elapses. */
  async tick(frame?: number): Promise<ReplayResult | null> {
    this.assertActive();
    const due = this.scheduler.tick(frame);
    if (!due) return null;
    return this.runReplay(due);
  }

  /** Executes a replay immediately (dataset load, forced flush, or tests). */
  async scheduleReplay(
    reason: string,
    dirtyResources: readonly string[],
    params?: Record<string, unknown>,
  ): Promise<ReplayResult> {
    this.assertActive();
    this.scheduler.cancel();
    for (const name of dirtyResources) this.dirty.add(name);
    const due: PendingReplay = {
      reason,
      dirtyResources,
      params: params ?? {},
      startedFrame: 0,
    };
    return this.runReplay(due);
  }

  /** Records a view-only interaction; no DAG dirty flags or generator replay. */
  notifyViewInteraction(_reason: string): void {
    this.assertActive();
    this._viewInteractionCount += 1;
  }

  /** Clears dirty flags after a successful replay publication. */
  clearDirty(): void {
    this.assertActive();
    this.dirty.clear();
  }

  /** Atomically publishes updated output handles (single map reference swap). */
  publishOutputs(outputs: Readonly<Record<string, unknown>>): void {
    this.assertActive();
    this.resources.publish(outputs);
  }

  /** Releases all generators, resources, and pending work for this orchestrator. */
  dispose(): void {
    if (this.disposed) return;
    for (const generator of this.generators.values()) generator.dispose();
    this.generators.clear();
    this.scheduler.cancel();
    this.dirty.clear();
    this.resources.clear();
    this.activeStaging = undefined;
    this.disposed = true;
  }

  private async runReplay(due: PendingReplay): Promise<ReplayResult> {
    const dirtyNames = new Set([...this.dirty, ...due.dirtyResources]);
    const plan = collectDirtySubgraph(this.dag, [...dirtyNames]);
    if (plan.length === 0) {
      this.dirty.clear();
      this._lastError = null;
      this._lastAppliedParams = { ...due.params };
      return {
        executed: [],
        published: false,
        publicationId: this.resources.publicationId,
      };
    }

    const staging: Record<string, unknown> = {};
    this.activeStaging = staging;
    try {
      await executeReplaySubgraph({
        plan,
        generators: this.generators,
        staging,
      });
      // Single atomic commit: staging is discarded entirely on any failure above.
      this.resources.publish(staging);
      this.dirty.clear();
      this._lastError = null;
      this._lastAppliedParams = { ...due.params };
      return {
        executed: plan,
        published: true,
        publicationId: this.resources.publicationId,
      };
    } catch (error) {
      const coreError: CoreError =
        error instanceof OrchestratorError
          ? error
          : {
              code: "RUNTIME_FAILURE",
              message: error instanceof Error ? error.message : String(error),
              details: { reason: due.reason, plan: [...plan] },
              fatal: false,
            };
      this._lastError = coreError;
      return {
        executed: [],
        published: false,
        publicationId: this.resources.publicationId,
        error: coreError,
      };
    } finally {
      this.activeStaging = undefined;
    }
  }

  private assertActive(): void {
    if (this.disposed) {
      throw new OrchestratorError(
        "RUNTIME_FAILURE",
        "Orchestrator has been disposed",
        { fatal: true },
      );
    }
  }
}

/**
 * Creates an orchestrator for the selected profile.
 * `auto` selects WebGPU when available and falls back to WebGL2.
 * @param config - Profile request, generator manifests, runtime mode, optional probe/generators.
 * @returns A new orchestrator bound to one concrete profile.
 */
export function createOrchestrator(config: OrchestratorConfig): Orchestrator {
  const profile = resolveProfile(config.profile, config.probe ?? defaultProbe);
  return new Orchestrator({ ...config, profile });
}
