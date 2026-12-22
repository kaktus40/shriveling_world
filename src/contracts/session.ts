/**
 * Public session API contracts.
 * Declares the framework-independent core surface (load/replace, params,
 * selection/query, subscription) used by UI/adapters.
 */
import type { CoreEvent } from "./events";

/** Compute profile selected when an orchestrator is created. `auto` selects WebGPU then falls back to WebGL2. */
export type ComputeProfile = "webgpu" | "webgl2" | "auto";

/** Session creation configuration; profile is immutable for the session lifetime. */
export interface SessionConfig {
  profile: ComputeProfile;
}

/** Model-side parameters (scientific inputs). */
export interface ModelParams {
  year: number;
}

/** Scene-side parameters (display/projection inputs). */
export interface SceneParams {
  projection: string;
}

/** Read-only inspection facade over compact prepared/indexed data. */
export interface CityInspection {
  readonly cityIndex: number;
  readonly cityCode: number;
}

/** Framework-independent public session API; no mutable internal buffers or snapshots are exposed. */
export interface SessionApi {
  dispose(): Promise<void>;
  loadDataset(source: unknown): Promise<void>;
  replaceDataset(source: unknown): Promise<void>;
  getPublishedState(): Readonly<Record<string, unknown>>;
  updateModelParams(params: Partial<ModelParams>): void;
  updateSceneParams(params: Partial<SceneParams>): void;
  setActiveYear(year: number): void;
  setProjection(projection: string): void;
  selectCity(cityIndex: number | null): void;
  focusCity(cityIndex: number | null): void;
  searchCities(query: string): Promise<readonly number[]>;
  getCityInspection(cityIndex: number): Promise<CityInspection>;
  subscribe(listener: (event: CoreEvent) => void): () => void;
}
