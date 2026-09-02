# Dictionnaire des méthodes/fonctions de transformation — profil WebGPU

**Version:** 1.1 (2026-09-02)
**Purpose:** Inventaire des fonctions qui transforment les données du dataset, du chargement brut jusqu'aux buffers consommés par les pipelines de rendu. Complète `data-dictionary.md` (quoi : les buffers) et `dataset-preparation-phases.md` (quand : l'ordre des phases) en documentant le **comment** (signatures, algorithmes, pseudo-code) pour le profil **WebGPU**.

> ⚠️ **À maintenir à jour (à compléter)** : chaque fonction renvoie à
> `fichier:ligne` du code actuel. Toute modification de signature, de
> comportement ou de pipeline doit être reportée ici, en miroir du catalogue
> centralisé de `data-dictionary.md`. Les fonctions **per-year / dynamic-town**
> sont identifiées mais pas encore détaillées (voir §12).
>
> ⚠️ Le tableau « Récapitulatif croisé (fonction → buffers du catalogue) » en
> bas de page est la **source des diagrammes PNG** (`scripts/generate-methods-dictionary-graphs.mjs`,
> colonnes Consomme | Fonction | Produit). Toute évolution d'une fonction
> (ajout, renommage, suppression, changement de buffers consommés/produits)
> doit y être reportée, sinon les graphes seront désynchronisés du code.

## Conventions

- **Nomenclature GPU** : triplets `prepare*WebGpu` (compile le pipeline) / `run*WebGpu` (dispatch, lecture back optionnelle) / `dispose*WebGpu` (teardown).
- **Jumeau CPU** : référence mathématique identique au kernel GPU, utilisée pour les tests/régressions ou comme fallback.
- **Jumeau WebGL2** : chemin de repli non-WebGPU (hors périmètre mais synonime).
- **Scope** : dataset / topology / per-year / per-dispatch / on-demand (glossaire de `data-dictionary.md`).
- **Lecture back** : transfert GPU→CPU via staging buffer + `mapAsync`.

## Vue d'ensemble — récapitulatif par phase

| Phase | Famille | Fonctions principales | Exécution | Scope |
|------|---------|----------------------|-----------|-------|
| 1 | Chargement | `loadAppDataset`, `parseSourceDatasetFromBundle`, `ingestDataset`, `prepareDataset`, `buildCityContourIndexes` | CPU | dataset |
| 2 | Géographie | `prepareBoundaryPrecompute`, `extractCountryContours`, `generateCountryGeometry`, `buildNVectorBuffer`, `pointInRing` | CPU | dataset |
| 3 | Static town | `computeStaticTownPrecomputeWithWebGpu` (kernel `static-town`) | GPU | dataset |
| 4 | Paires | `prepare/runPairwiseTableWebGpu[GpuResident]`, `readbackPairwiseTableGpuBuffer`, `buildPairwiseTableFromMatrices` | GPU + readback | dataset |
| 5 | Sélection voisins | `createStaticTownSelectionGpuRunner` (3 passes), `assembleStaticTownPrecompute`, `computeConeLengthMeters` | GPU / CPU | dataset |
| 6 | Courbes | `prepare/runCurveControlPointsWebGpu`, `buildCurveControlPointEdgePairs`, `buildCurveControlPointsEcef` | GPU + readback | dataset |
| 7 | Hauteur | `prepare/runHeightKernelWebGpu`, `findHeightForTargetLength`, `computeVmodel`, `computeSpeedRatio`, `bezierArcLength` | GPU / CPU | dataset |
| 8 | Atlas invariants | `collectCurveInvariantEdges`, `buildCurveInvariantAtlas` | CPU | dataset |
| 9 | Atlas edge-alpha | `buildEdgeAlphaAtlas`, `buildModeDenseIndexTable`, `azimuthToBits`, `packYears` | CPU | topology |
| 10 | Table alpha/mode | `buildModeAlphaTable` | CPU | topology |
| 11 | Phase edge-alpha | `prepare/runEdgeAlphaPhaseWebGpu[Fused]`, `prepare/runFilterPhaseWebGpu`, `computeEdgeAlphaPhase` | GPU + readback | per-year |
| 12 | À compléter | cache annuel : `yearly-edge-samples.ts`, `annual-transport-edge-scan.ts`, `dynamic-town/*`, `computeTpays` | CPU / GPU | per-year |

---

## Phase 1 — Chargement & préparation du dataset (CPU)

Fichiers : `src/lib/application/app/dataset-loader.ts`, `src/lib/domain/dataset/ingestion.ts`, `src/lib/domain/dataset/preparation.ts`

