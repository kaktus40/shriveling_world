/**
 * @module src/core/orchestrator/orchestrator
 * Core `Orchestrator` implementation owning profile binding, DAG-ordered
 * generator lifecycle, resource registry, published state, and events.
 */

import type {
  CityIndex,
  CityInspection,
  CityQueryRequest,
  CityQueryResult,
  ComputeProfile,
  CoreEvent,
  CoreEventListener,
  DatasetSource,
  ExecutionMode,
  Generator,
  GpuFrameworkService,
  ModelParameters,
  Orchestrator,
  ProjectionConfig,
  PublishedState,
  SceneParameters,
  VariantGroupState,
} from "../../contracts/index.js";
import type { ValidatedDag } from "./dag.js";
import { executeReplaySubgraph, ReplayScheduler } from "./replay.js";
import type { ResourceRegistry } from "./resource-registry.js";

/**
 * Concrete `Orchestrator` instance created by `ShrivelingCore.createOrchestrator`.
 */
export class CoreOrchestrator implements Orchestrator {
  readonly profile: ComputeProfile;
  readonly mode: ExecutionMode;
  private readonly registry: ResourceRegistry;
  private readonly gpuFramework: GpuFrameworkService;
  private readonly generators: readonly Generator[];
  private readonly generatorMap: ReadonlyMap<string, Generator>;
  private readonly dag?: ValidatedDag;
  private readonly scheduler: ReplayScheduler;
  private readonly listeners = new Set<CoreEventListener>();
  private readonly activeVariants = new Map<string, string>();

  private activeYear: number | null = null;
  private selectedCityIndex: CityIndex | null = null;
  private projection: ProjectionConfig = {
    start: "equirectangular",
    end: "equirectangular",
    percent: 0,
  };

  constructor(options: {
    profile: ComputeProfile;
    mode: ExecutionMode;
    registry: ResourceRegistry;
    gpuFramework: GpuFrameworkService;
    generators: readonly Generator[];
    dag?: ValidatedDag;
  }) {
    this.profile = options.profile;
    this.mode = options.mode;
    this.registry = options.registry;
    this.gpuFramework = options.gpuFramework;
    this.generators = options.generators;
    this.dag = options.dag;
    this.generatorMap = new Map(
      options.generators.map((g) => [g.manifest.id, g] as const),
    );
    if (this.dag?.variantGroups) {
      for (const [group, def] of this.dag.variantGroups.entries()) {
        this.activeVariants.set(group, def.defaultGeneratorId);
      }
    }
    this.scheduler = new ReplayScheduler({
      coalesceFrames: 10,
      onReplay: async (triggers) => {
        if (!this.dag) {
          return;
        }
        this.emit({ type: "replay", status: "running" });
        try {
          const result = await executeReplaySubgraph({
            dag: this.dag,
            generators: this.generatorMap,
            registry: this.registry,
            dirtyTriggers: triggers,
            activeVariants: this.activeVariants,
          });
          this.emit({
            type: "replay",
            status: "settled",
            executedGenerators: result.executedGenerators,
          });
        } catch (error) {
          this.emit({
            type: "error",
            error: {
              code: "RUNTIME_FAILURE",
              message: `Replay failed: ${(error as Error).message}`,
              fatal: false,
              phase: "replay",
            },
          });
          throw error;
        }
      },
    });
  }

  private emit(event: CoreEvent): void {
    for (const listener of this.listeners) {
      listener(event);
    }
  }

  async loadDataset(_source: DatasetSource): Promise<void> {
    this.emit({ type: "dataset", phase: "validate" });
    this.emit({ type: "dataset", phase: "prepare" });
    this.emit({ type: "dataset", phase: "ready" });
  }

  async replaceDataset(source: DatasetSource): Promise<void> {
    this.registry.releaseScope("dataset");
    this.emit({ type: "dataset", phase: "cleared" });
    await this.loadDataset(source);
  }

  getPublishedState(): PublishedState {
    return {
      year: this.activeYear,
      projection: { ...this.projection },
      selectedCityIndex: this.selectedCityIndex,
      resources: this.registry.getPublishedHandles(),
    };
  }

  updateModelParams(params: Partial<ModelParameters>): void {
    const dirty: string[] = [];
    if (typeof params.year === "number") {
      this.activeYear = params.year;
      dirty.push("year");
    }
    for (const key of Object.keys(params)) {
      if (key !== "year") {
        dirty.push(key);
      }
    }
    if (dirty.length > 0) {
      this.scheduler.markDirty(dirty);
      this.emit({ type: "replay", status: "scheduled" });
    }
  }

  updateSceneParams(_params: Partial<SceneParameters>): void {
    // View-only updates never trigger scientific replay (REQ-ORCH-009).
  }

  setActiveYear(year: number): void {
    this.activeYear = year;
    this.scheduler.markDirty(["year"]);
    this.emit({ type: "replay", status: "scheduled" });
  }

  setProjection(projection: Partial<ProjectionConfig>): void {
    this.projection = {
      ...this.projection,
      ...projection,
    };
    this.scheduler.markDirty(["projection"]);
    this.emit({ type: "replay", status: "scheduled" });
  }

  getVariantGroups(): readonly VariantGroupState[] {
    if (!this.dag?.variantGroups) return [];
    const groups: VariantGroupState[] = [];
    for (const def of this.dag.variantGroups.values()) {
      groups.push({
        group: def.group,
        discriminant: def.discriminant,
        activeGeneratorId:
          this.activeVariants.get(def.group) ?? def.defaultGeneratorId,
        options: def.options,
      });
    }
    return groups;
  }

  selectVariant(group: string, generatorId: string): void {
    const def = this.dag?.variantGroups?.get(group);
    if (!def) {
      throw new Error(`Unknown variant group "${group}"`);
    }
    if (!def.options.some((opt) => opt.id === generatorId)) {
      throw new Error(
        `Generator "${generatorId}" is not a member of variant group "${group}"`,
      );
    }
    if (this.activeVariants.get(group) === generatorId) {
      return;
    }
    this.activeVariants.set(group, generatorId);
    this.scheduler.markDirty([def.discriminant]);
    this.emit({ type: "replay", status: "scheduled" });
  }

  /** Advances the replay scheduler by one render frame. */
  async tickFrame(): Promise<void> {
    await this.scheduler.tickFrame();
  }

  selectCity(cityIndex: CityIndex | null): void {
    this.selectedCityIndex = cityIndex;
    this.emit({ type: "selection", cityIndex });
  }

  focusCity(_cityIndex: CityIndex): void {
    // Handled at scene adapter boundary.
  }

  async searchCities(_query: CityQueryRequest): Promise<CityQueryResult> {
    return { matchedCityIndexes: [] };
  }

  getCityInspection(_cityIndex: CityIndex): CityInspection | null {
    return null;
  }

  subscribe(listener: CoreEventListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async dispose(): Promise<void> {
    for (let i = this.generators.length - 1; i >= 0; i -= 1) {
      await this.generators[i].dispose();
    }
    this.gpuFramework.dispose();
    this.emit({ type: "runtime", status: "disposed" });
    this.listeners.clear();
  }
}
