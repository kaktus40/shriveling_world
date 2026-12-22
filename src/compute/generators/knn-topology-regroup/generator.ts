/**
 * @module src/compute/generators/knn-topology-regroup/generator
 * CPU/oracle implementation for `knn-topology-regroup` (`REQ-GEN-009`):
 * re-bins the 36-sector `knnBasePool` into an allowed factor-of-36 `coneSectorCount`
 * while preserving spiral depth order and deterministic tie-breaking.
 */

import { isAllowedConeSectorCount } from "../../../contracts/index.js";

/** Input payload for `regroupKnnBySectorCount`. */
export interface KnnRegroupInput {
  readonly cityCount: number;
  readonly neighborLimit: number;
  readonly neighborIndexes: Int32Array;
  readonly neighborDistancesRadians: Float32Array;
  readonly neighborAzimuthBits: Uint32Array;
  readonly neighborCounts: Uint32Array;
  readonly coneSectorCount: number;
}

/** Output of `regroupKnnBySectorCount`. */
export interface KnnRegroupResult {
  readonly cityCount: number;
  readonly neighborLimit: number;
  readonly coneSectorCount: number;
  readonly knnSelectedBySector: Int32Array;
  readonly selectedDistancesRadians: Float32Array;
  readonly selectedAzimuthBits: Uint32Array;
}

const UINT32_RANGE = 2 ** 32;

/**
 * Re-bins `knnBasePool` into `coneSectorCount` sectors (must be a factor of 36)
 * and collects neighbors in spiral depth order.
 */
export function regroupKnnBySectorCount(
  input: KnnRegroupInput,
): KnnRegroupResult {
  if (!isAllowedConeSectorCount(input.coneSectorCount)) {
    throw new Error(
      `Invalid coneSectorCount ${input.coneSectorCount}: must be a factor of 36`,
    );
  }

  const totalSlots = input.cityCount * input.neighborLimit;
  const knnSelectedBySector = new Int32Array(totalSlots);
  knnSelectedBySector.fill(-1);
  const selectedDistancesRadians = new Float32Array(totalSlots);
  const selectedAzimuthBits = new Uint32Array(totalSlots);

  if (input.cityCount < 2 || input.neighborLimit <= 0) {
    return {
      cityCount: input.cityCount,
      neighborLimit: input.neighborLimit,
      coneSectorCount: input.coneSectorCount,
      knnSelectedBySector,
      selectedDistancesRadians,
      selectedAzimuthBits,
    };
  }

  const sectors: number[][] = Array.from(
    { length: input.coneSectorCount },
    () => [],
  );
  const compareSlots = (a: number, b: number): number => {
    const da = input.neighborDistancesRadians[a];
    const db = input.neighborDistancesRadians[b];
    if (da !== db) return da - db;
    const aa = input.neighborAzimuthBits[a];
    const ab = input.neighborAzimuthBits[b];
    if (aa !== ab) return aa - ab;
    return input.neighborIndexes[a] - input.neighborIndexes[b];
  };

  for (let origin = 0; origin < input.cityCount; origin += 1) {
    for (let s = 0; s < input.coneSectorCount; s += 1) {
      sectors[s].length = 0;
    }

    const base = origin * input.neighborLimit;
    const count = input.neighborCounts[origin] ?? 0;
    for (let k = 0; k < count; k += 1) {
      const slot = base + k;
      if (input.neighborIndexes[slot] < 0) continue;
      const azBits = input.neighborAzimuthBits[slot];
      const sector = Math.min(
        input.coneSectorCount - 1,
        Math.floor((azBits * input.coneSectorCount) / UINT32_RANGE),
      );
      sectors[sector].push(slot);
    }

    for (let s = 0; s < input.coneSectorCount; s += 1) {
      if (sectors[s].length > 1) {
        sectors[s].sort(compareSlots);
      }
    }

    let collected = 0;
    let depth = 0;
    while (collected < count) {
      for (let s = 0; s < input.coneSectorCount && collected < count; s += 1) {
        const srcSlot = sectors[s][depth];
        if (srcSlot === undefined) continue;
        const dstSlot = base + collected;
        knnSelectedBySector[dstSlot] = input.neighborIndexes[srcSlot];
        selectedDistancesRadians[dstSlot] =
          input.neighborDistancesRadians[srcSlot];
        selectedAzimuthBits[dstSlot] = input.neighborAzimuthBits[srcSlot];
        collected += 1;
      }
      depth += 1;
    }
  }

  return {
    cityCount: input.cityCount,
    neighborLimit: input.neighborLimit,
    coneSectorCount: input.coneSectorCount,
    knnSelectedBySector,
    selectedDistancesRadians,
    selectedAzimuthBits,
  };
}