### `loadAppDataset` — orchestration
- **Fichier** : `dataset-loader.ts:376`
- **Signature** :
```ts
export async function loadAppDataset(
  datasetKey: AppDatasetKey,
  onProgress?: (e: number | AppDatasetLoadEventPhase | AppDatasetLoadEventIssue) => void | Promise<void>,
  fetchFn: typeof fetch = fetch,
  onTiming?: (e: AppDatasetLoadTimingEvent) => void | Promise<void>,
  boundaryOptions: Partial<BoundaryPrecomputeOptions> = {},
): Promise<PreparedAppDataset>
```
- **Rôle** : charge l'archive compressée, parse les CSV, ingère, prépare, charge les frontières GeoJSON, exécute `prepareBoundaryPrecompute` et `buildCityContourIndexes`, assemble `PreparedAppDataset`.
- **Pseudo-code** :
```
FONCTION loadAppDataset(datasetKey, onProgress?, fetchFn, onTiming?, boundaryOptions):
  fichiers   ← loadBundledDatasetFiles(fetchFn, datasetKey)      # fetch + inflate pako
  source     ← parseSourceDatasetFromBundle(context, fichiers)    # CSV → SourceDataset + timeline
  ingéré     ← ingestDataset(source)                              # validation + trim
  prep       ← prepareDataset(ingéré)                             # tri villes, radians, index
  geojson    ← loadCountryGeojson(fichiers)                       # frontières GeoJSON
  boundary   ← prepareBoundaryPrecompute(geojson, boundaryOptions)# maillages + buffers contours
  contourIdx ← buildCityContourIndexes(prep.cities, boundary.contours)
  RENVOYER PreparedAppDataset{ prep, boundary, contourIdx, geojson, appDatasetKey }
```

### `loadBundledDatasetFiles`
- **Fichier** : `dataset-loader.ts:352`
- **Signature** : `(fetchFn: typeof fetch, datasetKey: string): Promise<SourceFile[]>`
- **Pseudo-code** :
```
binaire ← fetch(`/datasets/{datasetKey}`)
json    ← pako.inflate(binaire)
RENVOYER [{ name, text } pour chaque entrée du bundle]
```

### `parseSourceDatasetFromBundle`
- **Fichier** : `dataset-loader.ts:226` (interne)
- **Signature** : `(context: DatasetParseContext, files: readonly SourceFile[]): Promise<SourceDatasetWithTimeline>`
- **Rôle** : identifie/fusionne les fichiers scientifiques (cities + transport), calcule la `scientificTimeline`, produit `SourceCityRecord[]` + `SourceEdgeRecord[]` (alphas routières annuelles en degrés).
- **Pseudo-code** :
```
csvCities / csvTransport ← identifier les fichiers par en-têtes normalisés
merge   ← fusionner les enregistrements sources (cities + transport network)
timeline ← computeScientificTimeline(merge)      # années, alphas par mode
RENVOYER { cities, edges, scientificTimeline, scientificDataset }
```

### `ingestDataset`
- **Fichier** : `ingestion.ts:10`
- **Signature** : `(source: SourceDataset): IngestedDataset`
- **Pseudo-code** :
```
assert(datasetKey.nonVide)
assert(≥ 1 ville)
POUR CHAQUE ville : assert(code non vide ET code unique)
POUR CHAQUE edge  : assert(origine ET destination ∈ codes connus)
RENVOYER copie trimée (datasetKey, code, name, originCode, destinationCode)
```

### `prepareDataset`
- **Fichier** : `preparation.ts:18`
- **Signature** : `(dataset: IngestedDataset): PreparedDataset`
- **Pseudo-code** :
```
villesTriées ← trier(dataset.cities, par code lexicographique)
POUR i = 0..n−1 :
    cityIndexByCode[villes[i].code] ← i
    villes[i] → PreparedCity{ cityIndex:i, lon,lat en radians via degreesToRadians,
                              yearlyRoadAlphaDegrees }
edges → { originCityIndex = map[originCode], destinationCityIndex = map[destCode] }
cityLonLatRadians = Float32Array [lon_i, lat_i, ...]
yearValues        = trier(union des années de yearlyRoadAlphaDegrees)
```

### `buildCityContourIndexes`
- **Fichier** : `dataset-loader.ts:117` (interne)
- **Signature** : `(cities: ReadonlyArray<PreparedCity>, contours: ReadonlyArray<{ ring }>): Int32Array`
- **Pseudo-code** :
```
indexes ← Int32Array rempli de −1
POUR CHAQUE ville :
  POUR CHAQUE contour :
    SI pointInRing((lonVille, latVille), contour.ring) :
       indexes[ville] ← contour ; break        # premier contour contenant
RENVOYER indexes
```

---

## Phase 2 — Précompute géographie (CPU)

Fichiers : `src/lib/domain/geography/precompute.ts`, `src/lib/domain/geography/geometry.ts`

### `prepareBoundaryPrecompute`
- **Fichier** : `precompute.ts:226`
- **Signature** : `(geojson: GeoJSON.FeatureCollection, options: Partial<BoundaryPrecomputeOptions> = {}): Promise<BoundaryPrecompute>`
- **Pseudo-code** :
```
options ← normalizeOptions(defaults + options)
contours ← extractCountryContours(geojson, diagnostics)
POUR CHAQUE contour : countryGeometries ← push(generateCountryGeometry(contour, options)) ; await yieldToBrowser()
{buffers} ← buildDensifiedContourBuffers(contours, options)
RENVOYER BoundaryPrecompute{ contours, countryGeometries, countryContourBuffer,
                             countryContourNVectorBuffer, countryContourOffsets,
                             countryContourSizes, diagnostics }
```

### `extractCountryContours`
- **Fichier** : `precompute.ts:78`
- **Signature** : `(geojson, diagnostics: BoundaryDiagnostic[] = []): CountryContour[]`
- **Pseudo-code** :
```
SI geojson.type ≠ FeatureCollection → error, RENVOYER []
RENVOYER flatMap(features, f → extractFeatureContours(f)) :
  Polygon      → anneau externe = openRing(coordinates[0])      si ≥ 3 → CountryContour
  MultiPolygon → chaque polygone → anneau externe openRing(...) si ≥ 3 → CountryContour
  autre        → warning unsupported-geojson-geometry
```

