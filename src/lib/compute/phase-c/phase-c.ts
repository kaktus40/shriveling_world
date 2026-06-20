/**
 * Compatibility façade for the shared compute runtime helpers.
 *
 * The actual runtime helpers now live in `src/lib/compute/runtime/` so the
 * naming reflects the shared responsibility instead of the migration phase.
 */
export * from '../runtime/double-buffer';
export * from '../runtime/worker-runtime';
export * from '../runtime/types';
