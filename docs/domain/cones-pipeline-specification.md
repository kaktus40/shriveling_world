# Cartographie Cible Du Pipeline Cônes

Ce document formalise la cartographie cible du pipeline cônes. Il définit les
étapes métier, les fonctions attendues, les contrats d'entrée/sortie et le
schéma de replay commun aux profils CPU, WebGL2 et WebGPU.

Référence de planification: [`docs/lots/lot-t-cone-pipeline-rewrite.md`](../lots/lot-t-cone-pipeline-rewrite.md).

## État d'avancement

| Sous-section | Contrat documenté | Code existant | Statut |
|---|---|---|---|---|
| 2.1 Static enrichment | `buildConeStep2StaticEnrichment()` | `computeStaticTownPrecomputeCpu(...)` | ✅ |
| 2.2 tPays | `buildConeStep2CountryTPays()` → `annualTPaysByYear` | `computeTpaysCpu()`, shaders GPU, backends, tests | ✅ |
| 2.3 Dictionnaire alpha | `buildConeStep2AnnualAlphaDictionary()` → `annualConeAlphaDictionaryByYear` | `buildAnnualConeAlphaDictionary()`, `AnnualConeAlphaDictionaryEntry` | ✅ |
| 2Bis tCones | `buildConeStep2BisAnnualTConesCache()` → `AnnualTConesCache` | CPU oracle, shaders bidirectionnels GPU | ✅ T2 terminé |
| 3 Finale | `buildConeStep3FinalConeGeometry()` → `finalConeGeometry` | Shaders combinés partiels | ⏳ Prochaine étape |

**T1 est terminé ✅.** tPays (CPU + GPU + tests) et `annualConeAlphaDictionaryByYear` (type + builder + tests) sont implémentés.

**T2 est terminé ✅.** `tCones` scalaire produit par les 3 profils. `stabilityLimit` et `neighborLimit` paramétrables utilisateur. Shaders combinés `combined-raw-intersections` supprimés (race condition entre workgroups).

Validation complémentaire: le fixture Deno de parité confirme la conformité WebGPU/WebGL2 sur `raw-cones`, `cone-intersections` et la chaîne complète `raw-cones -> cone-intersections` sur un cas synthétique réduit. Le backend WebGPU a aussi été durci pour les petits buffers storage avec layout explicite et plancher de 32 bytes, afin d'éviter les faux échecs de validation WebGPU.

**T3 est la suite logique ✅ à démarrer**: shader combiné `combined-raw-final`, projection mutualisée, `userScale` et sortie finale render-ready.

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

### 2.3 Dictionnaire Annuel Des Alphas ✅ Implémenté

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
- `annualConeAlphaDictionaryByYear[year].terrestrialLinks` → `Float32Array` (couples `(azimutRadians, alphaRadians)` entrelacés)
- `annualConeAlphaDictionaryByYear[year].cityLinkRanges` → `Uint32Array` (flat, stride 2: `[offset, count]` par ville)

Note de structure:

- `terrestrialLinks` est le buffer compact global des couples `(azimutRadians, alphaRadians)`;
- `cityLinkRanges` est un tableau plat de `uint32` où chaque ville occupe 2 créneaux consécutifs : `offset` = index du premier couple `vec2` dans `terrestrialLinks`, `count` = nombre de couples consommables;
- en WGSL, ce buffer est bindé en `array<vec2<u32>>` : `cityLinkRanges[cityIndex].x` = offset, `cityLinkRanges[cityIndex].y` = count. Un seul binding, un seul load par ville.

**Données brutes disponibles** — `DynamicTownPrecompute` (produit par `computeDynamicTownPrecomputeForYearCpu()` dans `dynamic-town-cpu.ts`) conserve en interne `cityLinkOffsets` + `cityLinkCounts` séparés. Le builder du dictionnaire les entrelace en `cityLinkRanges`.

| Champ interne | Type | Dans `DynamicTownPrecompute` |
|---|---|---|
| `roadAlpha` | `number` | ✅ |
| `cityLinks` (→ `terrestrialLinks`) | `Float32Array` (vec2) | ✅ |
| `cityLinkOffsets` | `Uint32Array` | ✅ |
| `cityLinkCounts` | `Uint32Array` | ✅ |

**✅ Implémenté :** le type `AnnualConeAlphaDictionaryEntry` et `AnnualConeAlphaDictionary` sont définis dans `src/lib/domain/precompute/types.ts`. Le builder `buildAnnualConeAlphaDictionaryEntry(dynamicTown)` entrelace les champs ; `buildAnnualConeAlphaDictionary(preparedDataset, staticTown)` itère les années. Tests : `tests/unit/compute/annual-cone-alpha-dictionary.test.ts` (7 tests).

**Contrat :**
```ts
type AnnualConeAlphaDictionaryEntry = {
  readonly roadAlpha: number;
  readonly terrestrialLinks: Float32Array;
  readonly cityLinkRanges: Uint32Array; // stride 2: (offset, count) per city, single GPU binding
};

type AnnualConeAlphaDictionary = Map<number, AnnualConeAlphaDictionaryEntry>;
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

- profils GPU: algorithme bidirectionnel uniquement (marche des voisins avec cache rim entre faces adjacentes, -50% lectures `raw_rim_ecef`);
- profil CPU: balayage exhaustif complet servant d'oracle.

Paramètres utilisateur:

- `stabilityLimit` (défaut 32) : contrôle l'exploration radiale de la marche symétrique. Changement → rejoue `cone-intersections-precompute`.
- `neighborLimit` (défaut 8) : contrôle le nombre de voisins par ville. Changement → rejoue `static-town-precompute` (toute la structure de voisinage).

Sorties nommées:

- `AnnualTConesCache[year]`

Correspondance code actuelle:

- CPU oracle: `runCpuConeIntersectionStage(..., 'oracle')`
- WebGL2: `dispatchConeIntersections(...)`
- WebGPU: `dispatchConeIntersections(...)`

Le chemin combiné `combined-raw-intersections` a été supprimé (architecture invalide : pas de barrière globale entre workgroups en WebGPU). Les 2 dispatches séquentiels (raw-cones → cone-intersections) sont la seule approche correcte.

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

- CPU: `computeConesGeometryCpu(...)`
- GPU: `computeConesGeometryGpu(...)`

Écarts code actuels:

- `tPays` n'est pas encore branché comme entrée réelle du pipeline cônes GPU.
- `rim_ecef` doit être mutualisé si la formule diffère entre T2Bis et T3.
- la projection finale n'est pas encore mutualisée dans un shader unique commun
  aux trois pipelines.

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
