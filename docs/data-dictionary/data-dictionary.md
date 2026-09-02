# Data Dictionary — Shriveling World Fluidity Rebuild

**Version:** 2.2 (2026-09-01)
**Purpose:** Complete inventory of all data structures generated, transformed, and consumed across CPU Oracle, WebGL2, and WebGPU profiles. Complements binding manifests in `src/lib/compute/gpu/manifests/`.

> ⚠️ **Maintenir le tableau « Catalogue centralisé » à jour** : ce tableau est la
> source unique de vérité pour le script
> `scripts/generate-data-dictionary-graphs.mjs` qui produit les diagrammes
> `data-dictionary-flow.png`, `flow-cones.png`, `flow-courbes.png` et
> `flow-pays.png` via Graphviz. Toute modification du graphe de dépendances
> (ajout, renommage, suppression d'un buffer ou d'un kernel WebGPU) doit
> être reportée dans ce tableau, sinon les diagrammes seront désynchronisés
> du code.

**Schéma du chaînage des données** : [`data-dictionary-flow.png`](data-dictionary-flow.png) représente l’arbre des dépendances (couleurs = durée de vie : bleu = dataset, vert = topology, orange = per-year, jaune = per-dispatch, rose = on-demand, gris = sources externes). Chaque arête `A → B` signifie « B est constituée à partir de A ».

Schémas par famille (avec tailles/sources sur chaque nœud) : [Cones](flow-cones.png), [Courbes](flow-courbes.png), [Pays](flow-pays.png).

Chaque entrée documente désormais, en plus de l’origine / format / taille / consommateurs / durée de vie, deux champs de traçabilité :
- **Constituée à partir de** : les données sources dont elle dérive.
- **Résumé de constitution** : comment elle est construite depuis ses sources déclarées (enchaînement des transformations).

