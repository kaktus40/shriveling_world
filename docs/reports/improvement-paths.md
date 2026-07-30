# Improvement Paths (Cone Pipeline & Benchmarks)

## TL;DR
- Canonical reports index: [`docs/reports/README.md`](README.md)
- Current focus: cone pipeline throughput, readback stalls, and app-level benchmark splits.
- Keep this file as a living backlog, not as a second source of truth for the lot order.

## Current State

| Benchmark | Dataset | Cities | Samples/Year | NeighborLimit | Reference | WebGL2 | WebGPU |
|---|---|---|---|---|---|---|---|---|
| cone (pipeline) | World_1M | 498 | 72 | 64 | 18821ms | 337ms | 462ms |
| intersection (algo) | World_1M | 498 | 72 | 64 | 10301ms (reference) | — | — |
| app profile | World_1M | 498 | default | default | 311ms | 14431ms* | 16796ms* |

*includes Babylon scene init, country & city layers, dataset loading.

GPU acceleration ratio: **×53–56 vs reference** on the cone pipeline.

## Target Dataset

Projected for production: **5000 cities, 360 rays/city (1° precision), neighborLimit up to 100–128**.

Scaling estimate for intersections on target:
- **Reference path**: ~6.6 min/year → ~33 min/5 years (×100 workload)
- **WebGL2 combined**: ~2–3s/year → ~10–15s/5 years (near-linear scaling)
- **Production GPU**: le pipeline `final-cones` WebGL2/WebGPU est ~100× plus rapide que la reference sur le jeu de benchmark cible.

## Improvement Tracks

### 1. Reduce WebGPU raw-cone readback stalls

**Observation**: WebGPU `raw-dispatch-readback` = 171ms vs WebGL2 = 36ms (×4.7 slower). WebGPU reads back 4 output buffers individually (rim, normal, face flags, edge flags).

**Proposal**: Keep reducing raw-cone readback stalls where possible. The current code already has separate raw-cones and intersections passes; any future fusion would be an optimisation, not the baseline.

**Expected**: raw + intersections readback drops from 171+52 = 223ms to ~50ms (combined dispatch + single readback). **Net gain: ~170ms per year**.

### 2. Bind GPU buffers as native vertex buffers

**Observation**: `buildConeMeshDescriptors()` converts GPU Float32Array → JS arrays → Babylon mesh position/uv arrays. Adds CPU allocation, GC pressure, and serialization.

**Proposal**: Bind WebGPU `StorageBuffer` / WebGL2 TF buffer directly as Babylon `VertexBuffer` (as already done for country layer `bindableBuffer`).

**Expected**: Eliminates ~5–15ms CPU conversion per year replay; reduces GC pause variance.

**Status**: Already prototyped for country layer (`NativeBuffer` path). Needs cone-specific VertexBuffer layout match.

### 3. Parallelize country & cone layer builds in syncViewport

**Observation**: `syncViewport` awaits `buildOrRefreshCountryLayer()` → `createCityArtifacts()` → `buildOrRefreshConeLayer()` sequentially. On `forceRebuild = false`, country and cone are independent.

**Proposal**: When not a force-rebuild, run country & cone layer builds concurrently with `Promise.all`.

**Expected**: Shaves country projection replay time off the cone measurement. Current combined time = max(country, cone) ≈ country time.

### 4. Pre-warm Babylon scene + GPU pipeline before dataset load

**Observation**: `dataset-load` in the app profile benchmark takes 3–4s for WebGL2/WebGPU (vs 302ms CPU). Most of this is first Babylon scene creation + first GPU compute dispatch (shader compilation, TF pipeline compilation).

**Proposal**: 
- On page load, immediately create a minimal scene + compile cone TF shaders in background.
- Already partially done via `warmSecondaryProfile()` for engine creation, but not for cone TF.

**Expected**: Reduce dataset-load from ~4s to ~1s (only data parsing, no compilation overhead).

### 5. Static-town post-pairwise optimization

Le cœur pairwise GPU doit rester rapide. Le travail d'optimisation cible les
étapes qui suivent la génération des candidats pairwise et des invariants
pairwise: sélection finale, compactage et préparation des buffers consommés par
le reste du pipeline.

**Sous-tâches**
- Mesurer séparément le temps pairwise GPU, le readback et la sélection finale
  des voisins pour isoler le vrai coût du post-pairwise.
- Réduire les allocations et copies sur la phase de compactage `overlapCandidates`
  / `overlapCandidateCounts`, en gardant la garantie
  `min(neighborLimit, cityCount - 1)`.
