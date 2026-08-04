# Improvement Paths (Cone Pipeline & Benchmarks)

## TL;DR
- Canonical reports index: [`docs/reports/README.md`](README.md)
- This file is a contextual report (benchmark data, observations, technical notes).
- Actionable tickets are in [`docs/project/app-fluidity-rebuild-plan.md`](../project/app-fluidity-rebuild-plan.md) (Next Tickets).
- Do not add new action items here; keep them in the plan.

## Statut global

Toutes les pistes d'amélioration documentées ci-dessous ont été traitées dans le
plan (Next Tickets 1–4, tous livrés). Ce document est conservé comme rapport
contextuel historique; les performances actuelles se mesurent via les
benchmarks actifs (voir Validation Gates).

## Current State

| Benchmark | Dataset | Cities | Samples/Year | NeighborLimit | WebGL2 | WebGPU |
|---|---|---|---|---|---|---|
| cone pipeline | World_1M | 498 | 72 | 64 | 337ms | 462ms |
| phase2 synthetic perf | synthetic-5000 | 5000 | 360 | 100 | voir `benchmark/reports/phase2-synthetic-cone-performance.latest.md` | idem |

Les nombres de référence CPU (18821ms, 10301ms) ont été retirés avec la purge
du profil CPU (Lot U). Le rapport courant inclut désormais les temps GPU purs
(`EXT_disjoint_timer_query`) et la comparaison readback vs natif.

## Improvement Tracks (tous livrés — voir plan Ticket 4)

### 1. Reduce WebGPU raw-cone readback stalls — ✅ done

**Observation**: WebGPU `raw-dispatch-readback` = 171ms vs WebGL2 = 36ms (×4.7 slower).

**Résolution**: la production est entièrement native (`{ mode: 'native' }` pour
raw-cones, intersections et final-cones dans `src/lib/pipeline/cone/pipeline.ts`).
Le readback GPU→CPU ne survit que dans le benchmark, pour la validation.

### 2. Bind GPU buffers as native vertex buffers — ✅ done

**Résolution**: `buildNativeConeMeshDescriptors()` est le chemin par défaut
(`src/lib/application/app/cone-finalization.ts`, `mode: 'native'`). Le benchmark
perf enregistre la comparaison `Final cones (readback)` vs `Final cones (native)` :
~200ms économisés par year replay (readback évité + conversion CPU évitée).

### 3. Parallelize country & cone layer builds in syncViewport — ✅ done

**Résolution**: `syncViewport` et `applyReplayBoundary` dans
`src/lib/components/app/AppBabylonViewport.svelte` lancent les branches
pays/cônes/courbes en parallèle via `Promise.all` (plan Ticket 2).

### 4. Pre-warm Babylon scene + GPU pipeline before dataset load — ✅ done

**Résolution**: `prewarmConeGpuEngine()` dans `AppBabylonViewport.svelte`
précompile les 3 shaders cône (raw-cones, intersections, final-cones) en
fire-and-forget dès la création du moteur (`activateProfile` et
`ensureConeGpuEngine`). La compilation GLSL/WGSL est mise en cache par le
driver; les buffers réels sont recréés aux bonnes dimensions au premier dispatch.

### 5. Static-town post-pairwise observation — ✅ done

Le cœur pairwise GPU reste rapide; les étapes post-pairwise utilisent des flat
arrays réutilisés. `raw-cones` est figé à `MAX_CONE_LENGTH_METERS`;
`final-cones` possède l'uniform `coneLength` effectif. Les invariants de paire
restent GPU-residents pour la durée de vie du dataset. Voir le benchmark
`phase2-synthetic-cone-performance-benchmark.spec.ts` pour les mesures actuelles.

### 6. Shared annual edge sampling for curves and cones — ✅ closed (Lot Z)

Le modèle scientifique annuel construit les couples `(azimut, alpha)` à partir
des arêtes actives. Ce builder est partagé par les courbes et les cônes.

**Contrainte scientifique**
- Les arêtes évoluent dans le temps; il n'existe pas de topologie annuelle figée.
- `alphaRoad` reste l'alpha par défaut, mais chaque edge actif peut porter un alpha de transport distinct.
- Une arête nouvelle ou inactive doit apparaître/disparaître dans l'échantillonnage annuel.

→ Voir `docs/lots/lot-z-topology-atlas-neighbors-et-courbes.md` pour le détail du livrable.

### 7. GPU timestamp queries for accurate dispatch timing — ✅ done

**Résolution**: `EXT_disjoint_timer_query` intégré au benchmark perf
(`phase2-synthetic-cone-performance-benchmark.spec.ts`), colonnes `GPU raw`,
`GPU int`, `GPU fin` = temps GPU pur séparé du readback CPU. Non disponible en
headless (SwiftShader) — les colonnes affichent alors `-1`. WebGPU
(`GPUQuerySet` timestamp) non implémenté: indisponible en headless CI, rejeté
avec cette rationale.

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
- `npm run test:units` — 27 fichiers, 89 tests
- Benchmarks actifs (gated par `RUN_PHASE2_SYNTHETIC_BENCHMARK=1`) :
  - `tests/e2e/benchmarks/phase2-synthetic-cone-parity-benchmark.spec.ts`
  - `tests/e2e/benchmarks/phase2-synthetic-cone-performance-benchmark.spec.ts`
  - `tests/e2e/benchmarks/static-town-selection-benchmark.spec.ts`
  - `tests/e2e/benchmarks/curve-year-replay-benchmark.spec.ts`
- UV assertion: `maxUvError < 2e-5` for all GPU profiles
- Stage tolerances: raw ≤1m, ciseled ≤150m, distance ≤150m, metadata exact
- Cone e2e: `tests/e2e/app-cone-pipeline.spec.ts`, `tests/e2e/app-cone-events.spec.ts` pass

## Scripts

| Commande | Action |
|---|---|
| `npm test` | validate + test:units + test:e2e + benchmark:e2e |
| `npm run test:units` | vitest run tests/unit |
| `npm run test:e2e` | Playwright e2e (port 4173) |
| `npm run benchmark:e2e` | Playwright benchmarks (port 4174) |
| `npm run benchmark:phase2:parity` | benchmark parité cône synthétique |
| `npm run benchmark:phase2:performance` | benchmark perf cône synthétique |
| `npm run validate` | svelte-check |
