# Lot AA — Timers GPU honnêtes + performance backend WebGPU

## TL;DR
- Mesurer le **vrai temps GPU** des dispatches des deux côtés (WebGPU et WebGL2), puis accélérer le backend WebGPU.
- État au 2026-08-09 : benchmarks de référence **passés** (parity 20/20 `maxAbs=0.000e+0`, mismatches=0), bug bindings raw-cones corrigé, **102/102** unit tests, `svelte-check` 0 erreur / 0 warning. B4 (cache fusionné) et B2 (textures limitées) **implémentés en code** (production `pipeline.ts` consomme `setupFusedConesCache`), mais cases non cochées dans ce lot. **A2 livré** (timers GPU WebGL2 réels via `EXT_disjoint_timer_query_webgl2`). A1 partiellement livré (instrumentation + harness Chromium) : timestamps nuls sur cette machine (Dawn ET wgpu), à valider ailleurs.
- Bloquant connu hors lot : e2e app sous xvfb → V8 OOM pré-existant (~4,5 GB/renderer sur World_1M) ; benchmarks + unit OK.

## Checklist du lot
- [x] Fix bindings raw-cones `webgpu-cone.ts` (lignes 329-330) = manifest 3/4 = WGSL `@binding(3)`/`@binding(4)` — `validate-shaders.ts` OK, build OK
- [x] Unit tests réécrits (cone-pipeline.test.ts) — 102/102
- [x] Benchmarks parity + performance relancés sur DISPLAY=:0 (sans xvfb) — passés, rapports à jour
- [x] **B4 (prioritaire, redéfini)** — **fait en code** : fusion **calcul Alpha + raw-cones + intersections** en cache annualisé `vec4<f32>` (xyz = rim, w = tCone) consommé par final-cones ; Alpha par **liens triés + binary search** dans le kernel (`raw-cones/webgpu.wgsl:66`), tables prev/next supprimées (vérifié par `tests/unit/compute/raw-cones-lookup.test.ts`) ; cache fusionné **WebGPU et WebGL2** (`setupFusedConesCache` dans `annual-cache-manager.ts`, `dispatchFusedCones` dans les 3 backends) ; `pipeline.ts` n'appelle plus `dispatchConeIntersections` par render. Reste : référence CPU de test + **parité sur la sortie fusionnée uniquement** (CPU/WebGL2/WebGPU) en validation finale ; chemins legacy `setupRawConesCache`/`dispatchRawCones`/`dispatchConeIntersections` encore présents dans les backends (à purger en nettoyage).
- [x] **B2** — **fait en code** : WGSL — textures 2D (`textureLoad`) limitées à `city_matrices`, `overlap_candidates`, `overlap_candidate_counts`, `t_pays` ; `raw_rim`/`t_cones` **ne passent pas par texture** (fusionnés dans `fused_cones` storage vec4 lu par final-cones).
- [ ] **A1 (partiel)** : WebGPU `timestamp-query` — mesure par dispatch **implémentée dans `WebGpuConeGpuEngine`** (`dispatchFusedCones`/`dispatchFinalCones`, `gpuTimingsMs` via `gpuTimeInFrame.counter._current`) + harness Chromium (`enableGPUTimingMeasurements`, gated `DEBUG_PHASE2_WEBGPU_TIMING=1`). L'instrumentation utilise l'API moderne `timestampWrites` (descripteur de pass) + `resolveQuerySet` → buffer `QUERY_RESOLVE` → `copyBufferToBuffer` → `MAP_READ`. **Constat empirique (2026-08-09)** : les timestamps sont **nuls partout sur cette machine** — Deno 2.9.5/wgpu-core Vulkan (NVIDIA RTX 5060 + iGPU Intel, 8 patterns) **et** Chromium 151.0.7922.108/Dawn (probe raw : `requestDevice({requiredFeatures:['timestamp-query']})` OK, `adapter.info` = nvidia/blackwell, mais ticks `[0,0]` ; SwiftShader GL et Vulkan idem 0 ; Babylon `gpuTimeInFrame.counter._current` = 0). La feature est exposée (`--enable-unsafe-webgpu` + `WebGPUDeveloperFeatures` dans `--enable-features`) mais n'écrit aucun tick → colonnes webgpu du rapport à `-1`. **Reste** :
  - re-tester sur une machine où les timestamps fonctionnent (`DEBUG_PHASE2_WEBGPU_TIMING=1`) ;
  - ou upgrade Deno si un fix wgpu-core est dispo (non vérifié).
