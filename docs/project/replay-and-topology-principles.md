# Replay And Topology Principles

Canonical project overview: [`docs/project/app-fluidity-rebuild-plan.md`](app-fluidity-rebuild-plan.md). This file is an appendix for replay boundaries and topology rules.

## Goal
- Keep the compute runtime persistent.
- Replay only the earliest affected stage.
- Treat topology changes as rebuild boundaries, not as display-only refreshes.

## Rules
1. Dataset and profile changes reset the full runtime chain.
2. Year and projection changes reuse the persistent runtime and replay only the downstream stages they affect.
3. A topology change must replay from the stage where the stable contract changes, even if the visible output is still “the same layer”.
4. Display-only changes should not rebuild upstream invariants.
5. The replay coordinator emits a single `ComputeReplayBoundary` per interaction burst, and the viewport consumes that boundary once.

## Curve Decision
- Curve rebuilds use a year-keyed scientific prerequisite cache before `final-curves`.
- Preferred implementation is the hybrid inversion path: solve numerically for the control-point height starting from the closed-form height law used by `master`.
- Fallback implementation is the closed-form height law itself, kept as the safe path if the hybrid solver is too slow or too fragile.
- Dataset changes clear the yearly caches entirely; the cache key is the year map entry, not an embedded year field.

## Annual Cache Priority
- The annual cache manager behaves like the existing raw-cones cache.
- If the requested year is missing, the UI waits on that year specifically.
- That year is computed first.
- Remaining years are filled in the background after the requested year has been queued.
- The annual scanner stays shared; reducers stay GPU-backed and are implemented by refactoring the current cone and curve paths as much as possible.

## Annual Cache Shape
- Cone cache entry: `rawConeRimEcef: Float32Array`.
- Curve cache entry: `curveControlPointsEcef: Float32Array`.
- The cache key is the year map entry only.
- No `datasetKey` in the entry: dataset changes invalidate and rebuild the whole cache.
- No intermediate scientific fields in the runtime cache entry: they stay inside the reducer step.

## Replay Flow
1. Dataset or profile change resets the full runtime and clears the annual caches.
2. Year change requests the yearly cone and curve caches for that year.
3. If the year is missing, the requested year is queued first and the UI waits.
4. The shared annual scanner runs once for the requested year.
5. The GPU cone reducer runs and fills the cone cache entry.
6. The GPU curve reducer runs and fills the curve cache entry.
7. Remaining years are drained in the background without blocking the requested year.
8. `final-cones` and `final-curves` consume the cached buffers only.

## Cone Mapping
| Change | Minimal stage |
| --- | --- |
| dataset / profile | `ingestion` |
| year | `raw-cones-precompute` |
| projection | `final-cones-precompute` + downstream final layers |
| `neighborLimit` | `static-town-precompute` |
| `stabilityLimit` | `cone-intersections-precompute` |
| `angularPrecision` | `raw-cones-precompute` |
| `restrictionMode` | `final-cones-precompute` |
| cone visibility | `final-cones-precompute` |

## Practical Notes
- `stabilityLimit` is a topology boundary for the cone intersection stage.
- `neighborLimit` is a structural boundary because it changes the static neighborhood graph.
- The yearly `raw-cones` cache is an optimization inside the `raw-cones-precompute` boundary; it does not move the replay boundary itself.
- The viewport should consume replay boundaries explicitly instead of relying on reactive rebuild loops.
- When in doubt, replay from the earliest contract change and let downstream stages reuse cached inputs where possible.
