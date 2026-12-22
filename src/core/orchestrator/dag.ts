/**
 * Manifest dependency DAG construction and dirty-subgraph planning.
 * Pure, framework-independent logic: no generator execution, no GPU or UI
 * state. Topological order is deterministic (manifest registration order).
 */
import {
  type GeneratorManifest,
  parseGeneratorManifest,
  type ResourceRef,
} from "../../contracts/manifest";
import { OrchestratorError } from "./errors";

/** Immutable DAG derived from validated generator manifests. */
export interface DependencyGraph {
  /** Generator IDs in deterministic topological order. */
  readonly order: readonly string[];
  /** Validated manifests keyed by generator ID. */
  readonly manifests: ReadonlyMap<string, GeneratorManifest>;
  /** Resource name -> producing generator ID. */
  readonly producers: ReadonlyMap<string, string>;
  /** Generator ID -> generator IDs depending on it. */
  readonly dependents: ReadonlyMap<string, readonly string[]>;
  /** Resource name -> generator IDs consuming it. */
  readonly consumersByResource: ReadonlyMap<string, readonly string[]>;
  /** Required inputs with no producing generator (root/dataset inputs). */
  readonly externalInputs: ReadonlySet<string>;
}

function requiredInputs(manifest: GeneratorManifest): ResourceRef[] {
  return manifest.inputs.filter((input) => !input.optional);
}

function addToIndex(
  index: Map<string, string[]>,
  key: string,
  value: string,
): void {
  const existing = index.get(key);
  if (existing) existing.push(value);
  else index.set(key, [value]);
}

/**
 * Validates manifests and builds a DAG.
 * Rejects malformed manifests, duplicate IDs, duplicate resource producers,
 * unknown declared dependencies, input/output type mismatches, and cycles.
 * @param manifests - Profile-neutral generator manifests in registration order.
 * @returns Immutable DAG with deterministic topological order.
 */
export function buildDag(
  manifests: readonly GeneratorManifest[],
): DependencyGraph {
  const validated = manifests.map((entry) => parseGeneratorManifest(entry));
  const byId = new Map<string, GeneratorManifest>();
  for (const manifest of validated) {
    if (byId.has(manifest.id)) {
      throw new OrchestratorError(
        "MANIFEST_INVALID",
        `Duplicate generator id: ${manifest.id}`,
        {
          details: { id: manifest.id },
          fatal: true,
        },
      );
    }
    byId.set(manifest.id, manifest);
  }

  const producers = new Map<string, string>();
  for (const manifest of validated) {
    for (const output of manifest.outputs) {
      const existing = producers.get(output.name);
      if (existing) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Duplicate producer for resource ${output.name}: ${existing}, ${manifest.id}`,
          {
            details: { resource: output.name, owners: [existing, manifest.id] },
            fatal: true,
          },
        );
      }
      producers.set(output.name, manifest.id);
    }
  }

  const consumerEdges = new Map<string, string[]>();
  const declaredEdges = new Map<string, string[]>();
  const consumersByResource = new Map<string, string[]>();
  const externalInputs = new Set<string>();

  for (const manifest of validated) {
    for (const dependency of manifest.dependencies) {
      if (!byId.has(dependency)) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Unknown dependency ${dependency} in generator ${manifest.id}`,
          {
            details: { generator: manifest.id, dependency },
            fatal: true,
          },
        );
      }
      addToIndex(declaredEdges, dependency, manifest.id);
    }

    for (const input of requiredInputs(manifest)) {
      addToIndex(consumersByResource, input.name, manifest.id);
      const producerId = producers.get(input.name);
      if (!producerId) {
        externalInputs.add(input.name);
        continue;
      }
      const producer = byId.get(producerId);
      const matchingOutput = producer?.outputs.find(
        (output) => output.name === input.name,
      );
      if (!matchingOutput || matchingOutput.type !== input.type) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Type mismatch for resource ${input.name}: ${producerId} -> ${manifest.id}`,
          {
            details: {
              resource: input.name,
              producer: producerId,
              consumer: manifest.id,
            },
            fatal: true,
          },
        );
      }
      addToIndex(consumerEdges, producerId, manifest.id);
    }
  }

  const edges = new Map<string, Set<string>>();
  const indegree = new Map<string, number>();
  for (const id of byId.keys()) indegree.set(id, 0);
  for (const [from, targets] of [...consumerEdges, ...declaredEdges]) {
    for (const to of new Set(targets)) {
      if (from === to) {
        throw new OrchestratorError(
          "MANIFEST_INVALID",
          `Cyclic dependency graph: self-edge on ${from}`,
          {
            details: { cycle: [from] },
            fatal: true,
          },
        );
      }
      let set = edges.get(from);
      if (!set) {
        set = new Set<string>();
        edges.set(from, set);
      }
      if (set.has(to)) continue;
      set.add(to);
      indegree.set(to, (indegree.get(to) ?? 0) + 1);
    }
  }

  // Kahn's algorithm with manifest registration order as deterministic tie-break.
  const registeredIndex = new Map(validated.map((m, index) => [m.id, index]));
  const ready = validated
    .map((m) => m.id)
    .filter((id) => indegree.get(id) === 0);
  const order: string[] = [];
  while (ready.length > 0) {
    ready.sort(
      (a, b) => (registeredIndex.get(a) ?? 0) - (registeredIndex.get(b) ?? 0),
    );
    const id = ready.shift();
    if (id === undefined) break;
    order.push(id);
    for (const next of edges.get(id) ?? []) {
      const remaining = (indegree.get(next) ?? 0) - 1;
      indegree.set(next, remaining);
      if (remaining === 0) ready.push(next);
    }
  }

  if (order.length !== byId.size) {
    const remaining = [...byId.keys()].filter((id) => !order.includes(id));
    throw new OrchestratorError(
      "MANIFEST_INVALID",
      `Cycle detected in dependency graph involving: ${remaining.join(", ")}`,
      {
        details: { cycle: remaining },
        fatal: true,
      },
    );
  }

  const dependents = new Map<string, string[]>();
  for (const [from, targets] of edges) {
    dependents.set(from, [...targets]);
  }

  return {
    order,
    manifests: byId,
    producers,
    dependents,
    consumersByResource,
    externalInputs,
  };
}

/**
 * Computes the minimal set of generators affected by dirty resources.
 * Propagates through DAG dependents and returns generator IDs in topological
 * order so the orchestrator can replay only the necessary subgraph.
 * @param graph - Validated dependency graph.
 * @param dirtyResources - Named resources whose inputs changed.
 * @returns Topologically ordered generator IDs to replay.
 */
export function collectDirtySubgraph(
  graph: DependencyGraph,
  dirtyResources: readonly string[],
): readonly string[] {
  const affected = new Set<string>();
  const stack: string[] = [];

  for (const resource of dirtyResources) {
    const producer = graph.producers.get(resource);
    if (producer) stack.push(producer);
    for (const consumer of graph.consumersByResource.get(resource) ?? [])
      stack.push(consumer);
  }

  while (stack.length > 0) {
    const id = stack.pop();
    if (id === undefined || affected.has(id)) continue;
    affected.add(id);
    for (const next of graph.dependents.get(id) ?? []) {
      if (!affected.has(next)) stack.push(next);
    }
  }

  return graph.order.filter((id) => affected.has(id));
}
