# Cartographie Cible Du Pipeline Cônes

> **Note** : Ce document est une spécification de référence. Les tickets actionnables sont dans [`docs/project/app-fluidity-rebuild-plan.md`](../project/app-fluidity-rebuild-plan.md#next-tickets).

Ce document formalise la cartographie cible du pipeline cônes. Il définit les
étapes métier, les fonctions attendues, les contrats d'entrée/sortie et le
schéma de replay commun aux profils WebGL2 et WebGPU. Les anciens chemins CPU
restent cités ici uniquement comme historique de migration.

Référence de planification: [`docs/lots/lot-t-cone-pipeline-rewrite.md`](../lots/lot-t-cone-pipeline-rewrite.md).

## État d'avancement

| Sous-section | Contrat documenté | Code existant | Statut |
|---|---|---|---|---|
| 2.1 Static enrichment | `buildConeStep2StaticEnrichment()` | `computeStaticTownPrecomputeWithWebGpu(...)` / `computeStaticTownPrecomputeWithWebGl2(...)` | ✅ |
| 2.2 tPays | `buildConeStep2CountryTPays()` → `annualTPaysByYear` | Shaders GPU, backends, tests | ✅ |
| 2.3 Dictionnaire alpha | `buildConeStep2AnnualAlphaDictionary()` → `annualConeAlphaDictionaryByYear` | `buildAnnualConeAlphaDictionary()`, `AnnualConeAlphaDictionaryEntry` | ✅ |
| 2Bis tCones | `buildConeStep2BisAnnualTCones()` → map annuelle des tCones | GPU exhaustif, shaders bidirectionnels GPU | ✅ T2 terminé |
| 3 Finale | `buildConeStep3FinalConeGeometry()` → `finalConeGeometry` | Shader final unique livré | ✅ |

**T1 est terminé ✅.** tPays GPU-only, `annualConeAlphaDictionaryByYear` (type + builder + tests) et static-town GPU-only sont implémentés.

**T2 est terminé ✅.** `tCones` scalaire produit par les profils GPU. `stabilityLimit` et `neighborLimit` paramétrables utilisateur. Shaders combinés `combined-raw-intersections` supprimés (race condition entre workgroups).

Validation complémentaire: le fixture Deno de parité confirme la conformité WebGPU/WebGL2 sur `raw-cones`, `cone-intersections` et la chaîne complète `raw-cones -> cone-intersections` sur un cas synthétique réduit. Le backend WebGPU a aussi été durci pour les petits buffers storage avec layout explicite et plancher de 32 bytes, afin d'éviter les faux échecs de validation WebGPU.

**T3 est livré ✅**: shader final unique `final-cones`, projection mutualisée, `userScale` et sortie finale render-ready.

## Contrats Cibles

```ts
type AnnualConeAlphaDictionary = {
  [year: number]: {
    roadAlpha: number;
    terrestrialLinks: Float32Array; // compact vec2 buffer: ordered (azimuthRadians, alphaRadians) pairs for terrestrial transport edges
    cityLinkRanges: Uint32Array; // compact vec2<u32> per city: (offset, count) into terrestrialLinks
  };
};

type AnnualTPaysDictionary = {
  [year: number]: Float32Array; // ville x azimut -> tPays
};

type AnnualTConesByYear = {
  [year: number]: Float32Array; // ville x azimut -> tCones
};
```

## Étape 2: Enrichissement Des Données

Objectif: produire tous les invariants et dictionnaires nécessaires aux étapes
annuelles et finales.

### 2.1 Invariants Statics

Fonction cible: `buildConeStep2StaticEnrichment()`

Entrées nommées:

- `preparedDataset`
- `sectorCount`
- `neighborLimit`

Traitement attendu:

- calculer les matrices `NED -> ECEF` par ville;
- calculer les invariants géométriques ville A x ville B;
- construire les voisins statiques bornes par secteurs angulaires;
- préparer les points de controle utiles aux autres pipelines;
- produire les tableaux compacts de base du pipeline cônes.

Sorties nommées:

- `staticTown.cityNed2EcefMatrices`
- `staticTown.reducedPairAtlas` / lookup des paires utiles du dataset
- `staticTown.neighborAtlas` (`overlapCandidates`, `overlapCandidateCounts`)
- `staticTown.reducedCurveAtlas` / points de contrôle `[A,P,Q,B]` pour les edges du dataset
- `staticTown.overlapCandidates`
- `staticTown.overlapCandidateCounts`

Correspondance code actuelle:

- `computeStaticTownPrecomputeWithWebGpu(...)`
- `computeStaticTownPrecomputeWithWebGl2(...)`

### 2.2 Production De `tPays` ✅ Implémenté

Fonction cible: `buildConeStep2CountryTPays()`

Entrées nommées:

- `preparedDataset`
- `staticTown`
- `annualConeAlphaDictionaryByYear[year]` (prévu mais pas encore branché — le chemin de référence lit directement les données brutes)
- `country boundary / GeoJSON` (source de `tPays`)
- `year`

Traitement attendu:

- solliciter le pipeline pays sur le boundary courant;
- calculer la distance minimale `tPays` par ville et par azimut (algorithme: grand cercle × arêtes du polygone pays);
- rendre `tPays` disponible au pipeline cônes dès la sortie de l'étape 2;
- ne pas retarder la préparation de l'étape 2Bis.

Sorties nommées:

- `annualTPaysByYear[year]` → `Float32Array[cityCount × azimuthSampleCount]`

**Fichiers implémentés :**

| Rôle | Fichier |
|---|---|
| Shader WebGPU | `kernels/country-ray-cast/webgpu.wgsl` |
| Shader WebGL2 | `kernels/country-ray-cast/webgl2.vert` |
| Backend WebGPU | `backends/webgpu-cone.ts` (dispatch Tpays) |
| Backend WebGL2 | `backends/webgl2-cone.ts` (dispatch Tpays) |
| Test e2e GPU | `tests/e2e/tpays-gpu.spec.ts` |

**Statut :** ✅ WebGPU et WebGL2 sont codés et testés. `tPays` est branché comme entrée explicite du pipeline cônes GPU.

### 2.3 Timeline Annuelle Des Alphas ✅ Implémenté

Fonction cible: `computeDynamicTownPrecompute()`

Entrées nommées:

- `preparedDataset`
- `staticTown`
- `timeline`

Traitement attendu:

- calculer `roadAlpha` pour chaque année de la timeline;
- calculer la liste ordonnée des couples `(azimutRadians, alphaRadians)` pour les edges de transport terrestre entre deux villes dans un buffer compact vec2;
- calculer, pour chaque ville, `cityLinkRanges` au format compact `Uint32Array` stride 2 `(offset, count)` afin de retrouver ses alphas terrestres sans taille prédéfinie;
- produire une map indexée par année;
- préparer l'étape 2Bis sans faire le calcul des `tCones`.

Note de cadrage:

- le code dispose déjà de `preparedDataset.scientificTimeline`;
- `computeDynamicTownPrecompute(preparedDataset, staticTown, timeline)` formalise ce contrat pour le pipeline cônes.

Sorties nommées:

- `dynamicTownByYear.get(year)?.roadAlpha` → `number`
- `dynamicTownByYear.get(year)?.terrestrialLinks` → `Float32Array` (couples `(azimuthRadians, alphaRadians)` entrelacés)
- `dynamicTownByYear.get(year)?.cityLinkRanges` → `Uint32Array` (stride 2: offset, count)

Note de structure:

- `terrestrialLinks` est le buffer compact global des couples `(azimuthRadians, alphaRadians)`;
- `cityLinkRanges` est le contrat GPU final;
- les offsets/counts séparés restent une représentation de construction ou de test uniquement.

**Données brutes disponibles** — `DynamicTownPrecompute` (produit par `computeDynamicTownPrecompute()` dans `dynamic-town.ts`) conserve en interne `cityLinkOffsets` + `cityLinkCounts` séparés, puis les compacte en `cityLinkRanges` pour le contrat GPU.

| Champ interne | Type | Dans `DynamicTownPrecompute` |
|---|---|---|
| `roadAlpha` | `number` | ✅ |
| `terrestrialLinks` | `Float32Array` (vec2) | ✅ |
| `cityLinkOffsets` | `Uint32Array` | ✅ |
| `cityLinkCounts` | `Uint32Array` | ✅ |

**✅ Implémenté :** la timeline scientifique est attachée au dataset préparé et consommée par `computeDynamicTownPrecompute()` pour produire la carte annuelle des `DynamicTownPrecompute`.

## Étape 2Bis: Cache Annualisé Des `tCones` ⏳ Dépend de T1

Objectif: produire en arrière-plan le cache annualisé des intersections
scalaire `tCones`.

### Fonction Cible

`buildConeStep2BisAnnualTCones()`

Entrées nommées:

- `staticTown.cityNed2EcefMatrices`
- `staticTown.overlapCandidates`
- `staticTown.overlapCandidateCounts`
- `annualConeAlphaDictionaryByYear[year]`
- `stabilityLimit`
- `year`

Traitement attendu:

1. Passe `raw-cones`.
- calculer les coordonnées des rayons dans le repère NED local;
- un rayon par ville et par azimut;
- préparer les données nécessaires à l'intersection.

2. Passe `intersection-cones`.
- récupérer les rayons `raw-cones`;
- déterminer l'intersection minimale;
- produire `tCones` scalaire.

Règle d'algorithme:

- profils GPU: algorithme bidirectionnel uniquement (marche des voisins avec cache rim entre faces adjacentes, -50% lectures `raw_rim_ecef`);
- référence de parité: GPU exhaustif complet, benchmark-only.

Paramètres utilisateur:

- `stabilityLimit` (défaut 32) : contrôle l'exploration radiale de la marche symétrique. Changement → rejoue `cone-intersections-precompute`.
- `neighborLimit` (défaut 8) : contrôle le nombre de voisins par ville. Changement → rejoue `static-town-precompute` (toute la structure de voisinage).

Sorties nommées:

- `annualTConesByYear[year]`

Correspondance code actuelle:

- GPU exhaustif (benchmark-only): `dispatchConeIntersections(..., { algorithmMode: 1 })`
- WebGL2: `dispatchConeIntersections(...)`
- WebGPU: `dispatchConeIntersections(...)`

Le chemin combiné `combined-raw-intersections` a été supprimé (architecture invalide : pas de barrière globale entre workgroups en WebGPU). Les 2 dispatches séquentiels (raw-cones → cone-intersections) sont la seule approche correcte.

Écart code actuel:

- le cache annualisé est désormais explicite côté runtime; la documentation doit
  maintenant le traiter comme un contrat de replay et non comme un détail
  d'implémentation.
- le point d'attention restant est la mémoire: le payload annuel `RawConePrecompute`
  est proportionnel à `cityCount × azimuthSampleCount`, et `cone-intersections`
  ne doit pas dupliquer cette source.

## Étape 3: Géométrie Finale ⏳ Dépend de T1 + T2

Objectif: produire les sommets finaux, les UVs et la géométrie prête à être
transmise à Babylon.

### Fonction Cible

`buildConeStep3FinalConeGeometry()`

Entrées nommées:

- `annualConeAlphaDictionaryByYear[year]`
- `annualTPaysByYear[year]`
- `annualTConesByYear[year]`
- `staticTown.cityNed2EcefMatrices`
- `restrictionMode`
- `projection`
- `projectionSettings`
- `userScale`
- `coneLengthMeters`
- `azimuthSampleCount`

Traitement attendu:

1. Identifier la ville et le rayon concerné.
2. Reconstituer `rim_ecef` avec la même formule que T2Bis.
3. Calculer `t_raw = length(rim_ecef - origin)`.
4. Récupérer `tPays` et `tCones`.
5. Déduire la limitation effective:
- aucune limitation: `t = t_raw`;
- limitation pays: `t = min(t_raw, tPays)`;
- limitation cônes: `t = min(t_raw, tCones)`;
- limitation pays et cônes: `t = min(t_raw, tPays, tCones)`.
6. Reconstituer le rim final avec `origin + normalize(rim_ecef - origin) * t`.
7. Convertir les coordonnées ECEF en coordonnées géodésiques pour produire les UVs.
8. Appliquer la configuration de projection pour produire les coordonnées affichées.

Sorties nommées:

- `finalConeGeometry`
- `finalConeUvs`
- `displayPositions`

Correspondance code actuelle:

- Pipeline: `computeConesGeometry(...)`
- Backend: `dispatchFinalCones(...)`

État réel:

- `tPays` est branché comme entrée réelle du pipeline cônes GPU.
- `rim_ecef` est calculé à partir d'un contrat partagé entre T2Bis et T3.
- la projection finale est mutualisée via `shared/projection/` et consommée par les pipelines cônes, pays et courbes.
- **Interface fused-cones → final-cones** : le passage `cone-intersections` → `final-cones` ne fait plus de readback CPU en mode `native`. Les données passent par `PIXEL_UNPACK_BUFFER` (buffer TF → texture RGBA32F) sans copie par le CPU. Le readback reste activé uniquement pour `benchmark:parity` afin de valider la parité CPU/GPU.
- **WebGPU** : les `StorageBuffer` sont consommés directement par les shaders ; BabylonJS peut lier un `DataBuffer` Babylon à un `StorageBuffer` WebGPU sans copie.

## Schéma Synthétique

```mermaid
flowchart TD
  A[Étape 1 - Ingestion] --> B[Étape 2 - Enrichissement]
  B --> B1[2.1 Static enrichment\nstaticTown]
  B --> B2[2.2 tPays\nannualTPaysByYear]
  B --> B3[2.3 Annual alpha dictionary\nroadAlpha + terrestrialLinks + cityLinkRanges]
  B3 --> C[Étape 2Bis - Annual tCones cache]
  B1 --> C
  C --> C1[raw-cones pass\nrayons NED]
  C1 --> C2[intersection-cones pass\nGPU bidirectionnel / CPU exhaustif]
  C2 --> C3[annualTConesByYear[year]]
  B2 --> D[Étape 3 - Final geometry]
  B3 --> D
  C3 --> D
  D --> E[finalConeGeometry + finalConeUvs + displayPositions]
```

## Points De Conformite A Verifier

- `tPays` est disponible à la sortie de l'étape 2.
- `2Bis` produit le cache annualisé des `tCones`.
- le chemin exhaustif reste la référence de conformité.
- les profils GPU utilisent l'algorithme bidirectionnel.
- la projection finale est mutualisée entre pays, cônes et courbes.
- les chemins historiques multiples ont convergé vers cette cartographie.

## Interface Fused-Cones → Final-Cones (31.14)

### Contrat

L'interface entre l'étape `cone-intersections` (fused-cones) et l'étape `final-cones` ne doit **pas** imposer de readback CPU en mode `native`.

### Implémentation WebGL2

- **Pass A (`raw-cones`)** : Transform Feedback → buffer TF (`outputBuffer`)
- **Pass B (`cone-intersections`)** : Transform Feedback → buffer TF (`outputBuffer`)
- **Upload vers texture finale** : `PIXEL_UNPACK_BUFFER` + `texImage2D` avec offset 0
  - Élimine le `getBufferSubData` (CPU readback) qui causait des `CONTEXT_LOST_WEBGL` sur ANGLE/Vulkan
  - Le données restent intégralement sur le GPU : TF buffer → texture RGBA32F → shader final-cones
- **Mode `readback`** (benchmark parity uniquement) : conserve le `getBufferSubData` + `texImage2D` avec données CPU pour validation

### Implémentation WebGPU

- Les `StorageBuffer` sont consommés directement par les shaders de calcul ;
- BabylonJS peut lier un `DataBuffer` Babylon à un `StorageBuffer` WebGPU sans copie ;
- pas de readback nécessaire entre `cone-intersections` et `final-cones`.

### Décision d'architecture

Le readback CPU entre fused-cones et final-cones est supprimé pour le mode `performance`. Il est conservé uniquement pour `benchmark:parity` qui nécessite les données en RAM pour la comparaison CPU/GPU.

La voie future pour supprimer également la copie GPU buffer→texture serait d'utiliser un `TEXTURE_BUFFER` (`samplerBuffer`) dans le shader final-cones, sous réserve que `MAX_TEXTURE_BUFFER_SIZE` couvre le payload (`cityCount × azimuthSampleCount`).

## Validation Et Benchmarks (T0)

T0 définit la fondation de non-régression.

- [x] Test e2e `country-ray-cast-parity.spec.ts` (validation path vs WebGL2/WebGPU) — ✅ existe
- [x] Test e2e `app-cone-pipeline` sur dataset réduit avec visibilité des cônes par défaut
- [x] Benchmark réduit scindé en `phase2-synthetic-cone-parity.spec.ts` et `phase2-synthetic-cone-performance.spec.ts` — ✅ existe
- [ ] Vérifier `RUN_PHASE2_SYNTHETIC_BENCHMARK=1 npm run benchmark:phase2` sur toute la matrice
- [x] Vérifier `npm run validate` passe
- [x] Vérifier le benchmark partiel `DEBUG_PHASE2_MAX_RUNS=1`
