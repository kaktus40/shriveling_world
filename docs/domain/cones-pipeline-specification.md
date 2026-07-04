# Spécification pipeline cône

## Vue d'ensemble

Le pipeline cône s'exécute en parallèle des pipelines pays et courbes à partir
d'un même dataset. Il produit un `Float32Array` de sommets projetés pour chaque
année, consommé par l'adaptateur Babylon `ConeMeshController`.

La source scientifique des alphas est le pipeline `master` / `toBabylon`:
`transportModeSpeeds` -> `maxSpeedPerYear` -> `alpha`. La population ne doit
jamais produire un alpha de cone. Le lot de restauration est suivi dans
[`docs/lots/scientific-dataset-enrichment-todolist.md`](../lots/scientific-dataset-enrichment-todolist.md).

Trois passes GPU (raw, ciseled, final) sont réparties en deux étapes de
l'orchestration :

```
Étape 1  Chargement dataset
         → ingestion + préparation (partagé pays)
         → static-town-cpu (NED→ECEF invariants)
         → dynamic-town-cpu (α annuels → cache α)
         → boundary-raycast (frontières pays)
                │
                │ angularPrecision
                ▼
Étape 2bis  Raw cones + Ciseled cones
            → tirs de rayons (raw)
            → intersection cône×cône (ciseled)
            → CACHE ANNUEL intersections (Map<year, Float32Array>)
            (même passe : α + raw → ciseled)
                │
                │ restrictionMode, projection
                ▼
Étape 3  Raw cones + Final cones
         → tirs de rayons (raw, réutilise α en cache)
         → clipping (intersection + boundary)
         → projection → Float32Array → adapter Babylon
```

## Modes de restriction

| Mode | Comportement | Encodage |
|---|---|---|
| `raw` | Aucun clipping, cône brut intégral | 0 |
| `cones-only` | Clippé par intersection cône×cône (cache 2bis) | 1 |
| `country-only` | Clippé par frontières pays (boundary raycast) | 2 |
| `country-and-cones` | Min des deux distances (le plus limitant) | 3 |

Encodage : `encodeFinalConeRestrictionMode(mode) → uint8` dans
`compute/shared/final-cone-restriction.ts`.

## Précision angulaire

Paramètre global dans un store Svelte dédié `coneSettings.angularPrecision`.

- Valeurs typiques : 1°, 5°, 15°, 30°.
- Invalide le cache annuel des α (dynamic-town) et les index de facettes des
  cônes (raw-cone).
- Changement → replay depuis l'étape 2 (static-town unchanged, dynamic-town
  recomputed, raw-cones re-raycast).
- Stocké dans `coneSettings`, pas dans `ProjectionSettings`.

## Cache annuel des intersections

### Stratégie 1 — Impératif (tests, Lot C1)

`pipeline/cone/imperative-cache.ts`

```typescript
function generateCache(years: number[]): Map<year, Float32Array>
```

- Produit exactement les années demandées.
- Reproductible, pas d'approximation.
- Utilisé par les tests unitaires et la validation de parité.

### Stratégie 2 — Lazy (production, Lot C3)

`pipeline/cone/lazy-cache.ts`

