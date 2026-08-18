# GPU Alpha Chain Study

## Contexte

Le calcul de l'alpha des liens terrestres (azimut + attenuation par edge/année) est le goulot de la chaîne cônes. L'objectif est de porter toute la chaîne alpha sur GPU, depuis la construction de la table pairwise jusqu'à la phase batchée, en une seule soumission (1 `queue.submit` WebGPU / passes successives + 1 `gl.finish` WebGL2).

Ce document formalise l'étude CPU vs GPU, les décisions de conception, le plan d'implémentation et la justification technique.

---

## 1. Décisions utilisateur (résumé)

| Décision | Date | Contenu |
|---|---|---|
| Chaîne GPU complète | 2026-08-14 | Table pairwise O(n²) GPU + shaders d'extraction (§13.4 agents.md) |
| Ordre corrigé | 2026-08-16 | ① static-town pass A (matrices) d'abord, puis chaîne ②→③→④→⑤ |
| Soumission unique | 2026-08-16 | 1 `queue.submit` WebGPU enchaînant toutes les passes |
| cityMatrices supprimé | 2026-08-16 | Les matrices cityNed2EcefMatrices sont GPU-résidentes, uploadées une seule fois |
| AlphaPrecomputeBatched | 2026-08-16 | Nommage du kernel phase toutes-années (anciennement P2) |
| CPU principal hors chaîne | 2026-08-16 | CPU utilisé où il est plus rapide, mais la chaîne alpha est GPU complète |

---

## 2. Architecture de la chaîne (avant → après)

### AVANT — Pipeline actuel (mixed CPU + GPU)

```
prepareDatasetContext
  ├─ computeStaticTown(pass A : matrices, pass B : sélection sectorisée GPU famille-b)
  ├─ buildDynamicTownTopology (CPU)
  └─ computeTpays (GPU)

executeRun (par année)
  └─ setupEdgeSamplesCache (1er run)
       ├─ buildEdgeAlphaAtlas (CPU, trig f32-simulé famille-a)       ← GOULOT P1
       ├─ computeEdgeAlphaPhase (CPU, toutes années)                  ← GOULOT P2
       └─ buildAnnualConeSamplesFromPhase (CPU, slicing)
  └─ dispatchFusedCones
       ├─ pass A : select_cone_alpha (scan linéaire, déjà GPU)
       └─ pass B : intersections (GPU, lit overlapCandidates de la sélection)
```

### APRÈS — Chaîne GPU complète (décision validée)

```
prepareDatasetContext (APRÈS)
│
├─ ① STATIC-TOWN PASS A (kernel static-town, inchangé)
│     → cityNed2EcefMatrices (GPU-résident, 1 upload, partagé intersections + final-cones)
│
├─ ② PAIRWISE TABLE (1 dispatch, GPU-résident)
│     → azimut u16 quantifié + distance f32 (8 B/paire, n² × 8 B)
│     │
│     ├─ ③ EXTRACTION 1 — voisins (lit la table)
│     │     → overlapCandidates / overlapCandidateCounts / coneLengthMeters
│     │     → assemble StaticTownPrecompute
│     │
│     └─ ④ EXTRACTION 2 — atlas (lit la table)
│           → azimuthBits + distanceRadians par edge
│           → assemblage CPU EdgeAlphaAtlas (records 12B, modes, cityRanges, tri canonique)
│                 │
│                 └─ ⑤ AlphaPrecomputeBatched (kernel GPU, lots de N années)
│                       → EdgeAlphaPhaseOutput
│                       → buildAnnualConeSamplesFromPhase → select_cone_alpha [alphas ✓]
│
└─ ⑥ Table + buffers transitoires DÉTRUITS
     atlas + phase persistent dans DatasetComputeContext (dataset-scopé)
```

---

## 3. Étude CPU vs GPU — hypothèses et scénarios

### Hypothèses de coût (à valider par mesure E0)

