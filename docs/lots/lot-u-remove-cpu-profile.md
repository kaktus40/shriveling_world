# LOT U — Suppression du mode de benchmark de référence + Algorithmes d'intersection GPU

## Contexte

Le mode de benchmark de référence est supprimé du projet pour éviter les
confusions entre les mesures de référence et les fonctions CPU de préparation
de données.

Deux algorithmes d'intersection sont implémentés côté shader GPU :
- **bidirectional** : marche symétrique bisectionnelle (algorithme actuel)
- **exhaustive** : balayage naïf de toutes les faces de tous les voisins

L'algorithme exhaustif GPU remplace l'ancienne référence comme référence de parité.

IMPORTANT : Les fonctions CPU de préparation (static-town, dynamic-town, raw-cone)
sont aussi concernées par une migration GPU à terme. Elles ne sont pas conservées
telles quelles — elles doivent aussi devenir des compute shaders GPU.

## U1 — Implémenter les deux algorithmes d'intersection dans les shaders ✅

### U1.1 — Shader WGSL (cone-intersections/webgpu.wgsl)
- [x] Ajouter un champ `algorithm_mode: f32` dans `ConeIntersectionUniforms`
      - 0 = bidirectional (défaut)
      - 1 = exhaustive
- [x] Ajouter la fonction `run_exhaustive()` :
      - Pour chaque voisin : tester toutes les faces (0..azimuth_sample_count)
      - Pas de marche, pas de stability_limit
      - Intersection ray-triangle double-sided sur chaque face
      - Mettre à jour best_distance si improvement
- [x] Ajouter un `if (uniforms.algorithm_mode > 0.5)` dans le `main()`
- [x] Le mode exhaustif ignore `stability_limit` et `pair_invariants`

### U1.2 — Shader GLSL (cone-intersections/webgl2.vert)
- [x] Mêmes changements que U1.1 mais en GLSL ES 300 + transform feedback
- [x] Ajouter l'uniform `u_algorithmMode`
- [x] Dupliquer la logique exhaustive dans le vertex shader

### U1.3 — Uniform block (shared/final-cone-geometry.ts)
- [x] Ajouter `algorithmMode` au `buildConeIntersectionUniformBlock()` (slot 5)
- [x] Ajouter `algorithmMode` à `ConeIntersectionDispatchOptions`
- [x] Ajouter `ConeIntersectionAlgorithmMode = 0 | 1`

### U1.4 — Backend WebGPU (webgpu-cone.ts)
- [x] `prepareConeIntersections()` accepte `algorithmMode` dans les options
- [x] Stocker `algorithmMode` dans `WebGpuConeIntersectionsResources`
- [x] `buildConeIntersectionUniformBlock()` reçoit `algorithmMode`
- [x] `dispatchConeIntersections()` l'utilise via le uniform block

### U1.5 — Backend WebGL2 (webgl2-cone.ts)
- [x] Mêmes changements que U1.4 pour le chemin WebGL2
- [x] Ajouter `u_algorithmMode` aux uniform locations
- [x] `gl.uniform1f(loc.u_algorithmMode, r.algorithmMode)` avant le dispatch

### U1.6 — Tests des deux algorithmes
- [x] Probe intersections avec algorithmMode=1 (exhaustif) → passe
- [ ] Probe intersections avec algorithmMode=0 (bidirectional) → à vérifier
- [ ] Comparer exhaustive GPU vs bidirectional GPU (delta doit converger)
- [ ] Résoudre le bug commun (delta=400000 sur les deux algorithmes)

### U1.7 — Bug connu
Les deux algorithmes produisent le même delta erroné (400000.09375).
Le bug n'est pas dans la stratégie de marche des faces mais en amont :
soit les données uploadées (overlap candidates, pair invariants, city matrices),
soit la lecture GPU des raw rim / city summits.
→ Point bloquant pour U3 (suppression du code CPU) et U4 (retrait fallback).

## U2 — Supprimer/réécrire tous les benchmarks et tests utilisant le CPU

Ce lot fusionne l'ancien U2 (benchmarks) et l'ancien U6 (tests e2e de parité).

