# Phases de préparation des données de dataset — profil WebGPU

**Version:** 1.0 (2026-09-02)
**Périmètre :** profil **WebGPU uniquement**. Les profils WebGL2 (CPU et GPU) ont un pipeline équivalent, mais leur détail est hors de portée de ce document. Les phases sont présentées dans l'ordre d'exécution.

> Les noms de fonctions et de fichiers correspondent au code source (`src/`). Les
> phases marquées **GPU** s'exécutent en WebGPU (shader compute) ; les phases
> **CPU** s'exécutent en JavaScript sur le fil principal.
>
> Notebook d'entrée : `PreparedDataset` (produit par `prepareDataset`). Source
> de vérité des scopes : tableau « Catalogue centralisé » de `data-dictionary.md`.
>
> Pour le détail des **fonctions** (signatures complètes, algorithmes, références
> `fichier:ligne`) : voir [`methods-dictionary.md`](./methods-dictionary.md).

## Vue d'ensemble

```
┌─ CPU ─────────────────────────────────────────────┐
│ 1. loadAppDataset         → PreparedDataset       │
│ 2. prepareBoundaryPrecompute → contours + nVectors│
└──────────────┬─────────────────────────────────────┘
               ▼  computeStaticTownPrecomputeWithWebGpu
┌─ GPU ─────────────────────────────────────────────┐
│ 3. static-town          → cityNed2EcefMatrices    │
│ 4. pairwise-table       → azimuthBits, distanceRadians
│ 5. static-selection     → overlapCandidates, coneLengthMeters
│ 6. curve-control-points → curveControlPointsEcef  │
│ 7. height-kernel        → hBuffer (points élevés) │
└──────────────┬─────────────────────────────────────┘
               ▼
┌─ CPU ─────────────────────────────────────────────┐
│ 8. buildCurveInvariantAtlas ← hBuffer             │
│ 9. buildEdgeAlphaAtlas                            │
│10. buildModeAlphaTable                            │
└──────────────┬─────────────────────────────────────┘
               ▼
┌─ GPU ─────────────────────────────────────────────┐
│11. edge-alpha-phase   → EdgeAlphaPhaseOutput      │
│    + filtre          → terrestrialLinks (par an)  │
└───────────────────────────────────────────────────┘
```

