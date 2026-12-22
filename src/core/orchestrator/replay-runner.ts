/**
 * Sequential topological execution of a dirty generator subgraph.
 * Generators emit output handles into a transient staging record; the caller
 * commits staging atomically only if every generator in the plan succeeds.
 */
import type { Generator } from "./generator";

/** Parameters for one replay execution pass. */
export interface ReplayRunConfig {
  readonly plan: readonly string[];
  readonly generators: ReadonlyMap<string, Generator>;
  readonly staging: Record<string, unknown>;
}

/**
 * Runs generators in topological order and returns the IDs that executed
 * successfully. Throws the first generator error so the caller can discard
 * staging and keep the previously published outputs.
 */
export async function executeReplaySubgraph(
  config: ReplayRunConfig,
): Promise<readonly string[]> {
  const executed: string[] = [];
  for (const id of config.plan) {
    const generator = config.generators.get(id);
    if (!generator) {
      throw new Error(`No implementation registered for generator ${id}`);
    }
    await generator.run();
    executed.push(id);
  }
  return executed;
}
