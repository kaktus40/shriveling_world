# GPU Alpha Chain Benchmarks — E0 Report

**Date** : 2026-08-16
**Objectif** : valider les hypothèses H3-H6 par mesure sur datasets réels
**Environnement** : browser (GPU requis), pas exécutable dans le CI xvfb

---

## Hypothèses à valider

| Hyp | Sous-traitement | Modèle | Résultat attendu |
|---|---|---|---|
| H3 | table GPU pairwise | memory-bound : n²×8 B / 40-80 GB/s + ~0,1-0,5 ms overhead | ≤ 5 ms (S2) |
| H4 | extraction 2 GPU (atlas) | O(E) threads, 1 passe | ≤ 0,5 ms |
| H5 | AlphaPrecomputeBatched GPU | parallélisme massif, indépendant Y×E | ≤ 3 ms |
| H6 | sélection voisins actuelle | O(n²×36) trig | ~3-5 ms (S2) |

## Scénarios de test

| Scénario | n | E | Y |
|---|---|---|---|
| S1 (France) | 50 | 150 | 50 |
| S2 (moyen) | 5 000 | 15 000 | 120 |
| S3 (dense) | 50 000 | 150 000 | 120 |
| S4 (World_1M) | 1 000 000 | 3 000 000 | 50 |

## Mesures CPU (phase2-engine.ts instrumenté)

Le benchmark `phase2-engine.ts` rapporte désormais :
- `atlasBuildMs` : `buildEdgeAlphaAtlas` seul (trig f32-simulé, P1 atlas)
- `modeTableBuildMs` : `buildModeAlphaTable`
- `alphaPhaseComputeMs` : `computeEdgeAlphaPhase` seul (AlphaPrecomputeBatched CPU)
- `phasePrecomputeMs` : somme des trois

**Exécution** : `npm run benchmark:phase2 -- --benchmarkMode=parity --cities=FranceReduced` (ou tout dataset)

## Mesures GPU (après câblage E2)

Les runtimes GPU n'exposent pas de timing interne. Mesures à ajouter dans `gpu-alpha-pipeline.ts` (E2) :
- `performance.now()` autour de chaque dispatch dans le command encoder
- Report dans le rapport de benchmark via `gpuTimings` (même pattern que `fusedConesGpuMs`)

## Rapport de résultats

_(À remplir après exécution en browser)_

| Scénario | atlasBuildMs | modeTableBuildMs | alphaPhaseComputeMs | phasePrecomputeMs | fusedConesGpuMs (sélection) | **Total CPU** | **Total GPU (E2)** | **Gain** |
|---|---|---|---|---|---|---|---|---|
| S1 | | | | | | | | |
| S2 | | | | | | | | |
| S3 | | | | | | | | |
| S4 | | | | | | | | |

## Conclusion

_(À remplir après mesures)_
