/**
 * @module src/core/orchestrator/dag
 * Validates generator manifests, bidirectional producer/consumer I/O contracts,
 * mode-specific graph rules, and builds a deterministic topological DAG order.
 */

import type {
  CoreError,
  ExecutionMode,
  GeneratorManifest,
  ResourceRef,
} from "../../contracts/index.js";

/** Required dataset source inputs for `production` source-to-sink validation. */
const REQUIRED_PRODUCTION_SOURCES = [
  "cities",
  "transportModes",
  "transportModeSpeeds",
  "transportNetwork",
] as const;

/** Required mesh sink outputs for `production` source-to-sink validation. */
const REQUIRED_PRODUCTION_SINKS = [
  "countryVertices",
  "countryIndices",
  "countryUvs",
  "coneVertices",
  "coneIndices",
  "coneUvs",
  "curveVertices",
  "curveIndices",
  "curveUvs",
] as const;

function manifestError(message: string, source?: string): CoreError {
  return {
    code: "MANIFEST_INVALID",
    message,
    fatal: true,
    phase: "dag-validation",
    source,
  };
}

function areCompatible(producer: ResourceRef, consumer: ResourceRef): boolean {
  if (producer.type !== consumer.type) {
    return false;
  }
  if (
    producer.location !== consumer.location &&
    producer.location !== "shared" &&
    consumer.location !== "shared"
  ) {
    return false;
  }
  return true;
}

/**
 * Validated DAG result containing topologically ordered generator manifests
 * and all registered resource references.
 */
export interface ValidatedDag {
  readonly orderedIds: readonly string[];
  readonly manifestsById: ReadonlyMap<string, GeneratorManifest>;
  readonly producerByResource: ReadonlyMap<string, string>;
  readonly resources: readonly ResourceRef[];
}

/**
 * Validates generator manifests and computes a deterministic topological order
 * (Kahn's algorithm with lexicographic ID tie-break).
 *
 * @param manifests - Validated generator manifests.
 * @param mode - Active execution mode (`production`, `test`, or `debug`).
 * @returns Validated DAG with deterministic initialization order.
 */
export function buildAndValidateDag(
  manifests: readonly GeneratorManifest[],
  mode: ExecutionMode,
): ValidatedDag {
  const manifestsById = new Map<string, GeneratorManifest>();
  const producerByResource = new Map<
    string,
    { generatorId: string; ref: ResourceRef }
  >();
  const allResources: ResourceRef[] = [];

  for (const manifest of manifests) {
    if (manifestsById.has(manifest.id)) {
      throw manifestError(
        `Duplicate generator id "${manifest.id}"`,
        manifest.ownerModule,
      );
    }
    manifestsById.set(manifest.id, manifest);

    for (const outRef of manifest.outputs) {
      const existing = producerByResource.get(outRef.name);
      if (existing) {
        throw manifestError(
          `Duplicate producer for resource "${outRef.name}" (${existing.generatorId} and ${manifest.id})`,
          manifest.ownerModule,
        );
      }
      producerByResource.set(outRef.name, {
        generatorId: manifest.id,
        ref: outRef,
      });
      allResources.push(outRef);
    }
  }

  const adj = new Map<string, Set<string>>();
  const inDegree = new Map<string, number>();
  for (const id of manifestsById.keys()) {
    adj.set(id, new Set());
    inDegree.set(id, 0);
  }

  for (const manifest of manifests) {
    for (const depId of manifest.dependencies) {
      if (!manifestsById.has(depId)) {
        throw manifestError(
          `Generator "${manifest.id}" depends on missing generator "${depId}"`,
          manifest.ownerModule,
        );
      }
      if (!adj.get(depId)?.has(manifest.id)) {
        adj.get(depId)?.add(manifest.id);
        inDegree.set(manifest.id, (inDegree.get(manifest.id) ?? 0) + 1);
      }
    }

    for (const inRef of manifest.inputs) {
      allResources.push(inRef);
      const producer = producerByResource.get(inRef.name);
      if (producer) {
        if (!areCompatible(producer.ref, inRef)) {
          throw manifestError(
            `Bidirectional I/O mismatch on "${inRef.name}" between "${producer.generatorId}" (${producer.ref.type}/${producer.ref.location}) and "${manifest.id}" (${inRef.type}/${inRef.location})`,
            manifest.ownerModule,
          );
        }
        if (
          producer.generatorId !== manifest.id &&
          !adj.get(producer.generatorId)?.has(manifest.id)
        ) {
          adj.get(producer.generatorId)?.add(manifest.id);
          inDegree.set(manifest.id, (inDegree.get(manifest.id) ?? 0) + 1);
        }
      } else if (mode === "production" && !inRef.optional) {
        throw manifestError(
          `Missing producer for required input "${inRef.name}" of "${manifest.id}"`,
          manifest.ownerModule,
        );
      }
    }
  }

  if ((mode === "test" || mode === "debug") && manifests.length > 2) {
    for (const manifest of manifests) {
      const outCount = adj.get(manifest.id)?.size ?? 0;
      const inCount = inDegree.get(manifest.id) ?? 0;
      if (outCount === 0 && inCount === 0) {
        throw manifestError(
          `Isolated generator "${manifest.id}" is not allowed when more than 2 generators are loaded in ${mode} mode`,
          manifest.ownerModule,
        );
      }
    }
  }

  if (mode === "production") {
    const consumedNames = new Set(
      manifests.flatMap((m) => m.inputs.map((i) => i.name)),
    );
    const producedNames = new Set(producerByResource.keys());
    for (const src of REQUIRED_PRODUCTION_SOURCES) {
      if (!consumedNames.has(src)) {
        throw manifestError(
          `Production DAG must consume required dataset source "${src}"`,
        );
      }
    }
    for (const sink of REQUIRED_PRODUCTION_SINKS) {
      if (!producedNames.has(sink)) {
        throw manifestError(
          `Production DAG must produce required mesh sink "${sink}"`,
        );
      }
    }
  }

  function insertSorted(queue: string[], value: string): void {
    let lo = 0;
    let hi = queue.length;
    while (lo < hi) {
      const mid = (lo + hi) >>> 1;
      if (queue[mid] < value) {
        lo = mid + 1;
      } else {
        hi = mid;
      }
    }
    queue.splice(lo, 0, value);
  }

  const queue = [...inDegree.entries()]
    .filter(([, deg]) => deg === 0)
    .map(([id]) => id)
    .sort();
  const orderedIds: string[] = [];

  while (queue.length > 0) {
    const current = queue.shift() as string;
    orderedIds.push(current);
    const neighbors = adj.get(current);
    if (!neighbors) {
      continue;
    }
    for (const next of neighbors) {
      const nextDeg = (inDegree.get(next) ?? 0) - 1;
      inDegree.set(next, nextDeg);
      if (nextDeg === 0) {
        insertSorted(queue, next);
      }
    }
  }

  if (orderedIds.length !== manifests.length) {
    throw manifestError("Dependency cycle detected in generator DAG");
  }

  const producerIds = new Map<string, string>();
  for (const [resName, entry] of producerByResource.entries()) {
    producerIds.set(resName, entry.generatorId);
  }

  return {
    orderedIds,
    manifestsById,
    producerByResource: producerIds,
    resources: allResources,
  };
}
