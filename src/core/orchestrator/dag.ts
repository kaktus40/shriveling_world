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

/** Validated radio-group metadata for mutually exclusive generator variants. */
export interface VariantGroupDefinition {
  readonly group: string;
  readonly discriminant: string;
  readonly defaultGeneratorId: string;
  readonly options: readonly {
    readonly id: string;
    readonly label: string;
    readonly isDefault: boolean;
  }[];
}

/**
 * Validated DAG result containing topologically ordered generator manifests
 * and all registered resource references.
 */
export interface ValidatedDag {
  readonly orderedIds: readonly string[];
  readonly manifestsById: ReadonlyMap<string, GeneratorManifest>;
  readonly producerByResource: ReadonlyMap<string, string>;
  readonly producersByResource?: ReadonlyMap<string, readonly string[]>;
  readonly variantGroups?: ReadonlyMap<string, VariantGroupDefinition>;
  readonly resources: readonly ResourceRef[];
}

/**
/**
 * Extracts and validates `variantGroup` radio-group metadata from a set of
 * generator manifests without requiring upstream producer manifests.
 */
export function extractVariantGroups(
  manifests: readonly GeneratorManifest[],
): ReadonlyMap<string, VariantGroupDefinition> {
  const variantGroupsRaw = new Map<
    string,
    {
      discriminant: string;
      members: { id: string; label: string; isDefault: boolean }[];
    }
  >();

  for (const manifest of manifests) {
    const vg = manifest.variantGroup;
    if (!vg) continue;
    if (!manifest.outputs.some((o) => o.name === vg.discriminant)) {
      throw manifestError(
        `Generator "${manifest.id}" variantGroup discriminant "${vg.discriminant}" is not in outputs`,
        manifest.ownerModule,
      );
    }
    const existingGroup = variantGroupsRaw.get(vg.group);
    if (existingGroup) {
      if (existingGroup.discriminant !== vg.discriminant) {
        throw manifestError(
          `Variant group "${vg.group}" discriminant mismatch ("${existingGroup.discriminant}" vs "${vg.discriminant}")`,
          manifest.ownerModule,
        );
      }
      existingGroup.members.push({
        id: manifest.id,
        label: vg.label,
        isDefault: vg.default === true,
      });
    } else {
      variantGroupsRaw.set(vg.group, {
        discriminant: vg.discriminant,
        members: [
          {
            id: manifest.id,
            label: vg.label,
            isDefault: vg.default === true,
          },
        ],
      });
    }
  }

  const variantGroups = new Map<string, VariantGroupDefinition>();
  for (const [group, entry] of variantGroupsRaw.entries()) {
    const defaults = entry.members.filter((m) => m.isDefault);
    if (defaults.length > 1) {
      throw manifestError(
        `Multiple default variants declared in group "${group}"`,
      );
    }
    const sortedMembers = [...entry.members].sort((a, b) =>
      a.id.localeCompare(b.id),
    );
    const defaultId = defaults[0]?.id ?? sortedMembers[0].id;
    variantGroups.set(group, {
      group,
      discriminant: entry.discriminant,
      defaultGeneratorId: defaultId,
      options: sortedMembers.map((m) => ({
        id: m.id,
        label: m.label,
        isDefault: m.id === defaultId,
      })),
    });
  }

  return variantGroups;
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
  const producersByResource = new Map<
    string,
    { generatorId: string; ref: ResourceRef }[]
  >();
  const variantGroups = extractVariantGroups(manifests);
  const allResources: ResourceRef[] = [];

  for (const manifest of manifests) {
    if (manifestsById.has(manifest.id)) {
      throw manifestError(
        `Duplicate generator id "${manifest.id}"`,
        manifest.ownerModule,
      );
    }
    manifestsById.set(manifest.id, manifest);

    const vg = manifest.variantGroup;

    for (const outRef of manifest.outputs) {
      const list = producersByResource.get(outRef.name) ?? [];
      if (list.length > 0) {
        const first = list[0];
        const firstManifest = manifestsById.get(first.generatorId);
        const sameGroup =
          vg !== undefined &&
          firstManifest?.variantGroup?.group === vg.group &&
          vg.discriminant === outRef.name;
        if (!sameGroup) {
          throw manifestError(
            `Duplicate producer for resource "${outRef.name}" (${first.generatorId} and ${manifest.id})`,
            manifest.ownerModule,
          );
        }
        if (!areCompatible(first.ref, outRef)) {
          throw manifestError(
            `Incompatible variant output "${outRef.name}" between "${first.generatorId}" and "${manifest.id}"`,
            manifest.ownerModule,
          );
        }
      }
      list.push({ generatorId: manifest.id, ref: outRef });
      producersByResource.set(outRef.name, list);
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
      const producers = producersByResource.get(inRef.name);
      if (producers && producers.length > 0) {
        for (const producer of producers) {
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
    const producedNames = new Set(producersByResource.keys());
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
  const producerLists = new Map<string, string[]>();
  for (const [resName, list] of producersByResource.entries()) {
    const firstId = list[0].generatorId;
    const vg = manifestsById.get(firstId)?.variantGroup;
    const activeId = vg
      ? (variantGroups.get(vg.group)?.defaultGeneratorId ?? firstId)
      : firstId;
    producerIds.set(resName, activeId);
    producerLists.set(
      resName,
      list.map((entry) => entry.generatorId),
    );
  }

  return {
    orderedIds,
    manifestsById,
    producerByResource: producerIds,
    producersByResource: producerLists,
    variantGroups,
    resources: allResources,
  };
}