| Hyp | Sous-traitement | Modèle |
|---|---|---|
| H1 | trig azimut CPU f32-simulé (`forwardAzimuthDegrees`) | ~0,1–0,3 µs/edge (≈ 20 op fround ~3-5 ns + sin/cos/atan2 natifs) |
| H2 | phase CPU `computeEdgeAlphaPhase` | ~20-80 ns/edge/année (unpack + fenêtre + lookup) |
| H3 | table GPU pairwise | memory-bound : n²×8 B / 40-80 GB/s + ~0,1-0,5 ms overhead/dispatch |
| H4 | extraction 2 GPU | O(E) threads, ~0,1 ms |
| H5 | AlphaPrecomputeBatched GPU | ~1-3 ms (parallélisme massif, indépendant de Y×E) |
| H6 | sélection voisins actuelle (static-town-selection) | O(n²×36) — le kernel recalculle le trig pour chaque paire × 36 secteurs |

### Scénarios

| Scénario | n | E | Y | P1 atlas (CPU vs GPU) | AlphaPrecomputeBatched (CPU vs GPU) | Gain total chaîne |
|---|---|---|---|---|---|---|
| S1 France | 50 | 150 | 50 | CPU ~0,03 ms vs GPU table ~0,3 ms | CPU ~0,5 ms vs GPU ~1 ms | comparable |
| S2 moyen | 5 000 | 15 000 | 120 | CPU ~3 ms vs GPU table ~4 ms | CPU **~90 ms** vs GPU **~2 ms** | **×15** |
| S3 dense/grand | 50 000 | 150 000 | 120 | CPU ~30 ms, table 20 GB → blocs impraticables | CPU ~900 ms vs GPU ~3 ms | GPU dominant |
| S4 World_1M | 1 M | 3 M | 50 | CPU ~0,6 s, table impossible | CPU ~7,5 s vs GPU ~3 ms | GPU dominant |

### Analyse de la chaîne complète (scénario S2, n=5000)

| | Chaîne actuelle (CPU+GPU) | Chaîne GPU complète | Facteur |
|---|---|---|---|
| P1 atlas trig | CPU ~3 ms | (inclus dans table GPU) | — |
| AlphaPrecomputeBatched | CPU **~90 ms** | GPU **~2 ms** | **×45** |
| P3 voisins | GPU ~3-5 ms (O(n²×36) trig) | GPU ~0,5 ms (lecture table, zéro trig) | ×7 |
| Table GPU | — | ~4 ms | — |
| **Total** | **~96-98 ms** | **~6,5 ms** | **×15** |

**Conclusion** : le gros gain est AlphaPrecomputeBatched (90 ms → 2 ms). La table GPU est partagée par P3 (extraction-voisins) et P4 (extraction-atlas). La chaîne GPU est cohérente, ~15× plus rapide, tous les sous-traitements lisent la même source.

---

## 4. cityMatrices — suppression

### Problème

Le paramètre `cityMatrices` (Float32Array CPU, `packCityMatricesColumns`) est uploadé 3 fois :
1. `setStaticTownPrecompute` → `combinedResources.cityMatricesStorage.update()` (1er upload)
2. `prepareRawCones` → `cityMatricesStorage.update()` (2e upload, redondant)
3. `dispatchFinalCones` → `r.cityMatricesStorage.update(cityMatrices)` (3e upload, redondant)

Les deux shaders intersections et final-cones lisent la même donnée : la colonne translation de cityNed2EcefMatrices = coordonnées ECEF de la ville (sommet).

### Solution

1. **cityNed2EcefMatrices est GPU-résident, uploadée une seule fois** dans `setStaticTownPrecompute`.
2. Les deux StorageBuffer (intersections + final-cones) référencent le **même buffer GPU**.
3. Suppression : `packCityMatricesColumns`, le paramètre `cityMatrices` de `dispatchFinalCones`, les uploads redondants dans `prepareRawCones` et `dispatchFinalCones`.
4. `DatasetComputeContext.cityMatrices` supprimé.

