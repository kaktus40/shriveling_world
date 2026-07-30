# Lot S — Scientific Dataset Enrichment Rewrite Checklist

> **Note** : Ce document est la checklist historique du lot S. Les tickets actionnables sont dans [`docs/project/app-fluidity-rebuild-plan.md`](../project/app-fluidity-rebuild-plan.md#next-tickets). Les items ci-dessous non cochés appartiennent au périmètre du lot S et sont soit en cours, soit à réévaluer dans le plan.

## Goal

Restore the `master` / `toBabylon` scientific dataset enrichment path and remove the current population-derived alpha shortcut.

The migration must preserve the scientific formulas used by the historical branches while keeping the validation path, WebGL2, and WebGPU implementations explicit.

## S0 — Dataset File Contract

- [ ] Detect `cities` files by required columns: `cityCode`, `latitude`, `longitude`, `radius`.
- [ ] Detect `transportModeSpeeds` files by required columns: `transportModeCode`, `year`, `speedKPH`.
- [ ] Detect `transportModes` files by required columns: `code`, `name`, `terrestrial`.
- [ ] Detect `transportNetwork` files by required columns: `transportModeCode`, `cityCodeDes`, `cityCodeOri`.
- [ ] Ensure the dataset generator persists `eYearBegin` and `eYearEnd` in the transport network file.
- [ ] Detect `populations` files by required column: `cityCode`.
- [ ] Detect additional city enrichment CSV files by required column: `cityCode`.
- [ ] Preserve additional city files under namespaced city extra properties.
- [ ] Emit a dataset validation report for found files, missing files, missing columns, skipped rows, and enrichment files.
- [ ] Remove the population-to-alpha path from scientific dataset loading.

Expected tests:

- [ ] File type detection succeeds with only the historical minimum columns.
- [ ] Missing mandatory scientific files fail with explicit diagnostics.
- [ ] A dataset without a `Road` transport mode fails with explicit diagnostics.
- [ ] Additional `cityCode` files enrich cities without changing cone formulas.
- [ ] No public scientific type contains `yearlyRoadAlphaDegrees` or population-derived alpha fields.

## S1 — Relational Merge

- [ ] Merge `transportModes` with `transportModeSpeeds` into `speedTab`.
- [ ] Identify `roadCode` from transport mode `name === 'Road'`.
- [ ] Merge `cities` with `populations`.
- [ ] Merge `cities` with additional city enrichment tables.
- [ ] Attach city metadata to `transportNetwork` endpoints.
- [ ] Drop network edges whose origin or destination city is absent.
- [ ] Build `inEdges`, `outEdges`, then `city.edges`.
- [ ] Preserve `transportModeCode`, `eYearBegin`, and `eYearEnd` on edges.

Expected tests:

- [ ] `speedTab` is attached to every transport mode with matching speed rows.
- [ ] `roadCode` resolves to the historical `Road` mode.
- [ ] Invalid edges are removed deterministically.
- [ ] Every city has the expected incident edge list.
- [ ] Extra city properties do not collide across source files.

## S2 — Span, Speed, And Alpha Formula

- [ ] Compute each mode `minSYear` and `maxSYear` from `speedTab`.
- [ ] Compute each mode `minEYear` and `maxEYear` from `transportNetwork`.
- [ ] Compute `yearBegin = max(minSYear, minEYear)`.
- [ ] Compute `yearEnd = min(maxSYear, maxEYear)`.
- [ ] Compute global span from non-`Road` modes, then bound it by `Road`.
- [ ] Interpolate yearly speeds with the historical extrapolating interpolation behavior.
- [ ] Compute `maxSpeedPerYear` from all active modes.
- [ ] Implement one canonical `computeTransportAlpha(maxSpeed, speed)` function.
- [ ] Use `alpha = atan(sqrt((maxSpeed / speed) ** 2 - 1))` for all modes.
- [ ] Compute `terrestrialMinAlphaPerYear` as the minimum terrestrial alpha per year.

Expected tests:

- [ ] Span matches a fixture derived from `toBabylon` / `master` rules.
- [ ] Interpolated speed values match historical behavior.
- [ ] `maxSpeedPerYear` is global and annual.
- [ ] `computeTransportAlpha` matches known numeric cases.
- [ ] Higher speed produces lower alpha.
- [ ] Population values never influence alpha.

## S3 — Static Town Reference Path

- [x] Implement/keep a complete validation path for static town precompute.
- [x] Compute `cityNed2EcefMatrices` on the validation path.
- [x] Compute full city A x city B invariants on the validation path.
- [x] Compute `azimuthAB`, `azimuthBA`, `theta`, and `halfTheta`.
- [x] Compute curve midpoint, point P, and point Q for each ordered pair.
- [x] Produce `cityPairCurveControlsEcef` for curve generation.
- [x] Select sector-based `neighborLimit` candidates on the validation path.
- [x] Produce `overlapCandidates` and `overlapCandidateCounts`.

Expected tests:

- [x] NED bases are orthonormal within tolerance.
- [x] City summit ECEF coordinates match spherical conversion.
- [x] Pair `theta` is symmetric.
- [x] Azimuths are directional and ordered-pair specific.
- [x] Midpoint, P, and Q lie on the great circle within tolerance.
- [x] Neighbor selection is stable and sorted by azimuth.

## S4 — Static Town GPU Acceleration

- [x] Add WebGPU static-town kernels for `cityNed2EcefMatrices`.
- [x] Add WebGL2 static-town transform/texture path where practical.
- [x] Prefer one matrix buffer: `Float32Array(cityCount * 16)`.
- [x] Add GPU pair-matrix computation for city A x city B invariants.
- [x] Add GPU computation of curve midpoint, P, Q, and theta.
- [x] Keep reference top-k neighbor selection for WebGL2.
- [x] Keep reference top-k neighbor selection for WebGPU phase 1.
- [x] Track WebGPU top-k neighbor selection as a later optimization only.

Expected tests:

- [x] WebGPU static-town matrices match the validation path within Float32 tolerance.
- [ ] WebGL2 static-town outputs match the validation path where implemented.
- [x] GPU pair invariants match the validation path.
- [x] GPU curve controls match the validation path.
- [x] WebGL2 path does not depend on fragile multi-pass GPU top-k selection.

## S5 — Dynamic Town Scientific Cache

- [x] Compute yearly `roadAlpha` from `speedPerTranspModePerYear[roadCode]`.
- [x] Never compute `roadAlpha` from a city, population, or first alpha entry.
- [x] Iterate active edges by `eYearBegin` / `eYearEnd`.
- [x] Use only terrestrial modes for cone deformation.
- [x] Emit both directions for each active undirected network edge.
- [x] Read link azimuth from `cityPairInvariants`.
- [x] Read link alpha from the edge transport mode yearly alpha.
- [x] For multiple terrestrial modes to the same destination, keep the fastest speed.
- [x] Equivalently, keep the minimum alpha for that destination.
- [x] Report terrestrial speeds below Road as errors and clamp them to Road speed before alpha computation.
- [x] Sort each city link list by azimuth.
- [x] Build compact `terrestrialLinks` as interleaved `(azimuth, alpha)` pairs.
- [x] Build compact `cityLinkOffsets` / `cityLinkCounts` per city, then pack them into `cityLinkRanges` with `count = 0` when empty.

Expected tests:

- [x] `roadAlpha` equals the yearly alpha of the historical `Road` mode.
- [x] Link alpha equals the yearly alpha of the edge transport mode.
- [x] Inactive edges do not affect a year.
- [x] Non-terrestrial modes do not deform cones.
- [x] Multi-mode same-destination links keep max speed / min alpha.
- [x] `terrestrialLinks` and `cityLinkRanges` match the compact buffer contracts.

## S6 — Raw Cones Reference/WebGL2/WebGPU

- [x] Keep reference raw-cones as the profile-specific implementation.
- [x] Feed raw cones with `roadAlpha`, `cityLinkRanges`, and `terrestrialLinks`.
- [x] Use circular `mod` interpolation around 0 / 2 PI.
- [x] Apply attenuation fallback to `roadAlpha`.
- [x] Generate local NED rim points with historical formula.
- [x] Transform local NED rim points through `cityNed2EcefMatrices`.
- [x] Keep WebGL2 and WebGPU shader inputs aligned with the compact scientific buffers.

Expected tests:

- [x] Reference/WebGL2/WebGPU raw cone alpha samples match within tolerance.
- [x] Circular interpolation is correct at the 0 / 2 PI seam.
- [x] A city with no links uses `roadAlpha` for every direction.
- [x] Raw cone rim points are non-degenerate when `alpha > 0`.
- [x] Raw cone apex remains the city summit and is not duplicated in the rim buffer.

## S7 — Curves Scientific Prerequisites

- [x] Use `cityPairCurveControlsEcef` for curve control geometry.
- [x] Preserve `A`, `P`, `Q`, `B`, and `theta` for every curve edge.
- [x] Restore `getModelledSpeed(theta, speed, terrestrial)`.
- [x] For terrestrial modes, `getModelledSpeed` returns the mode speed.
- [x] For aerial short links, apply the 2000 km threshold formula.
- [x] Compute historical `speedRatio = (maxSpeedPerYear[year] * theta) / (2 * modelledSpeed)`.
- [x] Respect edge active years for curve generation.

Expected tests:

- [x] Terrestrial modelled speed equals source speed.
- [x] Aerial short-link modelled speed follows the threshold formula.
- [x] `speedRatio` matches historical numeric fixtures.
- [x] P/Q are used in the correct direction for A -> B and B -> A.

## S8 — Documentation, Fixtures, And Acceptance

- [x] Update dataset-to-render flow documentation.
- [x] Update static-town and dynamic-town flow documentation.
- [x] Update cone pipeline documentation.
- [x] Update benchmarks and e2e coverage for scientific preparation stages.
- [x] Keep this checklist current as implementation progresses.
- [x] Add a small historical-format fixture for numeric non-regression.
- [x] Snapshot `roadCode`, `span`, `maxSpeedPerYear`, `roadAlpha`, `terrestrialLinks`, `cityLinkOffsets`, `cityLinkCounts`, and `cityLinkRanges`.
- [x] Run `npm run validate`.
- [x] Run `npm run test:units`.
- [x] Run cone benchmark after GPU implementation lots.

Acceptance criteria:

- [x] The population-derived alpha path is deleted.
- [x] The scientific formula is the only source of transport alpha.
- [x] Reference path works as a complete scientific backend.
- [x] WebGL2/WebGPU outputs are validated against the validation path.
- [x] Raw cone rendering uses the compact `toBabylon` data model.

**Note T1 :** Le dictionnaire `annualConeAlphaDictionaryByYear` est implémenté (type + builder + tests). `DynamicTownPrecompute` conserve ses champs internes `cityLinkOffsets`/`cityLinkCounts` séparés ; le contrat de sortie du dictionnaire les entrelace en `cityLinkRanges` (Uint32Array stride 2, single GPU binding) avec `terrestrialLinks` comme buffer compact global.
