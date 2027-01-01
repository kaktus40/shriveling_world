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
  DagSnapshot,
  DagSnapshotNode,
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
import {
  executeReplaySubgraph,
  planGpuIslands,
  ReplayScheduler,
} from "./replay.js";
import type { ResourceRegistry } from "./resource-registry.js";

/**
 * Concrete `Orchestrator` instance created by `ShrivelingCore.createOrchestrator`.
 */
export class CoreOrchestrator implements Orchestrator {
  readonly profile: ComputeProfile;
  readonly mode: ExecutionMode;
  readonly gpuFramework: GpuFrameworkService;
  private readonly registry: ResourceRegistry;
  private readonly generators: readonly Generator[];
  private readonly generatorMap: ReadonlyMap<string, Generator>;
  private readonly dag?: ValidatedDag;
  private readonly scheduler: ReplayScheduler;
  private readonly listeners = new Set<CoreEventListener>();
  private readonly activeVariants = new Map<string, string>();
  private readonly stagingOverlay: Map<string, unknown>;
  private readonly parameters: Map<string, unknown>;
  private readonly replayState: { active: boolean };
  private readonly readbackOutputsSink: Set<string>;
  private readonly docByGeneratorId?: ReadonlyMap<string, string>;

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
    stagingOverlay?: Map<string, unknown>;
    parameters?: Map<string, unknown>;
    replayState?: { active: boolean };
    readbackOutputsSink?: Set<string>;
    docByGeneratorId?: ReadonlyMap<string, string>;
  }) {
    this.profile = options.profile;
    this.mode = options.mode;
    this.registry = options.registry;
    this.gpuFramework = options.gpuFramework;
    this.generators = options.generators;
    this.dag = options.dag;
    this.stagingOverlay = options.stagingOverlay ?? new Map<string, unknown>();
    this.parameters = options.parameters ?? new Map<string, unknown>();
    this.replayState = options.replayState ?? { active: false };
    this.readbackOutputsSink = options.readbackOutputsSink ?? new Set<string>();
    this.docByGeneratorId = options.docByGeneratorId;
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
        this.replayState.active = true;
        try {
          const result = await executeReplaySubgraph({
            dag: this.dag,
            generators: this.generatorMap,
            registry: this.registry,
            dirtyTriggers: triggers,
            activeVariants: this.activeVariants,
            stagingOverlay: this.stagingOverlay,
            gpuFramework: this.gpuFramework,
            readbackOutputsSink: this.readbackOutputsSink,
          });
          this.emit({
            type: "replay",
            status: "settled",
            executedGenerators: result.executedGenerators,
          });
        } catch (error) {
          this.stagingOverlay.clear();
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
        } finally {
          this.replayState.active = false;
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
      this.parameters.set("year", params.year);
      dirty.push("year");
    }
    for (const [key, value] of Object.entries(params)) {
      if (key !== "year") {
        this.parameters.set(key, value);
        dirty.push(key);
      }
    }
    if (dirty.length > 0) {
      this.scheduler.markDirty(dirty);
      this.emit({ type: "replay", status: "scheduled" });
    }
  }

  getResourcePayload<T = unknown>(name: string): T | undefined {
    return this.registry.getPayload(name) as T | undefined;
  }

  setResourcePayload(name: string, payload: unknown): void {
    this.registry.register({
      name,
      type: "unknown",
      scope: "on-demand",
      lifetime: "persistent",
      location: "cpu",
      optional: true,
      publish: true,
    });
    this.registry.publish(name, payload);
  }

  setParameter(name: string, value: unknown): void {
    this.parameters.set(name, value);
  }

  async runGenerator(id: string): Promise<number | undefined> {
    const gen = this.generatorMap.get(id);
    if (!gen) {
      throw new Error(`Unknown generator "${id}"`);
    }
    return await gen.run();
  }

  async replayNow(
    dirtyTriggers: readonly string[],
  ): Promise<readonly string[]> {
    if (!this.dag) {
      return [];
    }
    this.emit({ type: "replay", status: "running" });
    this.replayState.active = true;
    try {
      const result = await executeReplaySubgraph({
        dag: this.dag,
        generators: this.generatorMap,
        registry: this.registry,
        dirtyTriggers: new Set(dirtyTriggers),
        activeVariants: this.activeVariants,
        stagingOverlay: this.stagingOverlay,
        gpuFramework: this.gpuFramework,
        readbackOutputsSink: this.readbackOutputsSink,
      });
      this.emit({
        type: "replay",
        status: "settled",
        executedGenerators: result.executedGenerators,
      });
      return result.executedGenerators;
    } finally {
      this.replayState.active = false;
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

  getDagSnapshot(): DagSnapshot {
    const variantGroups = this.getVariantGroups();
    if (!this.dag) {
      return {
        externalSources: [],
        nodes: [],
        edges: [],
        finalSinks: [],
        variantGroups,
      };
    }
    const activeByGroup = new Map(
      variantGroups.map((vg) => [vg.group, vg.activeGeneratorId]),
    );
    const gpuIslandByGen = new Map<string, number>();
    let islandNum = 0;
    for (const island of planGpuIslands(this.dag, this.dag.orderedIds)
      .islands) {
      if (island.kind === "gpu" && island.generatorIds.length >= 2) {
        islandNum += 1;
        for (const gid of island.generatorIds) {
          gpuIslandByGen.set(gid, islandNum);
        }
      }
    }

    const dagEdges: { from: string; to: string; resource: string }[] = [];
    const extMap = new Map<string, string[]>();
    const consumedResources = new Set<string>();
    const levelById = new Map<string, number>();

    for (const id of this.dag.orderedIds) {
      const m = this.dag.manifestsById.get(id);
      if (!m) continue;
      let lvl = 0;
      for (const inp of m.inputs) {
        consumedResources.add(inp.name);
        const producers =
          this.dag.producersByResource?.get(inp.name) ??
          (this.dag.producerByResource.has(inp.name)
            ? [this.dag.producerByResource.get(inp.name) as string]
            : []);
        if (producers.length === 0) {
          const arr = extMap.get(inp.name) ?? [];
          if (!arr.includes(id)) arr.push(id);
          extMap.set(inp.name, arr);
        } else {
          for (const pred of producers) {
            if (pred === id) continue;
            dagEdges.push({ from: pred, to: id, resource: inp.name });
            const predLvl = levelById.get(pred) ?? 0;
            if (predLvl + 1 > lvl) lvl = predLvl + 1;
          }
        }
      }
      for (const dep of m.dependencies) {
        const predLvl = levelById.get(dep) ?? 0;
        if (predLvl + 1 > lvl) lvl = predLvl + 1;
      }
      levelById.set(id, lvl);
    }

    const nodes: DagSnapshotNode[] = [];
    for (const id of this.dag.orderedIds) {
      const m = this.dag.manifestsById.get(id);
      if (!m) continue;
      const vg = m.variantGroup?.group;
      nodes.push({
        id,
        kind: m.kind,
        scopes: m.scopes,
        level: levelById.get(id) ?? 0,
        inputs: m.inputs.map((r) => r.name),
        outputs: m.outputs.map((r) => r.name),
        publishedOutputs: m.outputs.filter((r) => r.publish).map((r) => r.name),
        variantGroup: vg,
        variantLabel: m.variantGroup?.label,
        documentation: m.documentation,
        documentationContent: this.docByGeneratorId?.get(id),
        isActive: vg ? activeByGroup.get(vg) === id : true,
        gpuIslandId: gpuIslandByGen.get(id),
      });
    }

    const finalSinks: {
      name: string;
      producer: string;
      targetScene: "three/babylon" | "query-worker";
    }[] = [];
    const seenSinks = new Set<string>();
    for (const id of this.dag.orderedIds) {
      const m = this.dag.manifestsById.get(id);
      if (!m) continue;
      for (const out of m.outputs) {
        if (
          (out.publish || !consumedResources.has(out.name)) &&
          !seenSinks.has(out.name)
        ) {
          seenSinks.add(out.name);
          finalSinks.push({
            name: out.name,
            producer: id,
            targetScene: id.includes("query")
              ? "query-worker"
              : "three/babylon",
          });
        }
      }
    }

    return {
      externalSources: Array.from(extMap.entries()).map(
        ([name, consumers]) => ({
          name,
          consumers,
        }),
      ),
      nodes,
      edges: dagEdges,
      finalSinks,
      variantGroups,
    };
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