### Fichiers impactés

| Fichier | Modification |
|---|---|
| `webgpu-cone.ts` | Supprimer `cityMatrices` de `dispatchFinalCones`, supprimer `r.cityMatricesStorage.update(cityMatrices)` (ligne 752), supprimer l'upload dans `prepareRawCones` (ligne 663), partager le buffer dans `setStaticTownPrecompute` |
| `webgl2-cone.ts` | Pattern identique : texture partagée, 1 upload |
| `topology-pipeline.ts` | Supprimer `packCityMatricesColumns` (ligne 43/58) |
| `types.ts` | Supprimer `cityMatrices` du `DatasetComputeContext` |
| `pipeline.ts` | Supprimer `const cityMatrices = ctx.cityMatrices` et le paramètre à `dispatchFinalCones` |

---

## 5. Nommage : AlphaPrecomputeBatched

L'ancien « P2 phase toutes-années » est renommé **AlphaPrecomputeBatched** :
- Kernel GPU : `edge-alpha-phase-runtime.ts` / `edge-alpha-phase/` (WGSL/TF)
- Types : `EdgeAlphaPhaseInputs` → `AlphaPrecomputeBatchedInputs`, `EdgeAlphaPhaseOutput` → `AlphaPrecomputeBatchedOutput`
- CPU oracle : `computeEdgeAlphaPhase` → `computeAlphaPrecomputeBatched` (ou garder le nom pour compatibilité tests)
- L'ancien suffixe `Phase` dans les types est conservé pour rétrocompatibilité tests, mais le concept est « batched alpha computation »

---

## 6. Plan d'implémentation E0-E7

### E0 — Étude empirique (read-only)

**Objectif** : valider les hypothèses H3-H6 par mesure sur des datasets réels.

**Actions** :
1. Instrumenter `phase2-engine.ts` pour rapporter séparément :
   - `buildEdgeAlphaAtlas` temps (P1 CPU)
   - `buildModeAlphaTable` temps
   - `computeEdgeAlphaPhase` temps (AlphaPrecomputeBatched CPU)
2. Mesurer AlphaPrecomputeBatched GPU (`edge-alpha-phase-runtime`) sur le même dataset en browser bench
3. Mesurer la sélection GPU actuelle (`static-town-selection`) — déjà dans `gpuTimingsMs`
4. Établir les seuils de bascule (ex. AlphaPrecomputeBatched CPU > 50 ms → GPU)
5. Produire un rapport de validation dans `docs/reports/gpu-alpha-chain-benchmarks.md`

**Fichiers** : `phase2-engine.ts` (instrumentation), `docs/reports/` (rapport)

### E1 — Refactor runtimes : pattern prepare/run

**Objectif** : les 4 runtimes conservent leurs programmes entre datasets (pattern prepare/run, comme le moteur cône).

**Actions** :
1. Refactor `pairwise-table-runtime.ts` :
   - Extraire `preparePairwiseTable(device)` → compile les pipelines WGSL/WebGL2
   - `runPairwiseTable(preparedDataset)` → allocate/update buffers, dispatch
   - `disposePairwiseTable()` → destroy pipelines
2. Idem pour `neighbor-extraction-runtime.ts`, `atlas-extraction-runtime.ts`, `edge-alpha-phase-runtime.ts`
3. WebGL2 : programmes créés une seule fois à la vie du moteur, buffers redimensionnés (`ensureStorageCapacity` pattern)
4. Les `run` actuels (qui créent+détruisent par appel) deviennent les `run` du nouveau pattern
5. Vérifier que la compilation des programmes est compatible avec le prewarm (`requestIdleCallback`)

**Fichiers** : les 4 runtimes + `engine-factory.ts` éventuel

### E2 — Câblage production dans prepareDatasetContext

