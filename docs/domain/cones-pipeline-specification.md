# Cartographie Cible Du Pipeline Cônes

Ce document formalise la cartographie cible du pipeline cônes. Il définit les
étapes métier, les fonctions attendues, les contrats d'entrée/sortie et le
schéma de replay commun aux profils CPU, WebGL2 et WebGPU.

Référence de planification: [`docs/lots/lot-t-cone-pipeline-rewrite.md`](../lots/lot-t-cone-pipeline-rewrite.md).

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

### 2.2 Production De `tPays`

Fonction cible: `buildConeStep2CountryTPays()`

Entrées nommées:

- `preparedDataset`
- `staticTown`
- `annualConeAlphaDictionaryByYear[year]`
- `year`

Traitement attendu:

- solliciter le pipeline pays;
- calculer la distance minimale `tPays` par ville et par azimut;
- rendre `tPays` disponible au pipeline cônes dès la sortie de l'étape 2;
- ne pas retarder la préparation de l'étape 2Bis.

Sorties nommées:

- `annualTPaysByYear[year]`

Écart code actuel:

- `tPays` n'est pas encore exposé comme contrat explicite du pipeline cônes GPU.

### 2.3 Dictionnaire Annuel Des Alphas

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

- `annualConeAlphaDictionaryByYear[year].roadAlpha`
- `annualConeAlphaDictionaryByYear[year].terrestrialLinks`
- `annualConeAlphaDictionaryByYear[year].cityLinkOffsets`
- `annualConeAlphaDictionaryByYear[year].cityLinkCounts`

Note de structure:

- `terrestrialLinks` est le buffer compact global des couples `(azimutRadians, alphaRadians)`;
- `cityLinkOffsets` pointe le premier couple `vec2` de chaque ville dans `terrestrialLinks`;
- `cityLinkCounts` indique le nombre de couples `vec2` consommables pour chaque ville;
- ces deux buffers permettent aux profils GPU de traiter un nombre variable de liens terrestres par ville sans structure dynamique.

Correspondance code actuelle:

- `computeDynamicTownPrecomputeForYearCpu(...)`

## Étape 2Bis: Cache Annualisé Des `tCones`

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

## Étape 3: Géométrie Finale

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

## Validation Et Benchmarks

- les tests e2e Playwright doivent couvrir un chemin réduit de parité pays et un chemin réduit de parité cônes;
- le benchmark applicatif doit séparer les matrices pays et cônes;
- les benchmarks dédiés doivent rester explicites: `app-profile-benchmark`, `cone-benchmark`, `cone-intersection-benchmark`;
- la validation cible inclut `npm run test:e2e`, `npm run benchmark:e2e` et `npm test`.
