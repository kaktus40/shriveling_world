# Compute Framework

## TL;DR
- Canonical compute index: [`docs/compute/README.md`](README.md)
- This document explains the shared compute contract and the country kernel pattern.
- The cone runtime should follow the same shared-contract / thin-backend structure.

Framework unifié pour les passes de calcul GPU (WebGPU et WebGL2) hébergées sur
le moteur Babylon de rendu. Conçu pour le kernel `final-countries` et extensible
aux futurs kernels (cones, curves).

## Architecture

```
┌─────────────────────────────────────────────────────────┐
│                   AppBabylonViewport                      │
│  Crée le kernel selon le profil actif                     │
│  activeKernel = new WebGpuComputeBackend(engine)          │
│              ou new WebGl2ComputeBackend(engine, gl)     │
└──────────────────────┬──────────────────────────────────┘
                       │ kernel (CountryComputeKernel)
                       ▼
┌─────────────────────────────────────────────────────────┐
│              projectFinalCountries()                      │
│  Dispatch unifié — ne connaît que l'interface            │
│  ensureContext → kernel.dispatch → FinalCountriesResult  │
└──────────────────────┬──────────────────────────────────┘
                       │ prepare / dispatch / dispose
                       ▼
┌──────────────────────┴──────────────────────────────────┐
│              CountryComputeKernel                         │
│  interface uniforme { profile, prepare, dispatch,        │
│  dispose }                                                │
└──────────┬──────────────────────────────┬───────────────┘
           │                              │
           ▼                              ▼
┌──────────────────────┐    ┌──────────────────────────────┐
│ WebGpuComputeBackend │    │ WebGl2ComputeBackend          │
│ profile = 'webgpu'   │    │ profile = 'webgl2'            │
│                      │    │                                │
│ ComputeShader +      │    │ Transform Feedback +           │
│ StorageBuffer        │    │ readback getBufferSubData      │
│                      │    │                                │
│ dispatch → native    │    │ dispatch → readback            │
│ (zero-copy)          │    │ (GPU→CPU→Babylon)              │
└──────────────────────┘    └──────────────────────────────┘
```

## Interface centrale : `CountryComputeKernel`

Définie dans `src/lib/compute/backends/compute-backend.ts`.

```ts
interface CountryComputeKernel {
  readonly profile: 'webgpu' | 'webgl2';

  // Alloue les ressources GPU persistantes (une fois par dataset)
  prepare(geometries: CountryRenderPreGeometry[]): PreparedCountryContext | null;

  // Libère toutes les ressources GPU
  dispose(context: PreparedCountryContext): void;

  // Réécrit les uniforms de projection et lance le kernel
  dispatch(context, input): Promise<FinalCountriesDispatchResult>;
}
```

Le `PreparedCountryContext` contient les métadonnées partagées (vertex count,
indices/UVs cachés) plus un sac `resources` opaque que chaque backend remplit
avec ses propres handles GPU.

### Deux modes de retour

| Profil   | Type de retour  | Chemin mesh                  | Readback |
|----------|-----------------|------------------------------|----------|
| `webgpu` | `native`        | `DataBuffer` → `VertexBuffer` direct | Non      |
| `webgl2` | `readback`      | `Float32Array` → `VertexData`        | Oui      |

**WebGPU** retourne un `BindableBuffer` natif — le `StorageBuffer` de sortie est
lié directement comme `VertexBuffer` sur le mesh Babylon. Aucune copie
GPU→CPU.

**WebGL2** retourne une `Float32Array` — après le pass Transform Feedback, les
positions sont lues via `gl.getBufferSubData` puis injectées dans le mesh via le
chemin `cpureadback` standard. Ce readback est nécessaire car
`WebGLDataBuffer` enveloppant un `WebGLBuffer` externe provoque une suppression
par le reference-counting de Babylon (`ThinEngine._releaseBuffer`).

## Helpers partagés

`src/lib/compute/shared/final-country-geometry.ts` contient les fonctions
mutualisées entre les deux backends :

- **`buildCountryVertexPayload`** — packe les vertex en `Float32Array` avec
  stride RGBA (`[lng, lat, z, isExtruded]`). Utilisé par WebGPU (upload
  `StorageBuffer`) et WebGL2 (upload texture `RGBA32F`).
- **`buildCountryUniformBlock`** — construit le bloc uniform de 24 floats
  (6 `vec4`) consommé par les deux kernels. Layout identique en WGSL et GLSL.
- **`flattenCountryIndices`** / **`flattenCountryUvs`** — aplatissent les
  indices et UVs topologiques (stables, calculés une fois).
- **`buildFinalCountriesWithCachedTopology`** — assemble un objet
  `FinalCountries` à partir des positions GPU + topologie cachée.

## Cycle de vie d'un dispatch