### `generateCountryGeometry`
- **Fichier** : `precompute.ts:91`
- **Signature** : `(contour: CountryContour, options, diagnostics = []): CountryRenderPreGeometry`
- **Pseudo-code** :
```
densifié   ← densifyRing(contour.ring, contourMaxSegmentRadians)
intérieurs ← generateInteriorPoints(densifié, interiorPointSpacingRadians)   # treillis + pointInRing
points     ← densifié + intérieurs
triangles  ← Delaunator(points).triangles
indexes    ← []
POUR CHAQUE triangle (ia, ib, ic) :
    SI pointInRing(centroïde(ia,ib,ic), densifié) → indexes += (ia, ib, ic)  # garder
# --- maillage bas + top extrudé ---
vertsBas/uvs  ← (lon, lat, 0) + UV eqr par point
vertsTop/uvs  ← (lon, lat, hauteurExtrusion) + UV       # mêmes indexes décalés de nBas
POUR CHAQUE segment de l'anneau : indexes += (i, i+1, i+n, i+1, i+n+1, i+n)  # parois
RENVOYER { vertices, uvs, indexes, extruded{begin, end}, bottomVertexCount }
```

### `buildDensifiedContourBuffers`
- **Fichier** : `precompute.ts:202` (interne)
- **Signature** : `(contours, options): { buffer, nVectorBuffer, offsets, sizes }`
- **Pseudo-code** : `RENVOYER buildContourBuffers(contours.map(ring → densifyRing(ring, contourMaxSegmentRadians)))`

### `buildContourBuffers`
- **Fichier** : `precompute.ts:168` (interne, non exporté)
- **Signature** : `(contours: CountryContour[]): { buffer, nVectorBuffer, offsets, sizes }`
- **Pseudo-code** :
```
tailleTotale ← Σ contour.ring.length
POUR i, contour :
    offsets[i] ← pointOffset ; sizes[i] ← contour.ring.length
    POUR CHAQUE (lon, lat) de contour.ring :
        buffer[coord++]=lon ; buffer[coord++]=lat
        nVector ← buildNVectorBuffer du point → 4 f32 déposés à pointOffset*4  (x,y,z,0)
        pointOffset++
```

### `buildNVectorBuffer`
- **Fichier** : `geometry.ts:134`
- **Signature** : `(ring: readonly LonLatRadians[]): Float32Array`
- **Pseudo-code** :
```
POUR CHAQUE (lon, lat) :
  cl = cos(lat)
  buffer[4p..4p+3] = [ cl·cos(lon), cl·sin(lon), sin(lat), 0 ]
```

### Helpers de `geometry.ts`
| Fonction | Fichier | Signature / pseudo-code |
|----------|---------|-------------------------|
| `pointInRing` | `geometry.ts:96` | `(point, ring): boolean` — ray-casting : `inside = false` ; pour chaque arête `(prev, curr)`, si `(currLat > pLat) ≠ (prevLat > pLat)` et `pLon < inter ⇒ toggler` |
| `densifyRing` | `geometry.ts:22` | `(ring, maxSeg) → points` — `segmentCount = max(1, ceil(distanceRadians(start,end)/maxSeg))`, interpole `(1-t)·A + t·B` |
| `openRing` | `geometry.ts:9` | retire le sommet dupliqué si `ring[0] == ring[last]` |
| `fibonacciLattice` | `geometry.ts:42` | `numPoints = (2π/spacing)²/π` ; `lon = ((i/φ)·2π % 2π) − π`, `lat = acos(2i/n − 1) − π/2`, filtré par la bbox |
| `generateInteriorPoints` | `geometry.ts:80` | `fibonacciLattice(spacing, bbox(ring)).filter(pointInRing)` ; `[]` si `ring.length < 3` |
| `triangleCentroid` | `geometry.ts:118` | moyenne des 3 sommets |

---

## Phase 3 — Matrices NED→ECEF par ville (GPU)

Fichier : `src/lib/compute/backends/static-town-runtime.ts`, kernel `src/lib/compute/kernels/static-town/webgpu.wgsl`

### `computeStaticTownPrecomputeWithWebGpu`
- **Fichier** : `static-town-runtime.ts:79`
- **Signature** :
```ts
export async function computeStaticTownPrecomputeWithWebGpu(
  engine: WebGPUEngine,
  preparedDataset: PreparedDataset,
  sectorCount: number,
  neighborLimit: number,
): Promise<StaticTownPrecompute>
```
- **Rôle** : orchestre la préparation topology-scoped complète côté GPU : buffer lon/lat des villes → kernel `static-town` (matrices NED→ECEF) → table des paires (GPU-resident) → kernel `curve-control-points` → kernel `height-kernel` (lorsque les données scientifiques existent) → sélection des voisins (3 passes) → `StaticTownPrecompute`.
- **Pseudo-code** :
```
cityLonLat ← Float32Array[ville × (lon, lat)]
upload buffers : cityLonLat (binding 0) | uniforms cityCount|radius|sectorCount (1) | sortie (2)
dispatch static-town : 1 workgroup/ville → matrice 4×4 (16 f32)      # NED col0/1/2 + ECEF col3
readback → cityNed2EcefMatrices
vmodeValues[edge] ← speedKPH(1ère année) × 1000/3600                  # m/s par edge
pairwiseBuffer ← runPairwiseTableWebGpuGpuResident(device, ...)      # GPU-resident
SI données scientifiques :
    edgePairs ← buildCurveControlPointEdgePairs(origine[], dest[])
    runCurveControlPointsWebGpu(...)  → curveControls (GPU)
    SI transportModes.speedTab : runHeightKernelWebGpu(...) → hBuffer ; destroy(vmodeBuffer)
selection ← createStaticTownSelectionGpuRunner(device) → run/runWithGpuBuffer(...)
RENVOYER StaticTownPrecompute{ matrices, overlapCandidates, overlapCandidateCounts,
                               coneLengthMeters, pairwise, atlas }
```
- **Détails clés** :
  - le `vmodeBuffer` (`static-town-runtime.ts:165`) encode la vitesse par edge en **m/s**, détruit après le kernel de hauteur.
  - **Jumeau WebGL2** : `computeStaticTownPrecomputeWithWebGl2` (`static-town-runtime.ts:246`).

