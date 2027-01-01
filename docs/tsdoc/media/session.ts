/**
 * @module src/contracts/session
 * Framework-independent TypeScript interfaces and Valibot config schemas for
 * `ShrivelingCore`, `Orchestrator`, `gpuFramework`, and `Generator` contracts.
 */

import * as v from "valibot";
import {
  COMPUTE_PROFILES,
  type ComputeProfile,
  EXECUTION_MODES,
  type ExecutionMode,
} from "./constants.js";
import type { CoreEventListener } from "./events.js";
import type { GeneratorManifest } from "./manifest.js";

/** Dense zero-based city index in `preparedData.cities`. */
export type CityIndex = number & { readonly __brand: "CityIndex" };

/** Unique integer city identifier from `cities.csv`. */
export type CityCode = number & { readonly __brand: "CityCode" };

/** Dense zero-based transport edge identifier. */
export type EdgeId = number & { readonly __brand: "EdgeId" };

/** Opaque handle referencing an orchestrator-managed CPU or GPU resource. */
export interface OpaqueResourceHandle {
  readonly name: string;
  readonly location: "cpu" | "gpu" | "shared";
  readonly version: number;
}

/** Supported 3D renderer adapter identifiers. */
export type SceneRendererKind = "babylon" | "three";

/** Minimal renderer context passed to `createOrchestrator`. */
export interface SceneContext {
  readonly renderer: SceneRendererKind;
  readonly scene: unknown;
  readonly engine?: unknown;
}

/** Optional texture/geojson URLs for secondary display. */
export interface SceneTexturesConfig {
  readonly worldMapUrl?: string;
  readonly coneTextureUrl?: string;
  readonly countriesGeoJsonUrl?: string;
}

/** Debug logger signature used in `debug` execution mode. */
export type CoreLogger = (message: string, ...args: unknown[]) => void;

/** Valibot schema validating `createOrchestrator` configuration. */
export const createOrchestratorConfigSchema = v.object({
  sceneContext: v.object({
    renderer: v.picklist(["babylon", "three"]),
    scene: v.unknown(),
    engine: v.optional(v.unknown()),
  }),
  profile: v.picklist(COMPUTE_PROFILES),
  mode: v.optional(v.picklist(EXECUTION_MODES)),
  generators: v.optional(v.array(v.pipe(v.string(), v.minLength(1)))),
  textures: v.optional(
    v.object({
      worldMapUrl: v.optional(v.string()),
      coneTextureUrl: v.optional(v.string()),
      countriesGeoJsonUrl: v.optional(v.string()),
    }),
  ),
});

/** Configuration object for `ShrivelingCore.createOrchestrator`. */
export interface CreateOrchestratorConfig {
  readonly sceneContext: SceneContext;
  readonly profile: ComputeProfile;
  readonly mode?: ExecutionMode;
  readonly generators?: readonly string[];
  readonly textures?: SceneTexturesConfig;
  readonly logger?: CoreLogger;
}

/** Named CSV input payload for `loadDataset`. */
export interface CsvSourceInput {
  readonly name: string;
  readonly content: string | ArrayBuffer;
}

/** Dataset source accepted by `Orchestrator.loadDataset` / `replaceDataset`. */
export interface DatasetSource {
  readonly csvFiles: readonly CsvSourceInput[];
  readonly geojson?: string | ArrayBuffer | Record<string, unknown>;
}

/** GPU-resident resource descriptor held by `gpuFramework` within a GPU island. */
export interface GpuResidentResource {
  readonly gpuBuffer?: GPUBuffer;
  readonly glTexture?: WebGLTexture;
  readonly byteLength?: number;
  readonly width?: number;
  readonly height?: number;
}