- Orchestrateur dédié, distinct de `WarmingOrchestrator` (réservé aux pays).
- Comportement :
  1. À l'étape 2bis : générer l'année courante immédiatement.
  2. `requestIdleCallback` : générer les années adjacentes en arrière-plan.
  3. Si l'utilisateur change pour une année absente du cache :
     - Interrompre la génération en arrière-plan.
     - Priorité absolue à l'année demandée.
     - L'application bloque jusqu'à disponibilité (pas de fallback, pas
       d'approximation).
- Le cache contient les rims ciselés (intersections cône×cône), pas les α.

## Architecture GPU : mutualisé vs spécifique

### Mutualisé (un seul code, partagé par les deux profils)

| Élément | Emplacement |
|---|---|
| Types/contrats (`RawConeInput`, `CiseledConeOutput`, etc.) | `passes/*/types.ts` |
| Cache annuel (lazy + impératif) | `pipeline/cone/lazy-cache.ts`, `imperative-cache.ts` |
| Orchestration pipeline | `pipeline/cone/pipeline.ts` |
| Helpers CPU (restriction mode, build payload) | `compute/shared/final-cone-restriction.ts` |
| Math kernels partagés (ray-intersect-triangle) | `kernels/shared/ray-intersect-triangle/` |
| Babylon adapter (`cone-meshes.ts`) | Un seul code, consomme `Float32Array` |
| CPU oracle (raw, intersection-*, final) | Pure TS, pas de GPU |

### Spécifique WebGPU

| Élément | Emplacement |
|---|---|
| Passes GPU | `passes/raw/webgpu.ts`, `passes/ciseled/webgpu.ts`, `passes/final/webgpu.ts` |
| Kernels WGSL | `kernels/raw/webgpu.wgsl`, `kernels/ciseled/webgpu.wgsl`, `kernels/final/webgpu.wgsl` |
| Buffer management | `StorageBuffer` |
| Dispatch | `ComputeShader.dispatch()` |
| Readback | `StorageBuffer.read()` |

### Spécifique WebGL2

| Élément | Emplacement |
|---|---|
| Passes GPU | `passes/raw/webgl2.ts`, `passes/ciseled/webgl2.ts`, `passes/final/webgl2.ts` |
| Kernels GLSL | `kernels/raw/webgl2.vert`, `kernels/ciseled/webgl2.vert`, `kernels/final/webgl2.vert` |
| Buffer management | VAO, TF, texture `RGBA32F` |
| Dispatch | `drawArrays` + `RASTERIZER_DISCARD` |
| Readback | `getBufferSubData()` |
| Save/restore | État GL manuel |

### Forme des fonctions GPU

```typescript
// passes/raw/webgpu.ts
export async function dispatchRawConesWebGpu(
  engine: WebGPUEngine,
  input: RawConeInput,
): Promise<RawConeOutput>;

// passes/raw/webgl2.ts
export async function dispatchRawConesWebGl2(
  engine: AbstractEngine,
  gl: WebGL2RenderingContext,
  input: RawConeInput,
): Promise<RawConeOutput>;
```

Chaque fonction est :
- **Autonome** (pas de classe, pas d'interface à implémenter)
- **Stateless** (tout l'état est dans `input`, les ressources allouées sont
  gérées par l'appelant)
- **Documentée** (typedoc + docs projet)

## Adaptation Babylon

`application/app/cone-meshes.ts` : `ConeMeshController`

- `ThinInstance` : 1 mesh partagé + N matrices de transformation.
- `scene.pick()` compatible (identification instance cliquée).
- Export glTF individuel (instance sélectionnée) et collectif (toutes les
  instances).
- Toggle cônes dans le viewport (actif par défaut).
- Pickable pour sélection clic.

## Plan de livraison

```
Lot C1 ──────────────────────────────────────────────┐
CPU oracle + cache impératif + benchmark             │
(types, math, raw/ciseled/final CPU,                 │
 imperative-cache, unit tests, bench 4 algos)        │
                                                     │
Lot C2 ──────────────────────────────────────────────┤
Adaptateur Babylon + IHM                              │
(cone-meshes.ts, store coneSettings,                  │
 toggle, angularPrecision menu,                       │
 pick + glTF export, e2e hors ligne)                  │
                      ▲                               │
                      │ (données simulées)             │
Lot C3 ──────────────────────────────────────────────┤
GPU + cache lazy + replay                             │
(6 passes GPU × 2 profils, pipeline.ts,               │
 lazy-cache.ts, parité GPU vs CPU,                    │
 replay complet dataset/an/projection)                │
                                                      │
Résultat : cônes GPU temps réel, cache lazy,          │
replay fluide sur les 3 profils.                      │
```

## Règles de replay

| Événement | Replay depuis |
|---|---|
| Dataset change | Étape 1 (ingestion complète) |
| Année change | Étape 2bis (raw + ciseled) — cache hit → instant, miss → attendre |
| Projection change | Étape 3 (final) — réutilise cache 2bis |
| Restriction mode change | Étape 3 (final) — réutilise cache 2bis |
| angularPrecision change | Étape 2 (invalide α + raw rays) |
| Profile switch | Recompute sur le moteur cible (contexte GPU reset) |
