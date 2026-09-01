# Référence des Formules Scientifiques — Cônes et Courbes

## 1. Introduction

Ce document recense toutes les formules scientifiques du pipeline de rendu
géographique temps-espace (cônes dynamiques et courbes de transport). Chaque
formule est qualifiée par:

- **Symbole mathématique** et **nom**
- **Type** (scalaire, vecteur, tableau)
- **Unité** (radians, mètres, m/s, etc.)
- **Grandeur représentée** (description physique/géométrique)
- **Plage de valeurs** significative
- **Localisation dans le code** (fichier:ligne)
- **Source de vérité** et statut de conformité

### Sources de vérité

| Source | Référence |
|--------|-----------|
| Article scientifique | L'Hostis, A.; Abdou, F. *What is the Shape of Geographical Time-Space? A Three-Dimensional Model Made of Curves and Cones.* ISPRS Int. J. Geo-Inf. 2021, 10, 340. DOI:10.3390/ijgi10050340 |
| Documentation interne | `docs/domain/scientific-model-alpha-and-dynamic-cones.md` |
| Littérature classique | Snyder, J.P. *Map Projections—A Working Manual.* USGS Professional Paper 1395, 1987 |
| Algorithmes | Möller, T.; Trumbore, B. *Fast, Minimum Storage Ray-Triangle Intersection.* JGT 1997 |

---

## 2. Formules des Cônes

### 2.1 Angle Alpha — Relation Vitesse-Pente

La pente du cône exprime le rapport entre la vitesse maximale disponible et
la vitesse terrestre locale.

```
α = atan(√((Vmax / Vamb)² − 1))
```

**Variables:**

| Symbole | Type | Unité | Grandeur | Plage |
|---------|------|-------|----------|-------|
| `α` (alpha) | scalaire | radians | angle de pente du cône (plus α est grand, plus la surface est pentue, donc la vitesse locale est lente) | `[0, π/2]` |
| `Vmax` | scalaire | m/s | vitesse maximale disponible parmi tous les modes actifs cette année | `> 0` |
| `Vamb` (ambientSpeed) | scalaire | m/s | vitesse terrestre locale représentée par la surface du cône | `(0, Vmax]` |

**Relations équivalentes:**

```
cos(α) = Vamb / Vmax
Vmax / Vamb = 1 / cos(α)
```

**Propriété fondamentale:**

```
Vamb_A > Vamb_B  ⟹  α_A < α_B
```

**Code:** `src/lib/domain/dataset/scientific-precompute-math.ts:5-14`
**Conformité:** ✅ Identique à la formule implicite du paper §3.

### 2.2 RoadAlpha — Pente par Défaut

```
roadAlpha = α(Vmax, Vroad)
```

`Vroad` est la vitesse terrestre de base (transport routier). Tout mode
terrestre plus lent que `Vroad` est clampé à `Vroad` avant calcul.

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `roadAlpha` | scalaire | radians | pente par défaut utilisée quand aucune liaison terrestre rapide n'influence la direction |
| `Vroad` | scalaire | m/s | vitesse du mode Road (borne inférieure scientifique) |

**Code:** `docs/domain/scientific-model-alpha-and-dynamic-cones.md:90-94`
**Conformité:** ✅ Le papier fixe Road comme borne inférieure.

### 2.3 Interpolation Directionnelle — selectConeAlpha

Pour chaque couple (ville, azimut échantillonné), la pente α est interpolée
circulairement entre les influences des liaisons terrestres voisines.

**Algorithme:**

1. Trouver circulairement le lien immédiatement inférieur (inf) et supérieur (sup)
   en azimut autour de la direction courante.
2. Si un côté dépasse `attenuationRadians`, le remplacer par `roadAlpha`.
3. Interpoler avec smoothstep:

```
τ = clamp((θ − θ_inf) / (θ_sup − θ_inf), 0, 1)
α = α_inf + smoothstep(τ) × (α_sup − α_inf)
```

**smoothstep (Hermite):**

