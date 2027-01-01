/**
 * @module src/contracts/constants
 * Canonical domain constants, profile/mode enumerations, and invariant guards
 * for the Shriveling World GPGPU-first contract surface.
 */

/** Supported GPU compute profiles. */
export const COMPUTE_PROFILES = ["webgpu", "webgl2"] as const;

/** Active GPU compute profile identifier. */
export type ComputeProfile = (typeof COMPUTE_PROFILES)[number];

/** Supported orchestrator execution modes. */
export const EXECUTION_MODES = ["production", "test", "debug"] as const;

/** Orchestrator execution mode. */
export type ExecutionMode = (typeof EXECUTION_MODES)[number];

/** Resource invalidation scopes across the generator DAG. */
export const DATA_SCOPES = [
  "dataset",
  "topology",
  "on-demand",
  "ephemeral",
] as const;

/** Resource invalidation scope. */
export type DataScope = (typeof DATA_SCOPES)[number];

/** Resource memory lifetimes. */
export const RESOURCE_LIFETIMES = [
  "persistent",
  "annual",
  "transient",
] as const;

/** Resource memory lifetime. */
export type ResourceLifetime = (typeof RESOURCE_LIFETIMES)[number];

/** Resource residency locations. */
export const RESOURCE_LOCATIONS = ["cpu", "gpu", "shared"] as const;

/** Resource residency location. */
export type ResourceLocation = (typeof RESOURCE_LOCATIONS)[number];

/** Generator implementation kinds. */
export const GENERATOR_KINDS = ["cpu", "gpu", "hybrid"] as const;

/** Generator implementation kind. */
export type GeneratorKind = (typeof GENERATOR_KINDS)[number];

/** Canonical spherical Earth radius in meters (`R = 6,371,000 m`). */
export const EARTH_RADIUS_METERS = 6_371_000;

/** Allowed `coneSectorCount` values (strictly factors of 36). */
export const ALLOWED_CONE_SECTOR_COUNTS = [
  1, 2, 3, 4, 6, 9, 12, 18, 36,
] as const;

/** Allowed `coneSectorCount` factor of 36. */
export type AllowedConeSectorCount =
  (typeof ALLOWED_CONE_SECTOR_COUNTS)[number];

/** Global upper bound for `neighborLimit = min(cityCount - 1, 100)`. */
export const MAX_NEIGHBOR_LIMIT = 100;

/** Fixed angular sample count for dataset-scoped `tPays` raycasting (1° steps). */
export const TPAYS_AZIMUTH_SAMPLE_COUNT = 360;

/** Canonical core error codes. */
export const CORE_ERROR_CODES = [
  "MANIFEST_INVALID",
  "DATASET_INVALID",
  "DATASET_AMBIGUOUS_DIALECT",
  "RUNTIME_FAILURE",
] as const;

/** Canonical core error code. */
export type CoreErrorCode = (typeof CORE_ERROR_CODES)[number];

/**
 * Type guard verifying whether a numeric value is a valid `coneSectorCount` factor of 36.
 *
 * @param value - Candidate sector count.
 * @returns `true` if `value` is one of `1, 2, 3, 4, 6, 9, 12, 18, 36`.
 */
export function isAllowedConeSectorCount(
  value: number,
): value is AllowedConeSectorCount {
  return (ALLOWED_CONE_SECTOR_COUNTS as readonly number[]).includes(value);
}
