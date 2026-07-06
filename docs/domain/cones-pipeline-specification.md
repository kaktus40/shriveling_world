# Cartographie Cible Du Pipeline Cônes

Ce document formalise la cartographie cible du pipeline cônes. Il définit les
étapes métier, les fonctions attendues, les contrats d'entrée/sortie et le
schéma de replay commun aux profils CPU, WebGL2 et WebGPU.

Référence de planification: [`docs/lots/lot-t-cone-pipeline-rewrite.md`](../lots/lot-t-cone-pipeline-rewrite.md).

## État d'avancement

| Sous-section | Contrat documenté | Code existant | Manquant |
|---|---|---|---|
| 2.1 Static enrichment | `buildConeStep2StaticEnrichment()` | `computeStaticTownPrecomputeCpu(...)` | — |
| 2.2 tPays | `buildConeStep2CountryTPays()` → `annualTPaysByYear` | `computeTpaysCpu()`, shaders GPU, backends, tests | Intégration au pipeline cônes GPU |
| 2.3 Dictionnaire alpha | `buildConeStep2AnnualAlphaDictionary()` → `annualConeAlphaDictionaryByYear` | `computeDynamicTownPrecomputeForYearCpu(...)` (produit les champs bruts) | **Type & builder du dictionnaire** |
| 2Bis tCones | `buildConeStep2BisAnnualTConesCache()` → `AnnualTConesCache` | CPU oracle, shaders bidirectionnels GPU | Cache annualisé nommé |
| 3 Finale | `buildConeStep3FinalConeGeometry()` → `finalConeGeometry` | Shaders combinés partiels | tPays branché, projection mutualisée |

**T1 est le lot actif.** tPays est implémenté (CPU + GPU + tests). Le dictionnaire annuel des alphas (`annualConeAlphaDictionaryByYear`) est documenté mais pas encore codé.

## Contrats Cibles