**Objectif** : brancher la chaîne GPU complète dans le pipeline de production.

**Actions** :
1. Créer `src/lib/domain/pipeline/gpu-alpha-pipeline.ts` (ou `src/lib/compute/backends/gpu-alpha-pipeline.ts`) :
   - `computeGpuAlphaChain(preparedDataset, gpuEngine)` → orchestre ①→⑥
   - Ordonnancement dans le command encoder : ② table → ③ extraction-voisins → ④ extraction-atlas → ⑤ AlphaPrecomputeBatched (1 `queue.submit`)
2. Modifier `topology-pipeline.ts` (`prepareDatasetContext`) :
   - Après ① pass A, appeler `computeGpuAlphaChain` au lieu de laisser les chemins CPU paresseux
   - Les sorties (StaticTownPrecompute, EdgeAlphaAtlas, EdgeAlphaPhaseOutput) vont dans `DatasetComputeContext`
3. Modifier `annual-cache-manager.ts` (`setupEdgeSamplesCache`) :
   - Utiliser `ctx.edgeAlphaAtlas` / `ctx.edgeAlphaPhase` (GPU, dataset-scopé) au lieu des chemins CPU
   - `buildAnnualConeSamplesFromPhase` et les courbes CPU restent inchangés
4. Contrat aval inchangé : `dispatchFusedCones`, `dispatchFinalCones` reçoivent les mêmes types

**Fichiers** : `gpu-alpha-pipeline.ts` (nouveau), `topology-pipeline.ts`, `annual-cache-manager.ts`, `types.ts`

### E3 — Suppression de cityMatrices

**Objectif** : les matrices cityNed2EcefMatrices sont GPU-résidentes, uploadées une seule fois, partagées intersections + final-cones.

**Actions** (voir section 4 ci-dessus) :
1. `webgpu-cone.ts` : supprimer `cityMatrices` de `dispatchFinalCones`, supprimer uploads redondants, partager le buffer dans `setStaticTownPrecompute`
2. `webgl2-cone.ts` : idem
3. `topology-pipeline.ts` : supprimer `packCityMatricesColumns` et `cityMatrices` du retour
4. `types.ts` : supprimer `cityMatrices` de `DatasetComputeContext`
5. `pipeline.ts` : supprimer `const cityMatrices = ctx.cityMatrices` et le paramètre
6. Valider que les shaders intersections et final-cones lisent bien la même donnée

**Fichiers** : `webgpu-cone.ts`, `webgl2-cone.ts`, `topology-pipeline.ts`, `types.ts`, `pipeline.ts`

### E4 — Cycle de vie table + fallback

**Objectif** : la table est détruite après les extractions ; fallback mémoire (blocs, CPU O(E)).

**Actions** :
1. Dans `gpu-alpha-pipeline.ts` : `pairTableBuffer.destroy()` / `deleteTexture(pairTableTexture)` après ③④
2. Gate mémoire : `if (n²×8 > 256Mo) → blocs` (B = floor(budget/(8n)), dispatch par bloc)
3. Fallback blocs impraticables (World_1M) : CPU O(E) `buildEdgeAlphaAtlas` (chemin existant)
4. Les intermédiaires de ③ (sectorCandidates, sectorCounts) et ④ (pairIndexBuffer, outputBuffer) détruits après usage
5. Atlas + phase persistent dans `DatasetComputeContext` (déjà fait)

**Fichiers** : `gpu-alpha-pipeline.ts`, `annual-cache-manager.ts`

### E5 — Manifests GPU

**Objectif** : enregistrer les nouveaux kernels dans les manifests.

**Actions** :
1. `webgpu.manifest.ts` : ajouter `NEIGHBOR_EXTRACTION`, `ATLAS_EXTRACTION`, `EDGE_ALPHA_PHASE` (PAIRWISE_TABLE déjà présent)
2. `webgl2.manifest.ts` : ajouter les 4 entrées (TABLE, NEIGHBOR, ATLAS, PHASE)