- Évaluer si la sélection `remainingSlots` doit rester CPU, devenir incrémentale,
  ou être déplacée sur GPU selon le coût observé sur 5000 villes.

**Status**: the assembly path now uses reused flat arrays instead of per-candidate objects.

**Tracker note**: `raw-cones` stays fixed to the maximum allowed `coneLength`; `final-cones` owns the effective `coneLength` uniform. `cityMatrices` and pair invariants remain GPU-resident for the dataset lifetime. Audit and keep additional event-stable invariants on GPU when they can survive year/projection/restriction changes.

**Next candidates**: keep the annual raw-rim cache GPU-ready, avoid CPU repacking on replay, and maintain any invariant buffers that remain valid across year/restriction/projection changes.

**Resultat actuel** (498 cities, 72 samples, neighborLimit 64) : reference ~10s/yr.

### 6. Shared annual edge sampling for curves and cones

Le modèle scientifique annuel doit construire, pour une année donnée, les couples `(azimut, alpha)` à partir des arêtes actives de cette année. Ce builder doit être partagé par les courbes et les cônes.

**Status**: les invariants de courbe statiques et le module partagé de sampling annuel ont été posés côté domaine; les consommateurs runtime et le benchmark annuel courbes sont branchés.

**Contrainte scientifique**
- Les arêtes évoluent dans le temps; il n'existe pas de topologie annuelle figée.
- `alphaRoad` reste l'alpha par défaut, mais chaque edge actif peut porter un alpha de transport distinct.
- Une arête nouvelle ou inactive doit apparaître/disparaître dans l'échantillonnage annuel.

**Sous-tâches**
- Introduire une fonction commune de construction des échantillons annuels `(azimuth, alpha)` par ville.
- Faire produire à cette fonction un buffer compact consommable par les courbes et les cônes.
- Reprendre les invariants statiques pour identifier d'abord tous les couples de villes réellement employés par le dataset étudié, plutôt que supposer un sous-ensemble fixe à l'avance.
- Garder les matrices villes GPU-resident et ne pas déplacer leur calcul sur CPU.
- Benchmarker les replays annuels des courbes via `npm run benchmark:curve-year-replay`.

**Note de cadrage**
- Cette optimisation doit être prise en compte avant toute nouvelle tentative de cache structurel des raw-cones ou de mutualisation courbes/cônes.
- Le cache raw-cones reste CPU-side; le GPU calcule, le CPU conserve le résultat readback par année.

### 7. GPU timestamp queries for accurate dispatch timing

**Observation**: Current WebGPU readback timing includes both GPU dispatch and buffer readback overhead. WebGL2 TF timing similarly includes download. Cannot distinguish pure compute time from transfer.

**Proposal**: Use `GPUQuerySet` with timestamp queries on WebGPU, `gl.getQueryObject` with `GL_TIME_ELAPSED_EXT` on WebGL2 (if available).

**Expected**: Clean separation of compute vs readback in benchmark reports. Helps focus optimization effort.

## Neighbor Limit Range

| Configuration | Neighbor limit | Rationale |
|---|---|---|
| Minimum viable | 36 | 1 neighbor per 10° sector → ~1 check/10° |
| Current benchmark | 64 | ~1 neighbor per 5.6° sector |
| Dense urban | 100 | ~1 neighbor per 3.6° sector |
| Maximum | 128+ | 2+ neighbors per 3.6° sector (overlapping cities) |

Neighbor limit 36 ensures at least one neighboring city is found per sector even in sparse networks. 100–128 covers dense clusters where multiple cities overlap the same cone sector.

## Validation Gates

All improvements must pass:
- `npm run validate` — 0 errors, 0 warnings
- `npm run test:units` — 67/67 unit tests pass
- `npm run benchmark:e2e` — 4 benchmarks pass (app-profile, cone, cone-intersection, cone-intersection-scaling)
- UV assertion: `maxUvError < 2e-5` for all GPU profiles
- Stage tolerances: raw ≤1m, ciseled ≤150m, distance ≤150m, metadata exact
- Cone e2e: `tests/e2e/app-cone-pipeline.spec.ts` passes

## Scripts

| Commande | Action |
|---|---|
| `npm test` | validate + test:units + test:e2e + benchmark:e2e |
| `npm run test:units` | vitest run tests/unit (67 tests) |
| `npm run test:e2e` | Playwright e2e (port 4173) |
| `npm run benchmark:e2e` | Playwright benchmarks (port 4174, 3 projets navigateur) |
| `npm run validate` | svelte-check |