/** Shared `gpuFramework` runtime service injected into GPU/hybrid generators. */
export interface GpuFrameworkService {
  readonly profile: ComputeProfile;
  compileFromBindingManifest(manifest: GeneratorManifest): unknown;
  readbackInTestMode?(handle: OpaqueResourceHandle): Promise<ArrayBufferView>;
  getWebGpuDevice?(): Promise<GPUDevice | null>;
  getWebGl2Context?(): WebGL2RenderingContext | null;
  beginGpuIsland?(): void;
  getActiveCommandEncoder?(): GPUCommandEncoder | null;
  endGpuIsland?(): Promise<void> | void;
  setGpuResource?(name: string, resource: GpuResidentResource): void;
  getGpuResource?(name: string): GpuResidentResource | undefined;
  clearGpuResources?(): void;
  dispose(): void;
}

/** Context injected into each generator's `init(context)` lifecycle hook. */
export interface GeneratorContext {
  readonly profile: ComputeProfile;
  readonly mode: ExecutionMode;
  readonly manifest: GeneratorManifest;
  readonly gpuFramework: GpuFrameworkService;
  readonly logger?: CoreLogger;
  getResource(name: string): OpaqueResourceHandle;
  getInputPayload?<T = unknown>(name: string): T | undefined;
  setOutput?(name: string, payload: unknown): void;
  getParameter?<T = unknown>(name: string): T | undefined;
  shouldReadbackOutput?(name: string): boolean;
}

/** Uniform generator contract implemented by every `src/compute/generators/<id>/index.ts`. */
export interface Generator {
  readonly manifest: GeneratorManifest;
  init(context: GeneratorContext): Promise<void> | void;
  run(): Promise<number | undefined> | number | undefined;
  dispose(): Promise<void> | void;
}

/** Curve rendering geometry mode (`REQ-GEN-020`). */
export type CurveRenderMode = "polyline" | "ribbon" | "tube";

/** Cone restriction mode (`REQ-GEN-017`). */
export type ConeRestrictionMode =
  | "raw"
  | "cones-only"
  | "countries-only"
  | "countries-and-cones";

/** Projection blend configuration (`REQ-CORE-003`). */
export interface ProjectionConfig {
  readonly start: string;
  readonly end: string;
  readonly percent: number;
}

/** Mutable scientific model parameters (`REQ-CORE-003`). */
export interface ModelParameters {
  readonly year: number;
  readonly coneAngularPrecision: 1 | 5 | 15 | 30;
  readonly coneSectorCount: number;
  readonly kSelectedNeighbor: number;
  readonly coneRestrictionMode: ConeRestrictionMode;
  readonly attenuationRadians: number;
  readonly pointsPerCurve: number;
  readonly curveRenderMode: CurveRenderMode;
  readonly curveTubeRadius: number;
  readonly countryExtrusionPercent: number;
  readonly countryInteriorPointSpacing: number;
}

/** View-only scene parameters that do not trigger scientific replay (`REQ-ORCH-009`). */
export interface SceneParameters {
  readonly coneVisible: boolean;
  readonly curveVisible: boolean;
  readonly countryVisible: boolean;
  readonly cityMarkersVisible: boolean;
  readonly labelsVisible: boolean;
  readonly curveOpacity: number;
  readonly countryOpacity: number;
}

/** Query filter operator and condition (`REQ-UI-007`). */
export interface CityQueryFilter {
  readonly fieldKey: string;
  readonly comparator: "=" | "!=" | ">" | ">=" | "<" | "<=" | "contains";
  readonly value: string | number;
}

/** Asynchronous query request (`REQ-CORE-004`). */
export interface CityQueryRequest {
  readonly text?: string;
  readonly filters?: readonly CityQueryFilter[];
  readonly logicalOperator?: "AND" | "OR";
}

/** Query result returned by the query worker (`REQ-CORE-004`). */
export interface CityQueryResult {
  readonly matchedCityIndexes: readonly CityIndex[];
}

/** Read-only inspection view for a selected city (`REQ-CORE-004`, `REQ-CORE-006`). */
export interface CityInspection {
  readonly cityIndex: CityIndex;
  readonly cityCode: CityCode;
  readonly cityName: string;
  readonly latitudeDeg: number;
  readonly longitudeDeg: number;
  readonly enrichment: Readonly<Record<string, string | number>>;
  readonly activeTransportCount: number;
}