---

## Phase 4 — Table des paires (GPU + readback)

Fichier : `src/lib/compute/backends/pairwise-table-runtime.ts`, kernel `src/lib/compute/kernels/pairwise-table/webgpu.wgsl`, référence CPU `src/lib/domain/topology/static-town/pair-metrics.ts`

### `preparePairwiseTableWebGpu`
- **Fichier** : `pairwise-table-runtime.ts:75`
- **Signature** : `(device: GPUDevice): Promise<PreparedPairwiseTable>` — compile le pipeline (`createComputePipelineAsync`).

### `runPairwiseTableWebGpu`
- **Fichier** : `pairwise-table-runtime.ts:82`
- **Signature** : `(device, prepared, preparedDataset): Promise<PairwiseTablePayload>` (`{ azimuthBits: Uint32Array, distanceRadians: Float32Array }`)
- **Pseudo-code (kernel, 1 thread/paire)** :
```
dLon = lon_dest − lon_origine
distanceRadians = acos(clamp(sin(lat1)·sin(lat2) + cos(lat1)·cos(lat2)·cos(dLon), −1, 1))
bearing = atan2(sin(dLon)·cos(lat2), cos(lat1)·sin(lat2) − sin(lat1)·cos(lat2)·cos(dLon))
azimuthBits = clamp(round(bearing°·100), 0, 35999)
# lecture back : copie staging + mapAsync → azimuthBits / distanceRadians
```

### `runPairwiseTableWebGpuGpuResident`
- **Fichier** : `pairwise-table-runtime.ts:163`
- **Signature** : `(device, prepared, preparedDataset): Promise<PairwiseGpuBufferWebGpu>` (`{ buffer, cityCount, pairCount }`)
- **Pseudo-code** : idem kernel, mais le résultat **reste sur le GPU** (aucun readback) ; consommé directement par la sélection.

### `readbackPairwiseTableGpuBuffer`
- **Fichier** : `pairwise-table-runtime.ts:146`
- **Signature** : `(device, gpuBuffer): Promise<PairwiseTablePayload>`
- **Pseudo-code** :
```
staging ← copyBufferToBuffer(gpuBuffer → staging MAP_READ) ; mapAsync(READ)
POUR CHAQUE paire : mot u32 bas 32 → f32 distance ; mot haut → azimuthBits
destroy(staging) ; RENVOYER { azimuthBits, distanceRadians }
```

### `computePairDistanceAndAzimuthFromMatrices` (référence CPU)
- **Fichier** : `pair-metrics.ts:28`
- **Signature** : `(cityNed2EcefMatrices, originCityIndex, destinationCityIndex): { distanceRadians, forwardAzimuthRadians }`
- **Pseudo-code (dot/cross ECEF, positions à rayon uniforme)** :
```
(o) ← readCityPositionEcef(matrices, origine) ; (d) ← readCityPositionEcef(matrices, dest)
u ← normaliser(o) ; v ← normaliser(d)
distanceRadians  = acos(clamp(dot(u,v), −1, 1))
north = normaliser(−uy, ux²+uz², −uz·uy)|x = −ux·uy/s, y = (ux²+uz²)/s, z = −uz·uy/s
east  = u × north          (ux, uy, uz)  # (ex, ey, ez)
t     = v − dot(u,v)·u     (composante tangentielle)
forwardAzimuth = atan2(east·t, north·t) ≥ 0 ? v : v + 2π
```

### `buildPairwiseTableFromMatrices` (référence CPU)
- **Fichier** : `pair-metrics.ts:98`
- **Signature** : `(cityNed2EcefMatrices, cityCount): PairwiseTablePayload`
- **Pseudo-code** :
```
POUR (origine, dest) :
   idx ← origine·cityCount + dest
   SI origine == dest : azimuthBits=0, distance=0      # diagonale
   SINON : {dist, azim} ← computePairDistanceAndAzimuthFromMatrices(...)
           distanceRadians[idx] = dist
           azimuthBits[idx]     = min(35999, round(azim·180/π·100))
```
- **Helper** : `readCityPositionEcef` (`pair-metrics.ts:12`) — lit les colonnes 12-14 de la matrice.
- **Wrapper** : `computePairwiseTableWithWebGpu` (`pairwise-table-runtime.ts:350`).

---

## Phase 5 — Sélection des voisins / overlap (GPU, 3 passes)

Fichier : `src/lib/compute/backends/static-town-selection-gpu.ts` (WGSL inline), référence CPU `src/lib/domain/topology/static-town/assembly.ts` et `selection.ts`