### U2.1 — cone-benchmark.spec.ts
- [ ] Supprimer `CPU_BODY` (lignes 163-189)
- [ ] Supprimer `benchmarkCpu()` (lignes 191-193)
- [ ] Supprimer le profil `'cpu'` de `profileDefs` (ligne 683)
- [ ] Supprimer `shouldRunProfile('cpu')` (lignes 675-681)
- [ ] Supprimer les imports CPU-only (`runCpuConeIntersectionStage`,
      `computeFinalConePrecomputeCpu`)
- [ ] Remplacer `computeCones(input)` (référence CPU) par dispatch GPU exhaustif
      dans les vérifications de parité UV
- [ ] Nettoyer les références `cpuDesc` → utiliser la sortie GPU comme référence
- [ ] Supprimer les mentions `'cpu'` dans les couleurs/accent (ligne 720)

### U2.2 — app-profile-benchmark.spec.ts
- [ ] Supprimer `benchmarkReferenceProfile()` (lignes 226-353)
- [ ] Supprimer `results.push(await benchmarkReferenceProfile(page))` (ligne 360)
- [ ] Supprimer les imports CPU-only
- [ ] Supprimer le test `result.profile !== 'cpu'` (ligne 374)

### U2.3 — reporting.ts
- [ ] `ProfileName = 'webgl2' | 'webgpu'` (retirer `'cpu'`)
- [ ] Supprimer les libellés de benchmark de référence hérités
- [ ] Supprimer `profileAccent('cpu')` → `'#f2c97d'`