```
smoothstep(t) = t² × (3 − 2t)
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `θ` (theta) | scalaire | radians | azimut de l'échantillon courant |
| `θ_inf`, `θ_sup` | scalaire | radians | azimuts des liaisons inférieure et supérieure |
| `α_inf`, `α_sup` | scalaire | radians | alphas des liaisons inférieure et supérieure |
| `attenuationRadians` | scalaire | radians | rayon d'atténuation au-delà duquel on revient à roadAlpha |
| `τ` (tau) | scalaire | sans unité | paramètre d'interpolation normalisé `[0, 1]` |
| `smoothstep` | fonction | sans unité | interpolation de Hermite (dérivée nulle aux bornes) |

**Tie-break:** si plusieurs destinations partagent le même azimut (tolérance
float32), on retient le minimum alpha (vitesse la plus élevée).

**Code:** `src/lib/compute/kernels/raw-cones/webgpu.wgsl:55-105` (GPU),
`src/lib/domain/topology/dynamic-town/lookups.ts:72-127` (CPU)
**Conformité:** ✅ Reprend l'intention du shader historique `rawCones.frag`.

### 2.4 Géométrie du Cône Brut — Pass A (raw-cones)

Chaque rayon (ville × azimut) produit un point rim dans le repère local NED,
puis transformé en ECEF.

**Repère local NED (North-East-Down):**

```
north_x = L × cos(α) × cos(θ)
north_y = L × cos(α) × sin(θ)
north_z = L × sin(α)
```

où `L = coneLengthMeters` (longueur oblique du cône).

**Transformation vers ECEF:**

```
rim_ecef = N × north_x + E × north_y + D × north_z + summit
```

où `N, E, D` sont les colonnes de la matrice `cityNed2EcefMatrices` et
`summit` est la position ECEF de la ville (colonne de translation).

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `L` (coneLengthMeters) | scalaire | mètres | longueur oblique maximale du cône |
| `α` | scalaire | radians | angle de pente (section 2.1) |
| `θ` (theta) | scalaire | radians | azimut échantillonné `θ = i × 2π / N` |
| `N, E, D` | vecteur ℝ³ | sans unité (directions unitaires) | axes du repère local NED de la ville |
| `summit` | vecteur ℝ³ | mètres ECEF | position de la ville sur la sphère |
| `rim_ecef` | vecteur ℝ³ | mètres ECEF | point du bord du cône |

**Code:** `src/lib/compute/kernels/raw-cones/webgpu.wgsl:42-53,130-137`,
`src/lib/compute/reference/fused-cones-reference.ts:146-187`
**Conformité:** ✅ Le paper §4: "relief = f(vitesse)".

### 2.5 Sélection d'Azimut — sampleAzimuthRadiansF32

Les azimuts sont échantillonnés uniformément sur [0, 2π):

```
θ_i = f32(f32(f32(i) × 2π) / f32(N))
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `i` | entier | sans unité | index de l'échantillon `[0, N)` |
| `N` (azimuthSampleCount) | entier | sans unité | nombre total d'échantillons angulaires |
| `θ_i` | scalaire | radians | azimut du i-ème échantillon |

**Code:** `src/lib/domain/topology/dynamic-town/lookups.ts:28-30`
**Conformité:** ✅ Quantification angulaire uniforme standard.

---

## 3. Formules des Courbes

### 3.1 Points de Contrôle Bézier [A, P, Q, B]

Les courbes reliant deux villes utilisent une Bézier cubique dont les points
de contrôle sont calculés à partir des positions des villes sur la sphère.

**Construction:**

```
A  = sphericalToCartesian(lon_orig, lat_orig, R)     // ville origine
B  = sphericalToCartesian(lon_dest, lat_dest, R)     // ville destination
M  = midpointOnSphere(A, B)                           // milieu du grand cercle
P  = midpointOnSphere(A, M)                           // 1/4 du grand cercle
Q  = midpointOnSphere(M, B)                           // 3/4 du grand cercle
```

**midpointOnSphere:**

```
midpointOnSphere(L, R) = normalize(L + R) × R_earth
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `A` | vecteur ℝ³ | mètres ECEF | position ville origine (sur la sphère, `\|A\| = R`) |
| `B` | vecteur ℝ³ | mètres ECEF | position ville destination (sur la sphère, `\|B\| = R`) |
| `M` | vecteur ℝ³ | mètres ECEF | milieu géodésique entre A et B (sur la sphère) |
| `P` | vecteur ℝ³ | mètres ECEF | point de contrôle intermédiaire 1 (1/4 du grand cercle) |
| `Q` | vecteur ℝ³ | mètres ECEF | point de contrôle intermédiaire 2 (3/4 du grand cercle) |
| `R` (R_earth) | scalaire | mètres | rayon terrestre moyen = 6 371 000 |

**Observation:** les 4 points de contrôle sont **à la surface de la sphère**
(`\|A\| = \|B\| = \|M\| = \|P\| = \|Q\| = R`). La courbe Bézier dépasse
naturellement la sphère car l'interpolation linéaire en espace cartésien 3D
 produit une courbe qui s'éloigne de la surface sphérique.

**Code:** `src/lib/compute/backends/curve-compute-backend.ts:37-149`,
`src/lib/domain/topology/curve-invariants/curve-invariant-atlas.ts:7-88`
**Conformité:** ✅ Paper: "courbes au lieu de segments brisés".

### 3.2 Équation Paramétrique Bézier

```
B(t) = (1−t)³ × A + 3(1−t)²t × P + 3(1−t)t² × Q + t³ × B
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `t` | scalaire | sans unité | paramètre `[0, 1]`, 0 → origine, 1 → destination |
| `B(t)` | vecteur ℝ³ | mètres ECEF | point de la courbe au paramètre t |