### `createStaticTownSelectionGpuRunner`
- **Fichier** : `static-town-selection-gpu.ts:249`
- **Signature** :
```ts
export async function createStaticTownSelectionGpuRunner(
  device: GPUDevice,
): Promise<{
  run(staticTown, pairwiseTable, neighborLimit): Promise<StaticTownSelectionGpuResult>;
  runWithGpuBuffer(staticTown, pairwiseBuffer: GPUBuffer, neighborLimit): Promise<StaticTownSelectionGpuResult>;
  dispatch(staticTown, pairwiseTable, neighborLimit): Promise<void>;
  dispose(): void;
}>
```
- **Pseudo-code (3 passes)** :
```
PAS A (secteur) — dispatch (⌈cityCount/64⌉, sectorCount) :
    POUR CHAQUE (ville, secteurAzimuthal) :
        garder les neighborLimit plus proches du secteur (tri insertion local)
        maj atomique de la distance maximale globale
PAS B (compose) — dispatch (⌈cityCount/64⌉, 1) :
    POUR CHAQUE ville :
        round-robin entre secteurs (profondeur 0,1,2…) → diversité angulaire
        overlapCandidates[ville·stride + k] ← k-ième candidat ; overlapCandidateCounts[ville] ← nb
PAS C (derive_cone_length) — 1 thread :
    coneLengthMeters = R · min(0.99, 2 · distanceMax)
```

### Référence CPU
- `assembleStaticTownPrecompute` (`assembly.ts:52`) — **pseudo-code** :
```
POUR CHAQUE ville origine :
    candidats ← buildNeighborCandidateDataFromPairwiseTable(table, o, C, S)  # ou FromMatrices
    maxPairDistanceRadians ← max(distances)
    idxChoisis ← selectOverlapCandidateIndexes(candidats, S, neighborLimit)
    overlapCandidateCounts[o] ← len ; overlapCandidates[o·limit + k] ← destIndexes[idx[k]]
coneLengthMeters ← computeConeLengthMeters(maxPairDistanceRadians)   # R·min(0.99, 2·dMax)
```
- `computeConeLengthMeters` (`assembly.ts:48`) — `R·min(0.99, 2·dMax)`.
- `selectOverlapCandidateIndexes` (`selection.ts:15`) — **pseudo-code** :
```
secteurs[s] ← liste des candidats par secteur ; trier chaque secteur (distance, azimut, dest)
slotLimit ← min(neighborLimit, nbCandidats) ; depth ← 0
TANT QUE sélectionné < slotLimit :
    POUR CHAQUE secteur : prendre secteurs[s][depth] si existant
    depth++
```
- `buildNeighborCandidateDataFromMatrices` (`pair-metrics.ts:72`) — candidats par origine, secteur = `floor(azimut·S/2π)`.

---

## Phase 6 — Points de contrôle Bézier (GPU + readback)

Fichier : `src/lib/compute/backends/curve-control-points-runtime.ts`, kernel `curve-control-points/webgpu.wgsl`, référence CPU `src/lib/domain/topology/curve-invariants/control-points.ts`

### `buildCurveControlPointEdgePairs`
- **Fichier** : `curve-control-points-runtime.ts:35`
- **Signature** : `(originIndexes, destIndexes): Uint32Array`
- **Pseudo-code** :
```
assert(originIndexes.length == destIndexes.length)
RENVOYER Uint32Array [origine[i], dest[i], ...]  # interleave 2×edgeCount
```

### `prepareCurveControlPointsWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:87` — compile le pipeline `curve-control-points`.

### `runCurveControlPointsWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:99`
- **Signature** : `(device, prepared, cityNed2EcefMatrices, edgePairs): Promise<Float32Array>` (16 f32/edge)
- **Pseudo-code (kernel)** :
```
A ← translation ECEF origine (lecture col 12-14) ; B ← translation ECEF destination
P_temp = A + (B−A)·0.25 ; Q_temp = A + (B−A)·0.75
P = projeterSphère(P_temp) ; Q = projeterSphère(Q_temp)      # normaliser puis × R
courbe[edge] ← [A.x,A.y,A.z,1, P.x,P.y,P.z,1, Q.x,Q.y,Q.z,1, B.x,B.y,B.z,1]
```

### `buildCurveControlPointsEcef` (référence CPU)
- **Fichier** : `control-points.ts:22`
- **Signature** : `(origin: EcefVector, destination: EcefVector): [EcefVector, EcefVector, EcefVector, EcefVector]`
- **Pseudo-code** :
```
P ← projectToSphere(ax + (bx−ax)/4, ay + (by−ay)/4, az + (bz−az)/4)     # 1/4 de la corde
Q ← projectToSphere(ax + 3(bx−ax)/4, ay + 3(by−ay)/4, az + 3(bz−az)/4)   # 3/4
RENVOYER [origin, P, Q, destination]        # projectToSphere : scale = R / |v|
```
- **Helper** : `getCurveControlPointFloatCount` (`curve-control-points-runtime.ts:52`) → `edgeCount × 16`.

---

## Phase 7 — Kernel de hauteur (GPU / CPU)

Fichier : `src/lib/compute/kernels/curve-control-points/height-kernel/webgpu.wgsl`, runtime `curve-control-points-runtime.ts`

### `prepareHeightKernelWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:271` — compile le pipeline (kernel S2+S3 fusionné).