/** Read-only published state snapshot of handles (`REQ-CORE-003`, `REQ-CORE-006`). */
export interface PublishedState {
  readonly year: number | null;
  readonly projection: ProjectionConfig;
  readonly selectedCityIndex: CityIndex | null;
  readonly resources: Readonly<Record<string, OpaqueResourceHandle>>;
}

/** Option inside a radio-style `variantGroup`. */
export interface VariantGroupOption {
  readonly id: string;
  readonly label: string;
  readonly isDefault: boolean;
}

/** Active selection state for a radio-style generator `variantGroup`. */
export interface VariantGroupState {
  readonly group: string;
  readonly discriminant: string;
  readonly activeGeneratorId: string;
  readonly options: readonly VariantGroupOption[];
}

/** Single generator node in a left-to-right `DagSnapshot`. */
export interface DagSnapshotNode {
  readonly id: string;
  readonly kind: GeneratorManifest["kind"];
  readonly scopes: GeneratorManifest["scopes"];
  readonly level: number;
  readonly inputs: readonly string[];
  readonly outputs: readonly string[];
  readonly publishedOutputs: readonly string[];
  readonly variantGroup?: string;
  readonly variantLabel?: string;
  readonly documentation?: string;
  readonly documentationContent?: string;
  readonly isActive: boolean;
  readonly gpuIslandId?: number;
}

/** Directed data-flow edge between two generators in `DagSnapshot`. */
export interface DagSnapshotEdge {
  readonly from: string;
  readonly to: string;
  readonly resource: string;
}

/** Full left-to-right DAG topology snapshot for UI visualization & control. */
export interface DagSnapshot {
  readonly externalSources: readonly {
    readonly name: string;
    readonly consumers: readonly string[];
  }[];
  readonly nodes: readonly DagSnapshotNode[];
  readonly edges: readonly DagSnapshotEdge[];
  readonly finalSinks: readonly {
    readonly name: string;
    readonly producer: string;
    readonly targetScene: "three/babylon" | "query-worker";
  }[];
  readonly variantGroups: readonly VariantGroupState[];
}

/** Orchestrator instance managing one dataset, DAG, and 3D scene context. */
export interface Orchestrator {
  readonly profile: ComputeProfile;
  readonly mode: ExecutionMode;
  readonly gpuFramework?: GpuFrameworkService;
  loadDataset(source: DatasetSource): Promise<void>;
  replaceDataset(source: DatasetSource): Promise<void>;
  getPublishedState(): PublishedState;
  getVariantGroups?(): readonly VariantGroupState[];
  selectVariant?(group: string, generatorId: string): void;
  getDagSnapshot?(): DagSnapshot;
  replayNow?(dirtyTriggers: readonly string[]): Promise<readonly string[]>;
  getResourcePayload?<T = unknown>(name: string): T | undefined;
  setResourcePayload?(name: string, payload: unknown): void;
  setParameter?(name: string, value: unknown): void;
  runGenerator?(id: string): Promise<number | undefined>;
  updateModelParams(params: Partial<ModelParameters>): void;
  updateSceneParams(params: Partial<SceneParameters>): void;
  setActiveYear(year: number): void;
  setProjection(projection: Partial<ProjectionConfig>): void;
  selectCity(cityIndex: CityIndex | null): void;
  focusCity(cityIndex: CityIndex): void;
  searchCities(query: CityQueryRequest): Promise<CityQueryResult>;
  getCityInspection(cityIndex: CityIndex): CityInspection | null;
  subscribe(listener: CoreEventListener): () => void;
  dispose(): Promise<void> | void;
}

/** Top-level `ShrivelingCore` factory surface. */
export interface ShrivelingCore {
  createOrchestrator(config: CreateOrchestratorConfig): Promise<Orchestrator>;
}
