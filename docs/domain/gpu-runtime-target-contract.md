# GPU Runtime Target Contract

## Purpose

This document freezes the target GPU runtime contract for the cone and curve pipeline.

It replaces the historical dense pairwise interpretation with a GPU-native contract:

- dense `O(n^2)` work remains internal to `StaticTownPrecompute` construction;
- runtime outputs are reduced to the data actually consumed by downstream shaders;
- CPU references remain in `tests/` and benchmark fixtures only, using the same `native` / `readback` parity pattern as the other compute stages.

## Frozen Decisions

- `StaticTownPrecompute` is GPU-native at runtime.
- `distance` is not part of the runtime output contract.
- The static-town stage outputs city matrices, a nearest-neighbor atlas for cone intersections, and lookup tables; pairwise construction remains internal.
- The curve pipeline uses an edge-major annual contract, not a dense city-pair runtime contract.
- The annual alpha contract is `roadAlpha + terrestrialLinks + cityLinkRanges`.
- CPU parity is test-only and uses readback duplication, matching the rest of the compute stack.

## Scientific Formulas

- `getModelledSpeed(theta, speed, terrestrial)` returns the source speed for terrestrial modes.
- For aerial short links, `modelledSpeedKph = earthRadiusKm * theta * speed / 2000` when the link is under 2000 km.
- `speedRatio = (maxSpeedPerYear[year] * theta) / (2 * modelledSpeedKph)`.
- `theta` is preserved as the geometric angular invariant used by curves and annual alpha derivation.

## Conformity Note

- This runtime contract matches the scientific article and the local historical docs.
- The source of truth for alpha is the `maximumSpeed / ambientSpeed` relation.
- `speedRatio` is a derived quantity used by curve replay, not the primary physical parameter.
- `Road` remains the base terrestrial reference and must be clamped as needed during yearly construction.

## Target Architecture

### 1. Static Town GPU-Native Build

Inputs:

- prepared dataset;
- `sectorCount`;
- `neighborLimit`;
- transport network edges for the dataset;
- country boundary payload prepared upstream and injected into `tPays`.

Outputs:

- city matrices `NED -> ECEF`;
- nearest-neighbor atlas, capped at 100 neighbors per city;
- lookup tables for downstream dynamic and curve reconstruction;
- country-limit buffers consumed by `tPays`.

### 2. Annual Alpha Build

Inputs:

- `StaticTownPrecompute`;
- yearly transport speeds;
- yearly transport-network edge activity.

Outputs:

- `roadAlpha`;
- `terrestrialLinks` as interleaved `(azimuthRadians, alphaRadians)` pairs;
- `cityLinkRanges` as compact `vec2<u32>` ranges `(offset, count)` into `terrestrialLinks`.

### 3. Annual Curve Prerequisites

Inputs:

- merged scientific dataset;
- yearly timeline;
- `StaticTownPrecompute`;
- selected year.

Outputs:

- `curveEdgePairs`;
- `curveControlPointsEcef`;
- `thetaRadians`;
- `modelledSpeedKph`;
- `speedRatio`.

### 4. Cone Replay Chain

Inputs:

- `roadAlpha` and annual terrestrial link buffers;
- `rawConeRimEcef`;
- nearest-neighbor atlas;
- country-limit buffers.

Outputs:

- `raw-cones`;
- `tCones`;
- `finalConeGeometry`;
- `finalConeUvs`.

## Correspondence Table

| Target field | Current / source concept | Consumer | Runtime format | Parity mode |
| --- | --- | --- | --- | --- |
| `cityNed2EcefMatrices` | Static-town city transforms | raw-cones, cone-intersections, curve builders | `Float32Array` or native bindable buffer | `native` / `readback` |
| `neighborAtlas` (`overlapCandidates`, `overlapCandidateCounts`) | Top 100 nearest neighbors per city | cone-intersections | `Uint32Array` or native bindable buffer | `native` / `readback` |
 | `reducedPairAtlasLookup` | Lookup reconstructed from city matrices when needed | yearly dynamic/curve builders | compact GPU lookup buffer | `native` / `readback` |
 | `transportEdgePairInvariants` | Reconstructed pair invariants for dataset edges | dynamic-town, curve prerequisites | `Float32Array` or native bindable buffer | `native` / `readback` |
 | `transportEdgeCurveControlsEcef` | Reconstructed `[A, P, Q, B]` edge controls | annual curve prerequisites, final-curves | `Float32Array` or native bindable buffer | `native` / `readback` |
| `roadAlpha` | Annual terrestrial baseline alpha | raw-cones, dynamic-town | scalar / uniform | `native` / `readback` |
| `terrestrialLinks` | Annual compact terrestrial link pairs | raw-cones, dynamic-town | interleaved `Float32Array` | `native` / `readback` |
| `cityLinkRanges` | Annual per-city ranges into `terrestrialLinks` | raw-cones, dynamic-town | `Uint32Array` stride 2 | `native` / `readback` |
| `curveEdgePairs` | Annual active curve edges | final-curves | `Uint32Array` | `native` / `readback` |
| `curveControlPointsEcef` | Annual curve controls | final-curves | `Float32Array` | `native` / `readback` |
| `thetaRadians` | Curve geometry angle | final-curves | `Float32Array` | `native` / `readback` |
| `modelledSpeedKph` | Historical modeled transport speed | final-curves | `Float32Array` | `native` / `readback` |
| `speedRatio` | Historical curve speed ratio | final-curves | `Float32Array` | `native` / `readback` |
| `tPays` | Boundary raycast distances | final-cones | `Float32Array` | `native` / `readback` |
| `rawConeRimEcef` | Raw cone rim buffer | cone-intersections | native storage / texture or readback array | `native` / `readback` |
| `tCones` | Cone intersection scalar output | final-cones | `Float32Array` or native bindable buffer | `native` / `readback` |

## Ownership Rules

- Dense pairwise construction is internal only.
- The runtime owns only GPU-ready outputs.
- CPU oracles live in `tests/` and benchmark fixtures.
- Any new shader consumer must declare its required row in this table before implementation.
