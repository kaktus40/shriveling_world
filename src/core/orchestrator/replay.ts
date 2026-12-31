/**
 * @module src/core/orchestrator/replay
 * Implements minimal dirty-subgraph planning, staged atomic output publication,
 * 10-frame parameter coalescing, and the single in-flight GPU replay gate.
 */

import type { Generator } from "../../contracts/index.js";
import type { ValidatedDag } from "./dag.js";
import type { ResourceRegistry } from "./resource-registry.js";

/** Options for `executeReplaySubgraph`. */
export interface ExecuteReplayOptions {
  readonly dag: ValidatedDag;
  readonly generators: ReadonlyMap<string, Generator>;
  readonly registry: ResourceRegistry;
  readonly dirtyTriggers: ReadonlySet<string>;
  readonly activeVariants?: ReadonlyMap<string, string>;
  readonly produceOutputs?: (
    generatorId: string,
  ) => ReadonlyMap<string, unknown>;
}

/** Result returned by `executeReplaySubgraph`. */
export interface ReplayExecutionResult {
  readonly executedGenerators: readonly string[];
  readonly publishedResources: readonly string[];
}

/**
 * Computes the minimal dirty subgraph in topological order for a set of dirty triggers.
 *
 * @param dag - Validated generator DAG.
 * @param dirtyTriggers - Trigger names (`year`, `projection`, etc.) or resource names.
 * @returns Topologically ordered list of generator IDs to execute.
 */
function resolveActiveVariantMap(
  dag: ValidatedDag,
  activeVariants?: ReadonlyMap<string, string>,
): Map<string, string> {
  const resolved = new Map<string, string>();
  if (dag.variantGroups) {
    for (const [group, def] of dag.variantGroups.entries()) {
      resolved.set(group, activeVariants?.get(group) ?? def.defaultGeneratorId);
    }
  }
  return resolved;
}

export function computeDirtySubgraph(
  dag: ValidatedDag,
  dirtyTriggers: ReadonlySet<string>,
  activeVariants?: ReadonlyMap<string, string>,
): string[] {
  if (dirtyTriggers.size === 0) {
    return [];
  }

  const variants = resolveActiveVariantMap(dag, activeVariants);
  const dirtyGenerators = new Set<string>();
  const orderedDirtyIds: string[] = [];

  for (const id of dag.orderedIds) {
    const manifest = dag.manifestsById.get(id);
    if (!manifest) {
      continue;
    }

    const directlyTriggered = manifest.triggers.some((t) =>
      dirtyTriggers.has(t),
    );
    const depDirty = manifest.dependencies.some((d) => dirtyGenerators.has(d));
    const inputDirty = manifest.inputs.some((inRef) => {
      if (dirtyTriggers.has(inRef.name)) {
        return true;
      }
      const producers = dag.producersByResource?.get(inRef.name);
      if (producers) {
        return producers.some((p) => dirtyGenerators.has(p));
      }
      const producer = dag.producerByResource.get(inRef.name);
      return producer !== undefined && dirtyGenerators.has(producer);
    });

    if (directlyTriggered || depDirty || inputDirty) {
      dirtyGenerators.add(id);
      orderedDirtyIds.push(id);
    }
  }

  if (variants.size === 0) {
    return orderedDirtyIds;
  }

  // Keep paused variant generators ONLY if a secondary (non-discriminated) output
  // is consumed by another kept generator in the dirty subgraph.
  const kept = new Set<string>(orderedDirtyIds);
  let changed = true;
  while (changed) {
    changed = false;
    for (const id of orderedDirtyIds) {
      if (!kept.has(id)) continue;
      const manifest = dag.manifestsById.get(id);
      const vg = manifest?.variantGroup;
      if (!vg) continue;
      if (variants.get(vg.group) === id) continue;

      const secondaryOutputs = new Set(
        manifest.outputs
          .map((o) => o.name)
          .filter((name) => name !== vg.discriminant),
      );
      let secondaryNeeded = false;
      if (secondaryOutputs.size > 0) {
        for (const consumerId of kept) {
          if (consumerId === id) continue;
          const consumer = dag.manifestsById.get(consumerId);
          if (!consumer) continue;
          if (
            consumer.inputs.some((inRef) => secondaryOutputs.has(inRef.name))
          ) {
            secondaryNeeded = true;
            break;
          }
        }
      }
      if (!secondaryNeeded) {
        kept.delete(id);
        changed = true;
      }
    }
  }

  return orderedDirtyIds.filter((id) => kept.has(id));
}

