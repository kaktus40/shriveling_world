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
} from "../../contracts/index.js";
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
  private readonly listeners = new Set<CoreEventListener>();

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
  }) {
    this.profile = options.profile;
    this.mode = options.mode;
    this.registry = options.registry;
    this.gpuFramework = options.gpuFramework;
    this.generators = options.generators;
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
    if (typeof params.year === "number") {
      this.activeYear = params.year;
    }
  }

  updateSceneParams(_params: Partial<SceneParameters>): void {
    // View-only updates never trigger scientific replay (REQ-ORCH-009).
  }

  setActiveYear(year: number): void {
    this.activeYear = year;
  }

  setProjection(projection: Partial<ProjectionConfig>): void {
    this.projection = {
      ...this.projection,
      ...projection,
    };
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