- [x] **A2** : WebGL2 — `EXT_disjoint_timer_query` (WebGL1) indisponible, mais **`EXT_disjoint_timer_query_webgl2` est disponible** (probe : `timerExt2=true`, `hasTimerExtensions=["EXT_disjoint_timer_query_webgl2"]`) → `measureGpuTime` dual-API dans le harness (WebGL2 core : `gl.createQuery`/`gl.beginQuery(ext.TIME_ELAPSED_EXT)`/`gl.endQuery`/`gl.getQueryParameter(q, gl.QUERY_RESULT)` ; WebGL1 : `createQueryEXT`/`beginQueryEXT`/`getQueryObjectEXT`). **Valeurs réelles dans les rapports** : webgl2 GPU fused ≈ 44–74 ms, GPU fin ≈ 195–278 ms.
- [ ] **B3** : cache des bind groups WebGPU (ne rebinder que ce qui change)
- [ ] Purger les chemins legacy raw-cones/intersections (interface `ConeGpuEngine`, `setupRawConesCache` `annual-cache-manager.ts:114`) si non utilisés
- [ ] Validation finale : `validate-shaders`, build, unit, re-run parity (sortie fusionnée bit-à-bit CPU/WebGL2/WebGPU) + performance sur DISPLAY=:0
- [ ] Vérifier A1 sur une machine aux timestamps fonctionnels (`DEBUG_PHASE2_WEBGPU_TIMING=1`), puis cocher A1

## Notes d'analyse (benchmark 5 000 villes / 175 065 edges)
- Kernels WebGPU/WebGL2 quasi identiques (mêmes boucles) ; l'écart de temps vient de l'exécution :
  - WebGL2 : `gl.drawArrays` asynchrone → le wall-clock CPU sous-estime le temps GPU.
  - WebGPU : `await onSubmittedWorkDone()` après chaque submit → le wall-clock mesure réellement le GPU.
- **Probe GPU natif (2026-08-06)** : `EXT_disjoint_timer_query` = false ; `navigator.gpu` + `timestamp-query` = **supported**. **Probe complémentaire (2026-08-09)** : `EXT_disjoint_timer_query_webgl2` = **true** → c'est l'extension WebGL2 à utiliser (API core `gl.beginQuery`/`gl.getQueryParameter`, constantes `gl.QUERY_RESULT`/`gl.QUERY_RESULT_AVAILABLE`).
- Babylon : 1 `submit` par `dispatch()` (`computeShader.pure.js:346`) ; bind group recréé à chaque `setStorageBuffer()` (`webgpuComputeContext.js:139,152-157`).
- **Constat (2026-08-09)** : sur NVIDIA Blackwell, `enableGPUTimingMeasurements=true` fait exploser le temps webgpu (fused ~3,0–3,6 s au lieu de ~3 s wall hors timing — en fait ~identique) : le profil webgpu fused ≈ 3 s vs webgl2 ≈ 80 ms.
- **VERDICT (2026-08-09, mesure native vs readback à 5 000 villes / 1,8 M rayons)** : le gap est **entièrement le readback**, pas le compute. Dispatch native **synchronisé** (`waitForGpuQueue` webgpu / `gl.finish` webgl2) : **webgpu fused = 3 ms vs webgl2 = 4 ms** → compute égal, voire webgpu plus rapide. Le readback webgpu (`StorageBuffer.read` → `copyBufferToBuffer` 28,8 Mo + `mapAsync`, via Babylon `webgpuEngine.pure.js:3222`) coûte **4 412 ms** vs **92 ms** en webgl2 (`readPixels`) — strictement **linéaire ~155 ns/octet** (55 ms à 288 Ko, 138 ms à 864 Ko, 4 412 ms à 28,8 Mo), soit ~48× plus lent que webgl2. **Conclusion : en production (`mode: 'native'`, sans readback), l'écart disparaît** ; webgpu est au niveau de webgl2, voire meilleur. Le readback webgpu pathologique est un artifact du bench (mode readback utilisé seulement pour validation/parity), pas un chemin de production — à documenter comme limite du bench.
- Device WebGPU sans `timestamp-query` (`engine-factory.ts:33-37` désormais `enableAllFeatures: true`) ; contexte WebGL2 avec `EXT_disjoint_timer_query_webgl2` disponible.
- `raw-cones/webgpu.wgsl` écrit 1 `vec4` **par rayon** dans `raw_rim_ecef` (binding 5) ; intersections WGSL a `t_cones: array<f32>` (binding 5) ; final-cones WebGL2 consomme `u_rawRimEcef` + `a_tPays` + `a_tCones`.
- Instrumentation : colonnes GPU du rapport via `gt.rawConesGpuMs`/`gt.intersectionsGpuMs`/`gt.finalConesGpuMs` (`tests/helpers/phase2-synthetic-cone.ts`) ; actuellement `-1` partout.

