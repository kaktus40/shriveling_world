# Dictionnaire des méthodes/fonctions de transformation — profil WebGPU

**Version:** 1.0 (2026-09-02)
**Purpose:** Inventaire des fonctions qui transforment les données du dataset, du chargement brut jusqu'aux buffers consommés par les pipelines de rendu. Complète `data-dictionary.md` (quoi : les buffers) et `dataset-preparation-phases.md` (quand : l'ordre des phases) en documentant le **comment** (signatures, algorithmes) pour le profil **WebGPU**.

> ⚠️ **À maintenir à jour (à compléter)** : chaque fonction renvoie à
> `fichier:ligne` du code actuel. Toute modification de signature, de
> comportement ou de pipeline doit être reportée ici, en miroir du catalogue
> centralisé de `data-dictionary.md`. Les fonctions **per-year / dynamic-town**
> sont identifiées mais pas encore détaillées (voir §12).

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
- **Enchaînement** : `loadBundledDatasetFiles` → `parseSourceDatasetFromBundle` → `ingestDataset` → `prepareDataset` → géographie.
- **Type** : CPU (orchestrateur ; les sous-étapes GPU viennent après).

### `loadBundledDatasetFiles`
- **Fichier** : `dataset-loader.ts:352`
- **Signature** : `(fetchFn: typeof fetch, datasetKey: string): Promise<SourceFile[]>`
- **Rôle** : fetch `/datasets/{key}`, inflate pako, JSON parse → `SourceFile[]` `{name, text}`.
- **Type** : CPU (pas de transformation numérique).

### `parseSourceDatasetFromBundle`
- **Fichier** : `dataset-loader.ts:226` (interne)
- **Signature** : `(context: DatasetParseContext, files: readonly SourceFile[]): Promise<SourceDatasetWithTimeline>`
- **Rôle** : identifie/fusionne les fichiers scientifiques (cities + transport), calcule la `scientificTimeline`, produit `SourceCityRecord[]` + `SourceEdgeRecord[]` (alphas routières annuelles en degrés).

### `ingestDataset`
- **Fichier** : `ingestion.ts:10`
- **Signature** : `(source: SourceDataset): IngestedDataset`
- **Rôle** : valide (clés, codes uniques, edges référencent des villes connues) et normalise (trim des codes/noms).
- **Algorithme** : invariant par `assert(condition, message)`, puis copie allégée.

### `prepareDataset`
- **Fichier** : `preparation.ts:18`
- **Signature** : `(dataset: IngestedDataset): PreparedDataset`
- **Rôle** : tri lexico des villes par code, `cityIndex` stable, degrés→radians, edges indexés, `cityIndexByCode`, `cityLonLatRadians` (Float32Array plat), `yearValues` triés.
- **Helpers** : `degreesToRadians` (`preparation.ts:3`), `createYearValues` (`preparation.ts:7`).

### `buildCityContourIndexes`
- **Fichier** : `dataset-loader.ts:117` (interne)
- **Signature** : `(cities: ReadonlyArray<PreparedCity>, contours: ReadonlyArray<{ ring: readonly (readonly [number, number])[] }>): Int32Array`
- **Rôle** : par ville, `pointInRing` contre chaque contour → index du contour contenant (ou −1).

---

## Phase 2 — Précompute géographie (CPU)

Fichiers : `src/lib/domain/geography/precompute.ts`, `src/lib/domain/geography/geometry.ts`

### `prepareBoundaryPrecompute`
- **Fichier** : `precompute.ts:226`
- **Signature** : `(geojson: GeoJSON.FeatureCollection, options: Partial<BoundaryPrecomputeOptions> = {}): Promise<BoundaryPrecompute>`
- **Rôle** : `extractCountryContours` → par contour `generateCountryGeometry` → `buildDensifiedContourBuffers`.
- **Produits** : `countryContourBuffer`, `countryContourNVectorBuffer`, `countryContourOffsets`, `countryContourSizes`, `countryGeometries`.

