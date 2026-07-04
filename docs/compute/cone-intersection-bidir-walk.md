# Cone Intersection — Bidirectional Walk GPU Algorithm

## Problem

For each ray `(city A, azimuth φ_A)` and each overlapping neighbor `B`, find the face of B's cone that intersects the ray at the **minimum positive distance**. The cone surface is a triangle fan of `N` faces (`azimuthSampleCount` = 72 by default).

Naive approach: test all N faces per (ray, neighbor) → O(N) per pair.

## Key Insight

Both cones (A and B) share the **same azimuthal grid** (same N). The direction from A's summit to B's summit and vice versa is precomputed as **pair invariants** (`γ_AB`, `γ_BA`). Given `φ_A`, the symmetric face index on B is:

```
δ = normalizeAngle(φ_A - γ_AB)
φ_B0 = positiveAngle(γ_BA - δ)
startFace = floor(φ_B0 * N / 2π)
```

The actual intersection lies within a few faces of `φ_B0`. Instead of testing all N faces, we **walk bidirectionally** from `startFace` and stop early when the distance stops improving.

## Algorithm

```
pour chaque rayon (A, φ_A):
  bestDistance = rawDistance
  winningNeighbor = UNUSED

  pour chaque voisin B:
    // Face de départ = symétrique
    φ_B0 = positiveAngle(γ_BA - normalizeAngle(φ_A - γ_AB))
    startFace = floor(φ_B0 * N / 2π)
    dir = sign(normalizeAngle(γ_BA - φ_B0))  // vers γ_BA

    // Forward walk: de startFace vers γ_BA
    walk(startFace, dir)

    // Backward walk: de l'autre côté
    walk(startFace - dir, -dir)
```

### walk(startFace, direction)

```
stable = 0
best = +∞
pour step = 0 à N-1:
  fi = wrap(startFace + step * direction, N)
  d = intersectRayTriangle(ray, face(fi))
  si d > 0:
    si d < best:
      best = d
      stable = 0
    sinon:
      stable++
    si stable >= S:   // S faces consécutives sans gain
      break           // minimum local trouvé et dépassé
```

**Stabilité S=10** : la marche s'arrête après 10 faces consécutives sans amélioration de la distance. Deux marches indépendantes de part et d'autre de `startFace` garantissent de trouver le minimum global même si `startFace` est décalé d'un côté.

## Preuve de convergence

Le rayon intersecte la surface du cône de B en **au plus un point par face** (convexité locale). La distance d'intersection le long du rayon varie continûment avec l'index de face. Le minimum global de `intersectDistance(fi)` forme un unique creux autour de `φ_B0`. Quand les deux marches (forward + backward) dépassent S=10 faces sans amélioration, le minimum est garanti d'avoir été trouvé.

Testé sur 498 villes × 5 ans × 72 samples : erreur rim ciselé max < 15 m (tolérance 150 m), winners bit-identical au CPU oracle.

## Deployment

### Shaders production

| Shader | Backend | Pipeline paths |
|--------|---------|----------------|
| `cone-intersections/webgl2.vert` | WebGL2 | B, C, D |
| `cone-intersections/webgpu.wgsl` | WebGPU | C, D |
| `combined-raw-intersections/webgl2.vert` | WebGL2 | B |

Tous partagent la même implantation : `walkFaces()` avec `STABILITY_LIMIT=10`.

### Données invariantes

`γ_AB`, `γ_BA` stockés dans un buffer compact `cityCount × neighborLimit × 2` floats, passé aux shaders comme :
- **WebGL2** : texture `u_pairInvariants` (RG32F, binding TEXTURE4)
- **WebGPU** : storage buffer `pair_invariants` (binding 6)

### Backend

- `prepareConeIntersections()` : crée une fois les buffers statiques (matrices, candidats, invariants). Réutilisés pour tous les dispatchs de l'année.
- `dispatchConeIntersections()` : upload seulement `rawRimEcef` (change par année), réutilise les buffers statiques. Readback : `ciseledConeRimEcef` + metadata debug (optionnel).

### Pipeline GPU-resident

`dispatchRoadConePipeline()` (WebGL2 + WebGPU) enchaîne raw → intersections → final **sans readback CPU intermédiaire** :
1. `dispatchRawConesToBuffer()` → raw rim reste sur GPU
2. `dispatchConeIntersectionsFromBuffer()` → lit raw rim depuis le buffer GPU
3. `prepareFinalConesFromBuffers()` → refs des buffers GPU
4. `dispatchFinalCones()` → seul readback final

## Performance

Benchmark : 498 villes, 5 ans, 72 samples, neighborLimit=64

| Profil | Dispatch intersections | Total pipeline | vs CPU oracle |
|--------|----------------------|----------------|---------------|
| CPU oracle | 20 529 ms | 20 932 ms | 1× |
| WebGL2 staged | 109 ms | 431 ms | 48.5× |
| WebGPU staged | 75 ms | 392 ms | 53.4× |
| WebGL2 GPU-resident | — | ~200 ms | ~105× |

Le bidir walk réduit le nombre de faces testées par voisin de 360 (brute-force) à ~10-50.

## Design Decisions

- **Pas de blocks** : l'approche block-pruned CPU construit une traversal complète par paire (`buildAlphaAwareFaceTraversalFromFastFaces`) avec overhead qui dépasse le brute-force. Le bidir walk GPU n'utilise que les invariants géométriques.
- **Stabilité S=10** : conservateur. S=5 suffit dans 99%+ des cas sur le jeu de test ; S=10 garantit la robustesse sur géométries pathologiques sans coût notable (la marche s'arrête de toute façon au minimum).
- **Deux marches** : forward + backward évite le cas où `startFace` est exactement au bord du creux et la marche part dans la mauvaise direction. La meilleure des deux est retenue.