> **Lifetime glossary**
> - **Dataset-scoped** : durée de vie du dataset/topologie, recalculé uniquement si la topologie change.
> - **Topology-scoped** : dépend de la topologie et d’`azimuthSampleCount`; recalculé si la topologie ou le sampling change.
> - **On-demand** : recalculé uniquement sur événement explicite (changement d’année, de topologie, de projection), **pas** au mouvement de caméra.
> - **Per-dispatch** : recalculé à chaque lancement de compute/dispatch annuel.
> - **Per-frame** : recalculé chaque frame (seulement ce qui est vraiment dépendant de la vue).
>
> 📖 Pour le détail **pseudo-code** des phases de préparation (profil WebGPU, ordre
> d'exécution, entrées/sorties) : voir
> [`dataset-preparation-phases.md`](./dataset-preparation-phases.md).
> Pour le **dictionnaire des fonctions** (signatures, algorithmes, références
> `fichier:ligne`) qui produisent ces buffers : voir
> [`methods-dictionary.md`](./methods-dictionary.md).

---

## WebGPU (Raw / Native)

### Static Town — Precompute (dataset-scoped)

- **cityNed2EcefMatrices**
  - Origin : `computeStaticTownPrecomputeWithWebGpu`
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `cityCount × 64 B`
  - Constitution : par ville, matrice 4×4 NED→ECEF = 16 f32 (rotation 3×3 + translation ECEF en m). 16 × 4 B = 64 B/ville.
  - Consumers : raw cones (Pass A/B), cone intersections, final cones
  - Residency : GPU buffer
  - Lifetime : dataset-scoped
  - Constituée à partir de : `preparedDataset.cities` (longitude/latitude radians), `EARTH_RADIUS_METERS`
  - Résumé de constitution : Pour chaque ville : lon/lat -> position ECEF, puis matrice 4x4 NED->ECEF (rotation 3x3 + translation). 16 f32/ville.

- **overlapCandidates / overlapCandidateCounts**
  - Origin : `createStaticTownSelectionGpuRunner.run`
  - Format : `StorageBuffer` `array<u32>`
  - Size : `cityCount × neighborLimit × 4 B` + `cityCount × 4 B`
  - Constitution : `overlapCandidates` = cityCount × neighborLimit u32 (index du candidat voisin, 4 B/case) ; `overlapCandidateCounts` = cityCount u32 (nombre de candidats valides par ville, 4 B/ville).
  - Consumers : cone intersections (Pass B)
  - Residency : GPU buffer
  - Lifetime : dataset-scoped

- **pairwiseTable**
  - Origin : `runPairwiseTableWebGpu` / `runPairwiseTableWebGpuGpuResident`
  - Format : `GPUBuffer` packed `u32` pairs (distance + azimuthBits)
  - Size : ne doit pas être `cityCount² × 8 B` en production; seules les paires utiles (villes liées par un edge ou plus proches voisins) sont conservées
  - Constitution : 2 tableaux de longueur = paires utiles : `azimuthBits` u32 (azimuth quantifié sur AZIMUTH_CELL_COUNT, 4 B) + `distanceRadians` f32 (distance grand-cercle en radians, 4 B) = 8 B/paire.
  - Consumers : edge-alpha phase (azimuth atlas), CPU oracle reference
  - Residency : GPU buffer
  - Lifetime : dataset-scoped
  - Constituée à partir de : `cityNed2EcefMatrices` (cross/dot ECEF), `preparedDataset` (paires utiles : edges + plus-proches-voisins)
  - Résumé de constitution : Pour chaque paire utile : azimuth quantifie (`azimuthBits`) + distance grand-cercle (`distanceRadians`) depuis les matrices NED->ECEF. 2 tableaux (u32 + f32).

- **curveInvariantAtlas**
  - Origin : `computeStaticTownPrecomputeWithWebGpu` — points de contrôle GPU : kernel `curve-control-points` (`curve-control-points-runtime.ts`) ; assemblage atlas : `buildCurveInvariantAtlas`
  - Format : CPU arrays (4 arrays)
  - Size : `curveCount × 76 B` (corrigé : le document indiquait 48 B, erroné)
  - Constitution : 4 tableaux par edge courbe (hors terrestre) : `edgeOriginIndexes` u32 (4 B), `edgeDestIndexes` u32 (4 B), `distanceRadians` f32 (4 B), `curveControlPointsEcef` 16 f32 (A,P,Q,B en ECEF m, 64 B) = 76 B/edge.
  - Consumers : final cones (courbes)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped
  - Constituée à partir de : `pairwiseTable` (distanceRadians), `transportNetwork` (edges air/mer non terrestres), `cityNed2EcefMatrices` (positions ECEF vectorielles)
  - Résumé de constitution : Filtre les edges non terrestres (même contrat d’ordre `collectCurveInvariantEdges`) ; pour chacun : origine/dest (u32), distance (f32 depuis pairwiseTable). Les 4 points de controle Bezier A/P/Q/B (16 f32) sont calculés **sur GPU** par le kernel `curve-control-points` puis injectés tels quels : A/B = colonnes de translation des matrices NED->ECEF (jamais depuis lon/lat), P/Q = quart et trois-quarts de la corde AB (`A+AB/4`, `A+3·AB/4`) reprojetés sur la sphère de rayon 6 371 000 m. 76 B/edge.

- **curveControlPointsEcef** (sortie du kernel `curve-control-points` — WebGPU, dataset-scoped)
  - Origin : kernel `CURVE_CONTROL_POINTS` (`curve-control-points/webgpu.wgsl` + `curve-control-points-runtime.ts`)
  - Format : `StorageBuffer` `array<vec4<f32>>` (readback → `Float32Array` CPU) ; remonte à la CPU et alimente `buildCurveInvariantAtlas` (qui ne les recalcule pas)
  - Size : `edgeCount × 64 B` (16 f32 = [A, P, Q, B], chaque point = (x, y, z, w=1))
  - Bindings WebGPU (voir `webgpu.manifest.ts`) : `city_matrices` (0, 4 vec4/ville col-major, translation = colonne 3), `edge_pairs` (1, `array<vec2<u32>>` interleaved (origine, dest)), `uniforms` (2, `vec4<u32>` = edgeCount, radiusBits, dispatchStride, unused), `curve_controls` (3, read_write)
  - Consumers : `buildCurveInvariantAtlas`
  - Residency : GPU buffer → readback CPU
  - Lifetime : dataset-scoped
  - Constituée à partir de : `cityNed2EcefMatrices` (positions ECEF), `buildCurveControlPointEdgePairs` (paires (origine,dest) non terrestres, même ordre que l’atlas), `EARTH_RADIUS_METERS`
  - Résumé de constitution : Par edge (1 invocation, workgroup 64) : A = translation ville origine, B = translation ville dest ; Ptemp = A + (B−A)/4, Qtemp = A + 3(B−A)/4 ; P/Q = `project_to_sphere` (normaliser × rayon) ; `curve_controls[edgeIndex*4 + (0..3)]` = A, P, Q, B (w=1). Aucune construction great-circle (`midpointOnSphere` supprimé) : tout est vectoriel ECEF.

### Edge-Alpha Phase (topology-scoped)

- **EdgeAlphaAtlas**
  - Origin : `buildEdgeAlphaAtlas`
  - Format : CPU arrays
  - Size : `totalEdges × 16 B + cityCount × 8 B`
  - Constitution : par edge, `records` = 3 u32 (dest 4 B + azimuthBits 4 B + yearsPacked 4 B = 12 B) + `modeDenseIndexes` u8 (1 B, étendu/aligné à 4 B sur GPU) = 16 B/edge ; `edgePairIndexes` u32 (4 B/edge, index de travail séparé) ; `cityRanges` = cityCount × 2 u32 (offset+count, 8 B/ville).
  - Consumers : `computeEdgeAlphaPhase`, GPU edge-alpha kernels
  - Residency : CPU arrays
  - Lifetime : topology-scoped
  - Constituée à partir de : `transportNetwork` (edges terrestres), `pairwiseTable` (azimuthBits), `timeline` (annees), `transportModes` (modeDenseIndex)
  - Résumé de constitution : Par edge terrestre : compacte dest + azimuthBits + yearsPacked (u32x3), modeDenseIndex (u8), index de paire, et plages par ville (`cityRanges`). 16 B/edge + 8 B/ville.

- **ModeAlphaTable**
  - Origin : `buildModeAlphaTable`
  - Format : `StorageBuffer` `array<f32>`
  - Size : `yearCount × denseModeCount × 4 B`
  - Constitution : `table` f32[yearCount × denseModeCount] = alpha (radians) par (année, mode dense). 4 B/cellule.
  - Consumers : edge-alpha phase, raw cones (roadAlpha fallback)
  - Residency : GPU buffer
  - Lifetime : topology-scoped
  - Constituée à partir de : `timeline.yearlyData` (alpha par mode/annee), `transportModes` (codes -> denseIndex)
  - Résumé de constitution : Table f32[yearCount x denseModeCount] = alpha (radians) de chaque mode dense pour chaque annee.

- **EdgeAlphaPhaseOutput**
  - Origin : `runEdgeAlphaPhaseWebGpu` / `runEdgeAlphaPhaseWebGpuFused`
  - Format : GPU-resident `phaseBuffer` (`vec2<f32>[yearCount*totalEdges]`) + `edgePairIndexesBuffer`
  - Size : `yearCount × totalEdges × 8 B` (+ indices)
  - Constitution (borne sup) : `yearOffsets` u32[yearCount+1] (4 B), `cityRanges` u32[yearCount × cityCount × 2] (8 B/ville/année), `edgeAzimuthRadians` f32[annualEdges] (4 B), `edgeAlphaRadians` f32[annualEdges] (4 B), `edgeDestinationCityIndexes` u32[annualEdges] (4 B), `edgeTransportModeCodes` u32[annualEdges] (4 B). Le coût réel par année ≃ cityCount×8 B + annualEdges×20 B (annualEdges = edges terrestres actifs, ≤ totalEdges).
  - Consumers : `buildAnnualConeSamplesFromPhase`, `runFilterPhaseWebGpu`
  - Residency : GPU buffers
  - Lifetime : topology-scoped (conservé tant que la topologie ne change pas)
  - Constituée à partir de : `EdgeAlphaAtlas`, `ModeAlphaTable`, `timeline`
  - Résumé de constitution : Par annee, projette les edges terrestres actifs groupes par ville : azimuth (depuis records), alpha (depuis ModeAlphaTable), dest, mode, + `cityRanges` par (annee, ville). Borne sup yearCount x totalEdges x 8 B.

### Annual Cone Samples (per-year, ephemeral)

- **AnnualConeSamples**
  - Origin : `buildAnnualConeSamplesFromPhase`
  - Format : CPU arrays
  - Size : `linkCount × 16 B + cityCount × 8 B` (corrigé : le document indiquait 20 B, la phase produit 4 tableaux de linkCount = 16 B)
  - Constitution : `cityEdgeOffsets` u32[cityCount] (4 B/ville) + `cityEdgeCounts` u32[cityCount] (4 B/ville) = cityCount×8 B ; `edgeAzimuthRadians` f32[linkCount], `edgeAlphaRadians` f32[linkCount], `edgeDestinationCityIndexes` u32[linkCount], `edgeTransportModeCodes` u32[linkCount] = linkCount×16 B.
  - Consumers : `buildAnnualConeLinks` (CPU path only)
  - Residency : CPU arrays
  - Lifetime : per-year (ephemeral)
  - Constituée à partir de : `EdgeAlphaPhaseOutput` (tranche d'une annee), `cityCount`
  - Résumé de constitution : Decoupe la phase d'une annee en echantillons par lien : az/alpha/dest/mode (4 tableaux x linkCount) + plages par ville (2 x cityCount). 16 B/link + 8 B/ville.

### Cone Links (per-year)

- **ConeLinks**
  - Origin : `buildAnnualConeLinks` (CPU) / `runFilterPhaseWebGpu` (GPU filter)
  - Format : `StorageBuffer` `array<f32>` + `array<u32>` **ou** `FilterOutputBuffers` (3 GPU buffers)
  - Size : `linkCount × 8 B + cityCount × 8 B`
  - Constitution : `links` = linkCount × vec2 (azimuth source + alpha, 8 B/link) ; `cityLinkRanges` = cityCount × 2 u32 (offset+count, 8 B/ville). Total = linkCount×8 B + cityCount×8 B.
  - Consumers : raw cones kernel (`select_cone_alpha`)
  - Residency : GPU buffers
  - Lifetime : per-year (reconstruit à chaque dispatch annuel)
  - Constituée à partir de : `AnnualConeSamples`
  - Résumé de constitution : Reformate les echantillons en `links` = vec2 (azimuth, alpha) par lien (8 B/link) + `cityLinkRanges` = 2 u32/ville (8 B/ville).

### Raw Cones — Pass A (per-dispatch)

- **Raw Rim ECEF**
  - Origin : raw cones kernel (`raw-cones/webgpu.wgsl`)
  - Format : `GPUBuffer` STORAGE `array<vec4<f32>>[rayCount]`
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = position ECEF du bord de cône (x, y, z, w = padding/flag). 16 B/rayon.
  - Consumers : cone intersections (Pass B)
  - Residency : GPU buffer
  - Lifetime : per-dispatch (éphémère au sein de fused cones)
  - Constituée à partir de : `cityNed2EcefMatrices` (sommet + base NED), `ConeLinks` (alpha interpole via `select_cone_alpha`), `Raw Cones Uniforms` (coneLength, attenuation)
  - Résumé de constitution : Par rayon (ville, azimuth) : interpolation de l'alpha depuis les liens, puis direction cone locale NED -> position ECEF du bord (`raw_rim`). 1 vec4/rayon.

- **Raw Cones Uniforms**
  - Origin : `buildConeRawUniformBlock`
  - Format : `StorageBuffer` `RawConeUniforms { values: vec4, cone_params: vec4 }` @binding(0)
  - Size : 32 B
  - Constitution : `values` vec4 (rayCount, cityCount, azimuthSampleCount, roadAlpha) + `cone_params` vec4 (paramètres de cone). 32 B = 2×16 B.
  - Consumers : raw cones kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres runtime (cityCount, azimuthSampleCount, roadAlpha, coneLengthMeters, attenuation, rim texture dims)
  - Résumé de constitution : Bloc 2 vec4 = (totalRays, cityCount, azimuthSampleCount, roadAlpha) + (coneLength, attenuation, rimW, rimH).

### Cone Intersections — Pass B (per-dispatch)

- **Fused Cones Output** (xyz + tCone)
  - Origin : intersections kernel (`cone-intersections/webgpu.wgsl`)
  - Format : `GPUBuffer` STORAGE `array<vec4<f32>>[rayCount]`
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = (x, y, z = position d’intersection, w = tCone distance normalisée). 16 B/rayon.
  - Consumers : final cones, CPU readback
  - Residency : GPU buffer
  - Lifetime : per-year (ephemeral per annual dispatch)
  - Constituée à partir de : `Raw Rim ECEF`, `cityNed2EcefMatrices` (sommet), `Cone Intersection Uniforms`
  - Résumé de constitution : Intersection des rayons cones (Pass B) : `xyz` = bord ECEF + `tCone` distance normalisee. 1 vec4/rayon.

- **Cone Intersection Uniforms**
  - Origin : `buildConeIntersectionUniformBlock`
  - Format : `StorageBuffer` `ConeIntersectionUniforms` @binding(4)
  - Size : 32 B
  - Constitution : vec4 (rayCount, cityCount, azimuthSampleCount, param) + float (padding aligné à 32 B). 32 B.
  - Consumers : cone intersections kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres runtime (cityCount, azimuthSampleCount, neighborLimit, algorithmMode)
  - Résumé de constitution : Bloc 2 vec4 (8 f32) : totalRays, cityCount, azimuthSampleCount, neighborLimit, 360, algorithmMode, pad, pad.

### Final Cones (on-demand)

- **Final Cone Geometry**
  - Origin : final cones kernel
  - Format : `GPUBuffer` STORAGE `array<vec4<f32>>` @binding(4)
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = position projetée du cône final (x, y, z, w=1). 16 B/rayon. (La référence CPU émet 3 vec4/rayon = 48 B ; le kernel GPU natif n’émet que la position finale.)
  - Consumers : rendering (Babylon mesh)
  - Residency : GPU buffer
  - Lifetime : on-demand (recalculé sur événement : changement d’année, topologie, projection; **pas** au mouvement de caméra)
  - Constituée à partir de : `Fused Cones Output` (xyz rim + tCone), `tPays` (restriction mode 2/3), `cityNed2EcefMatrices` (sommet), `Combined Raw+Final Uniforms` (projection)
  - Résumé de constitution : Calcule t_effectif (min cone/tPays selon restriction), position finale = sommet + dir x t, puis projection affichee. 1 vec4/rayon (GPU) / 3 vec4 (ref CPU).

- **Final Cone UVs**
  - Origin : final cones kernel
  - Format : `GPUBuffer` STORAGE `array<f32>` @binding(5)
  - Size : `cityCount × (azimuthSampleCount+1) × 8 B`
  - Constitution : par (ville, échantillon azimuthal+1), vec2 (u, v) de coords texture ; 8 B/échantillon. Total = cityCount×(azimuthSampleCount+1)×8 B.
  - Consumers : rendering (texture coords)
  - Residency : GPU buffer
  - Lifetime : on-demand
  - Constituée à partir de : `Fused Cones Output` (rim ECEF final), `azimuthSampleCount`, `cityCount`
  - Résumé de constitution : Convertit chaque rim ECEF final en coordonnees UV (lon/lat -> [0,1]) ; inclut l'apex par ville. (cityCount x (azimuthSampleCount+1)) x 2 f32.

- **tPays** (country ray cast)
  - Origin : `dispatchTpays`
  - Format : `GPUBuffer` STORAGE `array<f32>` @binding(3)
  - Size : `rayCount × 4 B`
  - Constitution : 1 f32 par rayon = distance grand-cercle minimale (m) au contour pays (restriction mode 2/3) ; `+Inf` hors contour. 4 B/rayon.
  - Consumers : final cones (restriction mode 2/3)
  - Residency : GPU buffer
  - Lifetime : topology-scoped (dépend des frontières de pays et d’`azimuthSampleCount`)
  - Constituée à partir de : `cityContourIndexes`, `countryContourNVectorBuffer`, `countryContourOffsets/Sizes`, `azimuthSampleCount`, `cityCount`
  - Résumé de constitution : Par rayon (ville, azimuth), distance grand-cercle minimale jusqu'au contour du pays (n-vectors). +Inf hors contour. 1 f32/rayon.

- **Combined Raw+Final Uniforms**
  - Origin : `buildCombinedRawFinalUniformBlock`
  - Format : `StorageBuffer` `CombinedRawFinalUniforms` @binding(0)
  - Size : 112 B
  - Constitution : 7 vec4 = paramètres de projection + cone (projection mode, percent, earthRadius, cone scale, etc.). 112 B = 7×16 B.
  - Consumers : final cones kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres de projection (start/end mode, percent, settings), coneLength, userScale, EARTH_RADIUS
  - Résumé de constitution : Bloc 7 vec4 (28 f32) regroupant projection duale + parametres cone ; consomme par final-cones.

### GPU Filter Phase — WebGPU Only (per-year)

- **FilterOutputBuffers**
  - Origin : `prepareFilterOutputBuffers`
  - Format : 3 GPU buffers (`terrestrialLinks`, `cityLinkRanges`, `counterBuffer`)
  - Size : `linkCount*8 + cityCount*8 + 32 B`
  - Constitution : `terrestrialLinks` = linkCount × vec2 f32 (8 B/link), `cityLinkRanges` = cityCount × 2 u32 (8 B/ville), `counterBuffer` u32 (32 B de padding/compteur).
  - Consumers : raw cones kernel (Pass A)
  - Residency : GPU buffers
  - Lifetime : per-year (réutilisé entre dispatches si même topologie)
  - Constituée à partir de : `AnnualConeSamples`/`ConeLinks` (filtrage par annee), `cityCount`, `linkCount`
  - Résumé de constitution : Sortie du filtre GPU = `terrestrialLinks` (vec2 f32/link), `cityLinkRanges` (2 u32/ville), `counterBuffer` (u32).

- **Filter Uniforms**
  - Origin : `runFilterPhaseWebGpu`
  - Format : `GPUBuffer` UNIFORM `FilterUniforms`
  - Size : 16 B
  - Constitution : vec4 = (année courante / yearIndex, linkCount, cityCount, param). 16 B.
  - Consumers : filter kernel (3 passes)
  - Residency : GPU buffer
  - Lifetime : per-filter-dispatch
  - Constituée à partir de : parametres runtime (annee courante, linkCount, cityCount)
  - Résumé de constitution : 1 vec4 = (yearIndex, linkCount, cityCount, param).

---

## WebGL2 (Babylon + Transform Feedback fallback)

### Static Town — Precompute (dataset-scoped)

- **cityNed2EcefMatrices**
  - Origin : `computeStaticTownPrecomputeWithWebGl2`
  - Format : `WebGLTexture` RGBA32F (cityCount×4) + readback CPU `Float32Array[cityCount*16]`
  - Size : `cityCount × 64 B`
  - Constitution : par ville, matrice 4×4 NED→ECEF = 16 f32 (rotation 3×3 + translation ECEF en m). Texture RGBA32F = 4 f32/texel × cityCount texels = 64 B/ville.
  - Consumers : raw cones (both passes), cone intersections, final cones
  - Residency : GPU texture / CPU array
  - Lifetime : dataset-scoped
  - Constituée à partir de : `preparedDataset.cities` (longitude/latitude radians), `EARTH_RADIUS_METERS`
  - Résumé de constitution : Pour chaque ville : lon/lat -> position ECEF, puis matrice 4x4 NED->ECEF (rotation 3x3 + translation). 16 f32/ville.

- **overlapCandidates / overlapCandidateCounts**
  - Origin : `runStaticTownSelectionWebGl2`
  - Format : `WebGLTexture` R32UI (neighborLimit×cityCount) + R32UI (cityCount×1) + readback CPU `Uint32Array`
  - Size : `cityCount × neighborLimit × 4 B` + `cityCount × 4 B`
  - Constitution : `overlapCandidates` = cityCount × neighborLimit u32 (index du candidat voisin, 4 B/case, texture R32UI) ; `overlapCandidateCounts` = cityCount u32 (nombre de candidats valides par ville, 4 B/ville).
  - Consumers : cone intersections (Pass B)
  - Residency : GPU texture / CPU array
  - Lifetime : dataset-scoped

- **pairwiseTable**
  - Origin : `buildPairwiseTableFromMatrices(gpuMatrices, cityCount)` (ECEF cross/dot products, CPU fallback)
  - Format : CPU arrays (`Uint32Array` + `Float32Array`), puis upload texture RG32F pour Pass A
  - Size : ne doit pas être `cityCount² × 8 B` en production; seules les paires utiles sont conservées
  - Constitution : 2 tableaux de longueur = paires utiles : `azimuthBits` u32 (4 B) + `distanceRadians` f32 (4 B) = 8 B/paire ; uploadé en texture RG32F (1 texel = u32 + f32).
  - Consumers : edge-alpha phase (azimuth atlas), CPU oracle reference
  - Residency : CPU arrays
  - Lifetime : dataset-scoped
  - Constituée à partir de : `cityNed2EcefMatrices` (cross/dot ECEF), `preparedDataset` (paires utiles : edges + plus-proches-voisins)
  - Résumé de constitution : Pour chaque paire utile : azimuth quantifie (`azimuthBits`) + distance grand-cercle (`distanceRadians`) depuis les matrices NED->ECEF. 2 tableaux (u32 + f32).

- **curveInvariantAtlas**
  - Origin : `computeStaticTownPrecomputeWithWebGl2` — points de contrôle GPU : kernel `curve-control-points` (transform feedback) ; assemblage atlas : `buildCurveInvariantAtlas`
  - Format : CPU arrays (4 arrays)
  - Size : `curveCount × 76 B` (corrigé : le document indiquait 48 B, erroné)
  - Constitution : 4 tableaux par edge courbe (hors terrestre) : `edgeOriginIndexes` u32 (4 B), `edgeDestIndexes` u32 (4 B), `distanceRadians` f32 (4 B), `curveControlPointsEcef` 16 f32 (A,P,Q,B en ECEF m, 64 B) = 76 B/edge.
  - Consumers : final cones (courbes)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped
  - Constituée à partir de : `pairwiseTable` (distanceRadians), `transportNetwork` (edges air/mer non terrestres), `cityNed2EcefMatrices` (positions ECEF vectorielles)
  - Résumé de constitution : Filtre les edges non terrestres (même contrat d’ordre `collectCurveInvariantEdges`) ; pour chacun : origine/dest (u32), distance (f32 depuis pairwiseTable). Les 4 points de controle Bezier A/P/Q/B (16 f32) sont calculés **sur GPU** par le kernel `curve-control-points` puis injectés tels quels : A/B = colonnes de translation des matrices NED->ECEF (jamais depuis lon/lat), P/Q = quart et trois-quarts de la corde AB (`A+AB/4`, `A+3·AB/4`) reprojetés sur la sphère de rayon 6 371 000 m. 76 B/edge.

- **curveControlPointsEcef** (sortie du kernel `curve-control-points` — WebGL2, dataset-scoped)
  - Origin : kernel `CURVE_CONTROL_POINTS` (`curve-control-points/webgl2-tf.vert` + `curve-control-points-runtime.ts`)
  - Format : `TRANSFORM_FEEDBACK_BUFFER` (readback → `Float32Array` CPU) ; remonte à la CPU et alimente `buildCurveInvariantAtlas` (qui ne les recalcule pas)
  - Size : `edgeCount × 64 B` (16 f32 = [A, P, Q, B], chaque point = (x, y, z, w=1))
  - Bindings WebGL2 (voir `webgl2.manifest.ts`) : `u_cityMatrices` (`city_matrices_unit: 0`, texture RGBA32F width=cityCount height=4, ligne 3 = translation), attribut `a_edgePair` (vec2 (origine, dest) par vertex, `gl_VertexID` = edge), `u_uniforms` (edgeCount, EARTH_RADIUS_METERS, 0, 0), 4 varyings TF `outControlA/P/Q/B` (16 f32/vertex) ; RASTERIZER_DISCARD + triangulation POINTS
  - Consumers : `buildCurveInvariantAtlas`
  - Residency : GPU buffer → readback CPU
  - Lifetime : dataset-scoped
  - Constituée à partir de : `cityNed2EcefMatrices` (positions ECEF), `buildCurveControlPointEdgePairs` (paires (origine,dest) non terrestres, même ordre que l’atlas), `EARTH_RADIUS_METERS`
  - Résumé de constitution : Par edge (1 vertex) : A = translation ville origine (texelFetch ligne 3), B = translation ville dest ; Ptemp = A + (B−A)/4, Qtemp = A + 3(B−A)/4 ; P/Q = `projectToSphere` (normaliser × rayon) ; capture TF = A, P, Q, B (w=1). Aucune construction great-circle (`midpointOnSphere` supprimé) : tout est vectoriel ECEF.

### Edge-Alpha Phase (topology-scoped)

- **EdgeAlphaAtlas**
  - Origin : `buildEdgeAlphaAtlas`
  - Format : CPU arrays
  - Size : `totalEdges × 16 B + cityCount × 8 B`
  - Constitution : par edge, `records` = 3 u32 (dest 4 B + azimuthBits 4 B + yearsPacked 4 B = 12 B) + `modeDenseIndexes` u8 (1 B, étendu/aligné à 4 B sur GPU) = 16 B/edge ; `edgePairIndexes` u32 (4 B/edge) ; `cityRanges` = cityCount × 2 u32 (offset+count, 8 B/ville).
  - Consumers : `computeEdgeAlphaPhase`, GPU edge-alpha kernels
  - Residency : CPU arrays
  - Lifetime : topology-scoped
  - Constituée à partir de : `transportNetwork` (edges terrestres), `pairwiseTable` (azimuthBits), `timeline` (annees), `transportModes` (modeDenseIndex)
  - Résumé de constitution : Par edge terrestre : compacte dest + azimuthBits + yearsPacked (u32x3), modeDenseIndex (u8), index de paire, et plages par ville (`cityRanges`). 16 B/edge + 8 B/ville.

- **ModeAlphaTable**
  - Origin : `buildModeAlphaTable`
  - Format : `WebGLTexture` R32F (denseModeCount×yearCount)
  - Size : `yearCount × denseModeCount × 4 B`
  - Constitution : texture R32F = alpha (radians) par (année, mode dense), 1 f32/texel = 4 B/cellule.
  - Consumers : edge-alpha phase, raw cones (roadAlpha fallback)
  - Residency : GPU texture
  - Lifetime : topology-scoped
  - Constituée à partir de : `timeline.yearlyData` (alpha par mode/annee), `transportModes` (codes -> denseIndex)
  - Résumé de constitution : Table f32[yearCount x denseModeCount] = alpha (radians) de chaque mode dense pour chaque annee.

- **EdgeAlphaPhaseOutput**
  - Origin : `computeEdgeAlphaPhase` (CPU) / `runEdgeAlphaPhaseWebGl2` (TF + readback)
  - Format : CPU arrays (6 arrays) après readback TF
  - Size : `yearCount × totalEdges × 8 B` (+ indices)
  - Constitution (borne sup) : `yearOffsets` u32[yearCount+1] (4 B), `cityRanges` u32[yearCount × cityCount × 2] (8 B/ville/année), `edgeAzimuthRadians` f32[annualEdges] (4 B), `edgeAlphaRadians` f32[annualEdges] (4 B), `edgeDestinationCityIndexes` u32[annualEdges] (4 B), `edgeTransportModeCodes` u32[annualEdges] (4 B). Coût réel ≃ cityCount×8 B + annualEdges×20 B par année.
  - Consumers : `buildAnnualConeSamplesFromPhase`, `runFilterPhaseWebGl2`
  - Residency : CPU arrays
  - Lifetime : topology-scoped
  - Constituée à partir de : `EdgeAlphaAtlas`, `ModeAlphaTable`, `timeline`
  - Résumé de constitution : Par annee, projette les edges terrestres actifs groupes par ville : azimuth (depuis records), alpha (depuis ModeAlphaTable), dest, mode, + `cityRanges` par (annee, ville). Borne sup yearCount x totalEdges x 8 B.

### Annual Cone Samples (per-year, ephemeral)

- **AnnualConeSamples**
  - Origin : `buildAnnualConeSamplesFromPhase`
  - Format : CPU arrays
  - Size : `linkCount × 16 B + cityCount × 8 B` (corrigé : le document indiquait 20 B, la phase produit 4 tableaux de linkCount = 16 B)
  - Constitution : `cityEdgeOffsets` u32[cityCount] (4 B/ville) + `cityEdgeCounts` u32[cityCount] (4 B/ville) = cityCount×8 B ; `edgeAzimuthRadians` f32[linkCount], `edgeAlphaRadians` f32[linkCount], `edgeDestinationCityIndexes` u32[linkCount], `edgeTransportModeCodes` u32[linkCount] = linkCount×16 B.
  - Consumers : `buildAnnualConeLinks` (CPU path only)
  - Residency : CPU arrays
  - Lifetime : per-year (ephemeral)
  - Constituée à partir de : `EdgeAlphaPhaseOutput` (tranche d'une annee), `cityCount`
  - Résumé de constitution : Decoupe la phase d'une annee en echantillons par lien : az/alpha/dest/mode (4 tableaux x linkCount) + plages par ville (2 x cityCount). 16 B/link + 8 B/ville.

### Cone Links (per-year)

- **ConeLinks**
  - Origin : `buildAnnualConeLinks` (CPU) / `runFilterPhaseWebGl2` (GPU filter)
  - Format : `WebGLTexture` RG32F (linkCount×1) + `WebGLTexture` RG32UI (cityCount×1)
  - Size : `linkCount × 8 B + cityCount × 8 B`
  - Constitution : texture RG32F = linkCount × vec2 (azimuth source + alpha, 8 B/link) ; texture RG32UI = cityCount × 2 u32 (offset+count, 8 B/ville).
  - Consumers : raw cones kernel (`select_cone_alpha`)
  - Residency : GPU textures
  - Lifetime : per-year (reconstruit à chaque dispatch annuel)
  - Constituée à partir de : `AnnualConeSamples`
  - Résumé de constitution : Reformate les echantillons en `links` = vec2 (azimuth, alpha) par lien (8 B/link) + `cityLinkRanges` = 2 u32/ville (8 B/ville).

### Raw Cones — Pass A (per-dispatch)

- **Raw Rim ECEF**
  - Origin : raw cones kernel (`raw-cones/webgl2-tf.vert`)
  - Format : `WebGLTexture` RGBA32F (azimuthSampleCount × cityCount) via PIXEL_UNPACK_BUFFER from TF
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = position ECEF du bord de cône (x, y, z, w = padding/flag) ; texture RGBA32F = 4 f32/texel. 16 B/rayon.
  - Consumers : cone intersections (Pass B)
  - Residency : GPU texture
  - Lifetime : per-dispatch (éphémère au sein de fused cones)
  - Constituée à partir de : `cityNed2EcefMatrices` (sommet + base NED), `ConeLinks` (alpha interpole via `select_cone_alpha`), `Raw Cones Uniforms` (coneLength, attenuation)
  - Résumé de constitution : Par rayon (ville, azimuth) : interpolation de l'alpha depuis les liens, puis direction cone locale NED -> position ECEF du bord (`raw_rim`). 1 vec4/rayon.

- **Raw Cones Uniforms**
  - Origin : `buildConeRawUniformBlock`
  - Format : 2× `uniform vec4`
  - Size : 32 B
  - Constitution : `values` vec4 (rayCount, cityCount, azimuthSampleCount, roadAlpha) + `cone_params` vec4 (paramètres de cone). 32 B = 2×16 B.
  - Consumers : raw cones kernel
  - Residency : GPU uniform
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres runtime (cityCount, azimuthSampleCount, roadAlpha, coneLengthMeters, attenuation, rim texture dims)
  - Résumé de constitution : Bloc 2 vec4 = (totalRays, cityCount, azimuthSampleCount, roadAlpha) + (coneLength, attenuation, rimW, rimH).

### Cone Intersections — Pass B (per-dispatch)

- **Fused Cones Output** (xyz + tCone)
  - Origin : intersections kernel (`cone-intersections/webgl2-tf.vert`)
  - Format : `WebGLTexture` RGBA32F (padded) via PIXEL_UNPACK_BUFFER from TF
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = (x, y, z = position d’intersection, w = tCone distance normalisée) ; texture RGBA32F = 4 f32/texel. 16 B/rayon.
  - Consumers : final cones, CPU readback
  - Residency : GPU texture
  - Lifetime : per-year (ephemeral per annual dispatch)
  - Constituée à partir de : `Raw Rim ECEF`, `cityNed2EcefMatrices` (sommet), `Cone Intersection Uniforms`
  - Résumé de constitution : Intersection des rayons cones (Pass B) : `xyz` = bord ECEF + `tCone` distance normalisee. 1 vec4/rayon.

- **Cone Intersection Uniforms**
  - Origin : `buildConeIntersectionUniformBlock`
  - Format : `uniform vec4` + `uniform float`
  - Size : 32 B
  - Constitution : vec4 (rayCount, cityCount, azimuthSampleCount, param) + float (padding aligné à 32 B). 32 B.
  - Consumers : cone intersections kernel
  - Residency : GPU uniform
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres runtime (cityCount, azimuthSampleCount, neighborLimit, algorithmMode)
  - Résumé de constitution : Bloc 2 vec4 (8 f32) : totalRays, cityCount, azimuthSampleCount, neighborLimit, 360, algorithmMode, pad, pad.

### Final Cones (on-demand)

- **Final Cone Geometry**
  - Origin : final cones kernel
  - Format : TF output buffer → `WebGLDataBuffer`
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = position projetée du cône final (x, y, z, w=1). 16 B/rayon. (La référence CPU émet 3 vec4/rayon = 48 B ; le kernel WebGL2/TF n’émet que la position finale.)
  - Consumers : rendering (Babylon mesh)
  - Residency : CPU array / GPU buffer
  - Lifetime : on-demand (recalculé sur événement : changement d’année, topologie, projection; **pas** au mouvement de caméra)
  - Constituée à partir de : `Fused Cones Output` (xyz rim + tCone), `tPays` (restriction mode 2/3), `cityNed2EcefMatrices` (sommet), `Combined Raw+Final Uniforms` (projection)
  - Résumé de constitution : Calcule t_effectif (min cone/tPays selon restriction), position finale = sommet + dir x t, puis projection affichee. 1 vec4/rayon (GPU) / 3 vec4 (ref CPU).

- **Final Cone UVs**
  - Origin : final cones kernel
  - Format : TF output buffer → `WebGLDataBuffer`
  - Size : `cityCount × (azimuthSampleCount+1) × 8 B`
  - Constitution : par (ville, échantillon azimuthal+1), vec2 (u, v) de coords texture ; 8 B/échantillon. Total = cityCount×(azimuthSampleCount+1)×8 B.
  - Consumers : rendering (texture coords)
  - Residency : CPU array / GPU buffer
  - Lifetime : on-demand
  - Constituée à partir de : `Fused Cones Output` (rim ECEF final), `azimuthSampleCount`, `cityCount`
  - Résumé de constitution : Convertit chaque rim ECEF final en coordonnees UV (lon/lat -> [0,1]) ; inclut l'apex par ville. (cityCount x (azimuthSampleCount+1)) x 2 f32.

- **tPays** (country ray cast)
  - Origin : `dispatchTpays`
  - Format : `WebGLTexture` R32F (azimuthSampleCount × cityCount)
  - Size : `rayCount × 4 B`
  - Constitution : 1 f32 par rayon = distance grand-cercle minimale (m) au contour pays (restriction mode 2/3) ; `+Inf` hors contour. Texture R32F = 1 f32/texel. 4 B/rayon.
  - Consumers : final cones (restriction mode 2/3)
  - Residency : GPU texture
  - Lifetime : topology-scoped (dépend des frontières de pays et d’`azimuthSampleCount`)
  - Constituée à partir de : `cityContourIndexes`, `countryContourNVectorBuffer`, `countryContourOffsets/Sizes`, `azimuthSampleCount`, `cityCount`
  - Résumé de constitution : Par rayon (ville, azimuth), distance grand-cercle minimale jusqu'au contour du pays (n-vectors). +Inf hors contour. 1 f32/rayon.

- **Combined Raw+Final Uniforms**
  - Origin : `buildCombinedRawFinalUniformBlock`
  - Format : 7× `uniform vec4`
  - Size : 112 B
  - Constitution : 7 vec4 = paramètres de projection + cone (projection mode, percent, earthRadius, cone scale, etc.). 112 B = 7×16 B.
  - Consumers : final cones kernel
  - Residency : GPU uniform
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres de projection (start/end mode, percent, settings), coneLength, userScale, EARTH_RADIUS
  - Résumé de constitution : Bloc 7 vec4 (28 f32) regroupant projection duale + parametres cone ; consomme par final-cones.

---

## CPU Oracle (Reference)

### Static Town — Precompute (dataset-scoped)

- **cityNed2EcefMatrices**
  - Origin : `computeStaticTownPrecomputeWithWebGl2` readback / `computeStaticTownPrecomputeWebGpu` readback
  - Format : `Float32Array[cityCount*16]`
  - Size : `cityCount × 64 B`
  - Constitution : par ville, matrice 4×4 NED→ECEF = 16 f32 (rotation 3×3 + translation ECEF en m). 16 × 4 B = 64 B/ville.
  - Consumers : `assembleStaticTownPrecompute`, `buildNeighborCandidateDataFromMatrices`
  - Residency : CPU array
  - Lifetime : dataset-scoped
  - Constituée à partir de : `preparedDataset.cities` (longitude/latitude radians), `EARTH_RADIUS_METERS`
  - Résumé de constitution : Pour chaque ville : lon/lat -> position ECEF, puis matrice 4x4 NED->ECEF (rotation 3x3 + translation). 16 f32/ville.

- **overlapCandidates / overlapCandidateCounts**
  - Origin : `assembleStaticTownPrecompute`
  - Format : `Uint32Array[cityCount*neighborLimit]` + `Uint32Array[cityCount]`
  - Size : `cityCount × neighborLimit × 4 B` + `cityCount × 4 B`
  - Constitution : `overlapCandidates` = cityCount × neighborLimit u32 (index du candidat voisin, 4 B/case) ; `overlapCandidateCounts` = cityCount u32 (nombre de candidats valides par ville, 4 B/ville).
  - Consumers : parity comparison, topology analysis
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

- **pairwiseTable**
  - Origin : `buildPairwiseTableFromMatrices(cityNed2EcefMatrices, cityCount)`
  - Format : `{ azimuthBits: Uint32Array, distanceRadians: Float32Array }`
  - Size : ne doit pas être `cityCount² × 8 B` en production; seules les paires utiles sont conservées
  - Constitution : 2 tableaux de longueur = paires utiles : `azimuthBits` u32 (4 B) + `distanceRadians` f32 (4 B) = 8 B/paire.
  - Consumers : CPU oracle reference, edge-alpha phase (azimuth atlas)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped
  - Constituée à partir de : `cityNed2EcefMatrices` (cross/dot ECEF), `preparedDataset` (paires utiles : edges + plus-proches-voisins)
  - Résumé de constitution : Pour chaque paire utile : azimuth quantifie (`azimuthBits`) + distance grand-cercle (`distanceRadians`) depuis les matrices NED->ECEF. 2 tableaux (u32 + f32).

- **curveInvariantAtlas**
  - Origin : `buildCurveInvariantAtlas` (fallback CPU, identique au kernel GPU — utilisé par l’oracle/tests)
  - Format : CPU arrays (4 arrays)
  - Size : `curveCount × 76 B` (corrigé : le document indiquait 48 B, erroné)
  - Constitution : 4 tableaux par edge courbe (hors terrestre) : `edgeOriginIndexes` u32 (4 B), `edgeDestIndexes` u32 (4 B), `distanceRadians` f32 (4 B), `curveControlPointsEcef` 16 f32 (A,P,Q,B en ECEF m, 64 B) = 76 B/edge.
  - Consumers : final cones (courbes)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped
  - Constituée à partir de : `pairwiseTable` (distanceRadians), `transportNetwork` (edges air/mer non terrestres), `cityNed2EcefMatrices` (positions ECEF vectorielles)
  - Résumé de constitution : Filtre les edges non terrestres ; pour chacun : origine/dest (u32), distance (f32 depuis pairwiseTable), et 4 points de controle Bezier A/P/Q/B en ECEF (16 f32, `buildCurveControlPointsEcef`) : A/B = colonnes de translation des matrices NED->ECEF (`readCityPositionEcef`, jamais lon/lat), P/Q = quart et trois-quarts de la corde AB reprojetés sur la sphère (rayon 6 371 000 m). 76 B/edge.

### Edge-Alpha Phase (topology-scoped)

- **EdgeAlphaAtlas**
  - Origin : `buildEdgeAlphaAtlas`
  - Format : CPU arrays
  - Size : `totalEdges × 16 B + cityCount × 8 B`
  - Constitution : par edge, `records` = 3 u32 (dest 4 B + azimuthBits 4 B + yearsPacked 4 B = 12 B) + `modeDenseIndexes` u8 (1 B, étendu/aligné à 4 B sur GPU) = 16 B/edge ; `edgePairIndexes` u32 (4 B/edge) ; `cityRanges` = cityCount × 2 u32 (offset+count, 8 B/ville).
  - Consumers : `computeEdgeAlphaPhase`
  - Residency : CPU arrays
  - Lifetime : topology-scoped
  - Constituée à partir de : `transportNetwork` (edges terrestres), `pairwiseTable` (azimuthBits), `timeline` (annees), `transportModes` (modeDenseIndex)
  - Résumé de constitution : Par edge terrestre : compacte dest + azimuthBits + yearsPacked (u32x3), modeDenseIndex (u8), index de paire, et plages par ville (`cityRanges`). 16 B/edge + 8 B/ville.

- **ModeAlphaTable**
  - Origin : `buildModeAlphaTable`
  - Format : `Float32Array[yearCount*denseModeCount]`
  - Size : `yearCount × denseModeCount × 4 B`
  - Constitution : `table` f32[yearCount × denseModeCount] = alpha (radians) par (année, mode dense). 4 B/cellule.
  - Consumers : edge-alpha phase
  - Residency : CPU array
  - Lifetime : topology-scoped
  - Constituée à partir de : `timeline.yearlyData` (alpha par mode/annee), `transportModes` (codes -> denseIndex)
  - Résumé de constitution : Table f32[yearCount x denseModeCount] = alpha (radians) de chaque mode dense pour chaque annee.

- **EdgeAlphaPhaseOutput**
  - Origin : `computeEdgeAlphaPhase` (CPU)
  - Format : 6 CPU arrays (`yearOffsets`, `cityRanges`, `edgeAzimuthRadians`, `edgeAlphaRadians`, `edgeDestinationCityIndexes`, `edgeTransportModeCodes`)
  - Size : `yearCount × totalEdges × 8 B` (+ indices)
  - Constitution (borne sup) : `yearOffsets` u32[yearCount+1] (4 B), `cityRanges` u32[yearCount × cityCount × 2] (8 B/ville/année), `edgeAzimuthRadians` f32[annualEdges] (4 B), `edgeAlphaRadians` f32[annualEdges] (4 B), `edgeDestinationCityIndexes` u32[annualEdges] (4 B), `edgeTransportModeCodes` u32[annualEdges] (4 B). Coût réel ≃ cityCount×8 B + annualEdges×20 B par année.
  - Consumers : `buildAnnualConeSamplesFromPhase`
  - Residency : CPU arrays
  - Lifetime : topology-scoped
  - Constituée à partir de : `EdgeAlphaAtlas`, `ModeAlphaTable`, `timeline`
  - Résumé de constitution : Par annee, projette les edges terrestres actifs groupes par ville : azimuth (depuis records), alpha (depuis ModeAlphaTable), dest, mode, + `cityRanges` par (annee, ville). Borne sup yearCount x totalEdges x 8 B.

### Annual Cone Samples (per-year, ephemeral)

- **AnnualConeSamples**
  - Origin : `buildAnnualConeSamplesFromPhase`
  - Format : CPU arrays
  - Size : `linkCount × 16 B + cityCount × 8 B` (corrigé : le document indiquait 20 B, la phase produit 4 tableaux de linkCount = 16 B)
  - Constitution : `cityEdgeOffsets` u32[cityCount] (4 B/ville) + `cityEdgeCounts` u32[cityCount] (4 B/ville) = cityCount×8 B ; `edgeAzimuthRadians` f32[linkCount], `edgeAlphaRadians` f32[linkCount], `edgeDestinationCityIndexes` u32[linkCount], `edgeTransportModeCodes` u32[linkCount] = linkCount×16 B.
  - Consumers : `buildAnnualConeLinks` (CPU path only)
  - Residency : CPU arrays
  - Lifetime : per-year (ephemeral)
  - Constituée à partir de : `EdgeAlphaPhaseOutput` (tranche d'une annee), `cityCount`
  - Résumé de constitution : Decoupe la phase d'une annee en echantillons par lien : az/alpha/dest/mode (4 tableaux x linkCount) + plages par ville (2 x cityCount). 16 B/link + 8 B/ville.

### Cone Links (per-year)

- **ConeLinks**
  - Origin : `buildAnnualConeLinks` (CPU)
  - Format : `Float32Array[linkCount*2]` + `Uint32Array[cityCount*2]`
  - Size : `linkCount × 8 B + cityCount × 8 B`
  - Constitution : `links` = linkCount × vec2 (azimuth source + alpha, 8 B/link) ; `cityLinkRanges` = cityCount × 2 u32 (offset+count, 8 B/ville).
  - Consumers : raw cones kernel (CPU path)
  - Residency : CPU arrays
  - Lifetime : per-year
  - Constituée à partir de : `AnnualConeSamples`
  - Résumé de constitution : Reformate les echantillons en `links` = vec2 (azimuth, alpha) par lien (8 B/link) + `cityLinkRanges` = 2 u32/ville (8 B/ville).

### Raw Cones — CPU Reference (per-dispatch)

- **Raw Rim ECEF**
  - Origin : CPU reference implementation
  - Format : `Float32Array[rayCount*4]`
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = position ECEF du bord de cône (x, y, z, w = padding/flag). 4 f32/rayon = 16 B.
  - Consumers : cone intersections (CPU reference), final cones (CPU reference)
  - Residency : CPU array
  - Lifetime : per-dispatch
  - Constituée à partir de : `cityNed2EcefMatrices` (sommet + base NED), `ConeLinks` (alpha interpole via `select_cone_alpha`), `Raw Cones Uniforms` (coneLength, attenuation)
  - Résumé de constitution : Par rayon (ville, azimuth) : interpolation de l'alpha depuis les liens, puis direction cone locale NED -> position ECEF du bord (`raw_rim`). 1 vec4/rayon.

### Cone Intersections — CPU Reference (per-dispatch)

- **Fused Cones Output** (xyz + tCone)
  - Origin : CPU reference implementation
  - Format : `Float32Array[rayCount*4]`
  - Size : `rayCount × 16 B`
  - Constitution : 1 vec4 par rayon = (x, y, z = position d’intersection, w = tCone distance normalisée). 4 f32/rayon = 16 B.
  - Consumers : final cones (CPU reference), parity comparison
  - Residency : CPU array
  - Lifetime : per-year (ephemeral per annual dispatch)
  - Constituée à partir de : `Raw Rim ECEF`, `cityNed2EcefMatrices` (sommet), `Cone Intersection Uniforms`
  - Résumé de constitution : Intersection des rayons cones (Pass B) : `xyz` = bord ECEF + `tCone` distance normalisee. 1 vec4/rayon.

### Final Cones — CPU Reference (on-demand)

- **Final Cone Geometry**
  - Origin : CPU reference implementation
  - Format : `Float32Array[rayCount*3*4]`
  - Size : `rayCount × 48 B`
  - Constitution : rayCount × 3 vec4 = sommets du cône final projeté (position xyz+pad, normale, paramètre). 48 B/rayon.
  - Consumers : rendering (Babylon mesh, CPU fallback)
  - Residency : CPU array
  - Lifetime : on-demand (recalculé sur événement; pas au mouvement de caméra)
  - Constituée à partir de : `Fused Cones Output` (xyz rim + tCone), `tPays` (restriction mode 2/3), `cityNed2EcefMatrices` (sommet), `Combined Raw+Final Uniforms` (projection)
  - Résumé de constitution : Calcule t_effectif (min cone/tPays selon restriction), position finale = sommet + dir x t, puis projection affichee. 1 vec4/rayon (GPU) / 3 vec4 (ref CPU).

- **Final Cone UVs**
  - Origin : CPU reference implementation
  - Format : `Float32Array[cityCount*(azimuthSampleCount+1)*2]`
  - Size : `cityCount × (azimuthSampleCount+1) × 8 B`
  - Constitution : par (ville, échantillon azimuthal+1), vec2 (u, v) de coords texture ; 8 B/échantillon.
  - Consumers : rendering (texture coords)
  - Residency : CPU array
  - Lifetime : on-demand
  - Constituée à partir de : `Fused Cones Output` (rim ECEF final), `azimuthSampleCount`, `cityCount`
  - Résumé de constitution : Convertit chaque rim ECEF final en coordonnees UV (lon/lat -> [0,1]) ; inclut l'apex par ville. (cityCount x (azimuthSampleCount+1)) x 2 f32.

- **tPays**
  - Origin : `dispatchTpays` (CPU fallback)
  - Format : `Float32Array[rayCount]`
  - Size : `rayCount × 4 B`
  - Constitution : 1 f32 par rayon = distance grand-cercle minimale (m) au contour pays (restriction mode 2/3) ; `+Inf` hors contour. 4 B/rayon.
  - Consumers : final cones (restriction mode 2/3)
  - Residency : CPU array
  - Lifetime : topology-scoped
  - Constituée à partir de : `cityContourIndexes`, `countryContourNVectorBuffer`, `countryContourOffsets/Sizes`, `azimuthSampleCount`, `cityCount`
  - Résumé de constitution : Par rayon (ville, azimuth), distance grand-cercle minimale jusqu'au contour du pays (n-vectors). +Inf hors contour. 1 f32/rayon.

---

## Pipeline Courbes (final-curves) — kernel existant (WebGPU + WebGL2)

> Les kernels `final-curves/webgpu.wgsl` et `final-curves/webgl2-fragment.frag` existent et sont câblés dans `curve-compute-backend.ts` (WebGPU + WebGL2). Ils transforment `curveInvariantAtlas` en géométrie de courbes projetée. Aucune implémentation n’est manquante.

- **curveControls** (entrée `curve_controls`, binding 0)
  - Origin : `buildCompactCurveControls` / `buildCurveContextFromAnnualCache`
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `curveCount × 64 B`
  - Constitution : 4 vec4 par courbe = points de contrôle de Bézier cubique (A, P, Q, B) en ECEF m, chaque vec4 = (x, y, z, 1). 16 f32 = 64 B/courbe.
  - Consumers : final-curves kernel
  - Residency : GPU buffer
  - Lifetime : per-year (reconstruit à chaque dispatch selon les edges actifs)
  - Constituée à partir de : `AnnualCurveCacheEntry.curveControlPointsEcef` (= `curveInvariantAtlas.curveControlPointsEcef` par annee)
  - Résumé de constitution : 4 vec4/courbe = A,P,Q,B ECEF (depuis cache annuel). 64 B/courbe.

- **speedRatio** (entrée `speed_ratio`, binding 2)
  - Origin : `CurveComputeContext.speedRatio` (annual cache) ou `[1.0]` en fallback
  - Format : `StorageBuffer` `array<f32>`
  - Size : `curveCount × 4 B` (1 ratio par courbe ; 1 f32 si absent)
  - Constitution : facteur de vitesse par edge courbe (rapport vitesse/route), multiplié par `roadAlpha` dans le kernel (`effective_speed_ratio`).
  - Consumers : final-curves kernel
  - Residency : GPU buffer
  - Lifetime : per-year
  - Constituée à partir de : `AnnualCurveCacheEntry.speedRatio` (= calcul depuis `pairwiseTable.distanceRadians` + `modelledSpeedKph` + `maxSpeed`)
  - Résumé de constitution : 1 f32/courbe = rapport vitesse/route, modulant l'inflation selon roadAlpha.

- **CurveUniforms** (`uniforms`, binding 1)
  - Origin : `buildCurveUniformBlock`
  - Format : `StorageBuffer` 6× `vec4<f32>` (values, projection, proj_start_a, proj_start_b, proj_end_a, proj_end_b)
  - Size : 96 B
  - Constitution : `values` = (totalSamples, curveCount, pointsPerCurve, roadAlpha) ; `projection`/`proj_*` = mode de projection affichée, percent et settings de début/fin.
  - Consumers : final-curves kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres (curveCount, pointsPerCurve, roadAlpha, projection start/end/percent/settings)
  - Résumé de constitution : 6 vec4 regroupant count/points/roadAlpha + dual projection.

- **Final Curve Positions** (sortie `output_positions`, binding 3)
  - Origin : final-curves kernel (`final-curves/webgpu.wgsl`, `final-curves/webgl2-fragment.frag`)
  - Format : `StorageBuffer` `array<vec4<f32>>` (readback → `Float32Array`)
  - Size : `curveCount × pointsPerCurve × 16 B` (`pointsPerCurve` ∈ [5, 360])
  - Constitution : 1 vec4 par échantillon de courbe = position projetée (x, y, z, w=1), avec inflation `w = 1 + (speedRatio-1)*roadFactor`. 16 B/échantillon.
  - Consumers : rendu (maillage Babylon des courbes aériennes/maritimes)
  - Residency : GPU buffer → readback CPU
  - Lifetime : on-demand (recalculé sur événement année/topologie/projection ; pas au mouvement caméra)
  - Constituée à partir de : `curveControls`, `speedRatio`, `CurveUniforms`
  - Résumé de constitution : Par echantillon de courbe (Bezier cubique), projection affichee avec inflation `w = 1 + (speedRatio-1)*roadFactor`. 1 vec4/echantillon.

### Cache annuel des courbes (dataset / year-scoped)

> Données générées par `buildAnnualCurveEntryForPreparedDataset` / `buildAnnualCurveSamplesForPreparedDataset` (`yearly-edge-samples.ts`) et consommées par le kernel `final-curves` (via `CurveComputeContext` / `AnnualCurveCacheEntry`) et l’orchestrateur de courbes. Existant, non à implémenter.

- **AnnualCurveCacheEntry**
  - Origin : `buildAnnualCurveEntryForPreparedDataset`
  - Format : `{ curveControlPointsEcef: Float32Array, speedRatio?: Float32Array }`
  - Size : `curveCount × 68 B` (corrigé : 64 B control points + 4 B speedRatio par edge)
  - Constitution : `curveControlPointsEcef` = curveCount × 16 f32 (A,P,Q,B en ECEF m, 64 B/edge) ; `speedRatio` = 1 f32/edge (rapport vitesse/route, 4 B/edge). Entrée directe de `curve_controls` + `speed_ratio`.
  - Consumers : final-curves kernel (via `buildCurveContextFromAnnualCache`)
  - Residency : CPU array (annual cache)
  - Lifetime : per-year (reconstruit à chaque changement d’année)
  - Constituée à partir de : `curveInvariantAtlas`/`pairwiseTable` (distanceRadians), `transportNetwork` (edges air/mer), `preparedDataset.cities`, `modelledSpeedKph`/`maxSpeed` (timeline)
  - Résumé de constitution : Par annee : control points ECEF (64 B/edge) + speedRatio (4 B/edge). Cache annuel pour final-curves.

- **AnnualCurveSamples** (jeu de samples annuel complet)
  - Origin : `buildAnnualCurveSamplesForPreparedDataset` → `buildCurveSamples`
  - Format : 6 tableaux CPU
  - Size : `curveCount × 88 B` (8 + 4 + 64 + 4 + 4 + 4 B/edge)
  - Constitution : `curveEdgePairs` Uint32[curveCount×2] (origine+dest, 8 B/edge) ; `curveTransportModeCodes` Uint32[curveCount] (4 B/edge) ; `curveControlPointsEcef` Float32[curveCount×16] (64 B/edge) ; `thetaRadians` f32[curveCount] (4 B/edge) ; `modelledSpeedKph` f32[curveCount] (4 B/edge) ; `speedRatio` f32[curveCount] (4 B/edge).
  - Consumers : edge-sample cache, rendu courbes
  - Residency : CPU arrays
  - Lifetime : per-year
  - Constituée à partir de : `transportNetwork` (edges air/mer actifs), `pairwiseTable` (theta), `modelledSpeedKph`, `maxSpeed`
  - Résumé de constitution : 6 tableaux/edge = paires origine/dest, mode, control points ECEF, theta, modelledSpeed, speedRatio. 88 B/edge.

### Height Kernel (CURVE_HEIGHT_KERNEL) — GPU Compute (2026-09-01)

Nouveau kernel fusionné (S2+S3) qui calcule `speedRatio` et recherche la hauteur optimale `h` pour les points de contrôle P et Q, selon section 3.9 du papier.

- **Inputs** (bindings WebGPU)
  - `curve_controls` (binding 0) : `array<vec4<f32>>` — 4 vec4/edge (A, P₀, Q₀, B), 16 f32/edge, 64 B/edge
  - `u_Vmax` (binding 1) : `uniform f32` — vitesse max année (m/s, SI)
  - `u_theta` (binding 2) : `uniform f32` — distance angulaire θ (radians, SI)
  - `vmodeBuffer` (binding 3) : `array<f32>` — Vmode par edge (m/s, SI), 4 B/edge
  - 
- **Output** (binding 4)
  - `hBuffer` : `array<vec4<f32>>` — 4 vec4/edge (A, P_final, Q_final, B), 16 f32/edge, 64 B/edge
  - P_final = normalize(P₀) × (R + h), Q_final = normalize(Q₀) × (R + h)

- **Processing**
  - Calcule `Vmodel` selon règle section 3.9 (seuil 2000 km en unités SI)
  - Calcule `speedRatio = (Vmax × θ) / (2 × Vmodel)` (section 3.6)
  - Calcule `L_target = θ × R × speedRatio`
  - **Méthode de la sécante** : 2 points initiaux `h₀ = 0`, `h₁ = θ × R × max(1, speedRatio − 1) × 0.5` ; itération `h_next = h_curr − (L_curr − L_target) / slope` avec `slope = (L_curr − L_prev) / (h_curr − h_prev)`. Convergence super-linéaire (~ordre 1.618).
  - Tolérance : 10 m, max 50 itérations, sortie anticipée si convergence ou si `|slope| < 1e−6`
  - Intégration Gauss-Legendre 5 points pour calcul longueur d'arc
  - Garde `speedRatio ≤ 1` → `h = 0` immédiat (pas de raccourcissement)

- **Size** : `edgeCount × 64 B` (input) → `edgeCount × 64 B` (output)
- **Residency** : GPU buffer (device-local)
- **Lifetime** : per-year (re-calculé à chaque changement d'année avec nouveaux Vmax/Vmode)
- **Consumers** : final-curves kernel (via `hBuffer` comme `curve_controls`)
- **Algorithm status** : ✅ Validé — 8/8 tests unitaires passent (voir agents.md §6)
- **CPU parity** : `findHeightForTargetLength` (runtime) utilise le même algorithme (sécante, garde, tolérance)

## Pipeline Pays (country-ray-cast + final-countries) — kernels existants (WebGPU + WebGL2)

> Les kernels `country-ray-cast/webgpu.wgsl` (+ `webgl2-fragment.frag`), `final-countries/webgpu.wgsl` (+ `webgl2.vert`/`.frag`) existent et sont câblés (`webgpu-raw-cone.ts`, `webgpu-cone-runtime.ts`, `webgpu-backend.ts`, `webgl2-backend.ts`). L’équivalent GPU natif de `dispatchTpays` existe.

### Country Ray Cast (tPays GPU natif)

- **Tpays City Data** (`city_data`, binding 0)
  - Origin : `dispatchTpays` (`webgpu-raw-cone.ts` / `webgpu-cone-runtime.ts`)
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `cityCount × 16 B`
  - Constitution : par ville, vec4 = (longitudeRadians, latitudeRadians, contourIndexArrondi, 0). 16 B/ville.
  - Consumers : country-ray-cast kernel
  - Residency : GPU buffer
  - Lifetime : topology-scoped
  - Constituée à partir de : `preparedDataset.cities` (lon/lat), `cityContourIndexes`
  - Résumé de constitution : Par ville : (lon, lat, contourIndex, pad). 16 B/ville. Entree country-ray-cast.

- **Tpays Contour Meta** (`contour_meta`, binding 1)
  - Origin : `dispatchTpays`
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `contourCount × 16 B`
  - Constitution : par pays/contour, vec4 = (offsetDansNvectors, tailleContour, 0, 0). 16 B/contour.
  - Consumers : country-ray-cast kernel
  - Residency : GPU buffer
  - Lifetime : topology-scoped
  - Constituée à partir de : `countryContourOffsets`, `countryContourSizes`
  - Résumé de constitution : Par pays : (offset, size, 0, 0). 16 B/pays.

- **Tpays Contour NVectors** (`contour_nvectors`, binding 2)
  - Origin : `dispatchTpays` (depuis `countryContourNVectorBuffer`)
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `totalContourVertices × 16 B`
  - Constitution : par sommet de contour, vec4 = n-vector normalisé (x, y, z, inutilisé). 16 B/sommet.
  - Consumers : country-ray-cast kernel
  - Residency : GPU buffer
  - Lifetime : topology-scoped
  - Constituée à partir de : `countryContourNVectorBuffer`
  - Résumé de constitution : Meme buffer n-vector par sommet de contour. 16 B/sommet.

- **Tpays Uniforms** (`uniforms`, binding 3)
  - Origin : `dispatchTpays`
  - Format : `StorageBuffer` `vec4<f32>`
  - Size : 16 B
  - Constitution : (azimuthSampleCount, cityCount, contourCount, 0).
  - Consumers : country-ray-cast kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres (azimuthSampleCount, cityCount, contourCount)
  - Résumé de constitution : 1 vec4 = (azimuthSampleCount, cityCount, contourCount, 0).

- **Tpays Output** (`output_t_pays`, binding 4) — équivalent GPU natif de `dispatchTpays`
  - Origin : country-ray-cast kernel (`country-ray-cast/webgpu.wgsl`)
  - Format : `StorageBuffer` `array<f32>` (readback → `Float32Array`)
  - Size : `rayCount × 4 B` = `cityCount × azimuthSampleCount × 4 B`
  - Constitution : par rayon (ville, azimut), distance grand-cercle minimale (m) jusqu’au contour du pays ; `+Inf` si aucun contour valide. 4 B/rayon.
  - Consumers : final cones (restriction mode 2/3)
  - Residency : GPU buffer → readback CPU
  - Lifetime : topology-scoped (dépend des frontières pays + `azimuthSampleCount`)
  - Constituée à partir de : `Tpays City Data`, `Tpays Contour Meta`, `Tpays Contour NVectors`, `Tpays Uniforms`
  - Résumé de constitution : Par rayon : distance grand-cercle minimale au contour. 1 f32/rayon. (= `tPays`)

### Contour Precompute (dataset-scoped)

> Données générées par `buildContourBuffers` / `buildDensifiedContourBuffers` (`domain/geography/precompute.ts`) puis propagées vers le kernel `country-ray-cast`. Existant, non à implémenter.

- **countryContourNVectorBuffer** (source de `contour_nvectors`)
  - Origin : `buildContourBuffers` (via `prepareBoundaryPrecompute`)
  - Format : `Float32Array` (stride 4 : nvector.xyz + pad)
  - Size : `totalContourVertices × 16 B`
  - Constitution : par sommet de contour, n-vector normalisé (x, y, z, 0). 16 B/sommet. Uploadé tel-quel dans `contour_nvectors`.
  - Consumers : country-ray-cast kernel (`contour_nvectors`)
  - Residency : CPU array
  - Lifetime : dataset-scoped
  - Constituée à partir de : `countryContours` (GeoJSON rings -> n-vectors)
  - Résumé de constitution : Tous sommets de tous contours aplatis en n-vectors normalises (x,y,z,0). 16 B/sommet.

- **countryContourOffsets / countryContourSizes**
  - Origin : `buildContourBuffers`
  - Format : 2× `Int32Array[contourCount]`
  - Size : `contourCount × 4 B + contourCount × 4 B`
  - Constitution : `countryContourOffsets` = index de début du contour dans le buffer de n-vectors (4 B/pays) ; `countryContourSizes` = nombre de sommets du contour (4 B/pays). Alimentent `contour_meta` (offset, size).
  - Consumers : country-ray-cast kernel (`contour_meta`)
  - Residency : CPU arrays
  - Lifetime : dataset-scoped

- **countryContourBuffer**
  - Origin : `buildContourBuffers`
  - Format : `Float32Array` (stride 2 : longitude, latitude)
  - Size : `totalContourVertices × 8 B`
  - Constitution : par sommet de contour, (longitudeRadians, latitudeRadians). 8 B/sommet. (Précompute ; le kernel consomme la variante n-vector.)
  - Consumers : précompute frontières
  - Residency : CPU array
  - Lifetime : dataset-scoped
  - Constituée à partir de : `countryContours` (rings lon/lat)
  - Résumé de constitution : Tous sommets aplatis en (lon, lat). 8 B/sommet (precompute).

- **cityContourIndexes**
  - Origin : `buildCityContourIndexes` (`dataset-loader.ts` / `raw-dataset-loader.ts` / `pipeline-host.ts`)
  - Format : `Int32Array[cityCount]`
  - Size : `cityCount × 4 B`
  - Constitution : par ville, index du contour/pays auquel elle appartient (ou -1 si aucun). 4 B/ville. Copié dans `city_data.z` pour le kernel `country-ray-cast`.
  - Consumers : country-ray-cast kernel (`city_data.z`)
  - Residency : CPU array
  - Lifetime : dataset-scoped
  - Constituée à partir de : `preparedDataset.cities`, `countryContours` (association ville->pays)
  - Résumé de constitution : Par ville : index du contour/pays (ou -1). 4 B/ville.

### Final Countries (final-countries GPU natif)

- **Final Countries Input** (`input_vertices`, binding 0)
  - Origin : `prepareFinalCountries` (vertexPayload depuis géométries pays)
  - Format : `StorageBuffer` `array<vec4<f32>>`
  - Size : `vertexCount × 16 B`
  - Constitution : par sommet, vec4 = (longitudeRadians, latitudeRadians, inutilisé, extrudeFlag). Si `extrudeFlag > 0.5`, hauteur = `-uniforms.values.z` (extrusion pays). 16 B/sommet.
  - Consumers : final-countries kernel
  - Residency : GPU buffer
  - Lifetime : topology-scoped
  - Constituée à partir de : `countryGeometries` (vertices lon/lat + bottomVertexCount)
  - Résumé de constitution : Par sommet : (lon, lat, z, isExtrudedFlag). 16 B/sommet.

- **Final Countries Uniforms** (`uniforms`, binding 1)
  - Origin : `buildCountryUniformBlock`
  - Format : `StorageBuffer` 6× `vec4<f32>` (values, projection, proj_start_a, proj_start_b, proj_end_a, proj_end_b)
  - Size : 96 B
  - Constitution : `values` = (vertexCount, earthRadius, countryHeightMeters, projectionValue) ; `projection`/`proj_*` = paramètres de projection affichée.
  - Consumers : final-countries kernel
  - Residency : GPU buffer
  - Lifetime : per-dispatch
  - Constituée à partir de : parametres (totalVertices, EARTH_RADIUS, extrusionHeight, projection duale)
  - Résumé de constitution : 6 vec4 (24 f32) : values + dual projection (reference, std parallels, zCoeff start/end).

- **Final Countries Output** (`output_vertices`, binding 2)
  - Origin : final-countries kernel (`final-countries/webgpu.wgsl`)
  - Format : `StorageBuffer` `array<f32>` (3 floats par sommet)
  - Size : `vertexCount × 12 B`
  - Constitution : par sommet, 3 f32 = position projetée (x, y, z). 12 B/sommet.
  - Consumers : rendu (maillage Babylon des frontières pays)
  - Residency : GPU buffer
  - Lifetime : on-demand (recalculé sur événement projection/pays ; pas au mouvement caméra)
  - Constituée à partir de : `Final Countries Input`, `Final Countries Uniforms`
  - Résumé de constitution : Par sommet : projection affichee (x,y,z) selon extrusion. 3 f32/sommet.

### Géométrie de rendu pays (topology-scoped)

> Données générées par la préparation des géométries pays (`buildCountryVertexPayload`, `flattenCountryIndices`, `flattenCountryUvs` dans `compute/shared/final-country-geometry.ts`) et consommées par le kernel `final-countries` + le rendu Babylon. Existant, non à implémenter.

- **Country Vertex Payload** (source de `input_vertices`)
  - Origin : `buildCountryVertexPayload` (depuis `countryGeometries`)
  - Format : `Float32Array` (stride 4 : longitude, latitude, z, isExtruded)
  - Size : `vertexCount × 16 B`
  - Constitution : par sommet, (longitudeRadians, latitudeRadians, zInutilisé, isExtrudedFlag). `isExtrudedFlag` = 1 si sommet supérieur (extrusion pays), 0 sinon. 16 B/sommet. Correspond exactement à `input_vertices` du kernel.
  - Consumers : final-countries kernel (`input_vertices`)
  - Residency : CPU array
  - Lifetime : topology-scoped
  - Constituée à partir de : `countryGeometries` (meme que Final Countries Input)
  - Résumé de constitution : Meme contenu que Final Countries Input (stride 4). Source de `input_vertices`.

- **cachedCountryTriangleIndices**
  - Origin : `flattenCountryIndices` (sur `countryGeometries`)
  - Format : `Uint32Array`
  - Size : `totalIndexCount × 4 B`
  - Constitution : indices de triangles Babylon-ready, remappés par offset de sommet par pays. 4 B/index.
  - Consumers : rendu (maillage Babylon des pays)
  - Residency : CPU array
  - Lifetime : topology-scoped
  - Constituée à partir de : `countryGeometries.indexes` (remappes par offset de sommet/pays)
  - Résumé de constitution : Indices de triangles Babylon-ready. 4 B/index.

- **cachedCountryUvCoordinates**
  - Origin : `flattenCountryUvs` (sur `countryGeometries`)
  - Format : `Float32Array` (stride 2 : u, v)
  - Size : `totalUvVertexCount × 8 B`
  - Constitution : par sommet de pays, coordonnées UV (2 f32). 8 B/sommet.
  - Consumers : rendu (texture pays)
  - Residency : CPU array
  - Lifetime : topology-scoped
  - Constituée à partir de : `countryGeometries.uvs`
  - Résumé de constitution : UV par sommet aplatis. 8 B/sommet.

---

## Notes de conception

- **Raw Rim ECEF** n’est **pas** consommé par final-cones en readback. Final-cones consomme **Fused Cones Output** (xyz + tCone), qui intègre déjà Raw Rim ECE + tCone.
- **Final Cone Geometry / UVS / tPays** ont une durée de vie **on-demand**, pas per-frame. Ils ne sont recalculés que sur événement explicite (changement d’année, topologie, projection). Un mouvement de caméra ne déclenche pas leur recalcul.
- **tPays** a la durée de vie de la topologie, car il dépend des frontières des pays et d’`azimuthSampleCount`.
- **pairwiseTable** en production ne stocke pas `cityCount²` paires, mais seulement les paires utiles (villes liées par un edge ou plus proches voisins).

---

## Catalogue centralisé (graph source)

> **Source unique de vérité** pour le diagramme de flux `data-dictionary-flow.png`
> et les 3 diagrammes par famille (`flow-cones.png`, `flow-courbes.png`,
> `flow-pays.png`). Le script `scripts/generate-data-dictionary-graphs.mjs`
> lit ce tableau et génère le `.dot` puis le `.png` via Graphviz.
>
> - Une ligne par buffer/kernel WebGPU (les profils WebGL2 et CPU sont décrits
>   séparément ci-dessus mais **ne sont pas représentés** dans le graphe).
> - Colonne `Scope` (couleur dans le diagramme) : `source` | `dataset` |
>   `topology` | `per-year` | `per-dispatch` | `on-demand` | `kernel`.
> - Colonne `Family` : `cone` | `courbe` | `pays` | `shared` (données communes).
> - Colonne `Sources` : noms de buffers sources, séparés par des virgules.
>   Une source non listée dans ce tableau est traitée comme une feuille externe
>   (sources = datasets bruts).

| Buffer / Kernel | Scope | Family | Sources |
|---|---|---|---|
| World Cities | source | shared | — |
| World Edges | source | shared | — |
| Geo Countries | source | shared | — |
| Transport Network | source | shared | — |
| Timeline | source | shared | — |
| Transport Modes | source | shared | — |
| cityNed2EcefMatrices | dataset | shared | World Cities |
| pairwiseTable | dataset | shared | cityNed2EcefMatrices, World Edges |
| overlapCandidates | dataset | shared | cityNed2EcefMatrices |
| Country Contour Precompute | topology | pays | Geo Countries |
| Tpays City Data | topology | pays | Country Contour Precompute, World Cities |
| Tpays Contour Meta | topology | pays | Country Contour Precompute |
| Tpays Contour NVectors | topology | pays | Country Contour Precompute |
| Tpays Uniforms | per-dispatch | pays | — |
| countryContourNVectorBuffer | dataset | pays | Country Contour Precompute |
| countryContourOffsets | dataset | pays | Country Contour Precompute |
| countryContourSizes | dataset | pays | Country Contour Precompute |
| countryContourBuffer | dataset | pays | Country Contour Precompute |
| cityContourIndexes | dataset | pays | World Cities, Country Contour Precompute |
| Country Vertex Payload | topology | pays | countryContourNVectorBuffer |
| EdgeAlphaAtlas | topology | courbe | Transport Network, pairwiseTable, Timeline, Transport Modes |
| ModeAlphaTable | topology | courbe | Timeline, Transport Modes |
| EdgeAlphaPhaseOutput | topology | shared | EdgeAlphaAtlas, ModeAlphaTable, Timeline |
| AnnualConeSamples | per-year | cone | EdgeAlphaPhaseOutput |
| AnnualCurveCacheEntry | per-year | courbe | pairwiseTable, Timeline, EdgeAlphaAtlas |
| AnnualCurveSamples | per-year | courbe | Transport Network, pairwiseTable, Timeline, EdgeAlphaAtlas |
| ConeLinks | per-year | cone | AnnualConeSamples |
| FilterOutputBuffers | per-year | cone | EdgeAlphaPhaseOutput |
| Filter Uniforms | per-dispatch | cone | — |
| Raw Cones Uniforms | per-dispatch | cone | — |
| Cone Intersection Uniforms | per-dispatch | cone | — |
| Combined Raw+Final Uniforms | per-dispatch | cone | — |
| Raw Rim ECEF | per-dispatch | cone | ConeLinks, FilterOutputBuffers, cityNed2EcefMatrices, Raw Cones Uniforms |
| Fused Cones Output | per-dispatch | cone | Raw Rim ECEF, cityNed2EcefMatrices, Cone Intersection Uniforms |
| tPays | on-demand | pays | Tpays City Data, Tpays Contour Meta, Tpays Contour NVectors, cityContourIndexes, Tpays Uniforms |
| Tpays Output | on-demand | pays | tPays, Fused Cones Output |
| Country Ray Cast | kernel | pays | Tpays City Data, Tpays Contour Meta, Tpays Contour NVectors, Tpays Uniforms |
| Final Cone Geometry | on-demand | cone | Fused Cones Output, tPays, cityNed2EcefMatrices, Combined Raw+Final Uniforms |
| Final Cone UVs | on-demand | cone | Fused Cones Output |
| final-countries | on-demand | pays | Tpays Output, Country Ray Cast, Country Vertex Payload |
| final-curves | on-demand | courbe | curveControls, speedRatio, CurveUniforms |
| curveControls | per-year | courbe | curveInvariantAtlas |
| speedRatio | per-year | courbe | AnnualCurveCacheEntry |
| CurveUniforms | per-dispatch | courbe | — |
| vmodeBuffer | per-year | courbe | — |
| hBuffer | per-year | courbe | curveControls, vmodeBuffer |
| yearlyEdgeSamples | per-year | courbe | curveInvariantAtlas, cityNed2EcefMatrices |
| curveInvariantAtlas | dataset | courbe | pairwiseTable, Transport Network, cityNed2EcefMatrices |
| curveControlPointsEcef | dataset | courbe | cityNed2EcefMatrices |
| CURVE_CONTROL_POINTS | kernel | courbe | cityNed2EcefMatrices, curveControlPointsEcef |
| CURVE_HEIGHT_KERNEL | kernel | courbe | curveControls, vmodeBuffer |
| Babylon Mesh (rendering) | on-demand | shared | Final Cone Geometry, Final Cone UVs, final-countries, final-curves |

