# Replay And Topology Principles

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