**Code:** `src/lib/compute/kernels/final-curves/webgpu.wgsl:20-22`
**Conformité:** ✅ Bézier cubique standard.

### 3.3 Dérivée de la Courbe (vitesse tangent)

```
B'(t) = 3(1−t)² × (A − P) + 6(1−t)t × (P − Q) + 3t² × (Q − B)
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `B'(t)` | vecteur ℝ³ | mètres | vecteur tangent à la courbe en t (non normalisé) |

### 3.4 Longueur Théorique d'Arc Bézier

La longueur d'une courbe de Bézier cubique n'a **pas de forme close**.
Elle est définie par l'intégrale:

```
L = ∫₀¹ ‖B'(t)‖ dt
  = ∫₀¹ ‖3(1−t)²(A−P) + 6(1−t)t(P−Q) + 3t²(Q−B)‖ dt
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `L` | scalaire | mètres | longueur d'arc totale de la courbe |

**Évaluation numérique** (Gauss-Legendre à N points):

```
L ≈ (1/2) × Σᵢ wᵢ × ‖B'((tᵢ + 1)/2)‖
```

où `wᵢ` et `tᵢ` sont les poids et nœuds de la quadrature de Gauss-Legendre
sur [-1, 1], transformés sur [0, 1].

**⚠️ État du code:** cette intégrale n'est **pas implémentée** dans le code
actuel. Voir section 3.6 pour l'écart identifié.

### 3.5 Grandeur Theta — Distance Angulaire

```
θ = acos(clamp(dot(normalize(A), normalize(B)), −1, 1))
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `θ` (theta) | scalaire | radians | distance angulaire grand cercle entre deux villes |
| `normalize(A)` | vecteur ℝ³ | sans unité | position unitaire de la ville origine |
| `normalize(B)` | vecteur ℝ³ | sans unité | position unitaire de la ville destination |

**Distance géodésique en mètres:**

```
d = θ × R_earth
```

**Code:** `src/lib/domain/topology/static-town/pair-metrics.ts:44-45`
**Conformité:** ✅ Formule classique de distance sphérique.

### 3.6 Vitesse Modelisée et speedRatio

**Vitesse modelisée (`Vmodel`):**

```
Terrestre:   Vmodel = Vmode
Aérien < 2000 km:  Vmodel = R_earth_km × θ × Vmode / 2000
Aérien ≥ 2000 km:  Vmodel = Vmode
```

**speedRatio:**

```
speedRatio = (Vmax × θ) / (2 × Vmodel)
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `Vmodel` | scalaire | km/h | vitesse modelisée du mode de transport |
| `Vmode` | scalaire | km/h | vitesse nominale du mode de transport |
| `Vmax` | scalaire | m/s | vitesse maximale disponible cette année |
| `θ` | scalaire | radians | distance angulaire grand cercle |
| `speedRatio` | scalaire | sans unité | rapport entre la distance temps-espace et la distance géodésique |

**Interprétation:** `speedRatio > 1` signifie que le temps de parcours est
supérieur à celui d'un trajet à `Vmax`. La courbe est visuellement plus
longue que le grand cercle pour refléter cette lenteur.

**Code:** `src/lib/domain/topology/yearly-edge-samples.ts:123,238`,
`docs/domain/final-curves-flow.md:44`
**Conformité:** ✅ Paper: "longer length than the geodesic, in order to account for a slower speed."

### 3.7 Modulation Visuelle en Sortie Shader

```
output_pos = projected × (1 + (speedRatio − 1) × roadFactor)
```

où:

```
roadFactor = clamp(roadAlpha / (π/2), 0, 1)
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `projected` | vecteur ℝ³ | coordonnées écran | position projetée de la courbe |
| `roadFactor` | scalaire | sans unité | facteur d'atténuation basé sur la pente road `[0, 1]` |
| `roadAlpha` | scalaire | radians | pente par défaut (section 2.2) |

**Code:** `src/lib/compute/kernels/final-curves/webgpu.wgsl:67`
**Conformité:** ⚠️ Modulation visuelle, pas ajustement géométrique.
Voir section 3.8.