**Fichiers** : `webgpu.manifest.ts`, `webgl2.manifest.ts`

### E6 — Tests parité + intégration

**Objectif** : valider la parité GPU/CPU et l'intégration pipeline.

**Actions** :
1. Tests existants à conserver : `edge-alpha-phase.test.ts`, `edge-alpha-atlas.test.ts`, `annual-cache-manager.test.ts`
2. Nouveau test d'intégration : chaîne GPU complète sur dataset synthétique → comparer avec oracle CPU (buildEdgeAlphaAtlas + computeEdgeAlphaPhase) → bit-exact
3. Valider l'ordre d'exécution (①→⑥) et le cycle de vie (table détruite après extractions)
4. Valider que `dispatchFusedCones` reçoit les mêmes données (overlapCandidates, edgeAlphaPhase)
5. `svelte-check` 0 erreur, tous les tests existants verts, validate-shards inchangé

**Fichiers** : `tests/unit/pipeline/gpu-alpha-chain.test.ts` (nouveau), tests existants

### E7 — Mise à jour agents.md

**Objectif** : consigner les décisions dans agents.md.

**Actions** :
1. Réviser §13.4/13.4bis avec l'ordre corrigé, la soumission unique, cityMatrices, le nommage AlphaPrecomputeBatched
2. Réviser §13.5 : le todo « câblage production » reflète le plan E0-E7
3. Réviser §13.7 : ajouter le seuil mémoire (blocs) et la référence à cette étude
4. Ajouter la référence à `docs/project/gpu-alpha-chain-study.md`

**Fichiers** : `agents.md`

---

## 7. WebGPU vs WebGL2 — différences de traitement

| Étape | WebGPU | WebGL2 |
|---|---|---|
| ① matrices | 1 kernel compute (dispatch 1D) | 1 fragment pass → FBO |
| ② table | storage buffer `array<vec2<u32>>` (8 B/paire), 1 kernel, dispatch 2D | texture RG32F n×n (1 px = 1 paire), fullscreen quad |
| ③ voisins | 3 passes compute (extraction → compose → derive atomicMax) | fragment → depth-list → réduction max ping-pong → sélection |
| ④ atlas | 1 passe compute (thread/edge, lecture buffer table) | 1 fragment pass (texelFetch texture table + edgePairIndexes u32) |
| ⑤ AlphaPrecomputeBatched | compute par lot de N années | TF par lot, `bindBufferRange` buffer pré-alloué |
| lecture sorties | `copyBufferToBuffer` + `mapAsync` | `readPixels` / TF (synchrone) |
| graphe | 1 `queue.submit` = 1 encoder ①→⑤ | passes fragment/TF successives + 1 `gl.finish` |
| cycle de vie | `destroy()` explicite | `deleteTexture/deleteBuffer/deleteFramebuffer` |
| ville matrices | StorageBuffer partagé (1 upload setStaticTownPrecompute) | Texture partagée (1 upload setStaticTownPrecompute) |

---

## 8. Fallback mémoire — table pairwise

| n | n²×8 B | Budget | Mode | Coût estimé |
|---|---|---|---|---|
| ≤ ~5700 | ≤ 256 Mo | ✅ 1 dispatch | table complète | ~2-5 ms |
| 5700 < n modéré | > 256 Mo | blocs | B = floor(256Mo/(8n)), 1 dispatch/bloc | 4-79 blocs, ~2-100 ms |
| n très grand (ex. 50k) | 20 Go | blocs | 79 blocs, ~100 ms | CPU O(E) plus rapide (~30 ms) |
| World_1M (n=1M) | 8 To | impraticable | **CPU O(E) edge-driven** (~0,6 s) | dernier recours |

Le fallback CPU O(E) est le chemin existant (`buildEdgeAlphaAtlas`), qui reste l'oracle de parité et le dernier recours.