### U2.4 — cone-intersection-scaling-benchmark.spec.ts
- [ ] Réécrire pour mesurer le GPU exhaustif (au lieu de l'ancienne référence)
- [ ] Conserver la même grille (city counts, sample counts, neighbor limits)
- [ ] Le rapport devient "GPU Exhaustive Scaling" au lieu de "Reference Scaling"

### U2.5 — cone-intersections-probe.spec.ts
- [ ] Remplacer la référence héritée par GPU exhaustif
- [ ] Supprimer les imports `runCpuConeIntersectionStage`
- [ ] Le probe compare maintenant: GPU exhaustif vs GPU bidirectional
- [ ] Garder la génération de rapport JSON/MD

### U2.6 — cone-intersection-parity.spec.ts
- [ ] Réécrire: GPU exhaustif vs GPU bidirectional (au lieu de CPU vs WebGL2)
- [ ] Les deux algorithmes doivent converger (delta < tolérance)
- [ ] Utiliser le dataset World_1M comme avant

### U2.7 — parity-benchmark-200-cities.spec.ts
- [ ] Remplacer `computeCones(input)` (CPU) par dispatch GPU exhaustif
- [ ] La référence devient le GPU exhaustif, pas le CPU

### U2.8 — Tests e2e à supprimer (parité CPU vs GPU obsolète)
- [ ] `tests/e2e/country-ray-cast-parity.spec.ts` (CPU vs GPU → n'a plus de sens)
- [ ] `tests/e2e/webgl2-country-parity.spec.ts` (CPU vs GPU → n'a plus de sens)
- [ ] `tests/e2e-webgpu/webgpu-country-parity.spec.ts` (CPU vs GPU → n'a plus de sens)
- [ ] `tests/e2e/scientific-preparation-pipeline.spec.ts` (utilise le precompute historique)

### U2.9 — Tests e2e à réécrire
- [ ] `tests/e2e/static-town-webgpu-parity.spec.ts` → GPU exhaustif vs GPU bidir
- [ ] `tests/e2e/cone-intersection-parity.spec.ts` → déjà couvert par U2.6

## U3 — Supprimer le code de référence d'intersection

### U3.1 — Fichiers à supprimer
- [ ] `src/lib/compute/cpu/cone.ts` (runCpuConeIntersectionStage + computeCombinedRawFinalCpu)
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-reference.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-symmetric.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-alpha-aware.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-block-pruned.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-traversal.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-validation.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-support.ts`
- [ ] `src/lib/domain/precompute/cpu/cone-intersection-constants.ts`
- [ ] `src/lib/compute/backends/country-ray-cast-parity-proof.ts`

### U3.2 — Barrel à nettoyer
- [ ] `src/lib/compute/cpu/index.ts` : retirer `export * from './cone'`
- [ ] `src/lib/domain/precompute/cpu/index.ts` : retirer les exports
      cone-intersection-*

### U3.3 — Tests unitaires à supprimer/réécrire
- [ ] `tests/unit/compute/cone-reference.test.ts` → supprimer
- [ ] `tests/unit/compute/core.test.ts` : retirer `expect(selectComputeProfile({})).toBe('cpu')`
- [ ] `tests/unit/application/runtime.test.ts` : retirer les tests `warmAppRuntime('cpu')`
- [ ] `tests/unit/domain/precompute.test.ts` : retirer "computes static town reference"

## U4 — Retirer le fallback CPU du pipeline

### U4.1 — Types (ComputeBackendProfile)
- [ ] `src/lib/compute/core/types.ts` : `ComputeBackendProfile = 'webgl2' | 'webgpu'`
- [ ] `src/lib/application/runtime.ts` : `AppRuntimeProfile` sans `'cpu'`
- [ ] `src/lib/application/app/country-finalization.ts` : `FinalCountryRuntimeProfile` sans `'cpu'`
- [ ] `src/lib/compute/backends/types.ts` : `EngineProfile` sans `'cpu'`

### U4.2 — Selector et session
- [ ] `src/lib/compute/core/selector.ts` : pas de fallback `'cpu'`, lancer une erreur
      si aucun GPU disponible
- [ ] `src/lib/compute/core/session.ts` : retirer `['cpu', createProfileState('cpu')]`

### U4.3 — Pipeline cônes
- [ ] `src/lib/pipeline/cone/types.ts` : `gpuEngine` obligatoire (non nullable)
- [ ] `src/lib/pipeline/cone/pipeline.ts` : supprimer `computeConesGeometryCpu()`
- [ ] `src/lib/pipeline/cone/pipeline.ts` : `run()` exige un `gpuEngine`
- [ ] `src/lib/pipeline/cone/lazy-cache.ts` : remplacer `runCpuConeIntersectionStage`
      par dispatch GPU exhaustif
- [ ] `src/lib/application/app/cone-finalization.ts` : `gpuEngine` obligatoire

### U4.4 — App shell
- [ ] `src/lib/application/app/runtime.ts` : retirer le commentaire sur le mode réservé
- [ ] `src/lib/components/app/AppBabylonViewport.svelte` : `coneGpuEngine` non-null,
      erreur si GPU indisponible

### U4.5 — Backends pays (country-ray-cast)
- [ ] `src/lib/compute/backends/webgl2-country-ray-cast.ts` : retirer le fallback
      `computeTpaysCpu`
- [ ] `src/lib/compute/backends/webgpu-country-ray-cast.ts` : retirer le fallback
      `computeTpaysCpu`

## U5 — Migration GPU des fonctions de préparation

Les fonctions CPU suivantes préparent les données pour le GPU mais doivent
elles-mêmes devenir des compute shaders à terme :

### U5.1 — static-town GPU
- [ ] `src/lib/domain/precompute/cpu/static-town-cpu.ts` → migrer vers compute shader
- [ ] Implémenter `src/lib/compute/kernels/static-town/webgpu.wgsl` (déjà partiellement fait)
- [ ] Implémenter `src/lib/compute/kernels/static-town/webgl2.vert`
- [ ] Le test `tests/e2e/static-town-webgpu-parity.spec.ts` devient GPU-only

### U5.2 — dynamic-town GPU
- [ ] `src/lib/domain/precompute/cpu/dynamic-town-cpu.ts` → migrer vers compute shader
- [ ] Implémenter le kernel GPU dynamic-town
- [ ] Retirer les imports `computeDynamicTownPrecompute` des benchmarks

### U5.3 — raw-cone GPU
- [ ] `src/lib/domain/precompute/cpu/raw-cone-cpu.ts` → migrer vers compute shader
- [ ] Implémenter le kernel GPU raw-cone
- [ ] Retirer les imports `computeRawConePrecomputeCpu` des benchmarks

### U5.4 — country-ray-cast GPU
- [ ] `src/lib/domain/precompute/cpu/country-ray-cast.ts` → migrer vers compute shader
- [ ] Retirer le fallback CPU dans `webgl2-country-ray-cast.ts` et `webgpu-country-ray-cast.ts`
- [ ] Supprimer `tests/unit/compute/country-ray-cast.test.ts`

### U5.5 — final-cone / final-cones / final-curves / final-countries GPU
- [ ] Migrer chaque fonction CPU vers son équivalent GPU
- [ ] Retirer les fichiers `src/lib/domain/precompute/cpu/final-*.ts`
- [ ] Supprimer `src/lib/domain/precompute/cpu/country-ray-cast.ts`

## U6 — Mise à jour de la documentation

### U6.1 — Documentation critique (à faire en premier)
- [ ] `DEVELOPER.md` : retirer la mention de la référence historique
- [ ] `docs/domain/cones-pipeline-specification.md` : remplacer la référence historique par "GPU exhaustive"
- [ ] `docs/benchmark-implementation-spec.md` : retirer la section CPU historique

### U6.2 — Documentation benchmarks
- [ ] `docs/lots/benchmark-pseudocode.txt` : retirer BENCH-1A (référence historique)
- [ ] `docs/lots/benchmark-pseudocode-actual.txt` : retirer la mention historique
- [ ] `docs/reports/improvement-paths.md` : retirer les chiffres CPU

### U6.3 — Documentation architecture
- [ ] `docs/runtime/precompute-dataflow-cpu-gpu.md` : réécrire sans référence historique
- [ ] `docs/runtime/dataflow-dataset-to-render.md` : retirer les références CPU
- [ ] `docs/runtime/dataflow-boxes.md` : retirer les boîtes CPU
- [ ] `docs/project/app-fluidity-rebuild-plan.md` : mettre à jour
- [ ] `docs/project/source-code-structure.md` : retirer `src/lib/compute/cpu/`

### U6.4 — Documentation lots
- [ ] `docs/lots/lot-t-pseudocode.txt` : retirer T1-A et T2-A (référence historique)
- [ ] `docs/lots/lot-t-cone-pipeline-rewrite.md` : mettre à jour
- [ ] `docs/lots/lot-r-specification.md` : retirer la mention historique
- [ ] `docs/lots/scientific-dataset-enrichment-todolist.md` : mettre à jour

### U6.5 — Documentation domain
- [ ] `docs/domain/static-town-flow.md` : retirer la référence historique
- [ ] `docs/domain/dynamic-town-flow.md` : retirer la référence historique
- [ ] `docs/domain/final-cones-flow.md` : retirer la référence historique
- [ ] `docs/domain/final-curves-flow.md` : retirer la référence historique
- [ ] `docs/domain/scientific-model-alpha-and-dynamic-cones.md` : mettre à jour

### U6.6 — Autres docs
- [ ] `docs/process/consignes.txt` : retirer la mention historique
- [ ] `docs/notes.txt` : mettre à jour
- [ ] `docs/reports/todo-conformity-cartography.md` : mettre à jour
- [ ] `docs/reports/mapping-report.md` : mettre à jour
- [ ] `docs/compute/compute-framework.md` : retirer les helpers parité CPU
- [ ] `docs/runtime/browser-gpu-runtime-stage-matrix.md` : mettre à jour
- [ ] `docs/runtime/README.md` : mettre à jour
- [ ] `markdown/usrdoc/basic_usage_tutorial.md` : mettre à jour

## U7 — Scripts et config

- [ ] `scripts/run-parity-benchmark.mjs` : mettre à jour ou supprimer
- [ ] `scripts/run-parity-benchmark-200.mjs` : mettre à jour
- [ ] `package.json` : mettre à jour la description et les scripts
- [ ] Supprimer `scripts/fix-csv.mjs`, `scripts/fix-network-csv.mjs` (one-shot, obsolètes)

## Ordre de mise en œuvre recommandé

1. **U1** (shaders + backends) — ✅ terminé
2. **U2** (benchmarks + tests e2e) — supprimer/réécrire tous les tests CPU
3. **U3** (code mort CPU intersection) — supprimer les fichiers inutiles
4. **U4** (pipeline) — retirer le fallback CPU
5. **U5** (migration GPU des précalculs) — lot le plus volumineux
6. **U6** (documentation) — mettre à jour
7. **U7** (scripts/config) — nettoyer

### Dépendances

- U2 peut démarrer immédiatement (les tests CPU peuvent être supprimés)
- U3 dépend de U2 (les tests doivent ne plus référencer le code supprimé)
- U4 dépend de U3 (le pipeline ne peut pas retirer le fallback tant que le code CPU existe)
- U4 est bloqué par le bug U1.7 (le GPU doit produire des résultats corrects)
- U5 est indépendant mais idéal après U4
- U6 et U7 peuvent se faire en parallèle des autres lots