**Scopes rattachés** : phases 1-2 → **dataset** ; phases 3-10 → **topology**
(recalculées si un paramètre topologique change : `sectorCount`, `neighborLimit`,
point spacing, etc.) ; phase 11 → alimente le cache **per-year** (chaque année
n'écrit que les liens actifs cette année-là).

---

## Phase 1 — Chargement & préparation du dataset (CPU)

Fichiers : `lib/application/app/dataset-loader.ts`, `lib/domain/dataset/preparation.ts`

```
FONCTION loadAppDataset(datasetKey, fetchFn):
  fichiers  = decompresser(chargerBundle(datasetKey))      # JSON gzippé
  parse     = parseSourceDataset(fichiers)                  # CSV villes/edges + timeline
  ingéré    = ingestDataset(parse)                          # validation
  prep      = prepareDataset(ingéré)
                 # tri villes par code (ord. lexico.), cityIndex stable,
                 # degrés → radians
  geojson   = loadCountryGeojson(fichiers)                  # frontières pays
  contours  = extractCountryContours(geojson)
  cityContourIndexes = buildCityContourIndexes(prep.cities, contours)
                            # pour chaque ville : index du contour pays qui
                            # la contient (pointInRing), -1 si aucun pays
  RENVOYER { prep, geojson, contours, cityContourIndexes }
```

**Sortie `PreparedDataset`** :
- `cities[]` : `{ cityIndex, code, name, latitudeRadians, longitudeRadians, yearlyRoadAlphaDegrees }`
- `edges[]` : `{ originCityIndex, destinationCityIndex }` (index, pas de coordonnées)
- `transportNetwork` (edges scientifiques), `transportModes`, `timeline` (alpha/an/mode)
- `cityLonLatRadians : Float32Array` plat `[lon, lat, ...]`
- `yearValues[]` : années triées

---

## Phase 2 — Précompute des contours pays (CPU)

Fichier : `lib/domain/geography/precompute.ts`

```
FONCTION prepareBoundaryPrecompute(geojson, options):
  contours = extractCountryContours(geojson)
               # anneaux externes de 1er niveau (Polygon/MultiPolygon)
  countryContourBuffer = packContoursDensifiés(contours)
                           # [lon, lat, lon, lat, ...] sur toutes les frontières
  countryContourNVectorBuffer = buildNVectorBuffer(countryContourBuffer)
                           # [lon,lat] radians → (cos(lat)cos(lon), cos(lat)sin(lon), sin(lat))
  countryContourOffsets[i], countryContourSizes[i]
                           # index de départ / nb sommets de chaque contour
  countryGeometries = triangulation Delaunay par contour
                           # (sommet dedans → triangle gardé), maillage rendu
  RENVOYER { countryContourBuffer, countryContourNVectorBuffer,
             countryContourOffsets, countryContourSizes,
             countryGeometries, contours }
```

**Sorties** : n-vectors des frontières (matériel pour le ray-cast pays) + maillage des pays.

---

## Phase 3 — Matrices NED→ECEF par ville (GPU)

Fichier : `lib/compute/backends/static-town-runtime.ts` (fonction `computeStaticTownPrecomputeWithWebGpu`), kernel `lib/compute/kernels/static-town/webgpu.wgsl`

```
# bindings: 0 = cityLonLat (f32[2] par ville),
#           1 = uniforms (cityCount, radiusBits, sectorCount),
#           2 = matrices de sortie (f32[16] par ville)
# dispatch : 1 workgroup par ville (taille 64)

POUR CHAQUE ville:
  R = 6 371 000 m   # rayon terrestre
  colonne0 = North = (−sin(lat)·cos(lon), −sin(lat)·sin(lon), cos(lat))
  colonne1 = East  = (−sin(lon), cos(lon), 0)
  colonne2 = Down  = (−cos(lat)·cos(lon), −cos(lat)·sin(lon), −sin(lat))
  colonne3 = ECEF  = (R·cos(lat)·cos(lon), R·sin(lat), R·cos(lat)·sin(lon), 1)
  matrice[ville] = 4 × 4 (16 f32)
```

**Sortie** : `cityNed2EcefMatrices : Float32Array` de `cityCount × 16`. Trame locale NED (Nord-Est-Bas) + position ECEF de chaque ville. **Consommée par toutes les phases aval** (paires, courbes, cônes).

---

## Phase 4 — Table des paires (GPU)

Fichier : `lib/compute/backends/pairwise-table-runtime.ts` (`preparePairwiseTableWebGpu` / `runPairwiseTableWebGpu`), kernel `lib/compute/kernels/pairwise-table/webgpu.wgsl`. Fallback CPU : `buildPairwiseTableFromMatrices` (`lib/domain/topology/static-town/pair-metrics.ts`).

```
POUR CHAQUE paire (origine, dest), index = origine·cityCount + dest:
  dLon = lon_dest − lon_origine
  distanceRadians = acos( sin(lat1)·sin(lat2) + cos(lat1)·cos(lat2)·cos(dLon) )
  bearing = atan2( sin(dLon)·cos(lat2),
                   cos(lat1)·sin(lat2) − sin(lat1)·cos(lat2)·cos(dLon) )
  azimuthBits = clamp( round(bearingDegrés·100), 0, 35 999 )   # résolution 0,01°
```

**Sortie** `PairwiseTablePayload` : `{ azimuthBits: Uint32Array, distanceRadians: Float32Array }` de `cityCount²` entrées. Distance = arc grand-cercle en radians (mètres = `R · distanceRadians`).

---

## Phase 5 — Sélection des voisins / overlap (GPU, 3 passes)

Fichier : `lib/compute/backends/static-town-selection-gpu.ts` (`createStaticTownSelectionGpuRunner`). Shaders `SECTOR_SHADER_SOURCE`, `COMPOSE_SHADER_SOURCE` inline.

```
PAS A (secteur) — dispatch (⌈cityCount/64⌉, sectorCount):
  POUR CHAQUE couple (ville, secteur azimuthal):
    scanner toutes les villes destination
    garder les neighborLimit plus proches du secteur (tri insertion)
    maj atomique de la distance max globale

PAS B (compose) — dispatch (⌈cityCount/64⌉, 1):
  POUR CHAQUE ville:
    round-robin entre secteurs (profondeur 0, 1, 2, …)
      → diversité angulaire des voisins, max maxNeighbors
    overlapCandidates[ville·stride + k] = k-ième candidat (stride = neighborLimit)
    overlapCandidateCounts[ville]        = nb de candidats valides

PAS C (derive_cone_length) — 1 seul thread:
  coneLengthMeters = R · min(0,99, 2 · distanceMaxVoisin)
```

**Sorties** : `{ overlapCandidates, overlapCandidateCounts, coneLengthMeters }`. La longueur du cône = 2 × distance du voisin le plus lointain (bornée à 0,99·R pour éviter la dégénérescence).

---

## Phase 6 — Points de contrôle Bézier (GPU)

Fichier : `lib/compute/backends/curve-control-points-runtime.ts` (`prepareCurveControlPointsWebGpu` / `runCurveControlPointsWebGpu`), kernel `lib/compute/kernels/curve-control-points/webgpu.wgsl`. Fallback CPU : `buildCurveControlPointsEcef` (`lib/domain/topology/curve-invariants/control-points.ts`).

```
POUR CHAQUE edge aérien/maritime (non terrestre):
  A = position ECEF origine (colonne 3 de la matrice)
  B = position ECEF destination
  P_temp = A + (B − A) · 0,25        # 1/4 de la corde
  Q_temp = A + (B − A) · 0,75        # 3/4 de la corde
  P = projeterSphère(P_temp)         # normaliser puis × R
  Q = projeterSphère(Q_temp)
  courbe[edge] = [A, P, Q, B]        # 16 f32 (4 × vec4)
```

**Sortie** : `curveControlPointsEcef : Float32Array` de `edgeCount × 16` — points de contrôle cubique Bézier sur la sphère.

---

## Phase 7 — Kernel de hauteur (GPU)

Fichier : `lib/compute/kernels/curve-control-points/height-kernel/webgpu.wgsl` (kernel S2+S3 fusionné, méthode de la **sécante** — remplace l'ancienne recherche binaire ; cadre CPU : `findHeightForTargetLength` dans `curve-control-points-runtime.ts`).

```
Entrées : curveControls (GPU), vmodeBuffer (vitesses m/s par edge),
          vmaxMps, thetaRad (angle, dérive de l'année), R = 6 371 000 m

POUR CHAQUE edge (1 thread/edge, workgroup 64):
  Vmodel = (R·θ ≤ 2 000 000 m)  ?  (R·θ·Vmode) / 2 000 000  :  Vmode     # règle 2000 km
  speedRatio = (Vmax·θ) / (2·Vmodel)                          # §3.6
  L_target   = θ·R·speedRatio                                 # longueur d'arc visée

  SI speedRatio ≤ 1 : h = 0                                    # inutile d'élever
  SINON:
    h₀ = 0
    h₁ = θ·R·max(1, speedRatio − 1)·0,5
    POUR k = 1 .. jusqu'à 50 itérations:
      L[k] = longueurArcBézier(A, P_dir·(R+h[k]), Q_dir·(R+h[k]), B)
              # quadrature de Gauss-Legendre à 5 points de la dérivée de Bézier
      |L[k] − L_target| ≤ 10 m  →  terminer
      slope = (L[k] − L[k−1]) / (h[k] − h[k−1])
      SI |slope| < 1e-6 : terminer                            # garde de division
      h[k+1] = h[k] − (L[k] − L_target) / slope               # itération sécante

  P_final = P_dir·(R+h) ; Q_final = Q_dir·(R+h)               # élévation radiale
  hBuffer[edge] = [A, P_final, Q_final, B]
```

**Sortie** : `hBuffer` — points de contrôle élevés de `h` mètres au-dessus de la sphère, consommés par `final-curves` et l'atlas (phase 8).

---

## Phase 8 — Atlas des invariants de courbes (CPU)

Fichier : `lib/domain/topology/curve-invariants/curve-invariant-atlas.ts` (`collectCurveInvariantEdges`, `buildCurveInvariantAtlas`)

```
FONCTION buildCurveInvariantAtlas(pairwise, prepared, merged, matrices, hBuffer?):
  edges = collectCurveInvariantEdges(transportNetwork)
            # filtre : garde uniquement les edges non terrestres (air/mer)
  POUR CHAQUE edge:
    edgeOriginIndexes[i]  = index ville origine
    edgeDestIndexes[i]    = index ville destination
    distanceRadians[i]    = valueur pairwiseTable[origine·C + dest]
    curveControlPointsEcef[i]
      = (hBuffer fourni ? hBuffer[i] : buildCurveControlPointsEcef(...))
```

**Sortie** `CurveInvariantAtlas` : `{ edgeCount, edgeOriginIndexes, edgeDestIndexes, distanceRadians, curveControlPointsEcef }`. Base du cache annuel (`yearly-edge-samples.ts`).

---

## Phase 9 — Atlas edge-alpha (CPU)

Fichier : `lib/domain/topology/build-edge-alpha-atlas.ts` (`buildEdgeAlphaAtlas`, `buildModeDenseIndexTable`)

```
FONCTION buildEdgeAlphaAtlas(merged, prepared, timeline, pairwise?):
  modeDenseIndexes ← densification des codes transport
                      # codes sparse → index denses 0..N−1 + terrestrialModeBits
  POUR CHAQUE edge:
    records[i]      = (destIndex, azimuthBits, yearsPacked)
                          # yearsPacked = (yearEnd << 16) | yearBegin
    modeDenseIndexes[i]
    edgePairIndexes[i] = origine·cityCount + destination
  cityRanges = groupement par ville origine → (offset, count)
```

**Sortie** `EdgeAlphaAtlas` : `{ records, modeDenseIndexes, edgePairIndexes, cityRanges, modes, totalEdges }`. Les `azimuthBits` proviennent de la table des paires (source unique de vérité) quand elle est fournie.

---

## Phase 10 — Table alpha par mode (CPU)

Fichier : `lib/domain/topology/edge-alpha/phase.ts` (`buildModeAlphaTable`)

```
FONCTION buildModeAlphaTable(timeline, modes):
  table[annéeIndex × modeCountDense + modeDense] = alpha (radians)
          # angle du cône en sommet atteint cette année-là pour ce mode
          # défaut : π/2 si valeur manquante
```

**Sortie** `ModeAlphaTable` : `{ table: Float32Array, yearCount, denseModeCount }`.

---

## Phase 11 — Phase edge-alpha (GPU) + filtre (GPU)

Fichier : `lib/compute/backends/edge-alpha-phase-runtime.ts` (variante standard `edge-alpha-phase/webgpu.wgsl`, variante **fusible** `edge-alpha-phase-fused/webgpu.wgsl` qui fusionne la table des paires avec l'atlas, et **filtre** `filter-phase.wgsl` en 3 passes).

```
POUR CHAQUE couple (année, edge) — 1 thread par couple:
  SI edge actif cette année (yearsPacked couvre l'année)
        ET edge terrestre (terrestrialModeBits):
    edgeAzimuthRadians[i] = azimuthBits → radians
    edgeAlphaRadians[i]   = ModeAlphaTable[année, modeDense]
  SINON : (0, −1)                                   # inactif cette année

# filtre GPU (3 passes) — extraction des liens terrestres actifs par année :
PAS A  : compter les liens actifs par ville origine
PAS B  : somme préfixe → offsets
PAS C  : scatter → terrestrialLinks (vec2) + cityLinkRanges (par année, ville)
```

**Sorties** : `EdgeAlphaPhaseOutput` = `{ yearOffsets, cityRanges, edgeAzimuthRadians, edgeAlphaRadians, edgeDestinationCityIndexes, edgeTransportModeCodes }`, plus la chaîne GPU-résidente pour les filtrages annuels.

---

## Récapitulatif

| # | Phase | Fichier | Exécution | Sortie clé |
|---|-------|---------|-----------|-----------|
| 1 | Chargement + préparation | `dataset-loader.ts`, `preparation.ts` | CPU | `PreparedDataset` |
| 2 | Contours pays | `geography/precompute.ts` | CPU | n-vectors contours, `countryGeometries` |
| 3 | Matrices NED→ECEF | `static-town-runtime.ts` | **GPU** | `cityNed2EcefMatrices` |
| 4 | Table des paires | `pairwise-table-runtime.ts` | **GPU** | `azimuthBits`, `distanceRadians` |
| 5 | Sélection voisins | `static-town-selection-gpu.ts` | **GPU** | `overlapCandidates`, `coneLengthMeters` |
| 6 | Points de contrôle | `curve-control-points-runtime.ts` | **GPU** | `curveControlPointsEcef` |
| 7 | Kernel de hauteur | `height-kernel/webgpu.wgsl` | **GPU** | `hBuffer` (sécante) |
| 8 | Atlas des invariants | `curve-invariant-atlas.ts` | CPU | `CurveInvariantAtlas` |
| 9 | Atlas edge-alpha | `build-edge-alpha-atlas.ts` | CPU | `EdgeAlphaAtlas` |
| 10 | Table alpha/mode | `edge-alpha/phase.ts` | CPU | `ModeAlphaTable` |
| 11 | Phase edge-alpha + filtre | `edge-alpha-phase-runtime.ts` | **GPU** | `EdgeAlphaPhaseOutput`, `terrestrialLinks` |