---

## 9. Contraintes et parité

- **Famille (a)** : le pairwise table utilise `city_lon_lat` directement (famille a) — parité bit-exacte avec l'oracle CPU (`forwardAzimuthDegrees` f32-simulé)
- **Quantification u16** : azimut quantifié en 0,01° → 36 000 cellules, suffisant pour la parité
- **Ordre canonique** : la liste d'edges est triée CPU (tri canonique, zéro compaction) ; l'extration GPU remplit azimuthBits/distance sans compaction
- **Phase batchée** : lots de N années, N auto-déterminé par budget mémoire 256 Mo (`8B × activeEdges(lot) ≤ budget`)
- **Tests existants** : parité CPU/GPU validée par `edge-alpha-phase.test.ts` et `edge-alpha-atlas.test.ts`

---

## 10. État de production — chaque étape de la chaîne alpha (2026-08-17)

### 10.1 Table complète des étapes

| # | Fonction | Résumé de l'étape | Donnée produite | CPU/GPU | En prod ? |
|---|----------|-------------------|-----------------|---------|-----------|
| ①a | `gpuEngine.computeStaticTown()` → `computeStaticTownPrecomputeWithWebGpu/WebGl2` | Calcule les matrices NED→ECEF par ville, puis sélectionne les k plus proches voisins par secteur angulaire | `StaticTownPrecompute` : matrices 4×4 par ville, candidats voisins (indices + count par ville), longueur cône max | **GPU** | **OUI** |
| ①b | `buildDynamicTownTopology(preparedDataset, staticTown)` | Pour chaque edge du réseau : lie l'origin aux candidates voisins, compte les liens par ville, calcule les offsets de prefix-sum, lit l'azimut depuis les matrices | `DynamicTownTopology` : cityLinkCounts, cityLinkOffsets, cityLinkAzimuthRadians (topologie constante multi-années) | **CPU** | **OUI** |
| ② | `runPairwiseTableWebGpu/WebGl2()` | Pour chaque paire (i,j) de villes : calcule distance + azimut en GPU, écrit dans un buffer n²×8B | `PairwiseTablePayload` : azimuthBits (Uint32Array) + distanceRadians (Float32Array) — buffer n² | **GPU** | **OUI** (via E2 combiné ②+④) |
| ③ | `createNeighborExtractionGpuRunner()` → sector pass + compose + reduce + select | Lit la table pairwise, sélectionne par secteur les k plus proches voisins par origine | `overlapCandidates` (Uint32Array) + `overlapCandidateCounts` (Uint32Array) — mêmes données que①a mais via table | **GPU** | **NON** (①a fait déjà ce travail) |
| ④ | `runAtlasExtractionWebGpu/WebGl2()` | Pour chaque edge du réseau : lookup dans la table pairwise → extrait azimuthBits + distanceRadians | `azimuthBits` (Uint32Array) + `distanceRadians` (Float32Array) — un tuple par edge | **GPU** | **OUI** (via E2 combiné ②+④) |
| ⑤ | `runEdgeAlphaPhaseWebGpu()` | Pour chaque (année × edge) : filter actif, group par ville, écrit azimuth/alpha/dest/mode | `EdgeAlphaPhaseOutput` : yearOffsets, cityRanges, edgeAzimuthRadians, edgeAlphaRadians, edgeDestinationCityIndexes, edgeTransportModeCodes, roadAlphaTable | **GPU** | **OUI** |
| ⑤ fb | `computeEdgeAlphaPhase(atlas, modeTable, timeline)` | Même chose que⑤ mais en boucles JS | Même structure `EdgeAlphaPhaseOutput` | **CPU** | **OUI** (fallback si GPU échoue) |
| ⑥ | — | Destruction du buffer table GPU résident | — | — | **OUI** (via try/finally dans combiné ②+④) |
| ⑦ | `buildAnnualConeSamplesFromPhase(atlas, phase, yearIndex, cityCount)` | Slice la phase batchée pour une année : extrait les offsets/count par ville, copie les tableaux azimuth/alpha/dest/mode | `AnnualEdgeConeSamples` : cityEdgeOffsets, cityEdgeCounts, edgeDestinationCityIndexes, edgeTransportModeCodes, edgeAzimuthRadians, edgeAlphaRadians | **CPU** | **OUI** |
| ⑧ | `buildAnnualCurveSamplesForPreparedDataset(preparedDataset, staticTown, year)` | Pour chaque edge air/mer actif : bezier cubique ECEF (origin→P→Q→dest), theta, speedRatio | `AnnualEdgeCurveSamples` : curveEdgePairs, curveControlPointsEcef, thetaRadians, modelledSpeedKph, speedRatio | **CPU** | **OUI** |
| ⑨ | `buildDynamicTownPrecomputeForYear(topology, preparedDataset, year, roadAlpha)` | Pour un an : copie les azimuts + roadAlpha dans un tableau plat (2 floats/lien), construit cityLinkRanges | `DynamicTownPrecompute` : terrestrialLinks, cityLinkRanges, cityLinkOffsets, cityLinkCounts | **CPU** | **OUI** |