## Plan B4 (révisé 2026-08-06, décisions utilisateur) — fusion calcul Alpha + raw-cones + intersections
- Cible : cache annualisé d'**un seul buffer** `Float32Array(cityCount × azimuthSampleCount × 4)` → `vec4<f32>` par rayon : **xyz = rim ECEF, w = tCone**. final-cones consomme ce buffer + `t_pays` + `city_matrices` ; plus de buffers `raw_rim`/`t_cones` séparés au niveau pipeline. **Le cache fusionné s'applique aux deux backends (WebGPU ET WebGL2).**
- Chaîne GPU annuelle (dans le compute du cache, remplace `setupRawConesCache` 112-142) :
  1. **Passe A — calcul Alpha + raw-cones fusionnés** : alpha par rayon calculé **dans le kernel** (liens triés + binary search, plus de tables prev/next CPU) puis rim ; écrit **xyz** du buffer fusionné (w = sentinelle).
  2. **Passe B — intersections** : lit xyz (rim) du buffer fusionné et écrit **w (tCone) en place** → buffer `storage, read_write`. Le rim intermédiaire ne sort plus séparément.
- **Dépendance de données** : un rayon lit le rim des villes **voisines** écrit dans la même passe → aucun ordre inter-invocations en compute → **impossible en une seule passe**. Fusion = 2 passes GPU partageant le buffer fusionné ; le gain est l'annualisation (naviguer entre années déjà calculées = 0 dispatch alpha/raw/intersections, seulement t_pays + final-cones par render).
- **Calcul Alpha — « Liens triés + binary search »** : voir section dédiée ci-dessous.
- **Parité (décision)** : les tests et benchmarks de parité portent sur **la sortie de la fusion uniquement** — `rim_ecef` (xyz) avec `tCone` (w) — comparée entre **CPU (référence de test), WebGL2 et WebGPU**. Les résultats intermédiaires (alpha seul, raw_rim seul, tCone seul, compteurs de faces, tables de liaison) ne sont **plus comparés** ni dans les benchmarks ni dans les tests.
- **Interface** : `ConeGpuEngine.prepareFusedCones` + `dispatchFusedCones` (ou dispatch alpha+raw → fused puis intersections → fused sur le buffer partagé) ; nouveau `ConeGpuFusedConesOutput` ; `dispatchFinalCones` accepte le fused output ; `AnnualCacheManager.setupRawConesCache` → cache fused ; `pipeline.ts` (computeConesGeometry 43-52) n'appelle plus `dispatchConeIntersections` par render.
- **Référence CPU de test** : réintroduire une implémentation CPU (tests uniquement, pas de profil runtime) du même algorithme — alpha par liens triés + binary search, rim, puis intersections → produit le même vec4 fusionné pour les tests de parité (Lot U avait retiré le mode CPU de référence du runtime ; ici c'est un support de test, pas un chemin de production).

## Calcul Alpha — « Liens triés + binary search » (B4)
### Algorithme actuel
1. **CPU par année** : `computeLinkLookupTables` (`dynamic-town-lookups.ts:10`) construit `cityPrevLinkIndexBySample`/`cityNextLinkIndexBySample` — pour chaque (ville, rayon) il **rescane tous les liens** de la ville (`for localLinkIndex < linkCount`) pour trouver le lien précédent/suivant en distance angulaire → **O(cityCount × azimuthSampleCount × liensParVille)**, mesuré dans `alphaPrecomputeMs`.
2. **GPU** : `select_cone_alpha` (`raw-cones/webgpu.wgsl:56`, `webgl2.frag:59`) lit les tables prev/next par lookup indexé (O(1)), puis lit l'azimut des deux liens bornes et interpole (smoothstep + atténuation).
### Nouvel algorithme
1. **CPU par année (léger)** : trier les liens de chaque ville par azimut → **O(liensParVille × log(liensParVille)) par ville** (au lieu d'un produit avec azimuthSampleCount). Le tri produit le même tableau `city_links` mais **trié par azimut par ville** (bornes de ville déjà disponibles dans `cityLinkRanges`/`cityEdgeOffsets`).
2. **GPU (kernel fusionné)** : pour chaque rayon, **binary search** dans la plage triée de la ville pour trouver les deux liens bornant l'azimut du rayon (prédécesseur ≤ azimut, successeur ≥ azimut, avec enveloppement circulaire car l'azimut vit sur [0, 2π)) → **O(log(liensParVille)) par rayon**, puis le même `select_cone_alpha` (smoothstep + atténuation) avec les deux bornes trouvées.
### Différences / gains
- **CPU** : `alphaPrecomputeMs` passe de O(C × A × L) à O(C × L log L) — un produit de 5 000 × 360 × ~35 liens devient un tri de ~175 000 liens total ; les tables prev/next (2 × cityCount × azimuthSampleCount × 4 o = ~14 Mo pour 5 000 villes) **disparaissent**, ainsi que leur upload annuel et `rawConesLookupCache` (`webgpu-cone.ts:374-392`).
- **GPU** : O(1) (lookup) → O(log L) (binary search) par rayon — négligeable sur GPU (log₂(35) ≈ 6 étapes), compensé par la suppression des lectures tables.
- **Risque parité** : le binary search doit reproduire **exactement** la sémantique du scan actuel (le scan choisit le lien minimisant la distance angulaire mod 2π, pas « le plus proche en valeur triée ») ; cas limites à traiter : enveloppement circulaire (azimut proche de 0/2π), liens dupliqués à azimut identique, ville sans lien (fallback `road_alpha`, `UNUSED_INDEX`), ville à 1 lien. La parité bit-à-bit est garantie par les tests de parité sur la sortie fusionnée (CPU de test vs WebGPU vs WebGL2), pas sur les tables.
- **WebGL2** : même binary search dans `webgl2.frag` (GLSL : boucle à pas fixe, indices u32, mêmes maths) ; le buffer fusionné est une texture RGBA32F `a_fusedCones` côté final-cones.

## Fichiers clés
- `src/lib/compute/backends/webgpu-cone.ts` — fix bindings (329-330) ; `waitForGpuQueue` (983-985) ; `readStorageBuffer` (977-981)
- `src/lib/compute/backends/engine-factory.ts` — création contextes WebGPU/WebGL2 (A1/A2)
- `src/lib/compute/kernels/raw-cones/webgpu.wgsl` (`select_cone_alpha` ligne 56), `raw-cones/webgl2.frag` (`selectConeAlpha` ligne 59), `cone-intersections/webgpu.wgsl`, `final-cones/webgl2.vert`, `final-cones/webgpu.wgsl` — B4 (binary search dans les kernels fusionnés) / B2
- `src/lib/domain/precompute/dynamic-town-lookups.ts` — `computeLinkLookupTables` (10-60) + `computeAnnualEdgeConeLookupTables` (75) → remplacés par le tri + binary search (B4)
- `src/lib/compute/backends/webgpu-cone.ts` — `rawConesLookupCache` (374-392) à supprimer ; `dispatchRawCones` (351) → `dispatchFusedCones`
- `src/lib/compute/backends/webgl2-cone.ts` — `dispatchRawCones` (268), `dispatchConeIntersections` (627) → `dispatchFusedCones` (texture RGBA32F fusionnée)
- `tests/e2e/benchmarks/helpers/phase2-synthetic-cone-benchmark.ts` — harness de mesure A2 (`measureGpuTime` dual-API `EXT_disjoint_timer_query_webgl2`/`EXT_disjoint_timer_query`) ; A1 gated `DEBUG_PHASE2_WEBGPU_TIMING=1` (babylon `enableGPUTimingMeasurements`)
- `src/lib/domain/pipeline/annual-cache-manager.ts` — `setupRawConesCache` (112-142) → cache fusionné (B4)
- `src/lib/application/app/raw-cones-cache` → cache fusionné (B4)
- `benchmark/reports/phase2-synthetic-cone-parity.latest.md`, `phase2-synthetic-cone-performance.latest.md`
- `tests/e2e/benchmarks/probe-gpu-timer-benchmark.spec.ts` — probe (à garder : il vérifie `EXT_disjoint_timer_query_webgl2` + `timestamp-query` sur la machine cible avant de lancer le bench)
- Référence CPU de test (à créer) : implémentation test-only de l'alpha (liens triés + binary search), du rim et des intersections → même sortie fusionnée que les GPU

## Commandes
- Benchmarks (GPU natif, sans xvfb) :
  `RUN_PHASE2_SYNTHETIC_BENCHMARK=1 ./node_modules/.bin/playwright test --config ./playwright.benchmark.config.ts tests/e2e/benchmarks/phase2-synthetic-cone-parity-benchmark.spec.ts tests/e2e/benchmarks/phase2-synthetic-cone-performance-benchmark.spec.ts`
- Vérifs : `npx tsx scripts/validate-shaders.ts` ; `npm run build` ; unit via `npm run test` (vitest)