### 3.8 ⚠️ Écart Identifié : Longueur vs Modulation Visuelle

**Intention du paper (L'Hostis & Abdou 2021):**

> "Slower, short range flights are represented as curved lines above the
> earth surface with longer length than the geodesic, in order to account
> for a slower speed."

Le papier implique une relation directe entre la **longueur géométrique** de
la courbe et la vitesse du transport: courbe plus lente = plus longue.

**Implémentation actuelle:**

| Aspect | Paper | Code actuel | Écart |
|--------|-------|-------------|-------|
| Points de contrôle | Devraient être ajustés en hauteur pour atteindre une longueur cible | Tous à la surface de la sphère (R = 6 371 km) | ⚠️ |
| Longueur d'arc | Devrait être calculée (intégrale Bézier) | Non calculée | ⚠️ |
| Relation longueur-vitesse | Géométrique (la courbe est physiquement plus longue) | Visuelle (modulation en sortie shader via `speedRatio`) | ⚠️ |
| Dépassement sphère | La courbe doit être "above the earth surface" | Naturel (Bézier cartésien dépasse la sphère) | ✅ |

**Conséquence:** la longueur visuelle de la courbe dépend de la projection
cartographique et du facteur `roadFactor`, pas de la géométrie Bézier elle-même.

### 3.9 Proposition de Réconciliation

Pour aligner le code avec l'intention du papier, une réconciliation en 3 étapes
est proposée:

#### Étape 1 : Fonction de longueur d'arc Bézier (intégration numérique)

```typescript
function bezierArcLength(
  A: [number, number, number],  // point origine (m ECEF)
  P: [number, number, number],  // point de contrôle 1 (m ECEF)
  Q: [number, number, number],  // point de contrôle 2 (m ECEF)
  B: [number, number, number],  // point destination (m ECEF)
  segments: number = 32,         // nombre de segments pour Gauss-Legendre
): number {
  // Dérivée B'(t) = 3(1-t)²(A-P) + 6(1-t)t(P-Q) + 3t²(Q-B)
  // Intégration Gauss-Legendre à `segments` points sur [0, 1]
  let length = 0;
  for (const { t, w } of gaussLegendreNodes(segments)) {
    const u = (t + 1) / 2; // transform [-1,1] → [0,1]
    const dt = 0.5;        // jacobien de la transformation
    const bt = bezierDerivative(A, P, Q, B, u);
    length += w * norm(bt) * dt;
  }
  return length;
}
```

#### Étape 2 : Ajustement de hauteur des points de contrôle

La longueur cible est:

```
L_target = θ × R × speedRatio
```

On élève P et Q uniformément de `h` au-dessus de la sphère:

```
P' = normalize(P) × (R + h)
Q' = normalize(Q) × (R + h)
```

Recherche binaire sur `h ∈ [0, h_max]` pour que:

```
L(bezierArcLength(A, P', Q', B)) ≈ L_target
```

avec `h_max = θ × R × (speedRatio − 1)` (hauteur maximale pour atteindre la
longueur cible sans dépasser la linéarité).

#### Étape 3 : Impact sur le pipeline

| Composant | Impact |
|-----------|--------|
| `buildCompactCurveControls` | Ajouter calcul de `h` et élever P, Q |
| `speedRatio` en sortie shader | Peut être simplifié (plus besoin de modulation visuelle) |
| Longueur visuelle | Exactement cohérente avec le modèle scientifique |
| Performance | Intégrale Bézier ~0.1ms par courbe (précalcul, pas au runtime) |
| Rétrocompatibilité | Les courbes existantes changeraient de forme (hauteur) |

**Fichiers impactés:**
- `src/lib/compute/backends/curve-compute-backend.ts` (construction P, Q)
- `src/lib/domain/topology/curve-invariants/curve-invariant-atlas.ts` (construction)
- `src/lib/domain/topology/yearly-edge-samples.ts` (construction annuelle)
- `src/lib/compute/kernels/final-curves/webgpu.wgsl` (sortie shader)

---

## 4. Intersection Rayon-Triangle — Möller–Trumbore (tCones)

### 4.1 Algorithme

Chaque rayon (ville origine → bord du cône) est testé contre les triangles
constituant les cônes des villes voisines. L'algorithme Möller–Trumbore
double-face calcule l'intersection rayon-triangle.

**Entrées du test:**

```
ray_origin    = summit_origine         (vecteur ℝ³, m ECEF)
ray_direction = normalize(rim − summit) (vecteur ℝ³, unitaire)
vertex0       = summit_voisin          (vecteur ℝ³, m ECEF)
vertex1       = rim_voisin[i]          (vecteur ℝ³, m ECEF)
vertex2       = rim_voisin[(i+1)%N]    (vecteur ℝ³, m ECEF)
```

**Calcul:**

```
edge1 = vertex1 − vertex0
edge2 = vertex2 − vertex0
p     = cross(ray_direction, edge2)
det   = dot(edge1, p)
```

Si `|det| ≤ ε` (ε = 10⁻⁷), le rayon est parallèle au triangle → pas
d'intersection.

```
inv_det   = 1 / det
translated = ray_origin − vertex0
u         = dot(translated, p) × inv_det
```

Si `u < 0` ou `u > 1` → pas d'intersection.

```
q     = cross(translated, edge1)
v     = dot(ray_direction, q) × inv_det
```

Si `v < 0` ou `u + v > 1` → pas d'intersection.

```
distance = dot(edge2, q) × inv_det
```

Si `distance > ε_origine` (10⁻⁵ m) et `distance ≤ maxDistance` →
intersection acceptée.

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `edge1`, `edge2` | vecteur ℝ³ | mètres | arêtes du triangle |
| `p` | vecteur ℝ³ | sans unité | cross(D, edge2) |
| `det` | scalaire | m² | déterminant (orientation du triangle) |
| `u`, `v` | scalaire | sans unité | coordonnées barycentriques |
| `distance` | scalaire | mètres | distance le long du rayon jusqu'au point d'intersection |
| `ε` (RAY_TRIANGLE_DETERMINANT_EPSILON) | scalaire | m² | seuil de parallélisme = 10⁻⁷ |
| `ε_origine` (RAY_ORIGIN_EPSILON) | scalaire | mètres | seuil d'éloignement minimum = 10⁻⁵ |

**Code:** `src/lib/compute/kernels/cone-intersections/webgpu.wgsl:46-80`,
`src/lib/compute/reference/fused-cones-reference.ts:227-264`
**Conformité:** ✅ Möller & Trumbore 1997, implémentation standard.

### 4.2 Marche Exhaustive (Mode 1)

Pour chaque rayon, on teste tous les triangles de toutes les villes voisines:

```
best_distance = raw_distance  (distance au bord non restreint du cône)
pour chaque voisin V de la ville origine:
    pour chaque face fi ∈ [0, N):
        d = intersect_ray_triangle(ray, summit_V, rim_V[fi], rim_V[(fi+1)%N], best_distance)
        si d > 0 et d < best_distance:
            best_distance = d
            best_face = fi
tCones = best_distance
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `raw_distance` | scalaire | mètres | longueur du rayon non restreint (distance au bord brut) |
| `best_distance` | scalaire | mètres | distance minimale d'intersection trouvée |
| `tCones` | scalaire | mètres | scalaire d'intersection conique (= best_distance) |
| `N` (azimuthSampleCount) | entier | sans unité | nombre de faces par cône |
| `V` (voisin) | entier | sans unité | index de la ville voisine |

**Code:** `src/lib/compute/kernels/cone-intersections/webgpu.wgsl:120-164`
**Conformité:** ✅ Paper: "cones to describe the terrestrial surface" — les cônes
se coupent mutuellement.

---

## 5. tPays — Intersection Grand Cercle × Contour Pays

### 5.1 Normale du Grand Cercle

Un rayon partant de la ville avec un azimut donné définit un plan passant
par le centre de la Terre. La normale de ce plan est:

```
N_gc = cross(n, cos(bearing) × north + sin(bearing) × east)
N_gc = normalize(N_gc)
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `n` | vecteur ℝ³ unitaire | sans unité | position unitaire de la ville (normalisée) |
| `bearing` | scalaire | radians | azimut du rayon `[0, 2π)` |
| `north` | vecteur ℝ³ unitaire | sans unité | direction nord local |
| `east` | vecteur ℝ³ unitaire | sans unité | direction est local |
| `N_gc` | vecteur ℝ³ unitaire | sans unité | normale du plan du grand cercle |

**Code:** `src/lib/compute/kernels/country-ray-cast/webgpu.wgsl:35-47`
**Conformité:** ✅ Géodésique standard.

### 5.2 Intersection Droite-NVector

Chaque arête du contour pays (segment entre deux n-vectors A et B) est testée
contre le plan du grand cercle:

```
k = −dot(A, N_gc) / dot(B − A, N_gc)
```

Si `k ∈ [0, 1]`, l'intersection est sur le segment:

```
intersect = normalize(A + k × (B − A))
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `A`, `B` | vecteur ℝ³ unitaire | sans unité | n-vectors des extrémités de l'arête pays |
| `k` | scalaire | sans unité | paramètre de l'intersection sur le segment `[0, 1]` |
| `intersect` | vecteur ℝ³ unitaire | sans unité | point d'intersection sur la sphère |

**Code:** `src/lib/compute/kernels/country-ray-cast/webgpu.wgsl:101-126`
**Conformité:** ✅ Great circle vs edge segment — algorithme classique.

### 5.3 Distance Angulaire

```
ndistance(a, b) = acos(clamp(dot(a, b), −1, 1))
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `a`, `b` | vecteur ℝ³ unitaire | sans unité | deux points sur la sphère |
| `ndistance` | scalaire | radians | distance angulaire (arc-length sur sphère unitaire) |

**Code:** `src/lib/compute/kernels/country-ray-cast/webgpu.wgsl:49-51`
**Conformité:** ✅ Formule classique.

### 5.4 Conversion en Mètres

```
tPays = min_distance_radians × R_earth
```

Si aucun contour n'est traversé: `tPays = +∞` (sentinel: `1/0`).

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `min_distance_radians` | scalaire | radians | distance minimale angulaire vers un contour pays |
| `tPays` | scalaire | mètres | distance minimale vers un contour pays en mètres |
| `R_earth` | scalaire | mètres | rayon terrestre = 6 371 000 |

**Code:** `src/lib/compute/kernels/country-ray-cast/webgpu.wgsl:133`
**Conformité:** ✅ Conversion angulaire → linéaire standard.

---

## 6. Restriction Effective (final-cones)

### 6.1 Calcul de la Longueur Effective

Le cône final peut être restreint par les intersections coniques (tCones)
et/ou les frontières nationales (tPays), selon le mode de restriction:

```
Mode 0 (raw):       t_effectif = t_raw
Mode 1 (cones):     t_effectif = min(t_raw, tCones)
Mode 2 (pays):      t_effectif = min(t_raw, tPays)
Mode 3 (both):      t_effectif = min(t_raw, tPays, tCones)
```

### 6.2 Rim Final

```
final_rim = summit + normalize(rim − summit) × t_effectif
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `t_raw` | scalaire | mètres | longueur du rayon non restreint (`length(rim − summit)`) |
| `tCones` | scalaire | mètres | distance d'intersection conique (section 4) |
| `tPays` | scalaire | mètres | distance d'intersection pays (section 5) |
| `t_effectif` | scalaire | mètres | longueur effective du rayon après restriction |
| `restrictionMode` | entier | sans unité | mode de restriction `{0, 1, 2, 3}` |
| `final_rim` | vecteur ℝ³ | mètres ECEF | point final du bord du cône restreint |

**Code:** `src/lib/compute/kernels/final-cones/webgpu.wgsl:65-85`
**Conformité:** ✅ Paper: cônes + frontières comme limites.

---

## 7. Projections Cartographiques

Les positions ECEF sont converties en coordonnées géodésiques, puis projetées
selon la projection sélectionnée. La transition entre deux projections est
une interpolation linéaire.

### 7.1 ECEF vers Géodésique

```
longitude = atan2(y, x)
latitude  = asin(clamp(z / radius, −1, 1))
hauteur   = radius − R_earth
```

où `radius = ‖(x, y, z)‖`.

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:154-162`

### 7.2 Equirectangular

```
x = (lon − λ₀) × cos(φ₀) × R_globe
y = (φ − φ₀) × R_globe
z = (h − h_ref) / R_earth × R_globe × zzCoeff
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `λ₀` (referenceLongitude) | scalaire | radians | longitude de référence de la projection |
| `φ₀` (referenceLatitude) | scalaire | radians | latitude de référence |
| `R_globe` | scalaire | mètres | rayon du globe d'affichage |
| `zzCoeff` | scalaire | sans unité | coefficient de compression verticale |

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:21-27`
**Référence:** Snyder 1987, Plate Carrée.

### 7.3 Mercator

```
x = (lon − λ₀) × R_globe
y = ln(tan(π/4 + φ/2)) × R_globe
z = h / R_earth × R_globe × zzCoeff
```

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:29-35`
**Référence:** Standard Mercator.

### 7.4 Winkel Tripel

```
α = acos(cos(φ) × cos(Δlon/2))
sinc(α) = sin(α) / α   (si α ≈ 0, sinc = 1)
x = ((Δlon × cos(φ₀) + 2 × cos(φ) × sin(Δlon/2) / sinc(α)) × R_globe) / 2
y = ((φ − φ₀) + sin(φ) / sinc(α)) × R_globe / 2
z = (h − h_ref) / R_earth × R_globe × zzCoeff
```

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:37-47`
**Référence:** Winkel 1921, Snyder p.234.

### 7.5 Eckert VI (itératif)

Constante: `C = 2.26750802723822639138`

Itération (40 passes):

```
θ₀ = φ₀  (latitude de référence)
θ_{n+1} = θ_n − (θ_n + sin(θ_n) − 2.5707963267948966 × sin(φ)) / (1 + cos(θ_n))
```

Projection:

```
x = (Δlon × (1 + cos(θ)) / C) × R_globe
y = (2 × θ / C) × R_globe
z = (h − h_ref) / R_earth × R_globe × zzCoeff
```

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:49-60`
**Référence:** Eckert 1906, Snyder p.197.

### 7.6 Van der Grinten I

```
θ = asin(|2φ / π|)
A = 0.5 × |π / Δlon − Δlon / π|
G = cos(θ) / (cos(θ) + sin(θ) − 1)
P = G × (2/sin(θ) − 1)
Q = A² + G
```

Si `Δlon ≈ 0` ou `θ ≈ π/2`:

```
y = sign(φ) × π × R_globe × tan(θ/2)
```

Si `φ ≈ 0`:

```
x = Δlon × R_globe
```

Sinon:

```
x = sign(Δlon) × π × R_globe / (P² + A²) × (A × (G − P²) + √(max(0, A²(G−P²)² − (P²+A²)(G²−P²))))
y = sign(φ) × π × R_globe / (P² + A²) × |P × Q − A × √(max(0, (A²+1)(P²+A²) − Q²))|
```

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:62-87`
**Référence:** Snyder 1987, p.172.

### 7.7 Conique Équidistante

```
n = (cos(φ₁) − cos(φ₂)) / (φ₂ − φ₁)
G = cos(φ₁) / n + φ₁
ρ₀ = G − φ₀
θ_proj = n × Δlon
ρ = G − φ
x = ρ × sin(θ_proj) × R_globe
y = (ρ₀ − ρ × cos(θ_proj)) × R_globe
z = (h − h_ref) / R_earth × R_globe × zzCoeff
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `φ₁`, `φ₂` | scalaire | radians | parallèles standards |
| `ρ₀` | scalaire | sans unité | distance du sommet au parallèle de référence |
| `θ_proj` | scalaire | radians | angle conique |

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:89-101`
**Référence:** Standard conique (Snyder p.104).

### 7.8 Transition entre Projections

```
output = mix(projected_init, projected_end, percent / 100)
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `percent` | scalaire | % | pourcentage de transition `[0, 100]` |
| `projected_init` | vecteur ℝ³ | coordonnées écran | résultat de la projection initiale |
| `projected_end` | vecteur ℝ³ | coordonnées écran | résultat de la projection finale |

**Code:** `src/lib/compute/kernels/shared/projection/webgpu.wgsl:151`
**Conformité:** ✅ Interpolation linéaire standard.

---

## 8. Matrice NED→ECEF (static-town)

### 8.1 Position Ville (Sommet)

```
summit = R × [cos(lat) × cos(lon), sin(lat), cos(lat) × sin(lon)]
```

### 8.2 Axes NED Locaux

```
north = normalize(−sin(lat) × cos(lon), −sin(lat) × sin(lon), cos(lat))
east  = normalize(−sin(lon), cos(lon), 0)
down  = normalize(−cos(lat) × cos(lon), −cos(lat) × sin(lon), −sin(lat))
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `lon` | scalaire | radians | longitude de la ville |
| `lat` | scalaire | radians | latitude de la ville |
| `R` | scalaire | mètres | rayon terrestre = 6 371 000 |
| `north`, `east`, `down` | vecteur ℝ³ unitaire | sans unité | axes du repère local NED |
| `summit` | vecteur ℝ³ | mètres ECEF | position de la ville |

**Matrice complète (4×4, colonnes):**

```
cityMatrices[cityIndex] = [north.xyz, 0,  east.xyz, 0,  down.xyz, 0,  summit.xyz, 1]
```

**Code:** `src/lib/compute/kernels/static-town/webgpu.wgsl:9-46`
**Conformité:** ✅ Repère NED standard en géodésie.

---

## 9. Azimuth Forward/Reverse (cone-intersections)

### 9.1 Forward Azimuth

```
forwardAz = atan2(sin(Δlon) × cos(φ₂), cos(φ₁) × sin(φ₂) − sin(φ₁) × cos(φ₂) × cos(Δlon))
```

Si `forwardAz < 0`: `forwardAz += 2π`

### 9.2 Reverse Azimuth

```
reverseAz = atan2(sin(−Δlon) × cos(φ₁), cos(φ₂) × sin(φ₁) − sin(φ₂) × cos(φ₁) × cos(−Δlon))
```

Si `reverseAz < 0`: `reverseAz += 2π`

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `φ₁`, `φ₂` | scalaire | radians | latitudes des deux villes |
| `Δlon = lon₂ − lon₁` | scalaire | radians | différence de longitude |
| `forwardAz` | scalaire | radians | azimut direct (origine → destination) `[0, 2π)` |
| `reverseAz` | scalaire | radians | azimut inverse (destination → origine) `[0, 2π)` |

**Code:** `src/lib/compute/kernels/cone-intersections/webgpu.wgsl:100-118`
**Référence:** Vincenty 1975 / formule sphérique standard.

---

## 10. Validation Croisée

| # | Formule | Paper L'Hostis 2021 | Code | Littérature classique | Statut |
|---|---------|---------------------|------|----------------------|--------|
| 2.1 | `α = atan(√((Vmax/Vamb)²−1))` | §3 (implicite) | `scientific-precompute-math.ts:5` | — | ✅ |
| 2.3 | smoothstep interpolation | §4 (annexe) | `webgpu.wgsl:55-105` | Hermite standard | ✅ |
| 2.4 | NED → ECEF | §4 | `webgpu.wgsl:130-137` | Standard géodésie | ✅ |
| 3.1 | Bézier [A,P,Q,B] | "courbes au lieu de segments" | `curve-compute-backend.ts:122-149` | Bézier standard | ✅ |
| 3.2 | `B(t) = (1-t)³A + ...` | — | `final-curves/webgpu.wgsl:20-22` | Bézier 1962 | ✅ |
| 3.4 | θ = acos(dot(u,v)) | — | `pair-metrics.ts:44-45` | Distance sphérique | ✅ |
| 3.6 | `speedRatio = Vmax×θ/(2×Vmodel)` | §3 (vitesse modelisée) | `yearly-edge-samples.ts:123` | — | ✅ |
| 3.8 | Longueur vs modulation | "longer length" | modulation visuelle | — | ⚠️ écart |
| 4.1 | Möller–Trumbore | — | `cone-intersections/webgpu.wgsl:46-80` | Möller 1997 | ✅ |
| 5.1 | Grand cercle normal | — | `country-ray-cast/webgpu.wgsl:35-47` | Géodésique | ✅ |
| 5.3 | ndistance = acos(dot) | — | `country-ray-cast/webgpu.wgsl:49-51` | Classique | ✅ |
| 7.2 | Equirectangular | — | `shared/projection/webgpu.wgsl:21-27` | Snyder 1987 | ✅ |
| 7.3 | Mercator | — | `shared/projection/webgpu.wgsl:29-35` | Standard | ✅ |
| 7.4 | Winkel Tripel | — | `shared/projection/webgpu.wgsl:37-47` | Winkel 1921 | ✅ |
| 7.5 | Eckert VI | — | `shared/projection/webgpu.wgsl:49-60` | Eckert 1906 | ✅ |
| 7.6 | Van der Grinten I | — | `shared/projection/webgpu.wgsl:62-87` | Snyder 1987 | ✅ |
| 7.7 | Conique équidistante | — | `shared/projection/webgpu.wgsl:89-101` | Snyder p.104 | ✅ |
| 8.1-8.4 | NED local frame | — | `static-town/webgpu.wgsl:9-28` | Standard | ✅ |
| 9.1-9.2 | Forward/reverse azimuth | — | `cone-intersections/webgpu.wgsl:100-118` | Vincenty 1975 | ✅ |

### Résumé des écarts

| Écart | Description | Impact | Priorité |
|-------|-------------|--------|----------|
| **Longueur Bézier** | Pas de calcul de longueur d'arc, pas d'ajustement de hauteur | Les courbes n'ont pas de longueur géométrique cohérente avec `speedRatio` | Moyenne (impact visuel uniquement) |
| **Modulation visuelle** | `speedRatio` agit en sortie shader, pas en entrée géométrique | La "longueur plus longue" est une approximation visuelle | Faible (résultat visuel acceptable) |

### Recommandation

Implémenter la réconciliation proposée en section 3.9 pour aligner le code
avec l'intention scientifique du paper. Cela nécessite:

1. Une fonction `bezierArcLength` (intégration Gauss-Legendre, précalcul)
2. Un ajustement de hauteur de P et Q via recherche binaire
3. Une mise à jour de `buildCompactCurveControls` et du shader `final-curves`

Cela ne change pas le comportement existant par défaut — c'est une amélioration
optionnelle qui peut être activée par un flag.