### 10.2 Ce qui est GPU en production

| Étape | Fonction | Ce qu'elle fait |
|-------|----------|-----------------|
| ①a | `computeStaticTown` | Matrices NED→ECEF + sélection voisins (GPU) |
| ② | `runPairwiseTableAndExtractAtlasWebGpu` (combiné) | Table pairwise n²×8B (GPU) |
| ④ | `runPairwiseAndExtractAtlasWebGpu` (combiné) | Extraction azimuth/distance par edge depuis la table (GPU) |
| ⑤ | `runEdgeAlphaPhaseWebGpu` | Phase batchée toutes années (GPU) |

### 10.3 Ce qui est CPU en production

| Étape | Fonction | Coût | Pourquoi CPU |
|-------|----------|------|--------------|
| ①b | `buildDynamicTownTopology` | Lien par ville × edges | Pas de kernel GPU écrit |
| ⑦ | `buildAnnualConeSamplesFromPhase` | Slice tableau | Déjà ~ms (pas un goulot) |
| ⑧ | `buildAnnualCurveSamples` | Bezier ECEF par edge air/mer | Pas de kernel GPU écrit |
| ⑨ | `buildDynamicTownPrecomputeForYear` | 1 tuple par lien | Déjà ~ms (pas un goulot) |

### 10.4 Redondances résiduelles

| Problème | Détail |
|----------|--------|
| ①a fait③ en dur | La sélection voisins est gravée dans le pipeline static-town.③ (extraction voisins via table) est codé mais non câblé —①a fait déjà le même travail en GPU. |
| ⑧ est toujours CPU | Les courbes bezier ne passent pas par le GPU — pas de kernel écrit. |
| Atlas encore partiellement CPU | `buildEdgeAlphaAtlas` (liste invariante : modes, cityRanges, edgePairIndexes) reste CPU ; seule l'extraction azimuth/distance est GPU (④). |

### 10.5 Chaîne optimale — flux de données

```
①a GPU (matrices + voisins legacy)
  ↓
② GPU (table pairwise n²)          ← CÂBLÉ en prod (combiné ②+④)
  ↓
③ GPU (extraction voisins)          ← NON câblé (①a fait déjà ce travail)
  ↓
④ GPU (extraction atlas)            ← CÂBLÉ en prod (combiné ②+④)
  ↓
⑤ GPU (phase batchée)               ← DÉJÂ EN PROD
  ↓
⑦ CPU (slice par année)             ← déjà pas cher
  ↓
⑧ CPU (courbes bezier)              ← pas de GPU disponible
  ↓
⑨ CPU (dynamic town par année)      ← déjà pas cher
```