### `extractCountryContours`
- **Fichier** : `precompute.ts:78`
- **Signature** : `(geojson, diagnostics: BoundaryDiagnostic[] = []): CountryContour[]`
- **Rôle** : anneaux externes de premier niveau (Polygon/MultiPolygon), en radians.

### `generateCountryGeometry`
- **Fichier** : `precompute.ts:91`
- **Signature** : `(contour: CountryContour, options: BoundaryPrecomputeOptions, diagnostics: BoundaryDiagnostic[] = []): CountryRenderPreGeometry`
- **Algorithme** : densifie l'anneau → points intérieurs (treillis de Fibonacci filtré par `pointInRing`) → triangulation Delaunator → triangles dont le centroïde est dans l'anneau → verts/UVs/indexes + faces latérales.

### `buildDensifiedContourBuffers`
- **Fichier** : `precompute.ts:202` (interne)
- **Signature** : `(contours, options): { buffer, nVectorBuffer, offsets, sizes }`
- **Rôle** : `densifyRing` sur chaque anneau, puis délègue à `buildContourBuffers` (`precompute.ts:168`) pour le packing.

### `buildNVectorBuffer`
- **Fichier** : `geometry.ts:134`
- **Signature** : `(ring: readonly LonLatRadians[]): Float32Array`
- **Formule** : par point `(lon, lat)` → `[cos(lat)·cos(lon), cos(lat)·sin(lon), sin(lat), 0]`.

### Helpers de `geometry.ts`
| Fonction | Fichier | Signature / rôle |
|----------|---------|------------------|
| `pointInRing` | `geometry.ts:96` | `(point: LonLatRadians, ring): boolean` — ray-casting point-in-polygon |
| `densifyRing` | `geometry.ts:22` | `(ring, maxSegmentRadians) → LonLatRadians[]` — insère des points si segment > max |
| `openRing` | `geometry.ts:9` | retire le sommet de fermeture dupliqué |
| `fibonacciLattice` | `geometry.ts:42` | treillis à ratio d'or dans la bbox |
| `generateInteriorPoints` | `geometry.ts:80` | treillis filtré par `pointInRing` |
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
- **Détails clés** :
  - `cityLonLatBuffer` = Float32Array `[lon, lat]` par ville ; uniform = `cityCount`, rayon m, `sectorCount`.
  - le `vmodeBuffer` (`static-town-runtime.ts:165`) encode la vitesse par edge en **m/s** (`speedKPH * 1000/3600`), détruit après le kernel de hauteur.
  - les matrices de sortie sont relues CPU (readback).
- **Jumeau WebGL2** : `computeStaticTownPrecomputeWithWebGl2` (`static-town-runtime.ts:246`).

---

## Phase 4 — Table des paires (GPU + readback)

Fichier : `src/lib/compute/backends/pairwise-table-runtime.ts`, kernel `src/lib/compute/kernels/pairwise-table/webgpu.wgsl`, référence CPU `src/lib/domain/topology/static-town/pair-metrics.ts`

### `preparePairwiseTableWebGpu`
- **Fichier** : `pairwise-table-runtime.ts:75`
- **Signature** : `(device: GPUDevice): Promise<PreparedPairwiseTable>` — compile le pipeline.

### `runPairwiseTableWebGpu`
- **Fichier** : `pairwise-table-runtime.ts:82`
- **Signature** : `(device, prepared: PreparedPairwiseTable, preparedDataset): Promise<PairwiseTablePayload>` (`{ azimuthBits: Uint32Array, distanceRadians: Float32Array }`)
- **Rôle** : dispatch sur `cityCount²` couples → quantisation azimut + distance grand-cercle, **readback** CPU.
- **Formules** (kernel) :
```
dLon = lon_dest − lon_origine
distanceRadians = acos(sin(lat1)·sin(lat2) + cos(lat1)·cos(lat2)·cos(dLon))
bearing = atan2(sin(dLon)·cos(lat2), cos(lat1)·sin(lat2) − sin(lat1)·cos(lat2)·cos(dLon))
azimuthBits = clamp(round(bearing°·100), 0, 35999)
```

