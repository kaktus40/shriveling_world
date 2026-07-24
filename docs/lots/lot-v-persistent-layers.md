# Lot V — Framework de couches persistantes + courbes

Statut : **en cours**. La base framework est déjà en place dans le code; il reste
principalement les raffinements de replay/topology/reset, la vérification de
non-allocation et quelques ajouts de contrat.

Dépend de Lot T (pipeline cône) et Lot U (suppression du mode de référence). Lot R (unification
compute ↔ rendu) est un prérequis terminé.

## Goal

Refondre le rendu Babylon des pays, cônes, villes et courbes pour :

1. **Meshes persistants** : tant que le dataset ne change pas, les Mesh / Material /
   Texture Babylon des pays, cônes, villes et courbes restent vivants dans la scène.
   Seuls les vertex évoluent.
2. **Trois tiers de rebuild** :
   - **Replay** (projection / extrusion / year) → `updateVerticesData` uniquement,
     zéro allocation.
   - **Topologie** (angularPrecision cônes, densité Fibonacci pays, pointsPerCurve
     courbes) → recréer les VertexBuffers, garder Mesh + Material.
   - **Reset** (changement de dataset) → `dispose()` + `build()` complet.
3. **Fixer les fuites GPU** : `prepare()` une fois au build, `dispatch()` ne recrée pas,
   `dispose()` libère vraiment les ressources.
4. **Porter les courbes** depuis le projet legacy (`CurveMeshShader` Three.js) en tubes
   Babylon updatable.
5. **Villes = artefacts des cônes** : les marqueurs et labels de villes ne sont plus une
   couche indépendante. Ils sont dérivés de l'apex de chaque cône (le sommet du cône
   **est** la ville). Le contrôleur cône gère les artefacts villes.
6. **Framework commun** : une interface `PersistentLayerController` partagée par les
   quatre couches (pays, cônes+villes, courbes), réduisant la duplication.

## Déjà livré dans le code

- `RebuildTier = 'replay' | 'topology' | 'reset'`
- `PersistentLayerController`
- `rebuildMeshTopology(...)`
- `createUpdatableTube(...)`
- contrôleurs persistants pour les pays, les cônes et les courbes
- `countrySettings` et les replay boundaries de topologie associées
- propagation du replay boundary dans le viewport Babylon
- `stabilityLimit` et `neighborLimit` branchés sur le replay cône

## Principes directeurs (sentinelles)

- **Un replay n'alloue rien** : un changement de projection/extrusion/year ne doit
  produire aucun `new Mesh()`, aucun `new VertexBuffer()`, aucun `gl.createBuffer`.
  Seul le contenu des buffers existants est réécrit via `updateVerticesData`.
- **angularPrecision change la topologie des cônes** : le nombre de sommets par mesh
  cône dépend de `azimuthSampleCount = max(3, round(360 / angularPrecisionDeg))`.
  Ce changement déclenche un rebuild de topologie (tier 2), pas un reset.
- **La densité Fibonacci change la topologie des pays** : le nombre de sommets intérieurs
  par mesh pays dépend de `interiorPointSpacingRadians` (lattice de Fibonacci,
  `src/lib/domain/geojson/geometry.ts:41-77`). Un changement de densité déclenche une
  re-triangulation Delaunay + un rebuild des VertexBuffers (tier 2), pas un reset
  dataset. Le Material et la Texture persistent.
- **Les villes sont les sommets des cônes** : l'apex de chaque cône
  (`ConeMeshDescriptor.apex`, `cone-finalization.ts:51-60`) est la position projetée de
  la ville. Les marqueurs (sphères) et labels de villes sont gérés par le
  `ConeLayerController`, pas par une couche indépendante. Chaque cône porte
  `cityIndex` + `name` (`cone-finalization.ts:77-78`) qui identifient la ville.
- **Les UVs cônes sont dérivées ECEF** : elles ne dépendent pas de la projection
  d'affichage. Un changement de projection seul ne ré-upload pas les UVs cônes.
- **Les courbes n'ont pas d'indices ni d'UVs propres** : `MeshBuilder.CreateTube`
  génère la topologie du tube (section radiale). Seul le `path` (tableau de Vector3)
  évolue au replay.
- **`disposeCountryFinalizationRuntime()` et `invalidateIntersectionCache()` ne sont
  plus des no-ops** : elles libèrent réellement les ressources GPU.