/**
 * Executes only the minimal dirty subgraph in topological order, staging outputs
 * and publishing them atomically only if every generator succeeds.
 *
 * @param options - DAG, generator instances, registry, and dirty triggers.
 * @returns Executed generator IDs and published resource names.
 */
export async function executeReplaySubgraph(
  options: ExecuteReplayOptions,
): Promise<ReplayExecutionResult> {
  const variants = resolveActiveVariantMap(options.dag, options.activeVariants);
  const orderedDirtyIds = computeDirtySubgraph(
    options.dag,
    options.dirtyTriggers,
    variants,
  );
  const stagedOutputs = new Map<string, unknown>();
  const executedGenerators: string[] = [];

  for (const id of orderedDirtyIds) {
    const generator = options.generators.get(id);
    if (!generator) {
      throw new Error(`Missing generator instance "${id}" during replay`);
    }
    await generator.run();
    executedGenerators.push(id);

    if (options.produceOutputs) {
      const vg = options.dag.manifestsById.get(id)?.variantGroup;
      const isPausedVariant = vg !== undefined && variants.get(vg.group) !== id;
      const outputs = options.produceOutputs(id);
      for (const [name, payload] of outputs.entries()) {
        if (isPausedVariant && name === vg.discriminant) {
          continue;
        }
        stagedOutputs.set(name, payload);
      }
    }
  }

  const publishedResources: string[] = [];
  for (const [name, payload] of stagedOutputs.entries()) {
    options.registry.publish(name, payload);
    publishedResources.push(name);
  }

  return {
    executedGenerators,
    publishedResources,
  };
}

/** Configuration for `ReplayScheduler`. */
export interface ReplaySchedulerOptions {
  readonly coalesceFrames?: number;
  readonly onReplay: (triggers: ReadonlySet<string>) => Promise<void>;
}

/**
 * Coalesces dirty triggers over a configurable frame window (default 10 frames)
 * and enforces a single in-flight GPU replay gate.
 */
export class ReplayScheduler {
  private readonly coalesceFrames: number;
  private readonly onReplay: (triggers: ReadonlySet<string>) => Promise<void>;
  private readonly pendingTriggers = new Set<string>();
  private framesSinceDirty = 0;
  private inFlight: Promise<void> | null = null;

  constructor(options: ReplaySchedulerOptions) {
    this.coalesceFrames = options.coalesceFrames ?? 10;
    this.onReplay = options.onReplay;
  }

  /**
   * Marks one or more model/parameter triggers dirty.
   *
   * @param triggers - Trigger identifiers to schedule.
   */
  markDirty(triggers: Iterable<string>): void {
    for (const trigger of triggers) {
      this.pendingTriggers.add(trigger);
    }
  }

  /**
   * Advances the scheduler by one frame and launches a replay once the
   * coalescing window is reached and no other replay is in flight.
   */
  async tickFrame(): Promise<void> {
    if (this.pendingTriggers.size === 0) {
      return;
    }
    this.framesSinceDirty += 1;
    if (this.framesSinceDirty < this.coalesceFrames) {
      return;
    }
    if (this.inFlight) {
      return;
    }
    await this.dispatchPending();
  }

  /**
   * Waits for any in-flight replay and drains any remaining dirty triggers.
   */
  async flush(): Promise<void> {
    if (this.inFlight) {
      await this.inFlight;
    }
    while (this.pendingTriggers.size > 0) {
      await this.dispatchPending();
    }
  }

  private async dispatchPending(): Promise<void> {
    const batch = new Set(this.pendingTriggers);
    this.pendingTriggers.clear();
    this.framesSinceDirty = 0;

    const run = (async () => {
      try {
        await this.onReplay(batch);
      } finally {
        this.inFlight = null;
      }
      if (
        this.pendingTriggers.size > 0 &&
        this.framesSinceDirty >= this.coalesceFrames
      ) {
        await this.dispatchPending();
      }
    })();

    this.inFlight = run;
    await run;
  }
}