### `runPairwiseTableWebGpuGpuResident`
- **Fichier** : `pairwise-table-runtime.ts:163`
- **Signature** : `(device, prepared, preparedDataset): Promise<PairwiseGpuBufferWebGpu>` — idem mais conserve le résultat **sur le GPU** (consommation par la sélection).

### `readbackPairwiseTableGpuBuffer`
- **Fichier** : `pairwise-table-runtime.ts:146`
- **Signature** : `(device, gpuBuffer: PairwiseGpuBufferWebGpu): Promise<PairwiseTablePayload>` — copie staging, `mapAsync`, dépacke les mots u32 en `azimuthBits`/`distanceRadians`.

### `buildPairwiseTableFromMatrices` (référence CPU)
- **Fichier** : `pair-metrics.ts:98`
- **Signature** : `(cityNed2EcefMatrices: Float32Array, cityCount: number): PairwiseTablePayload` — distance + azimut par produit scalaire/vectoriel ECEF ; diagonale mise à zéro.
- **Helper** : `computePairDistanceAndAzimuthFromMatrices` (`pair-metrics.ts:28`), `readCityPositionEcef` (`pair-metrics.ts:12`).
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
- **Algorithme (3 passes)** :
```
PAS A (secteur)      : par (ville, secteur azimuthal), garder les neighborLimit
                       plus proches via tri insertion + maj atomique distance max
PAS B (compose)      : par ville, round-robin entre secteurs (profondeur 0,1,2…)
                       → overlapCandidates[ville·stride+k], overlapCandidateCounts[ville]
PAS C (derive_cone_length) : 1 thread → coneLengthMeters = R·min(0.99, 2·distanceMax)
```

### Référence CPU
- `assembleStaticTownPrecompute` (`assembly.ts:52`) — construit `StaticTownPrecompute` depuis matrices ou table des paires.
- `computeConeLengthMeters` (`assembly.ts:48`) — `R·min(0.99, 2·dMax)`.
- `selectOverlapCandidateIndexes` (`selection.ts:15`) — sélection round-robin par secteur (CPU).
- `buildNeighborCandidateDataFromMatrices` (`pair-metrics.ts:72`) — candidats par origine depuis les matrices.

---

## Phase 6 — Points de contrôle Bézier (GPU + readback)

Fichier : `src/lib/compute/backends/curve-control-points-runtime.ts`, kernel `curve-control-points/webgpu.wgsl`, référence CPU `src/lib/domain/topology/curve-invariants/control-points.ts`

### `buildCurveControlPointEdgePairs`
- **Fichier** : `curve-control-points-runtime.ts:35`
- **Signature** : `(originIndexes: readonly number[], destIndexes: readonly number[]): Uint32Array` — interleave `[origine, dest]` par edge (lève une erreur si longueurs différentes).

### `prepareCurveControlPointsWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:87`
- **Signature** : `(device): Promise<PreparedCurveControlPointsWebGpu>` — compile le pipeline.

### `runCurveControlPointsWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:99`
- **Signature** : `(device, prepared, cityNed2EcefMatrices: Float32Array, edgePairs): Promise<Float32Array>` (16 f32/edge).
- **Algorithme** :
```
A = position ECEF origine ; B = position ECEF destination
P_temp = A + (B−A)·0.25 ; Q_temp = A + (B−A)·0.75
P = projeterSphère(P_temp) ; Q = projeterSphère(Q_temp)      # normaliser × R
courbe[edge] = [A, P, Q, B]
```

### `buildCurveControlPointsEcef` (référence CPU)
- **Fichier** : `control-points.ts:22`
- **Signature** : `(origin: EcefVector, destination: EcefVector): [EcefVector, EcefVector, EcefVector, EcefVector]`.
- **Helper** : `getCurveControlPointFloatCount` (`curve-control-points-runtime.ts:52`) → `edgeCount × 16`.

---

## Phase 7 — Kernel de hauteur (GPU / CPU)

Fichier : `src/lib/compute/kernels/curve-control-points/height-kernel/webgpu.wgsl`, runtime `curve-control-points-runtime.ts`