## Référence legacy

Le projet original (`/home/abdou/workspace/shriveling_world/`) implémente les courbes
en Three.js :

- `src/application/cone/curveMeshShader.ts` — `CurveMeshShader extends THREE.Line`.
- Buffer `InterleavedBuffer` alloué une fois (`DynamicDrawUsage`), update in-place via
  `interleavedBuffer.set(positions, 0); needsUpdate = true`.
- GPGPU fragment shader `lineMeshShader.frag` évalue la Bezier cubique `[A, P, Q, B]`
  pour `t ∈ [0,1]` avec tessellation fixe (default 50 segments).
- Une mesh par triple (origin → destination → transport mode).
- Matériau : `LineBasicMaterial` bleu translucide (`0x1000ff`, opacity 0.3).
- Pas d'indices, pas d'UVs — `THREE.Line` dessine en `LINE_STRIP` implicite.

Le port Babylon utilise `MeshBuilder.CreateTube` (tube/ribbon) pour donner de
l'épaisseur aux courbes, ce que `LINE_STRIP` ne permet pas nativement en WebGL.

## Checklist de suivi

### V0 — Validation transverse

- [ ] `npm run test:units` passe.
- [ ] `npm run test:e2e` passe (profil chrome WebGL2).
- [ ] `npm run typecheck` passe.
- [ ] `npm run lint` passe.

### V1 — Framework core

**Fichiers** : `src/lib/application/app/layer-runtime.ts` (nouveau),
`src/lib/application/app/country-settings.ts` (nouveau),
`tests/unit/app/layer-runtime.test.ts` (nouveau).

- [ ] Définir le type `RebuildTier = 'replay' | 'topology' | 'reset'`.
- [ ] Définir le type `PersistentLayerAttributeMask { readonly positions: boolean; readonly indices: boolean; readonly uvs: boolean }`.
- [ ] Définir l'interface générique `PersistentLayerController<Descriptor, ReplayInput>` :
  - `build(descriptor: Descriptor, scene: Scene, engine: AbstractEngine): Promise<void>`
  - `replay(input: ReplayInput, tier: RebuildTier): Promise<void>`
  - `dispose(): void`
  - `readonly meshCount: number`
  - `readonly ready: boolean`
- [ ] Helper `createUpdatablePositionBuffer(engine, positions)` : crée un `VertexBuffer`
      Babylon avec `updatable: true` et expose `update(newPositions)` qui appelle
      `mesh.updateVerticesData(VertexBuffer.PositionKind, newPositions, false)`.
- [ ] Helper `createUpdatableTube(scene, path, options)` : wrap
      `MeshBuilder.CreateTube({ updatable: true, radius, tessellation: 6 })` et expose
      `updatePath(newPath)`.
- [ ] Helper `rebuildMeshTopology(mesh, vertexData)` : recréer les VertexBuffers d'un
      mesh existant avec une nouvelle topologie (taille différente) via
      `vertexData.applyToMesh(mesh, true)`, sans recréer le Mesh ni le Material.
      Utilisé par le tier topology pour les pays (Fibonacci) et les cônes
      (angularPrecision).
- [ ] Créer `country-settings.ts` : store svelte writable :
      - `interiorPointSpacingDegrees: number` (default 3, clamp [0.5, 10]) — densité du
        lattice Fibonacci des pays.
      - `contourMaxSegmentDegrees: number` (default 5, clamp [1, 20]) — densité du
        contour.
- [ ] Test unitaire : un replay n'invoque pas `engine.createBuffer` (spy sur le compteur
      d'allocations GPU).
- [ ] Exporter depuis `src/lib/application/app/index.ts`.

### V2 — Refactor pays vers contrôleur persistant

**Fichiers** : `src/lib/application/app/country-layer-controller.ts` (nouveau),
`src/lib/components/app/AppBabylonViewport.svelte`,
`src/lib/application/app/country-finalization.ts`,
`src/lib/domain/geojson/precompute.ts`,
`src/lib/application/app/dataset-loader.ts`.

- [ ] Créer `CountryLayerController` implémentant `PersistentLayerController`.
- [ ] `build()` : crée Mesh + StandardMaterial + DynamicTexture une seule fois au
      chargement du dataset. Lit les indices/UVs depuis
      `cachedCountryTriangleIndices` / `cachedCountryUvCoordinates` du
      `PreparedCountryContext` (pas depuis `source.indexes` / `source.uvs`).