```ts
type AnnualConeAlphaDictionary = {
  [year: number]: {
    roadAlpha: number;
    terrestrialLinks: Float32Array; // compact vec2 buffer: ordered (azimuthRadians, alphaRadians) pairs for terrestrial transport edges
    cityLinkOffsets: Uint32Array; // per-city start index into terrestrialLinks
    cityLinkCounts: Uint32Array; // per-city number of (azimuth, alpha) pairs
  };
};

type AnnualTPaysDictionary = {
  [year: number]: Float32Array; // ville x azimut -> tPays
};

type AnnualTConesCache = {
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
- `staticTown.cityPairInvariants`
- `staticTown.cityPairSectorIndexes`
- `staticTown.cityPairCurveControlsEcef`
- `staticTown.overlapCandidates`
- `staticTown.overlapCandidateCounts`

Correspondance code actuelle:

- `computeStaticTownPrecomputeCpu(...)`

### 2.2 Production De `tPays` ✅ Implémenté

Fonction cible: `buildConeStep2CountryTPays()`

Entrées nommées:

- `preparedDataset`
- `staticTown`
- `annualConeAlphaDictionaryByYear[year]` (prévu mais pas encore branché — le CPU oracle lit directement les données brutes)
- `year`

Traitement attendu:

- solliciter le pipeline pays;
- calculer la distance minimale `tPays` par ville et par azimut (algorithme: grand cercle × arêtes du polygone pays);
- rendre `tPays` disponible au pipeline cônes dès la sortie de l'étape 2;
- ne pas retarder la préparation de l'étape 2Bis.

Sorties nommées:

- `annualTPaysByYear[year]` → `Float32Array[cityCount × azimuthSampleCount]`

**Fichiers implémentés :**

| Rôle | Fichier |
|---|---|
| Oracle CPU (algorithme) | `src/lib/domain/precompute/cpu/country-ray-cast.ts` (189 lignes) |
| Wrapper CPU oracle | `src/lib/compute/cpu/country-ray-cast.ts` |
| Shader WebGPU | `kernels/country-ray-cast/webgpu.wgsl` |
| Shader WebGL2 | `kernels/country-ray-cast/webgl2.vert` |
| Backend WebGPU | `backends/webgpu-country-ray-cast.ts` (157 lignes) |
| Backend WebGL2 | `backends/webgl2-country-ray-cast.ts` (112 lignes) |
| Tests unitaires CPU | `tests/unit/compute/country-ray-cast.test.ts` (204 lignes) |
| Test e2e parité GPU | `tests/e2e/country-ray-cast-parity.spec.ts` (81 lignes) |

**Statut :** ✅ CPU, WebGPU et WebGL2 sont codés et testés. Reste à brancher `tPays` comme entrée explicite du pipeline cônes GPU (étape 3) une fois T1 finalisé.

### 2.3 Dictionnaire Annuel Des Alphas ⚠️ Partiellement implémenté

Fonction cible: `buildConeStep2AnnualAlphaDictionary()`

Entrées nommées:

- `preparedDataset`
- `staticTown`
- `year`

Traitement attendu:

- calculer `roadAlpha` pour l'année choisie;
- calculer la liste ordonnée des couples `(azimutRadians, alphaRadians)` pour les edges de transport terrestre entre deux villes dans un buffer compact vec2;
- calculer, pour chaque ville, `cityLinkOffsets` et `cityLinkCounts` afin de retrouver ses alphas terrestres sans taille prédéfinie;
- produire un dictionnaire indexé par année;
- préparer l'étape 2Bis sans faire le calcul des `tCones`.

Note de cadrage:

- le code dispose déjà de `preparedDataset.yearlyRoadAlphaRadians`;
- `annualConeAlphaDictionaryByYear` formalise ce contrat pour le pipeline cônes.

Sorties nommées:

- `annualConeAlphaDictionaryByYear[year].roadAlpha` → `number`
- `annualConeAlphaDictionaryByYear[year].terrestrialLinks` → `Float32Array` (couples `(azimut, alpha)` entrelacés)
- `annualConeAlphaDictionaryByYear[year].cityLinkOffsets` → `Uint32Array` (offset par ville dans `terrestrialLinks`)
- `annualConeAlphaDictionaryByYear[year].cityLinkCounts` → `Uint32Array` (nombre de couples par ville)

Note de structure:

- `terrestrialLinks` est le buffer compact global des couples `(azimutRadians, alphaRadians)`;
- `cityLinkOffsets` pointe le premier couple `vec2` de chaque ville dans `terrestrialLinks`;
- `cityLinkCounts` indique le nombre de couples `vec2` consommables pour chaque ville;
- ces deux buffers permettent aux profils GPU de traiter un nombre variable de liens terrestres par ville sans structure dynamique.

**Données brutes disponibles** (produites par `computeDynamicTownPrecomputeForYearCpu()` dans `dynamic-town-cpu.ts`) :

| Champ | Type | Existant |
|---|---|---|
| `roadAlpha` | `number` | ✅ dans `DynamicTownPrecompute` |
| `terrestrialLinks` | `Float32Array` (vec2) | ✅ sous le nom `cityLinks` (même structure) |
| `cityLinkOffsets` | `Uint32Array` | ✅ déjà présent |
| `cityLinkCounts` | `Uint32Array` | ✅ déjà présent |

**Ce qui manque :** un type `AnnualConeAlphaDictionary` explicite et un builder `buildAnnualConeAlphaDictionary(preparedDataset, year) → AnnualConeAlphaDictionary` qui formalise le contrat nommé. Actuellement ces champs sont produits mais pas exposés sous la forme documentée.

**Contrat cible :**
```ts
type AnnualConeAlphaDictionary = {
  [year: number]: {
    roadAlpha: number;
    terrestrialLinks: Float32Array;
    cityLinkOffsets: Uint32Array;
    cityLinkCounts: Uint32Array;
  };
};
```

## Étape 2Bis: Cache Annualisé Des `tCones` ⏳ Dépend de T1

Objectif: produire en arrière-plan le cache annualisé des intersections
scalaire `tCones`.

### Fonction Cible

`buildConeStep2BisAnnualTConesCache()`

Entrées nommées:

- `staticTown.cityNed2EcefMatrices`
- `staticTown.cityPairInvariants`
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

- profils GPU: algorithme bidirectionnel uniquement;
- profil CPU: balayage exhaustif complet servant d'oracle.

Sorties nommées:

- `AnnualTConesCache[year]`

Correspondance code actuelle:

- CPU oracle: `runCpuConeIntersectionStage(..., 'oracle')`
- WebGL2: `dispatchConeIntersections(...)` ou chemin combiné `dispatchCombinedRawIntersections(...)`
- WebGPU: `dispatchConeIntersections(...)` ou chemin combiné `dispatchCombinedRawIntersections(...)`

Écart code actuel:

- le cache annualisé est encore implicite dans le runtime, pas encore un contrat
  partagé et nommé partout.

## Étape 3: Géométrie Finale ⏳ Dépend de T1 + T2

Objectif: produire les sommets finaux, les UVs et la géométrie prête à être
transmise à Babylon.

### Fonction Cible

`buildConeStep3FinalConeGeometry()`

Entrées nommées:

- `annualConeAlphaDictionaryByYear[year]`
- `annualTPaysByYear[year]`
- `AnnualTConesCache[year]`
- `staticTown.cityNed2EcefMatrices`
- `restrictionMode`
- `projection`
- `projectionSettings`
- `userScale`
- `coneLengthMeters`
- `azimuthSampleCount`

Traitement attendu:

1. Identifier la ville et le rayon concerné.
2. Calculer l'alpha du rayon concerné.
3. Récupérer `tPays` et `tCones`.
4. Déduire la limitation effective:
- aucune limitation: `rim_ecef`;
- limitation pays: min avec `tPays`;
- limitation cônes: min avec `tCones`;
- limitation pays et cônes: min(`tPays`, `tCones`).
5. Convertir les coordonnées ECEF en coordonnées géodésiques pour produire les UVs.
6. Appliquer la configuration de projection pour produire les coordonnées affichées.

Sorties nommées:

- `finalConeGeometry`
- `finalConeUvs`
- `displayPositions`

Correspondance code actuelle:

- CPU: `computeConesGeometryCpu(...)`
- GPU: `computeConesGeometryGpu(...)`

Écarts code actuels:

- `tPays` n'est pas encore branché comme entrée réelle du pipeline cônes GPU.
- la projection finale n'est pas encore mutualisée dans un shader unique commun
  aux trois pipelines.

## Schéma Synthétique

```mermaid
flowchart TD
  A[Étape 1 - Ingestion] --> B[Étape 2 - Enrichissement]
  B --> B1[2.1 Static enrichment\nstaticTown]
  B --> B2[2.2 tPays\nannualTPaysByYear]
  B --> B3[2.3 Annual alpha dictionary\nroadAlpha + terrestrialLinks + cityLinkOffsets + cityLinkCounts]
  B3 --> C[Étape 2Bis - Annual tCones cache]
  B1 --> C
  C --> C1[raw-cones pass\nrayons NED]
  C1 --> C2[intersection-cones pass\nGPU bidirectionnel / CPU exhaustif]
  C2 --> C3[AnnualTConesCache[year]]
  B2 --> D[Étape 3 - Final geometry]
  B3 --> D
  C3 --> D
  D --> E[finalConeGeometry + finalConeUvs + displayPositions]
```

## Points De Conformite A Verifier

- `tPays` doit etre disponible a la sortie de l'etape 2.
- `2Bis` doit produire le cache annualise des `tCones`.
- le CPU reste l'oracle exhaustif.
- les profils GPU utilisent l'algorithme bidirectionnel.
- la projection finale doit etre mutualisee entre pays, cones et courbes.
- les chemins historiques multiples doivent converger vers cette cartographie.

## Validation Et Benchmarks (T0)

T0 définit la fondation de non-régression.

- [x] Test e2e `country-ray-cast-parity.spec.ts` (CPU oracle vs WebGL2/WebGPU) — ✅ existe
- [ ] Test e2e `app-cone-pipeline` sur dataset réduit avec visibilité des cônes par défaut
- [x] Benchmark `cone-benchmark.spec.ts` — ✅ existe
- [x] Benchmark `cone-intersection-benchmark.spec.ts` — ✅ existe
- [ ] Vérifier `npm run test:e2e` passe (nécessite l'intégration complète du pipeline)
- [ ] Vérifier `npm run benchmark:e2e` passe
- [ ] Vérifier `npm test` passe