1. **Préparation** (une fois par dataset ou changement de géométrie) :
   - `kernel.prepare(geometries)` alloue les ressources GPU (ComputeShader,
     StorageBuffers, programme TF, VAO, texture d'entrée, buffer de sortie).
   - Le contexte retenu est caché dans `country-finalization.ts` par signature
     de dataset.

2. **Dispatch** (à chaque changement de projection ou d'extrusion) :
   - `kernel.dispatch(context, input)` réécrit uniquement les uniforms de
     projection et relance le kernel.
   - WebGPU : `ComputeShader.dispatch()` → `StorageBuffer` mis à jour.
   - WebGL2 : `drawArrays(POINTS)` avec `RASTERIZER_DISCARD` → TF buffer
     écrit, puis `getBufferSubData` readback.

3. **Disposal** (changement de profil, déchargement dataset) :
   - `kernel.dispose(context)` libère toutes les ressources GPU.

## Backends en détail

### WebGpuComputeBackend

`src/lib/compute/backends/webgpu-backend.ts`

- Utilise `ComputeShader` et `StorageBuffer` de Babylon (API first-class).
- Le `StorageBuffer` de sortie est créé avec `VERTEX|READ|WRITE` → lié
  directement comme `VertexBuffer`.
- Dispatch par workgroups de 64 vertex.
- État GPU géré par Babylon (pas de save/restore manuel).

**Optimisations de compilation :**

- **Pipeline cache** (`pipelineCache: Map<wgsl, ComputeShader>`) : les pipelines
  compilés sont mis en cache par source WGSL. Si `prepare()` est rappelée avec
  le même kernel, le `ComputeShader` existant est réutilisé — pas de
  recompilation WGSL.
- **Callback `onCompiled`** : au lieu d'une boucle de polling
  `setTimeout(50ms)` sur `cs.isReady()`, `dispatch()` attend une promesse
  résolue par le callback Babylon `onCompiled`. Un fallback
  `requestAnimationFrame` garantit la robustesse si le callback ne se
  déclenche pas. Gain mesuré : **-27% sur le dataset-load WebGPU** (~1.3s).

### WebGl2ComputeBackend

`src/lib/compute/backends/webgl2-backend.ts`

- Utilise Transform Feedback sur le contexte GL du moteur Babylon.
- Vertex shader indexé par `gl_VertexID` → `texelFetch` sur texture RGBA32F.
- Save/restore de l'état GL autour du pass TF (program, texture, VAO,
  transform feedback). Ne restaure pas `ARRAY_BUFFER`/`ELEMENT_ARRAY_BUFFER`
  (Babylon les rebind à chaque draw call ; les références sauvées seraient
  périmées).
- Readback via `gl.getBufferSubData(gl.ARRAY_BUFFER, ...)` après le TF.

## Registre de moteurs

`src/lib/compute/backends/engine-factory.ts` fournit `BabylonEngineRegistry` :

- Un moteur Babylon par profil (`WebGPUEngine` ou `Engine` WebGL).
- Les moteurs persistent à travers les switches de profil (pipelines compilés
  conservés).
- `obtain(profile, canvas)` crée ou réutilise. Un **pending map** évite de
  lancer deux `initAsync()` simultanées pour le même profil (la seconde
  appelante attend la promesse de la première).
- `reassign(profile, canvas)` remplace le moteur (dispose l'ancien, en crée
  un nouveau).
- Warm-up idle via `OffscreenCanvas` + `requestIdleCallback` : pré-chauffe le
  second profil en arrière-plan sans bloquer l'UI.
- **Contrainte** : le pré-chauffage sur `OffscreenCanvas` ne peut pas être
  transféré au canvas réel car `{#key activeProfile}` détruit le canvas au
  switch de profil. Le `initAsync()` du moteur WebGPU (~1s, adapter request +
  device creation + shaders internes Babylon) est donc incompressible dans
  ce design.

## Tests de parité

`src/lib/compute/backends/country-parity-proof.ts` fournit :

- **`makeParityTestCountries()`** — dataset de test (2 pays, 12 vertex).
- **`compareGpuVsCpu(gpu, cpu)`** — comparaison tolerance < 0.001, retourne
  `{ success, mismatchedVertices, maxDelta, firstMismatch }`.

Deux modules wrapper (`webgpu-country-parity-proof.ts`,
`webgl2-country-parity-proof.ts`) créent le moteur, instansient le kernel,
dispatch, readback, et comparent. Les tests e2e Playwright les appellent dans le
navigateur (Brave + Vulkan).

## Fichiers clés

| Fichier | Rôle |
|---------|------|
| `backends/compute-backend.ts` | Interface `CountryComputeKernel` + types |
| `backends/webgpu-backend.ts` | Implémentation WebGPU (ComputeShader) |
| `backends/webgl2-backend.ts` | Implémentation WebGL2 (Transform Feedback) |
| `backends/engine-factory.ts` | Création moteurs + `BabylonEngineRegistry` |
| `backends/types.ts` | `BindableBuffer`, `BabylonEngineHandle` |
| `backends/country-parity-proof.ts` | Helpers parité partagés |
| `shared/final-country-geometry.ts` | Helpers kernel (payload, uniforms, topology) |
| `shared/projection-uniforms.ts` | Packing du bloc uniform 24 floats |
| `application/app/country-finalization.ts` | Dispatch unifié + cache |
| `kernels/final-countries/webgpu.wgsl` | Kernel WGSL |
| `kernels/final-countries/webgl2.vert` | Vertex shader TF GLSL |
| `kernels/shared/projection/webgpu.wgsl` | Fonctions projection WGSL |
| `kernels/shared/projection/webgl2.glsl` | Fonctions projection GLSL |

## Ajouter un nouveau kernel

1. Définir les sources shader (WGSL + GLSL) dans `kernels/`.
2. Ajouter les helpers partagés dans `shared/`.
3. Implémenter `prepare`/`dispatch`/`dispose` dans chaque backend.
4. Étendre `country-finalization.ts` (ou créer un nouveau dispatcher) avec le
   cache par signature.
5. Écrire un test de parité réutilisant `compareGpuVsCpu`.