### `prepareHeightKernelWebGpu`
- **Fichier** : `curve-control-points-runtime.ts:271`
- **Signature** : `(device): Promise<PreparedHeightKernelWebGpu>` — compile le pipeline (kernel S2+S3 fusionné).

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
- **Algorithme (méthode de la sécante — parité CPU/GPU)** :
```
Vmodel   = (R·θ ≤ 2 000 000 m) ? (R·θ·Vmode)/2e6 : Vmode
speedRatio = (Vmax·θ)/(2·Vmodel) ; L_target = θ·R·speedRatio
SI speedRatio ≤ 1 : h = 0
SINON: h₀=0 ; h₁=θ·R·max(1, speedRatio−1)·0.5
       itérer (≤ 50) : L[k]=longueurArcBézier(A,P_dir·(R+h),Q_dir·(R+h),B)   [Gauss-Legendre 5 pts]
       |L[k]−L_target| ≤ 10 m → stop ; slope=(L[k]−L[k−1])/(h[k]−h[k−1]) ; |slope|<1e-6 → stop
       h[k+1] = h[k] − (L[k]−L_target)/slope
P_final = P_dir·(R+h) ; Q_final = Q_dir·(R+h) ; hBuffer[edge] = [A, P_final, Q_final, B]
```

### Références CPU
- `findHeightForTargetLength` (`curve-control-points-runtime.ts:510`) — solveur sécante complet, tolérance 10 m, max 50 itérations.
- `findHeightForTargetLengthSecant` (`:433`) — variante sécante pure.
- `computeVmodel` (`:348`) — règle 2000 km.
- `computeSpeedRatio` (`:361`) — ratio de vitesse.
- `bezierArcLength` (`:420`) — longueur d'arc Bézier (quadrature Gauss-Legendre).

---

## Phase 8 — Atlas des invariants de courbes (CPU)

Fichier : `src/lib/domain/topology/curve-invariants/curve-invariant-atlas.ts`

### `collectCurveInvariantEdges`
- **Fichier** : `curve-invariant-atlas.ts:21`
- **Signature** : `(preparedDataset: PreparedDataset, merged: MergedScientificDataset): { originIndexes: number[]; destIndexes: number[] }`
- **Rôle** : collecte les edges **non terrestres** (air/mer) du réseau transport.

### `buildCurveInvariantAtlas`
- **Fichier** : `curve-invariant-atlas.ts:47`
- **Signature** : `(pairwiseTable: PairwiseTablePayload, preparedDataset: PreparedDataset, merged: MergedScientificDataset, cityNed2EcefMatrices: Float32Array): CurveInvariantAtlas`
- **Rôle** : par edge non terrestre → `edgeOriginIndexes`, `edgeDestIndexes`, `distanceRadians` (depuis la table des paires), `curveControlPointsEcef` (16 f32 via `buildCurveControlPointsEcef`).
- **Note** : `static-town-runtime.ts` appelle cette fonction avec un 5ᵉ argument (`hBufferData`/points GPU) optionnellement ignoré par l'implémentation — écart signature/usage latent à surveiller.

---

## Phase 9 — Atlas edge-alpha (CPU)

Fichier : `src/lib/domain/topology/build-edge-alpha-atlas.ts`, helpers `src/lib/domain/topology/edge-alpha/atlas.ts`

### `buildEdgeAlphaAtlas`
- **Fichier** : `build-edge-alpha-atlas.ts:16`
- **Signature** : `(merged: MergedScientificDataset, preparedDataset: PreparedDataset, timeline: ScientificDatasetTimeline, pairwiseTable?: PairwiseTablePayload): EdgeAlphaAtlas`
- **Rôle** : par edge, stocke `(destIndex, azimuthBits, yearsPacked)`, index de mode dense, index de paire ; tri par (origine, dest, mode) ; produit `records`/`modeDenseIndexes`/`cityRanges`/`edgePairIndexes`.
- **Détail** : `azimuthBits` lus dans la table des paires si fournie, sinon calculés par `forwardAzimuthDegrees`.

### `buildModeDenseIndexTable`
- **Fichier** : `build-edge-alpha-atlas.ts:96`
- **Signature** : `(merged: MergedScientificDataset): ModeDenseIndexTable` — tri des modes par code, index denses, `terrestrialModeBits`.

