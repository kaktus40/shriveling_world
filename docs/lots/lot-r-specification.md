# Lot R — Spécification : unification compute ↔ rendu via le moteur Babylon

Statut : **terminé** (R0–R6 terminés). Ce lot a été livré comme prérequis des
lots P (pays), C5 (cones) et V (courbes), qui en ont été les bénéficiaires.

## 1. Contexte et justification

Le pipeline actuel sépare le rendu du calcul :

- **Babylon rend en WebGL** : `new babylon.Engine(webgl2Context, …)`
  (`src/lib/components/app/AppBabylonViewport.svelte`), le moteur étant `Engine`
  (`@babylonjs/core/Engines/engine`), attaché au canvas visible.
- **Le compute vit sur un contexte/device séparé** : WebGPU via
  `ensureWebGpuDevice()` (`navigator.gpu.requestDevice()`, device dédié), et
  WebGL2 via `ensureComputeWebGl2Context()` (canvas jetable, **autre** contexte
  WebGL2).

Conséquence : **aucune ressource GPU n'est partageable** entre compute et rendu.
Un `GPUBuffer` WebGPU (compute) ne peut pas être lu par un mesh Babylon WebGL ;
un `WebGLBuffer` TF ne passe pas non plus (contextes distincts). Le **readback
GPU→CPU→GPU est donc, aujourd'hui, l'unique pont** compute→Babylon.

Babylon fournit cependant déjà les primitives first-class qui suppriment ce
problème :

- `WebGPUEngine` (`@babylonjs/core/Engines/webgpuEngine`) — moteur Babylon
  natif WebGPU, acceptant `HTMLCanvasElement | OffscreenCanvas` ;
- `ComputeShader` (`@babylonjs/core/Compute/computeShader`) — compute shaders
  WebGPU intégrés à Babylon (prennent du WGSL) ;
- `StorageBuffer` (`@babylonjs/core/Buffers/storageBuffer`) — buffer lié à
  l'engine, écrit par le compute, dont `getBuffer()` renvoie un `DataBuffer`
  **bindable directement en `VertexBuffer`** sur un mesh.

En hébergeant le compute sur le **même engine que le rendu**, compute et rendu
partagent le même device/contexte par construction, et un `StorageBuffer`
calculé se bind sans copie.

## 2. Objectifs

- Unifier compute et rendu sur **un seul engine Babylon par profil**.
- Liaison **directe zero-copy** compute→mesh (supprimer le readback sur les
  profils GPU).
- **Mutualiser** le boilerplate GPU dans un framework local (`ComputeBackend`
  par profil).
- **Détection des capacités** au lancement → choix du profil **et** du moteur.

## 3. Architecture cible

| Profil | Moteur Babylon | Compute | Liaison mesh |
|---|---|---|---|
| **webgpu** | `WebGPUEngine` | `ComputeShader` + `StorageBuffer` (même device) | `DataBuffer` → `VertexBuffer` direct |
| **webgl2** | `WebGL Engine` | Transform-feedback raw sur le **contexte GL du moteur** | `WebGLBuffer` → `VertexBuffer` direct |
| **cpu** | chemin de référence | TS pur | readback (pas de compute GPU) |

### 3.1 Framework local : `ComputeBackend` par profil

Interface uniforme, une implémentation par profil :

- `probe() → ComputeCapabilities` — étend le `selectComputeProfile` actuel
  (`src/lib/compute/core/selector.ts`) ;