### `runHeightKernelWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:283`
- **Signature** :
```ts
export async function runHeightKernelWebGpu(
  device: GPUDevice,
  prepared: PreparedHeightKernelWebGpu,
  curveControls: GPUBuffer,
  vmodeBuffer: GPUBuffer,
  vmaxMps: number,
  thetaRad: number,
  edgeCount: number,
): Promise<GPUBuffer>   // hBuffer, GPU-resident, edgeCount×16 f32
```
- **Pseudo-code (1 thread/edge, workgroup 64)** :
```
Vmodel   = (R·θ ≤ 2 000 000 m) ? (R·θ·Vmode)/2e6 : Vmode
speedRatio = (Vmax·θ)/(2·Vmodel) ; L_target = θ·R·speedRatio
SI speedRatio ≤ 1 : h = 0
SINON :
    h_prev = 0 ; h_curr = θ·R·0.5·max(1, speedRatio − 1)
    L_prev = bezierArcLength(A, P_dir·(R+h_prev), Q_dir·(R+h_prev), B)
    L_curr = bezierArcLength(A, P_dir·(R+h_curr), Q_dir·(R+h_curr), B)
    iterer ≤ 50 :
        |L_curr − L_target| ≤ 10 m → stop
        slope = (L_curr − L_prev)/(h_curr − h_prev) ; |slope| < 1e-6 → stop
        h_next = h_curr − (L_curr − L_target)/slope
        h_prev←h_curr ; L_prev←L_curr ; h_curr←h_next ; L_curr←bezierArcLength(...)
P_final = P_dir·(R+h) ; Q_final = Q_dir·(R+h)
hBuffer[edge] ← [A, P_final, Q_final, B]
```
- **(détail CPU)** `bezierArcLength` = quadrature de Gauss-Legendre à 5 points :
```
B'(t) = 3(1−t)²(P−A) + 6(1−t)t(Q−P) + 3t²(B−Q)
L ≈ Σ₅ wᵢ·|B'(tᵢ)|     nodes/weights : (0.046910077, 0.118463443) … (0.953089923, 0.118463443)
```

### Références CPU
- `computeVmodel` (`curve-control-points-runtime.ts:348`) — `dist = R·θ ; dist ≤ 2e6 ? R·θ·Vmode/2e6 : Vmode`.
- `computeSpeedRatio` (`:361`) — `(Vmax·θ)/(2·Vmodel)`.
- `bezierArcLength` (`:420`) — vue ci-dessus.
- `findHeightForTargetLengthSecant` (`:433`) — variante sécante, tolérance 10 m, max 30 itérations.
- `findHeightForTargetLength` (`:510`) — solveur de référence complet (cpu mirror du kernel, tolérance 10 m, max 50 itérations).

---

## Phase 8 — Atlas des invariants de courbes (CPU)

Fichier : `src/lib/domain/topology/curve-invariants/curve-invariant-atlas.ts`

### `collectCurveInvariantEdges`
- **Fichier** : `curve-invariant-atlas.ts:21`
- **Signature** : `(preparedDataset, merged): { originIndexes: number[]; destIndexes: number[] }`
- **Pseudo-code** :
```
terrestres ← { code des modes terrestrial }
POUR CHAQUE edge de transportNetwork :
    SI edge.transportModeCode ∈ terrestres → suivre      # pas de courbe pour la terre
    o ← map[cityCodeOri] ; d ← map[cityCodeDes]
    SI o ≥ 0 ET d ≥ 0 : originIndexes.push(o) ; destIndexes.push(d)
```

### `buildCurveInvariantAtlas`
- **Fichier** : `curve-invariant-atlas.ts:47`
- **Signature** : `(pairwiseTable, preparedDataset, merged, cityNed2EcefMatrices): CurveInvariantAtlas`
- **Pseudo-code** :
```
{ o[], d[] } ← collectCurveInvariantEdges(...) ; N ← len
POUR CHAQUE edge i :
    edgeOriginIndexes[i] = o[i] ; edgeDestIndexes[i] = d[i]
    distanceRadians[i]   = pairwiseTable.distanceRadians[o[i]·C + d[i]]
    [A,P,Q,B] ← buildCurveControlPointsEcef(posECEF(o[i]), posECEF(d[i]))
    curveControlPointsEcef[i] ← [A,1, P,1, Q,1, B,1]      # 16 f32
RENVOYER CurveInvariantAtlas{ edgeCount:N, ... }
```
- **Note** : `static-town-runtime.ts` appelle cette fonction avec un 5ᵉ argument (`hBufferData`/points GPU) optionnellement ignoré par l'implémentation — écart signature/usage latent à surveiller.

---

## Phase 9 — Atlas edge-alpha (CPU)

Fichier : `src/lib/domain/topology/build-edge-alpha-atlas.ts`, helpers `src/lib/domain/topology/edge-alpha/atlas.ts`