### `forwardAzimuthDegrees`
- **Fichier** : `build-edge-alpha-atlas.ts:116` (privé)
- **Rôle** : azimut avant en degrés depuis lon/lat, mimant f32 (`Math.fround`) pour correspondre au kernel GPU. *C'est la seule occurrence de ce nom dans le code (pas dans `pair-metrics.ts`).*

### Helpers de `edge-alpha/atlas.ts`
| Fonction | Fichier | Rôle |
|----------|---------|------|
| `azimuthToBits` | `atlas.ts:71` | `(azimuthDeg) → u32` clampé 0..35999 |
| `packYears` | `atlas.ts:77` | `(yearBegin, yearEnd) → u32` (bas 16 = début, haut 16 = fin) |
| `unpackYearBegin` / `unpackYearEnd` | `atlas.ts:82/87` | décodage des années |

---

## Phase 10 — Table alpha par mode (CPU)

Fichier : `src/lib/domain/topology/edge-alpha/phase.ts`

### `buildModeAlphaTable`
- **Fichier** : `phase.ts:24`
- **Signature** : `(timeline: ScientificDatasetTimeline, modes: ModeDenseIndexTable): ModeAlphaTable`
- **Rôle** : `table[année × modeDense] = alphaRadians` (défaut π/2). Helper `azimuthBitsToRadians` (`phase.ts:43`).

---

## Phase 11 — Phase edge-alpha + filtre (GPU + readback)

Fichier : `src/lib/compute/backends/edge-alpha-phase-runtime.ts`, kernels `edge-alpha-phase/webgpu.wgsl`, `edge-alpha-phase-fused/webgpu.wgsl`, `filter-phase.wgsl`

### `prepareEdgeAlphaPhaseWebGpu`
- **Fichier** : `edge-alpha-phase-runtime.ts:173`
- **Signature** : `(device): Promise<PreparedEdgeAlphaPhase>` — compile le pipeline.

### `runEdgeAlphaPhaseWebGpu`
- **Fichier** : `edge-alpha-phase-runtime.ts:189`
- **Signature** :
```ts
export async function runEdgeAlphaPhaseWebGpu(
  device: GPUDevice,
  prepared: PreparedEdgeAlphaPhase,
  inputs: { atlas: EdgeAlphaAtlas; modeAlphaTable: ModeAlphaTable; timeline: ScientificDatasetTimeline },
  options?: { gpuResident?: boolean; skipReadback?: boolean },
): Promise<{ phase?: EdgeAlphaPhaseOutput; gpuResidentChain?: GpuResidentAlphaChain }>
```
- **Rôle** : thread par couple `(année, edge)` → `(edgeAzimuthRadians, edgeAlphaRadians)` ou `(0, −1)` si inactif/non terrestre ; lecture back optionnelle (`assemblePhaseOutput`, `edge-alpha-phase-runtime.ts:84`).

### Variante fusible
- `prepareEdgeAlphaPhaseWebGpuFused` (`:308`) / `runEdgeAlphaPhaseWebGpuFused` (`:325`) : consomme table des paires + atlas + table alpha + timeline en **un seul dispatch**.

### Filtre GPU (3 passes)
- `prepareFilterPhaseWebGpu` (`edge-alpha-phase-runtime.ts:491`) — compile 3 pipelines (`count_pass`, `prefix_sum_pass`, `scatter_pass`).
- `runFilterPhaseWebGpu` (`:550`) — count → prefix-sum offsets → scatter `terrestrialLinks` + `cityLinkRanges`, tout GPU, pas de readback.
- `prepareFilterOutputBuffers` (`:462`) / `disposeFilterOutputBuffers` (`:485`).

### Référence CPU
- `computeEdgeAlphaPhase` (`edge-alpha/phase.ts:54`) — phase batched (batchSize 64) sans GPU.
- `buildAnnualConeSamplesFromPhase` (`edge-alpha/phase.ts:140`), `phaseYearLinkCount` (`:181`).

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