- [ ] `replay()` (tier replay) : appelle `kernel.dispatch()` pour obtenir les nouvelles
      positions, puis `mesh.updateVerticesData(PositionKind, positions, false)`.
      Aucun `new Mesh()`, aucun `new Material()`.
- [ ] `replay()` (tier topology) : la densité Fibonacci a changé
      (`interiorPointSpacingDegrees` ou `contourMaxSegmentDegrees` modifié dans
      `$countrySettings`). Enchaîne :
      1. Re-trianguler les géométries pays via `prepareBoundaryPrecompute(countryGeojson,
         { interiorPointSpacingRadians, contourMaxSegmentRadians })` avec les nouveaux
         paramètres (`precompute.ts:90-166`).
      2. Appeler `kernel.prepare()` avec les nouvelles géométries (nouveau
         `PreparedCountryContext` — l'ancien est disposé via `kernel.dispose()`).
      3. Recréer les VertexBuffers de chaque mesh via `rebuildMeshTopology(mesh,
         vertexData)` — le Mesh et le Material persistent, seuls les buffers de
         positions/indices/UVs sont recréés avec la nouvelle taille.
- [ ] `dispose()` : appelle `kernel.dispose(context)` pour libérer les ressources GPU
      du backend, puis dispose tous les Mesh/Material/Texture.
- [ ] **Fix fuite GPU pays** : `kernel.prepare()` appelé une seule fois dans `build()`,
      pas à chaque `projectFinalCountries()`. Le `PreparedCountryContext` est caché sur
      le contrôleur. Seul le tier topology re-prépare (avec `dispose` de l'ancien
      context).
- [ ] **Fix fuite GPU pays** : `disposeCountryFinalizationRuntime()` ne plus être un
      no-op — elle appelle `kernel.dispose(context)` si un context est actif.
- [ ] `AppBabylonViewport.svelte` : remplacer `setupCountryLayer` / `disposeCountryLayer`
      / `buildOrRefreshCountryLayer` par des délégations vers `countryLayerController`.
- [ ] `syncViewport` : appeler `replay()` (tier replay) au lieu de rebuild.
- [ ] Retirer le `buildSignature` gate — le contrôleur gère son propre cache interne.
- [ ] **Wire `$countrySettings`** : un changement de `interiorPointSpacingDegrees` ou
      `contourMaxSegmentDegrees` déclenche `countryLayerController.replay(input,
      'topology')`. Ajouter le bouton/invaldation dans `AppProjectionRail` ou un panneau
      dédié.
- [ ] `dataset-loader.ts:434-436` : lire `interiorPointSpacingRadians` et
      `contourMaxSegmentRadians` depuis `$countrySettings` au lieu du hardcoded default.
- [ ] Test e2e : un changement de projection n'invoque pas `Mesh.dispose()` (vérifier
      via `data-country-replay-count` qui augmente sans que `meshCount` redescende).
- [ ] Test e2e : un changement de densité Fibonacci déclenche un tier topology (le
      `meshCount` reste constant, mais `data-country-buffer-signature` change de
      préfixe).

### V3 — Refactor cônes vers contrôleur persistant + villes comme artefacts cônes

**Fichiers** : `src/lib/application/app/cone-layer-controller.ts` (nouveau),
`src/lib/application/app/cone-meshes.ts` (déprécié puis supprimé),
`src/lib/components/app/AppBabylonViewport.svelte`.

#### Cônes

- [ ] Créer `ConeLayerController` implémentant `PersistentLayerController`. Migre la
      logique de `cone-meshes.ts` (Map<string, ConeMeshState>) vers le framework.
- [ ] Cacher `indices` par `azimuthSampleCount` sur `ConeMeshState`.
      `createConeIndices()` est appelé au build et au tier topology seulement, pas à
      chaque replay.
- [ ] **Replay sélectif UV** : détecter si la projection seule a changé (UVs ECEF
      stables → `PersistentLayerAttributeMask.uvs = false`) vs year/restriction/extrusion (UVs à
      updater → `PersistentLayerAttributeMask.uvs = true`).
- [ ] `replay()` (tier replay, positions seules) : `mesh.updateVerticesData(PositionKind,
      positions, false)`. UVs skippées si projection-only.