### `buildEdgeAlphaAtlas`
- **Fichier** : `build-edge-alpha-atlas.ts:16`
- **Signature** : `(merged, preparedDataset, timeline, pairwiseTable?): EdgeAlphaAtlas`
- **Pseudo-code** :
```
modes ← buildModeDenseIndexTable(merged) ; C ← nb villes
POUR CHAQUE edge de transportNetwork :
    o ← map[cityCodeOri] ; d ← map[cityCodeDes] ; m ← modes.denseIndexByCode[code]
    SI o/d/m absents → suivre
    azimuthBits ← pairwiseTable ? table[o·C + d] : azimuthToBits(forwardAzimuthDegrees(lon/lat))
    annéeDébut ← max(edge.eYearBegin ?? span.begin, span.begin)
    annéeFin   ← min(edge.eYearEnd ?? span.end, span.end)
    entrées.push({ origin:o, dest:d, azimuthBits, yearsPacked:packYears(début, fin), mode:m })
trier entrées par (origin, dest, mode)
# packing GPU :
records[3i] = dest ; records[3i+1] = azimuthBits ; records[3i+2] = yearsPacked
modeDenseIndexes[i] ; edgePairIndexes[i] = origin·C + dest
# cityRanges : parcours trié → pour chaque ville, (cursor, count)
```

### `buildModeDenseIndexTable`
- **Fichier** : `build-edge-alpha-atlas.ts:96`
- **Signature** : `(merged): ModeDenseIndexTable`
- **Pseudo-code** :
```
modes ← trier(transportModes, par code)
POUR i, mode :
    denseIndexByCode[code] = i ; codeByDenseIndex.push(code)
    SI mode.terrestrial : terrestrialModeBits |= 1 << i
```

### `forwardAzimuthDegrees`
- **Fichier** : `build-edge-alpha-atlas.ts:116` (privé)
- **Pseudo-code (mime f32 via Math.fround pour matcher le kernel GPU)** :
```
Tout est arrondi f32 : dLon, sin/cos, produit…
y = sin(dLon)·cos(latD)  ;  x = cos(latO)·sin(latD) − sin(latO)·cos(latD)·cos(dLon)
angle = atan2(y, x) ; positif = angle ≥ 0 ? angle : angle + 2π ; RENVOYER positif·180/π
```
*C'est la seule occurrence de ce nom dans le code (pas dans `pair-metrics.ts`).*

### Helpers de `edge-alpha/atlas.ts`
| Fonction | Fichier | Pseudo-code |
|----------|---------|-------------|
| `azimuthToBits` | `atlas.ts:71` | `clamp(round(deg/0.01), 0, 35999)` |
| `packYears` | `atlas.ts:77` | `((yearEnd & 0xffff) << 16) \| (yearBegin & 0xffff)` |
| `unpackYearBegin` / `unpackYearEnd` | `atlas.ts:82/87` | `yearsPacked & 0xffff` / `(yearsPacked >>> 16) & 0xffff` |

---

## Phase 10 — Table alpha par mode (CPU)

Fichier : `src/lib/domain/topology/edge-alpha/phase.ts`

### `buildModeAlphaTable`
- **Fichier** : `phase.ts:24`
- **Signature** : `(timeline, modes): ModeAlphaTable`
- **Pseudo-code** :
```
table ← Float32Array(yearCount × denseModeCount)
POUR annéeIndex, année :
    yearData ← timeline.yearlyData[année]
    POUR denseIndex :
        code ← modes.codeByDenseIndex[denseIndex]
        table[annéeIndex·M + denseIndex] ← yearData.modeAlphas.get(code) ?? π/2
```
Helper `azimuthBitsToRadians` (`phase.ts:43`) : `azimuthBits/36000·2π`.

---

## Phase 11 — Phase edge-alpha + filtre (GPU + readback)

Fichier : `src/lib/compute/backends/edge-alpha-phase-runtime.ts`, kernels `edge-alpha-phase/webgpu.wgsl`, `edge-alpha-phase-fused/webgpu.wgsl`, `filter-phase.wgsl`

### `prepareEdgeAlphaPhaseWebGpu`
- **Fichier** : `edge-alpha-phase-runtime.ts:173` — compile le pipeline standard.

### `runEdgeAlphaPhaseWebGpu`
- **Fichier** : `edge-alpha-phase-runtime.ts:189`
- **Signature** :
```ts
export async function runEdgeAlphaPhaseWebGpu(
  device, prepared,
  inputs: { atlas; modeAlphaTable; timeline },
  options?: { gpuResident?: boolean; skipReadback?: boolean },
): Promise<{ phase?: EdgeAlphaPhaseOutput; gpuResidentChain?: GpuResidentAlphaChain }>
```
- **Pseudo-code (kernel, 1 thread/(année, edge))** :
```
annéeActuelle ← année de l'indice
years = unpack(records[edge].yearsPacked) ; modeDense = modeDenseIndexes[edge]
active = yearsDébut ≤ annéeActuelle ≤ yearsFin ET terrestrialModeBits bit modeDense
SI active :
    edgeAzimuth → azimuthBitsToRadians(records[3e+1])
    edgeAlpha   → modeAlphaTable[annéeIndex·M + modeDense]
SINON : (0, −1)                      # inactif
# optionnel : readback → assemblePhaseOutput (repack CPU, même structure)
```

### `assemblePhaseOutput`
- **Fichier** : `edge-alpha-phase-runtime.ts:84` (interne) — repack des valeurs GPU relues en `EdgeAlphaPhaseOutput` :
```
origine[e] = edgePairIndexes[e] / cityCount
# passe 1 : comptage actifs/année/ville → yearOffsets (préfixe) + allPerOriginCounts
# passe 2 : positions → cityRanges (cursor par ville)
# passe 3 : scatter → edgeAzimuthRadians, edgeAlphaRadians, edgeDestinationCityIndexes, edgeTransportModeCodes
```