- `prepareKernel(name, wgsl|glsl, bindings)` → pipeline **persistant** (compilé
  une fois, conservé sur l'engine) ;
- `run(name, inputs) → BindableBuffer` — produit une ressource que Babylon peut
  binder directement ;
- gestion du **device/contexte partagé avec l'engine** (le compute est hébergé
  par l'engine, plus de contexte/device séparé) ;
- `dispose()`.

### 3.2 Contrat `BindableBuffer`

```
type BindableBuffer =
  | { kind: 'webgpu-dataBuffer'; dataBuffer: DataBuffer }
  | { kind: 'webgl2-buffer'; buffer: WebGLBuffer }
  | { kind: 'float32'; data: Float32Array };
```

Conversion en `VertexBuffer` Babylon :

- webgpu : `new VertexBuffer(engine, dataBuffer, 'position', false, …, /*takeBufferOwnership*/ false)` ;
- webgl2 : `WebGLDataBuffer(buffer)` → `VertexBuffer` ;
- cpu : `VertexBuffer` classique depuis `Float32Array`.

### 3.3 Lifecycle des engines (décisions locked)

- **Registre d'engines persistant** `{ webgpu?: WebGPUEngine, webgl2?: Engine }`.
  Un engine est créé à la première activation de son profil, puis **conservé**
  (les pipelines compilés vivent sur l'engine et survivent aux switches).
- **Un seul engine actif** (celui du profil actif) rend la scène ; l'autre, s'il
  existe, est inactif (pas de render loop, pas de scène, juste ses pipelines
  chauds).
- **Préchauffe au mount** : création de l'engine du profil par défaut au load,
  puis **pré-création + compilation des pipelines** du second engine en
  `requestIdleCallback` (sur `OffscreenCanvas`, sans dataset/scène). Le premier
  switch est ainsi instantané, sans payer 2× scène au mount ni garder deux
  rendus actifs.

### 3.4 Sémantique du switch de profil (décision X retenue)

À un changement de profil :

- **Conservés** : préfixe CPU profil-indépendant = ingestion CSV,
  `prepared-dataset` (radians, road-alphas), triangulation geojson (Delaunator).
- **Reset + recomputés sur l'engine cible** (pipelines chauds) : tout le compute
  GPU — boundary raycast, **static-town** (matrices NED, paires A-B,
  azimut/distance, points P/Q, overlap), **dynamic-town**, **étape 2bis**
  (cache annuel des distances d'intersection des cones / rims ciselés, tâche de
  fond `requestIdleCallback`), raw-cones, cone-intersections, final-*.
- **Reset + rebuild** : les meshes.

Option **X** : recompute au switch (pas de cache CPU des données
profil-indépendantes). Les kernels chauds rendent le recompute acceptable ;
Option Y (cache CPU + re-upload) reste une optimisation ultérieure possible si
le switch s'avère trop lent sur les grands datasets.

> Note : la décision initiale « switch = rebuild moteur + scène » est caduque
> dans ce cadre. Les engines **persistent** (registre) ; seuls les sorties
> compute-GPU et les meshes sont reset.

## 4. Reclassification des étapes (où est le boundary de reset)

| Étape | Nature | Au switch |
|---|---|---|
| 1. ingestion CSV → réseau de base | CPU pur | **conservée** |
| 2. `prepared-dataset` + triangulation geojson (Delaunator) | CPU pur | **conservée** |
| geojson boundary raycast (townLimits) | GPU (`boundary-algebre`) | **reset + recompute** |
| **static-town** (NED, paires A-B, azimut/distance, P/Q, overlap) | GPU (`city-ned2ecef`) | **reset + recompute** |
| **dynamic-town** (road-alphas par année, liens villes) | GPU, year-keyed | **reset + recompute** |
| **2bis. cache annuel des distances d'intersection cones (rims ciselés)** | GPU (`ciseled-cones`), tâche de fond, year-keyed | **reset + recompute** |
| 3. raw-cones → cone-intersections → final-cones/countries/curves | GPU | **reset + recompute** |
| 4. meshes | rendu | **reset + rebuild** |

Boundary de reset = **premier stage GPU** (boundary raycast / static-town).

## 5. Décisions locked

1. Switch de profil : engines persistants → pipelines conservés ; reset des
   sorties compute-GPU (boundary raycast → final, **incluant 2bis**) + meshes ;
   préfixe CPU conservé ; recompute sur l'engine cible ; rebuild des meshes.
2. Option **X** : recompute au switch (pas de cache CPU).
3. WebGL2 TF : dans le Lot R, **après** validation du profil WebGPU.
4. WebGPU = `ComputeShader` **seul** (pas de fallback readback), pour fluidité.
5. Engines : registre persistant, un seul actif, second engine préchauffé en
   `requestIdleCallback` (pipelines seulement, sans dataset/scène) après le
   load.
6. Architecture : engine-par-profil + framework local `ComputeBackend` (probe /
   prepareKernel / run → `BindableBuffer`) ; compute hébergé par l'engine
   (abandon des contextes/device séparés actuels).

## 6. Sous-lots

- **R0** — Probe capacités + factory `Engine` (profil → moteur) + registre
  d'engines persistant + préchauffe idle du second engine (`OffscreenCanvas`) +
  interface `ComputeBackend`. ✓ *Terminé : `probeGpuCapabilities`,
  `createBabylonEngine`, `BabylonEngineRegistry`, `BindableBuffer`, 5 unit
  tests.*
- **R1** — `WebGpuBackend` : `ComputeShader` + `StorageBuffer` ; contrat
  `BindableBuffer` ; preuve d'un buffer calculé bindé directement sur un mesh
  (valider les flags `BUFFER_CREATIONFLAG_VERTEX` du `StorageBuffer`). ✓
  *Terminé : `WebGpuComputeBackend` (createVertexStorageBuffer avec READ|WRITE,
  createComputeShader, asBindable) ; preuves R1 (update→bind) et R1b (compute
  shader→bind) passent en e2e Playwright.*
- **R2** — Retrait des contextes compute séparés (`ensureComputeWebGl2Context`,
  `computeCanvas`, `ensureWebGpuDevice` standalone) ; compute hébergé par
  l'engine du moteur. ✓ *Terminé : `createBabylonEngine` remplace la création
  directe du moteur ; pour `webgpu` le `GPUDevice` provient du
  `WebGPUEngine._device`, pour `webgl2` le contexte est celui du canvas
  principal ; `engineHandle` assure le dispose propre.*
- **R3** — Refactor lifecycle viewport : engines persistants, switch =
  reset compute-GPU + meshes + recompute sur l'engine cible, matières /
  `DynamicTexture` pays validées en `WebGPUEngine`. ✓ *Terminé :
  `BabylonEngineRegistry` remplace `createBabylonEngine` direct ; la vue
  utilise `obtain`/`reassign` pour créer ou recréer l'engine actif ;
  `switchProfile` arrête l'ancienne scène, obtient le moteur cible via le
  registre, recrée la scène/caméra/lumière ; le watcher réactif `$:`
  détecte les changements de `activeProfile` après l'init ; `warmSecondaryProfile`
  précrée l'engine non-actif en `requestIdleCallback` sur `OffscreenCanvas`.*
- **R4** — Pays comme premier client : `final-countries` en `ComputeShader` →
	`StorageBuffer` bindé directement ; parité vs chemin de référence ; readback webgpu
  supprimé. ✓ *Terminé : WGSL `var<uniform>` → `var<storage,read>` ; pass réécrite
  via `WebGpuComputeBackend` ; `projectFinalCountries` retourne un buffer natif
  unique ; `setupCountryLayer` crée des `VertexBuffer` par pays partageant le
  `DataBuffer` natif (zero-copy, auto-update sur les dispatches suivants) ; cache
  du `WebGpuComputeBackend` par cycle de vie d'engine ; canvas remplacé par `{#key}` +
  `tick()` pour le switch de profil (contournement du verrou du contexte canvas).*
- **R5** — `WebGl2Backend` : transform-feedback raw sur le contexte GL du moteur
  (gestion rigoureuse de l'état GL : save/restore). ✓ *Terminé :
  `src/lib/compute/backends/webgl2-backend.ts` + `webgl2-cone.ts` ; la chaîne
  raw-cones/intersections/final-cones est native WebGL2 TF en production
  (`{ mode: 'native' }` dans `src/lib/pipeline/cone/pipeline.ts`).*
- **R6 (partiel)** — Tests & parité : webgpu-direct vs chemin de validation (zéro vertex
  manquant) ; e2e pays profil webgpu ; benchmark préexistant. ✓ *Lots ajoutés :
  proof de parité WebGPU-CPU (maxDelta < 0.001), e2e pays WebGPU (rendu,
  switch de profil), e2e parité compute shader vs chemin de validation. WebGL2 TF backend
  (R5) requis avant la parité WebGL2 complète — désormais couverte par les
  benchmarks de parité phase 2 (parity + performance).*

## 7. Périmètre

- **In scope** : framework `ComputeBackend`, webgpu direct binding
  (`ComputeShader`/`StorageBuffer`), webgl2 TF-on-engine-context, refactor
  lifecycle viewport, **pays comme premier client** de validation, tests de
  parité.
- **Non-goals** : implémentation cones/curves (Lots C5/V1 réutiliseront R) ;
  migration des passes cones existantes ; features WebGPU au-delà du compute.
- **Réutilisé** : kernels WGSL/GLSL actuels (ComputeShader prend du WGSL) ;
  chemin de référence ; `selectComputeProfile` (étendu) ; `ComputeSession` / replay
  (inchangés).

## 8. Risques

- **Maturité `WebGPUEngine`** : picking, `StandardMaterial`, `DynamicTexture`
  synthétique pays à valider (R3).
- **WebGL2 TF sur contexte partagé** : gestion de l'état GL — risque technique
  principal du lot (R5).
- **Réécriture du glue compute webgpu** : raw WebGPU (`gpu/runtime.ts`) →
  `ComputeShader` (binding décrit via l'API Babylon).
- **`StorageBuffer` vertex-readable** : confirmer les flags de création (R1).
- **Coût du recompute au switch** : à surveiller sur les grands datasets (Option
  Y en repli).

## 9. Critères d'acceptation

- webgpu : pays rendus via `StorageBuffer` **bindé directement**, parité vs
  chemin de référence, **readback supprimé**.
- webgl2 : pays rendus via transform-feedback **bindé directement**, parité vs
  chemin de référence, **readback supprimé**.
- Pas de régression e2e pays (webgl2/webgpu) ni sur les unitaires.
- Mesure : finalisation pays webgpu < au plancher readback précédent (~6 ms).