- [ ] `replay()` (tier replay, positions + UVs) : update positions + UVs via
      `updateVerticesData`.
- [ ] `replay()` (tier topology) : angularPrecision changé → recréer les VertexBuffers
      (positions, indices, UVs) pour chaque mesh dont `azimuthSampleCount` diffère,
      mais garder l'objet Mesh + Material vivants via `vertexData.applyToMesh(mesh,
      true)`.

#### Villes = artefacts des cônes

L'apex de chaque cône (`ConeMeshDescriptor.apex`, `cone-finalization.ts:51-60`) **est**
la position projetée de la ville. Les marqueurs et labels de villes sont aujourd'hui
gérés indépendamment par `createCityArtifacts` / `updateCityArtifactPositions`
(`AppBabylonViewport.svelte:526-595`). V3 les déplace dans le `ConeLayerController`.

- [ ] Le `ConeMeshDescriptor` doit porter le **nom de la ville** (pas seulement
      `cityIndex` et `city.code`). Ajouter `cityName: string` au descriptor, peuplé
      depuis `PreparedDataset.cities[cityIndex].name`.
- [ ] `ConeLayerController` gère les artefacts villes en plus des cônes :
      - Pour chaque cône, un marqueur (sphère) et un label (billboard plane) sont créés
        à la position de l'`apex`.
      - Au tier replay : les marqueurs et labels sont repositionnés depuis le nouvel
        `apex` (un seul `mesh.position` update, pas de recréation).
      - Au tier topology : les artefacts villes sont recréés si le nombre de villes
        change (dataset) mais pas si seul `angularPrecision` change (le nombre de villes
        = nombre de cônes, invariant à angularPrecision constant).
- [ ] **Fallback cônes cachés** : quand `$coneSettings.visible = false`, les cônes sont
      disposés mais les marqueurs/labels villes persistent. Le contrôleur projette
      directement depuis `city.longitudeRadians / latitudeRadians` via
      `projectAppGeographicPoint` (même calcul que `cone-finalization.ts:51-60` pour
      l'apex).
- [ ] `AppBabylonViewport.svelte` : supprimer `createCityArtifacts`,
      `updateCityArtifactPositions`, `disposeCityArtifacts`, `createLabelPlane`.
      Toute cette logique migre vers `ConeLayerController`.
- [ ] `syncViewport` : ne plus appeler `createCityArtifacts` ou
      `updateCityArtifactPositions`. Les villes suivent les cônes.
- [ ] Supprimer `cone-meshes.ts` après migration complète.
- [ ] `ConeLayerController` expose `cityMeshCount` (pour le diagnostic UI).

### V4 — GPU backend lifecycle (pays + cônes)

**Fichiers** : `src/lib/compute/backends/webgl2-backend.ts`,
`src/lib/compute/backends/webgpu-backend.ts`,
`src/lib/compute/backends/webgl2-cone.ts`,
`src/lib/compute/backends/webgpu-cone.ts`,
`src/lib/pipeline/cone/pipeline.ts`,
`src/lib/application/app/cone-finalization.ts`,
`src/lib/application/app/country-finalization.ts`.

- [x] **CountryComputeKernel** : `prepare()` est appelé au dataset load seulement.
      Le `PreparedCountryContext` est réutilisé entre dispatches.
- [x] **ConeGpuEngine** : `prepareConeIntersections()` et `prepareCombinedRawFinal()`
      sont idempotents pour une même taille/options, sans teardown/rebuild inutile.
- [x] **pipeline.ts** : cache réel pour `staticTown`, `cityMatrices`,
      `compactPairInvariants` et invalidation explicite du cache d'intersection.
- [x] **pipeline.ts** : imports morts retirés.
- [x] **cone-finalization.ts** : `disposeConeFinalizationRuntime()` libère le singleton
      pipeline et ses caches.

### V4b — Orientation des caches et portée dataset

Objectif : supprimer `ConeGpuEngine.rebuildTopology()` du plan V4, puis alléger les
caches `5`, `6` et `7` pour qu'ils ne rebuildent complètement qu'au changement de
dataset. La stabilité n'est garantie que pendant un même dataset.

**Fichiers** : `src/lib/application/app/cone-layer-controller.ts`,
`src/lib/application/app/curve-layer-controller.ts`,
`src/lib/pipeline/cone/pipeline.ts`,
`src/lib/application/app/cone-finalization.ts`,
`src/lib/components/app/AppBabylonViewport.svelte`.

#### Orientation des caches

| Cache | Résidence | Rôle | Règle de vie |
|---|---|---|---|
| `curve-layer-controller` runtime | JS + GPU/Babylon | Persiste les tubes, le material et le contexte courbes | Reset complet seulement au changement de dataset |
| `cone-layer-controller` runtime | JS + GPU/Babylon | Persiste cônes, material et artefacts villes | Reset complet seulement au changement de dataset |
| `cone pipeline.cachedState` | JS/CPU | Caches `staticTown`, `annualDynamicTown`, `cityMatrices`, `compactPairInvariants` | Rebuild complet seulement au changement de dataset ou de portée de cache explicite |
| `cone pipeline.cachedGpuEngine` + signatures | JS + GPU | Évite les préparations GPU répétées pour la même taille | Réutilisé tant que le dataset actif ne change pas |

#### Ce qu’on retire

- [x] Supprimer `ConeGpuEngine.rebuildTopology()` du plan.
- [x] Ne pas introduire de couche de rebuild explicite séparée si `prepare*()` couvre déjà
      le besoin.

#### Ce qu’on allège

- [x] `curve-layer-controller` : garder un runtime persistant, mais invalider tout le bloc
      au changement de dataset plutôt que maintenir plusieurs sous-caches indépendants.
- [x] `cone-layer-controller` : garder le runtime persistant pour le dataset courant,
      mais simplifier la logique de reprise pour qu'un nouveau dataset force un reset
      complet.
- [x] `pipeline.ts` : garder un seul cache dataset-scoped pour le pipeline cône,
      sans sous-couches de rebuild supplémentaires.

#### Sentinelles

- [x] Même dataset + replay/projection/toggles = pas de rebuild complet.
- [x] Nouveau dataset = reset complet des caches `5`, `6`, `7`.
- [x] Les objets GPU/Babylon ne survivent pas au dataset switch.
- [x] Les états JS/CPU de cache ne survivent pas au dataset switch.

Couverture e2e associée : `tests/e2e/app-cone-pipeline.spec.ts`,
`tests/e2e/app-curve-rendering.spec.ts`, `tests/e2e/app-dataset-switch-reset.spec.ts`.

### V5 — Port courbes (absorbe l'ancien Lot V1)

Statut : **livré**. Le pipeline de courbes existe déjà dans le code; cette section
sert de référence documentaire et d'acceptance, pas de plan d'implémentation.

**Fichiers concernés** :
- `src/lib/compute/kernels/curve-geometry/webgpu.wgsl`
- `src/lib/compute/kernels/curve-geometry/webgl2.vert`
- `src/lib/application/app/curve-finalization.ts`
- `src/lib/application/app/curve-layer-controller.ts`
- `src/lib/application/app/curve-settings.ts`
- `src/lib/components/app/AppCurvesPanel.svelte`

**Fichiers modifiés** :
- `src/lib/components/app/AppBabylonViewport.svelte`
- `src/routes/app/+page.svelte`
- `src/lib/compute/core/invalidation.ts`
- `src/lib/compute/core/types.ts`
- `src/lib/application/app/index.ts`

- [x] **Kernel GPU Bezier** (`final-curves`) : port de `lineMeshShader.frag`. Évalue
      la Bezier cubique `[A, P, Q, B]` pour `t ∈ [0, 1]` avec tessellation pilotée par
      l'utilisateur. Applique `project_display` (reuse `shared/projection/`). Output :
      positions tessellated (Float32Array x 3).
- [x] **Kernel Bezier WGSL** : `src/lib/compute/kernels/final-curves/webgpu.wgsl`.
      Entrées : contrôle ECEF statique, uniforms de projection partagés et `roadAlpha`.
      Dispatch : `ceil(nbCurves * pointsPerCurve / 64)` workgroups.
- [x] **Kernel Bezier GLSL** : `src/lib/compute/kernels/final-curves/webgl2.vert`.
      Même logique en transform feedback (POINTS → output positions).
- [x] **`curve-finalization.ts`** : porte le contrat `CurveMeshDescriptor[]` et la
      configuration de finalisation courbes depuis `PreparedDataset.edges`.
- [x] **`curve-settings.ts`** : store svelte writable :
      - `visible: boolean` (default true)
      - `pointsPerCurve: number` (default 50, clamp [5, 360])
      - `tubeRadius: number` (default 0.008)
      - `opacity: number` (default 0.3)
      - `color: [number, number, number]` (default [0.063, 0.0, 1.0] = legacy blue)
- [x] **`curve-layer-controller.ts`** : implémente `PersistentLayerController`.
      - `build()` : `MeshBuilder.CreateTube(path, { radius, tessellation: 6, updatable:
        true, cap: CAP_ALL })` pour chaque courbe. Material = StandardMaterial bleu
        translucide.
      - `replay()` (tier replay) : `mesh.updateVerticesData` du path. Aucun `new Mesh()`.
      - `replay()` (tier topology) : pointsPerCurve changé → recréer le tube
        (`mesh.dispose()` + `CreateTube`), garder Material.
      - `dispose()` : dispose tous les tubes + materials.
- [x] **`AppCurvesPanel.svelte`** : UI — toggle visibilité, slider tessellation,
      slider rayon, slider opacité. Dock button "Curves".
- [x] **Wire `+page.svelte`** : ajouter `'curves'` au panel union, dock button,
      `<AppCurvesPanel>` conditionnel, props vers `<AppBabylonViewport>`.
- [x] **Wire `AppBabylonViewport.svelte`** : `curveLayerController.build / replay /
      dispose` dans `syncViewport`, parallèle à pays/cônes.
- [x] **Activer le stage compute** : `'final-curves-precompute'` dans
      `ComputeStageName` + `invalidation.ts` (`curveVisibilityChanged`).
- [x] **`index.ts`** : exporter `curve-finalization`, `curve-settings`,
      `curve-layer-controller` depuis le barrel `application/app/`.
- [x] Test e2e `app-curve-rendering.spec.ts` : dataset réduit → courbes visibles →
      projection change → positions évoluent → dataset change → reset.

### V6 — Switch de profil (canvas swap + rebind)

**Fichiers** : `src/lib/components/app/AppBabylonViewport.svelte`,
`src/lib/compute/backends/engine-factory.ts`.

- [ ] Avant `switchProfile`, cacher les `Descriptor` courants sur chaque contrôleur
      (country, cone, curve). Les meshes Babylon sont perdus (nouveau canvas = nouveau
      contexte GL) mais les descriptors persistent.
- [ ] Après switch, appeler `controller.build(cachedDescriptor)` au lieu de tout
      recalculer. Le GPU compute ne rejoue pas — on rebind depuis les positions déjà
      calculées.
- [ ] Retirer `engineRegistry.reassign` (dispose + recréer) → utiliser
      `engineRegistry.obtain` (cache). Le engine survit au switch au lieu d'être
      disposé puis recréé.
- [ ] Évaluer si `{#key activeProfile}` peut être retiré du template
      (`AppBabylonViewport.svelte:951-953`). Si WebGL2-only temporaire, canvas unique =
      zéro flicker au switch.
- [ ] Test e2e `app-webgl2-country.spec.ts` : switch WebGPU → WebGL2 → Countries layer
      reste visible sans flicker.

### V7 — Tests et validation

| Test | But | Fichier |
|------|-----|---------|
| `layer-runtime.test.ts` | Le helper `updateVerticesData` ne realloc pas (compteur d'alloc) | `tests/unit/app/layer-runtime.test.ts` |
| `app-country-chain.spec.ts` étendu | Projection change → aucun `Mesh.dispose()` (spy sur contrôleur) | `tests/e2e/app-country-chain.spec.ts` |
| `app-country-density.spec.ts` (nouveau) | Densité Fibonacci change → tier topology (VertexBuffers recréés, Mesh persiste) | `tests/e2e/app-country-density.spec.ts` |
| `app-cone-pipeline.spec.ts` étendu | angularPrecision change → topology rebuild compté, pas reset | `tests/e2e/app-cone-pipeline.spec.ts` |
| `app-cone-city-artifacts.spec.ts` (nouveau) | Villes dérivées des apex cônes ; marqueurs visibles même cônes cachés | `tests/e2e/app-cone-city-artifacts.spec.ts` |
| `app-curve-rendering.spec.ts` | Dataset → courbes visibles → projection → positions évoluent → dataset change → reset | `tests/e2e/app-curve-rendering.spec.ts` |
| Test fuite GPU | Compter `gl.createBuffer` / `gl.deleteBuffer` sur 10 replays — ratio ≈ 1:1 (build = N buffers, 10 replays = 0 nouveaux) | `tests/e2e/` ou `tests/unit/` |

- [ ] Écrire `layer-runtime.test.ts`.
- [ ] Étendre `app-country-chain.spec.ts` avec une assertion de persistance
      (countryLayerController.meshCount constant à travers un changement de projection).
- [ ] Écrire `app-country-density.spec.ts` : changer `interiorPointSpacingDegrees` →
      les VertexBuffers sont recréés (signature change) mais le `meshCount` reste
      constant et aucun `Mesh.dispose()` n'est appelé.
- [ ] Étendre `app-cone-pipeline.spec.ts` avec un test angularPrecision → tier topology.
- [ ] Écrire `app-cone-city-artifacts.spec.ts` : charger dataset → marqueurs villes
      visibles aux apex cônes → cacher cônes (`$coneSettings.visible = false`) →
      marqueurs villes toujours visibles (fallback projection directe).
- [x] `app-curve-rendering.spec.ts`.
- [ ] Écrire le test de fuite GPU (comptage buffers).

## Sentinelles d'acceptance

- **Pas de flicker** : un changement de projection ne produit aucune frame sans meshes
  pays/cônes/villes/courbes (vérifié par assertion sur `countryLayerController.ready`
  qui reste `true` pendant le replay).
- **Pas de fuite** : 10 replays de projection consécutifs ne créent pas plus de buffers
  GPU que le build initial.
- **Courbes visibles** : dataset réduit → 1 tube (AMS→BRU) visible, bleu translucide,
  path suit la Bezier cubique. Le path évolue avec la projection sans recréer le mesh.
- **angularPrecision** : changer la précision recrée les VertexBuffers cônes (tier
  topology) mais ne déclenche pas un reset dataset.
- **Densité Fibonacci pays** : changer `interiorPointSpacingDegrees` re-triangule les
  pays et recrée leurs VertexBuffers (tier topology), mais le Material et la Texture
  persistent. Aucun `Mesh.dispose()`.
- **Villes = apex cônes** : les marqueurs et labels de villes sont positionnés aux apex
  des cônes. Quand les cônes sont cachés, les marqueurs villes restent visibles via une
  projection directe (fallback).
- **Reset dataset** : `dispose()` libère tous les buffers GPU, `build()` recréé de zéro.
  Aucune ressource de l'ancien dataset ne survit.
- **Switch de profil** : les meshes sont rebind sans recalcul GPU ; le flicker est
  limité à 1 frame maximum (création de scène Babylon sur nouveau canvas).

## Dépendances entre phases

```
V1 (framework core + country-settings)
  ├── V2 (pays + Fibonacci topology)  ──→ V4 (GPU backend lifecycle)
  ├── V3 (cônes + villes artefacts)   ──→ V4
  └── V5 (courbes)                    ──→ V4
                                          ↓
                                        V6 (switch profil)
                                          ↓
                                        V7 (tests)
```

V2 et V3 sont parallélisables après V1. V5 (kernel GPU courbes) peut démarrer en
parallèle de V2/V3 côté shaders, mais le tube controller dépend de V1 et V4.

## Références

- Lot R — Unification compute ↔ rendu (prérequis terminé) : `docs/lots/lot-r-specification.md`
- Lot T — Cone pipeline rewrite (dépendance) : `docs/lots/lot-t-cone-pipeline-rewrite.md`
- Lot U — Suppression du mode de référence (dépendance) : `docs/lots/lot-u-remove-cpu-profile.md`
- Lot V1 (stub absorbé) : `docs/project/app-fluidity-rebuild-plan.md:698-710`
- Flow pays : `docs/domain/final-countries-flow.md`
- Flow cônes : `docs/domain/final-cones-flow.md`
- Flow courbes : `docs/domain/final-curves-flow.md`
- Projet legacy (référence courbes Three.js) :
  `/home/abdou/workspace/shriveling_world/src/application/cone/curveMeshShader.ts`
- Kernel projection partagé : `src/lib/compute/kernels/shared/projection/`