### Variante fusible
- `prepareEdgeAlphaPhaseWebGpuFused` (`:308`) / `runEdgeAlphaPhaseWebGpuFused` (`:325`) : **un seul dispatch** consommant la table des paires (au lieu d'un buffer atlas prérempli) + atlas + table alpha + timeline. Kernel : lit `pairwiseTable[o·C+d]` pour produire l'azimut directement.

### Filtre GPU (3 passes)
- `prepareFilterPhaseWebGpu` (`edge-alpha-phase-runtime.ts:491`) — compile 3 pipelines (`count_pass`, `prefix_sum_pass`, `scatter_pass`).
- `runFilterPhaseWebGpu` (`:550`) — **pseudo-code** :
```
PAS A (count_pass)   : POUR CHAQUE (année? non — annéeIndex fixe) edge du buffer résident :
                       SI alpha ≥ 0 → compter par ville origine (counterBuffer)
PAS B (prefix_sum)   : sommme préfixe → offsets → cityLinkRanges
PAS C (scatter_pass) : POUR CHAQUE edge actif : scatter → terrestrialLinks (azimut, alpha)
                       + cityLinkRanges (offset, count) — tout GPU, aucun readback
```
- `prepareFilterOutputBuffers` (`:462`) / `disposeFilterOutputBuffers` (`:485`).

### Référence CPU
- `computeEdgeAlphaPhase` (`edge-alpha/phase.ts:54`) — même structure que `assemblePhaseOutput` mais calculée CPU par batches (batchSize 64) :
```
passe 1 : yearOffsets ← préfixe des (edge actif dans année ET terrestre)
passe 2 : cityRanges par année/ville (cursor)
passe 3 : scatter azimut/alpha/dest/mode dans les slots (nextSlot[origin]++)
```
- `buildAnnualConeSamplesFromPhase` (`edge-alpha/phase.ts:140`) — extrait une année du phase → `AnnualConeSamples` (cityEdgeOffsets/Counts + tableaux éléments).
- `phaseYearLinkCount` (`:181`) — `yearOffsets[yearIndex+1] − yearOffsets[yearIndex]`.

---

## Phase 12 — Périmètre à compléter (cache annuel, per-year)

Fonctions identifiées mais **non documentées en détail** (à compléter sur le même modèle) :

| Fichier | Fonctions à documenter | Rôle |
|---------|-------------------------|------|
| `src/lib/domain/topology/yearly-edge-samples.ts` | `buildAnnualCurveEntryForPreparedDataset` (:59), `buildAnnualCurveSamplesForPreparedDataset` (:111), `buildAnnualSamples` (:223), `buildAnnualSamplesForPreparedDataset` (:243) | cache annuel courbes (repointage des points de contrôle pour l'année) |
| `src/lib/domain/topology/annual-transport-edge-scan.ts` | `collectAnnualTransportEdges` (:19) | edges actifs pour une année (alpha, vitesse) |
| `src/lib/domain/topology/origin-link-buffers.ts` | `buildCityLinkRanges` (:6), `buildAnnualConeSamples` (:16) | packing des liens par origine |
| `src/lib/domain/topology/static-town/tpays.ts` | `computeTpays` (:4) | dispatch du kernel `tpays` (ray-cast pays) via `ConeGpuEngine` |
| `src/lib/domain/topology/dynamic-town/dynamic-town.ts` | `buildDynamicTownTopology` (:17), `buildDynamicTownPrecomputeForYear` (:50), `computeDynamicTownPrecompute` (:75) | topologie dynamique par année (liens terrestres) |
| `src/lib/domain/topology/dynamic-town/lookups.ts` | `buildAnnualConeLinks` (:34), `buildConeLinksFromPrecomputed` (:49), `selectConeAlphaRadians` (:72) | miroirs CPU f32 des kernels `raw-cones` et `select_cone_alpha` |

---

## Récapitulatif croisé (fonction → buffers du catalogue)

| Fonction | Consomme | Produit (lien `data-dictionary.md`) |
|----------|----------|-------------------------------------|
| `prepareDataset` | `World Cities` (CSV) | `PreparedDataset` (cities/edges/timeline) |
| `prepareBoundaryPrecompute` | `Country Boundaries` (GeoJSON) | `countryContourNVectorBuffer`, `countryContourBuffer`, `countryGeometries` |
| `computeStaticTownPrecomputeWithWebGpu` | `PreparedDataset.cities` | `cityNed2EcefMatrices` |
| `runPairwiseTableWebGpu[GpuResident]` | matrices | `pairwiseTable` (azimuthBits/distanceRadians) |
| `createStaticTownSelectionGpuRunner` | pairwise | `overlapCandidates`, `overlapCandidateCounts`, `coneLengthMeters` |
| `runCurveControlPointsWebGpu` | matrices | `curveControlPointsEcef` |
| `runHeightKernelWebGpu` | curveControls + vmodeBuffer | `hBuffer` (points élevés) |
| `buildCurveInvariantAtlas` | pairwise + matrices (+ hBuffer) | `CurveInvariantAtlas` |
| `buildEdgeAlphaAtlas` | pairwise (ou calcul inline) | `EdgeAlphaAtlas` |
| `buildModeAlphaTable` | timeline + modes | `ModeAlphaTable` |
| `runEdgeAlphaPhaseWebGpu[Fused]` | atlas + table alpha (+ pairwise si fusible) | `EdgeAlphaPhaseOutput` / chaîne GPU résidente |
| `runFilterPhaseWebGpu` | chaîne GPU résidente | `terrestrialLinks`, `cityLinkRanges` |