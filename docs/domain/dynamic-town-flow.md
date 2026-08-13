# Dynamic Town Flow

## TL;DR
- Canonical domain index: [`docs/domain/README.md`](README.md)
- Dynamic-town owns the yearly cache and alpha source for cone replay.
- T1 formalizes its yearly alpha output as `annualConeAlphaDictionaryByYear`.

This document tracks the yearly dynamic-town cache from the static city
invariants to the yearly state reused by cones and curves.

## Flow Diagram

![Dynamic town flow](diagrams/runtime/dynamic-town-flow.svg)

## Stage Table

| Stage | Input | Output | Reference | WebGL2 | WebGPU | Notes |
| --- | --- | --- | --- | --- | --- | --- |
| Static town invariants | Stable city matrices, reduced edge atlas, scientific speeds | Year seed | Runtime precompute | No kernel | No kernel | The dynamic stage never rebuilds these invariants. |
| Dynamic town precompute | Static town invariants, selected year, `speedPerTranspModePerYear` | Year-keyed cache | Runtime precompute | WebGL2 phase 1 | WebGPU phase 1 | Produces `roadAlpha`, compact `terrestrialLinks`, and per-city `cityLinkRanges` (or internal offsets/counts before packing). |
| Year-keyed cache | Year data, dynamic buffers | Reusable yearly payload | Runtime cache | No kernel | No kernel | Canonical source for year-sensitive replay and the annual alpha dictionary inputs. |
| Raw cones precompute | Year-keyed cache, cone parameters | Raw cone buffers | Active runtime | Yes, via native shader path | Yes, via native shader path | The yearly cache is injected before the raw cone pass. |
| Final curves kernel | Year-keyed cache, projection pair, curve settings | Render-ready curve vertices | Active runtime | Yes, via native final-curves path | Yes, via native final-curves path | Curves can reuse the cache without rebuilding static town state. |
| Background warming | Spare runtime capacity | Warmed yearly entries | Reference only | No kernel | No kernel | Opportunistically populates future year entries. |

## Replay Rules

- Year change: replay `dynamic-town-precompute`, then downstream stages.
- Cache hit: inject the warmed yearly payload into the downstream replay.
- Cache miss: run the yearly precompute and warm the cache in background.

## Scientific Rewrite Notes

- `roadAlpha` is `alpha(Road, year)` and never comes from a city or population.
- Link alphas come from edge transport mode speeds and the historical alpha formula.
- Road speed is the minimum allowed terrestrial speed for a year: slower terrestrial modes are reported as errors and clamped to Road speed before alpha computation.
- When several terrestrial modes connect the same destination, keep the fastest speed, equivalently the minimum alpha. Implemented in `sortCityLinksByAzimuth` / `buildAnnualLinks` as a per-city dedup on equal azimuths (same destination ⇒ same azimuth) keeping the minimum alpha.
- The compact runtime payload is `roadAlpha + terrestrialLinks + cityLinkRanges`.
- **T1 dépendance :** le dictionnaire `annualConeAlphaDictionaryByYear` formalise ces données comme contrat nommé pour T2/T3. The runtime canonical form is the compact GPU-facing range buffer; internal offsets/counts are only a construction detail.
- **tPays** (boundary raycast) est un autre livrable T1 : `dispatchTpays()` + GPU + tests, consommé par l'étape 3 (final cones). Le boundary courant ne crée pas un événement distinct : il alimente `tPays` via la donnée chargée du dataset.
- Detailed checklist: [`docs/lots/scientific-dataset-enrichment-todolist.md`](../lots/scientific-dataset-enrichment-todolist.md).

## Files Involved

- [`src/lib/domain/precompute/dynamic-town.ts`](/home/abdou/workspace/shriveling_world_app-fluidity-rebuild/src/lib/domain/precompute/dynamic-town.ts)
- [`docs/domain/gpu-runtime-target-contract.md`](gpu-runtime-target-contract.md)
- [`docs/runtime/browser-gpu-runtime-stage-matrix.md`](../runtime/browser-gpu-runtime-stage-matrix.md)
- [`docs/runtime/dataset-change-to-render-runtime.md`](../runtime/dataset-change-to-render-runtime.md)
