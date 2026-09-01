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
| Documentation interne | Présent document — section 11 « Modèle Scientifique et Contrats » |
| Littérature classique | Snyder, J.P. *Map Projections—A Working Manual.* USGS Professional Paper 1395, 1987 |
| Algorithmes | Möller, T.; Trumbore, B. *Fast, Minimum Storage Ray-Triangle Intersection.* JGT 1997 |

### Règle « ECEF-first »

Par convention, **tous les calculs géométriques du pipeline sont produits depuis
l'espace ECEF** (Earth-Centered, Earth-Fixed, en mètres). La seule exception est
la **matrice de passage NED→ECEF** (section 2.4 / 8) qui convertit les axes
locaux d'une ville vers l'ECEF. En conséquence :

- Les positions des villes qui alimentent les calculs (ex. points de contrôle des
  courbes, section 3.1) sont lues **directement depuis les données vectorielles**
  — plus précisément les colonnes de translation des matrices `cityNed2EcefMatrices`
  — et **non** dérivées des coordonnées géodésiques lon/lat.
- Les fonctions `readCityPositionEcef` (ECEF) sont la source de vérité vectorielle;
  les conversions `sphericalToCartesian(lon, lat)` ne servent que de repli
  (fallback) lorsqu'aucune matrice n'est disponible (ex. certains chemins de test).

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

**Code:** section 11.6 « Loi Directionnelle Retenue Pour Le Cône Complexe » (référence contractuelle)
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
v_ned = ( L × cos(α) × cos(θ),
          L × cos(α) × sin(θ),
          L × sin(α) )
```

où `L = coneLengthMeters` (longueur oblique du cône).

**Transformation vers ECEF — produit matriciel 4×4:**

La matrice `cityNed2EcefMatrices` est une matrice 4×4 au format colonne-major
(3 colonnes d'axes + 1 colonne de translation). La position du sommet ECF est
la colonne de translation. La transformation du point local vers ECEF se fait
directement par :

```
rim_ecef = M_ned2ecef × (v_ned.x, v_ned.y, v_ned.z, 1)
```

soit, en coordonnées homogènes :

```
┌ north.x  east.x  down.x  summit.x ┐   ┌ v_ned.x ┐   ┌ rim_ecef.x ┐
│ north.y  east.y  down.y  summit.y │ × │ v_ned.y │ = │ rim_ecef.y │
│ north.z  east.z  down.z  summit.z │   │ v_ned.z │   │ rim_ecef.z │
└    0        0       0       1     ┘   └    1    ┘   └     1      ┘
```

Le code GPU actuel construit la matrice à partir des 4 colonnes (layout
colonne-major) puis applique le produit matriciel nativement. En WGSL
(`webgpu.wgsl:130-138`) :

```
let M = mat4x4<f32>(city_matrices[base+0],   // colonne N
                    city_matrices[base+1],   // colonne E
                    city_matrices[base+2],   // colonne D
                    city_matrices[base+3]);  // colonne translation
raw_rim = (M * vec4<f32>(local, 1.0)).xyz;
```

En GLSL (`webgl2-tf.vert:124-131`, `webgl2.frag:136-143`) la même construction
se fait via `mat4(...)` avec 4 `texelFetch`. `M * vec4` correspond exactement à
`N·x + E·y + D·z + T` (produit colonne-major : chaque colonne est multipliée par
sa coordonnée), c'est donc mathématiquement identique à la somme scalaire
d'origine, mais exprimé avec le type natif `mat4` que le shader compiler et le
GPU reconnaissent comme pattern d'instruction dot-product optimisé.

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `L` (coneLengthMeters) | scalaire | mètres | longueur oblique maximale du cône |
| `α` | scalaire | radians | angle de pente (section 2.1) |
| `θ` (theta) | scalaire | radians | azimut échantillonné `θ = i × 2π / N` |
| `v_ned` | vecteur ℝ³ | mètres | position locale dans le repère NED |
| `N, E, D` | vecteur ℝ³ | sans unité (directions unitaires) | colonnes axes de `M_ned2ecef` |
| `summit` | vecteur ℝ³ | mètres ECEF | colonne de translation de `M_ned2ecef` |
| `M_ned2ecef` | matrice 4×4 ℝ⁴ | — (axes sans unité, translation en m) | matrice NED→ECEF de la ville |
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
de contrôle sont calculés à partir des positions des villes **en espace ECEF**
(conformément à la règle « ECEF-first » : les calculs sont produits depuis
l'espace ECEF, à l'exception de la matrice de passage NED→ECEF). Les positions
A et B ne sont **pas** dérivées des coordonnées géodésiques lon/lat, mais lues
directement depuis les colonnes de translation des matrices `cityNed2EcefMatrices`
(via `readCityPositionEcef`), c'est-à-dire les données vectorielles elles-mêmes.

**Construction:**

```
A     = translation de cityNed2EcefMatrices[origine]      // ville origine (ECEF)
B     = translation de cityNed2EcefMatrices[destination]  // ville destination (ECEF)
AB    = B − A                                             // vecteur de la corde
Ptemp = A + (1/4)·AB                                      // interpolation à 1/4 de la corde
Qtemp = A + (3/4)·AB                                      // interpolation à 3/4 de la corde
P     = projectToSphere(Ptemp)                            // projection sur la sphère
Q     = projectToSphere(Qtemp)
```

**Projection sur la sphère:**

```
projectToSphere(V) = normalize(V) × R_earth
```

**Variables:**

| Symbole | Type | Unité | Grandeur |
|---------|------|-------|----------|
| `A` | vecteur ℝ³ | mètres ECEF | position ville origine, lue depuis la colonne de translation de la matrice NED→ECEF (`\|A\| = R`) |
| `B` | vecteur ℝ³ | mètres ECEF | position ville destination, lue depuis la colonne de translation de la matrice NED→ECEF (`\|B\| = R`) |
| `AB` | vecteur ℝ³ | mètres ECEF | vecteur de la corde `B − A` |
| `Ptemp` | vecteur ℝ³ | mètres | interpolation de la corde `A + AB/4` (à l'intérieur de la sphère) |
| `Qtemp` | vecteur ℝ³ | mètres | interpolation de la corde `A + 3·AB/4` (à l'intérieur de la sphère) |
| `P` | vecteur ℝ³ | mètres ECEF | point de contrôle intermédiaire 1 = `Ptemp` reprojeté sur la sphère |
| `Q` | vecteur ℝ³ | mètres ECEF | point de contrôle intermédiaire 2 = `Qtemp` reprojeté sur la sphère |
| `R` (R_earth) | scalaire | mètres | rayon terrestre moyen = 6 371 000 |

**Observation:** les 4 points de contrôle sont **à la surface de la sphère**
(`\|A\| = \|B\| = \|P\| = \|Q\| = R`). P et Q proviennent de l'interpolation
de la corde AB (spatiale, vectorielle ECEF) reprojetée sur la sphère, sans
calcul de milieu de grand cercle. La courbe Bézier dépasse naturellement la
sphère car l'interpolation linéaire en espace cartésien 3D produit une courbe
qui s'éloigne de la surface sphérique.

**Code:** `src/lib/domain/topology/static-town/pair-metrics.ts:12`
(`readCityPositionEcef`), `src/lib/domain/topology/curve-invariants/control-points.ts`
(`buildCurveControlPointsEcef`), `src/lib/compute/backends/curve-compute-backend.ts:37-142`,
`src/lib/domain/topology/curve-invariants/curve-invariant-atlas.ts:7-76`,
`src/lib/domain/topology/yearly-edge-samples.ts`

**Conformité:** ✅ Paper: "courbes au lieu de segments brisés". ✅ ECEF-first : les
points de contrôle proviennent des données vectorielles (`cityNed2EcefMatrices`),
non des coordonnées géodésiques lon/lat.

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
  // Dérivée B'(t) = 3(1-t)²(P-A) + 6(1-t)t(Q-P) + 3t²(B-Q)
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

**Méthode de la sécante** sur `h ∈ [0, h_max]` pour que:

```
L(bezierArcLength(A, P', Q', B)) ≈ L_target
```

Deux points initiaux :
- `h₀ = 0` (L₀ calculé)
- `h₁ = θ × R × max(1, speedRatio − 1) × 0.5`

Itération :
```
slope = (L_curr − L_prev) / (h_curr − h_prev)
h_next = h_curr − (L_curr − L_target) / slope
```

Convergence super-linéaire (ordre ~1.618), tolérance 10 m, max 50 itérations.
Si `|slope| < 1e−6` ou si convergence, arrêt anticipé.

avec `h_max = θ × R × (speedRatio − 1)` (hauteur maximale pour atteindre la
longueur cible sans dépasser la linéarité).

**Garde** : si `speedRatio ≤ 1`, retour immédiat `h = 0` (la longueur cible est atteinte ou dépassée par l'arc de grand cercle).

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

**Implémentation GPU (2026-09-01)** : La recherche de `h` par **méthode de la sécante** et le calcul de `speedRatio` sont désormais effectués entièrement dans un shader compute (`height-kernel.wgsl`). Le shader lit `Vmode` par edge depuis un buffer, applique la règle des 2000 km pour déterminer `Vmodel`, calcule `speedRatio`, puis effectue une recherche par méthode de la sécante (tolérance 10 m, max 50 itérations, convergence super-linéaire ~ordre 1.618). Les points de contrôle finaux élevés (A, P, Q, B) sont écrits directement dans un buffer GPU de 16 f32/edge, éliminant tout transfert CPU/GPU pour cette étape. Le même algorithme est implémenté en CPU (`findHeightForTargetLength` dans `curve-control-points-runtime.ts`) pour garantir la parité CPU/GPU. Voir `src/lib/compute/kernels/curve-control-points/height-kernel/webgpu.wgsl` et `agents.md` §6.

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
| 11.15 | Péréquation vitesse année non renseignée | — | `scientific-precompute.ts:16-63,144-157` | historique toBabylon | ✅ |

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

---

## 11. Modèle Scientifique et Contrats

> **Note de fusion** : cette section fusionne le contenu contractuel de
> l'ancien document `scientific-model-alpha-and-dynamic-cones.md` avec la
> présente référence de formules. Les formules (sections 2 à 9) et les
> invariants scientifiques / contrats (cette section) sont désormais réunis
> dans un document unique.

### 11.1 Statut et Sources de Vérité

Ce document définit le contrat scientifique retenu pour l'angle `alpha`, le
précalcul dynamique annuel des cônes et les courbes reliant deux villes. Il
constitue la référence à utiliser lors des implémentations de référence,
WebGL2, WebGPU et du rendu final.

Sources de vérité confrontées:

- `markdown/usrdoc/create_dataset.md`;
- `markdown/usrdoc/model_geometry.md`;
- `markdown/usrdoc/basic_usage_tutorial.md`;
- `markdown/devdoc/README_DEVDOC.md`;
- blog TimeSpace : `https://timespace.hypotheses.org/121`;
- article scientifique *What Is Geographical Time-Space? A Three-Dimensional
  Model Made of Curves and Cones* (L'Hostis & Abdou 2021).

### 11.2 Interprétation Géométrique de l'Alpha

Dans le repère local NED d'une ville, une direction de cône est construite
avec (voir aussi section 2.4):

```
x = cos(alpha) * cos(azimuth)
y = cos(alpha) * sin(azimuth)
z = sin(alpha)
```

Conséquences:

- `alpha = 0` : surface localement plate et `ambientSpeed = maximumSpeed`;
- `alpha` faible : vitesse terrestre locale élevée et cône plus plat;
- `alpha` élevé : vitesse terrestre locale faible et cône plus pentu.

Monotonie fondamentale :

```
speedA > speedB  =>  alphaA < alphaB
```

### 11.3 MaximumSpeed Et RoadAlpha

`maximumSpeed` est calculé pour chaque année parmi les modes disponibles. Un
mode non terrestre peut définir cette échelle commune sans définir directement
la pente locale d'un cône.

`Road` définit la vitesse terrestre banale et la surface par défaut :

```
roadAlpha = alpha(maximumSpeed, roadSpeed)
```

La vitesse `Road` est aussi la borne inférieure scientifique des vitesses
terrestres de l'année considérée. Si un autre mode terrestre actif est plus
lent que `Road`, le traitement doit:

- émettre un diagnostic d'erreur dans le compte rendu de traitement;
- remplacer la vitesse annuelle de ce mode par la vitesse `Road` avant le calcul
  de `maximumSpeed` et des alphas.

Toute direction sans influence d'une liaison terrestre plus rapide utilise
`roadAlpha`. Après ce clamp de vitesse, une liaison terrestre ne peut donc pas
rendre la surface plus lente que Road:

```
selectedAlpha = min(roadAlpha, candidateAlpha)
```

### 11.4 Alpha À Conserver Entre Plusieurs Modes

Lorsque plusieurs modes terrestres actifs relient une ville à la même
destination pendant une année, le modèle représente la meilleure vitesse
terrestre disponible. Puisque la vitesse la plus élevée produit l'alpha le
plus faible:

```
selectedAlpha = minimum(activeTerrestrialAlphas)
```

⚠️ Le code historique `toBabylon/prepareDynamicTownGeometry` conserve le plus
grand alpha. Ce comportement sélectionne le mode le plus lent et contredit les
sources de vérité. Il ne doit pas être reproduit dans la migration.

### 11.5 Variantes De Cônes

#### Cône Road
- pente uniforme;
- toutes les directions utilisent `roadAlpha`;
- aucune liaison particulière n'est nécessaire.

#### Cône Régulier Selon La Meilleure Connexion Terrestre
- pente uniforme pour une ville et une année;
- utilise le minimum entre `roadAlpha` et tous les alphas terrestres actifs
  connectés à la ville;
- représente la meilleure accessibilité terrestre de la ville dans toutes les
  directions;
- ignore volontairement l'effet tunnel.

#### Cône Complexe
- pente variable selon l'azimut;
- pour chaque destination, conserve le minimum alpha parmi les modes terrestres
  actifs reliant cette destination;
- trie les influences par azimut;
- interpole ou atténue entre ces influences et `roadAlpha`;
- s'aplatit dans les directions des réseaux terrestres rapides.

### 11.6 Loi Directionnelle Retenue Pour Le Cône Complexe

La référence de calcul historique reprend l'intention du bloc commenté de
`toBabylon/src/application/cone/shaders/rawCones.frag`. Pour chaque couple
`(ville, azimut échantillonné)`:

1. trouver circulairement le lien immédiatement inférieur;
2. trouver circulairement le lien immédiatement supérieur;
3. remplacer un côté situé au-delà de `attenuationRadians` par un point
   artificiel portant `roadAlpha`;
4. interpoler les deux alphas avec `smoothstep`.

Si plusieurs destinations partagent le même azimut dans la tolérance Float32,
la direction retient le minimum alpha, donc la vitesse terrestre la plus
élevée.

Avec un lien unique, chaque côté est traité indépendamment. L'influence
complète peut donc s'étendre jusqu'à `2 * attenuationRadians` autour du lien,
avec un retour progressif vers Road. Ce comportement historique est maintenant
caractérisé par les tests et reproduit par les profils WebGL2 et WebGPU.

Les comparaisons aux bornes utilisent
`FLOAT32_ANGULAR_EPSILON_RADIANS = 1e-6` afin que la référence de calcul reste
compatible avec la précision attendue des shaders Float32, notamment au
passage `0/2π`.

### 11.7 Génération Du Bord Brut

Pour une longueur oblique `coneLengthMeters`, chaque échantillon est construit
dans le repère local NED (voir section 2.4):

```
north = coneLengthMeters * cos(alpha) * cos(azimuth)
east  = coneLengthMeters * cos(alpha) * sin(azimuth)
down  = coneLengthMeters * sin(alpha)
```

Le vecteur local est ensuite transformé en ECEF mètres par le produit
matriciel `M_ned2ecef × (v_ned, 1)` avec la matrice `cityNed2EcefMatrices` de
la ville. Le buffer `rawConeRimEcef` ne contient que le bord du cône. Le sommet
n'est pas dupliqué puisqu'il est déjà disponible dans la colonne de translation
de la matrice NED vers ECEF.

Les profils WebGL2 et WebGPU consomment le même contrat compact que la
référence de calcul : `roadAlpha`, `terrestrialLinks` et `cityLinkRanges`. Les
preuves e2e comparent les sorties raw-cones GPU à la référence de calcul, y
compris le passage circulaire `0/2π` et le cas d'une ville sans lien.

### 11.8 Invariants Statiques Des Courbes

Une arête du graphe est distincte de sa représentation graphique. Toute arête
connue hors mode `Road` peut être représentée par une courbe.

Les invariants statiques de la courbe sont:

- `A` : ville de départ en ECEF mètres;
- `B` : ville d'arrivée en ECEF mètres;
- `P` : contrôle intermédiaire = interpolation de la corde AB à 1/4, reprojetée sur la sphère;
- `Q` : contrôle intermédiaire = interpolation de la corde AB à 3/4, reprojetée sur la sphère;
- `theta` : distance angulaire entre A et B.

Ils sont regroupés dans `curveControlPointsEcef` :

```
[A, P, Q, B]
```

La géométrie finale de la courbe dépend ensuite:

- de l'année;
- de la vitesse du mode;
- de `maximumSpeed`;
- du modèle éventuel de vitesse des liaisons aériennes courtes;
- du nombre de points demandé;
- de la représentation choisie : droite, ligne brisée, géodésique ou Bézier.

Les courbes ne définissent pas directement l'alpha local du cône lorsqu'elles
représentent un mode non terrestre.

Dans le contrat actuel, les contrôles `[A, P, Q, B]` sont reconstruits à partir
des villes et du dataset préparé, sans atlas pairwise dense exposé au runtime.

### 11.9 Arêtes Et Périodes Actives

Une ligne du fichier réseau décrit un service ou une infrastructure
bidirectionnelle. Le précalcul dynamique traite chaque arête résolue une seule
fois, puis émet:

```
origin -> destination
destination -> origin
```

Une arête influence une année uniquement si:

- son mode possède une vitesse et un alpha pour cette année;
- son mode est terrestre pour les calculs de cône;
- `eYearBegin` est absent ou inférieur ou égal à l'année;
- `eYearEnd` est absent ou supérieur ou égal à l'année.

### 11.10 Algorithme Dynamique De Référence Validé

Pour chaque année du span historique:

1. Lire `roadAlpha`.
2. Initialiser l'alpha régulier de chaque ville avec `roadAlpha`.
3. Parcourir chaque arête préparée une seule fois.
4. Ignorer les arêtes inactives pendant l'année.
5. Ignorer les modes non terrestres pour la déformation des cônes.
6. Émettre les deux directions de l'arête.
7. Récupérer l'azimut directement depuis les matrices NED/ECEF des villes.
8. Regrouper les influences par `(originCityIndex, destinationCityIndex)`.
9. Conserver le minimum alpha pour chaque destination.
10. Les vitesses terrestres plus lentes que Road ont déjà été signalées et
    remplacées par la vitesse Road pendant le calcul annuel des alphas.
11. Trier les influences de chaque ville par azimut.
12. Produire les buffers compacts.
13. Conserver pour chaque ville le minimum alpha terrestre connecté.

### 11.11 Contrat De Buffers Cible

Le format cible reprend la distinction `toBabylon`:

- `roadAlpha` est un scalaire annuel issu du mode `Road`;
- `terrestrialLinks` est un tableau compact de paires `(azimuthRadians, alphaRadians)`;
- `cityLinkRanges` est le contrat GPU final, au format `Uint32Array` stride 2 `(offset, count)`;
- `cityLinkOffsets` et `cityLinkCounts` restent une représentation interne de construction ou de test.

```ts
interface DynamicTownPrecompute {
  year: number;
  roadAlpha: number;

  // Per-city compact ranges into terrestrialLinks, stride 2: (offset, count).
  cityLinkRanges: Uint32Array;

  // Construction-only helpers retained for validation and intermediate assembly.
  cityLinkOffsets?: Uint32Array;
  cityLinkCounts?: Uint32Array;

  // Interleaved (azimuthRadians, alphaRadians) pairs.
  terrestrialLinks: Float32Array;

  cityFastestTerrestrialAlphaRadians: Float32Array;
}
```

Lecture d'une liste:

```ts
const first = cityLinkRanges[cityIndex * 2];
const count = cityLinkRanges[cityIndex * 2 + 1];

if (count > 0) {
  for (let index = first; index < first + count; index += 1) {
    const azimuth = terrestrialLinks[index * 2];
    const alpha = terrestrialLinks[index * 2 + 1];
  }
}
```

Les destinations sont conservées explicitement pour les tests, diagnostics,
requêtes, interactions et futures évolutions algorithmiques.

### 11.12 Erreur D'Offsets Historique

`toBabylon/prepareDynamicTownGeometry` produit une borne de fin ressemblant à
une borne exclusive, mais le shader historique la parcourt comme une borne
inclusive. Il avance ensuite avec `oldPos = newPos + 1` sans insérer de valeur
dans `terrestrialLinks`.

Cela crée des lectures hors plage logique et des trous entre villes. Le bug est
masqué dans `toBabylon` car le bloc consommant les liens est commenté dans
`rawCones.frag`.

La migration garde les noms internes `cityLinkOffsets` / `cityLinkCounts` pour
l'assemblage, mais publie explicitement la représentation par ville via
`cityLinkRanges` et `terrestrialLinks`:

```ts
offset = cursor;
count = numberOfLinks;
```

Une ville sans liens utilise `count = 0` avec un offset stable.

### 11.13 État De L'Implémentation De Référence

Le chemin de référence est implémenté dans
`src/lib/domain/precompute/dynamic-town.ts`.

- `computeScientificTimeline` produit les vitesses/alphas annuels, signale les
  modes terrestres plus lents que Road et les clamp à la vitesse Road;
- `computeDynamicTownPrecompute` produit le paquet annuel scientifique à partir
  du merge relationnel et de la timeline, puis expose les bornes par ville pour
  le contrat GPU;
- les arêtes scientifiques actives sont parcourues une seule fois par année et
  émettent les deux sens;
- les modes non terrestres sont exclus des liens de cône;
- les doublons de destination retiennent le minimum alpha, équivalent à la
  vitesse terrestre la plus élevée après clamp Road;
- les listes sont triées par azimut puis compactées sans trou;
- les benchmarks applicatifs mesurent maintenant les étapes de préparation
  static-town, dynamic-town, raw-cones GPU, intersections GPU et final-cones.

La passe suivante est maintenant test-only, via la fixture
`tests/helpers/raw-cone-fixture.ts`:

- `computeConeAlphaSamples` sélectionne les alphas directionnels;
- les formes `road`, `fastest-terrestrial` et `complex` partagent le même
  contrat;
- `RawConeRimView` expose un échantillon sans recopier les buffers.

### 11.14 Vérifications Nécessaires Lors Du Rendu Final

Le renderer ne calcule pas alpha, mais le résultat visuel doit respecter:

- une vitesse terrestre plus rapide produit un cône plus plat;
- `maximumSpeed == ambientSpeed` produit `alpha == 0`;
- une ville sans liaison terrestre rapide utilise `roadAlpha`;
- le cône régulier rapide utilise le minimum alpha connecté;
- le cône complexe s'aplatit dans les directions des liaisons rapides;
- une liaison plus lente que Road ne rend jamais la surface plus pentue que
  `roadAlpha`;
- une légende respecte `maximumSpeed / ambientSpeed = 1 / cos(alpha)`;
- les courbes relient les contrôles `[A, P, Q, B]` et leur longueur visuelle
  reste cohérente avec le rapport de vitesses du modèle.

Ces invariants doivent être testés numériquement avant les tests visuels.

### 11.15 Péréquation de la Vitesse pour une Année Non Renseignée

Les fichiers CSV de vitesse d'un mode de transport ne fournissent qu'une liste
échantillonnée d'années (`speedTab`). Pour une année `year` comprise dans la
période d'activité du mode (`yearBegin ≤ year ≤ yearEnd`) mais **absente** de
`speedTab`, la vitesse annualisée est péréquée par interpolation. Les points
sont triés par année croissante puis la valeur est déterminée selon le cas.

**Variables :**

| Symbole | Type | Unité | Grandeur représentée | Plage |
|---------|------|-------|----------------------|-------|
| `year` | entier | année | année cible de la péréquation | `[yearBegin, yearEnd]`, entier |
| `speedTab[i].year` | entier | année | année du i-ème point de vitesse fourni | entier |
| `speedTab[i].speedKPH` | flottant | km/h | vitesse du mode au point i | `> 0` |
| `n = len(speedTab)` | entier | — | nombre de points de vitesse fournis | `≥ 1` |
| `y₁` `yₙ` | entier | année | année min / max de `speedTab` (trié) | `y₁ ≤ … ≤ yₙ` |
| `S(y)` | flottant | km/h | vitesse annualisée péréquée du mode | `≥ 0` |

**Règle (implémentation `createSpeedInterpolator`, `scientific-precompute.ts:16-63`):**

1. Tri des points par année croissante.
2. Un seul point (`n = 1`) : vitesse constante sur toute la période d'activité
   ```text
   S(y) = speedTab[0].speedKPH        pour tout y
   ```
3. Avant la première année renseignée (`y < y₁`) :
   **extrapolation constante** (report de valeur, pas de dégradation)
   ```text
   S(y) = speedTab[0].speedKPH
   ```
4. Après la dernière année renseignée (`y > yₙ`) :
   **extrapolation linéaire** avec la pente du dernier segment
   `(yₙ₋₁, yₙ)` — la vitesse continue d'évoluer selon la tendance finale
   ```text
   S(y) = speed(yₙ₋₁) + ( (y − yₙ₋₁) / (yₙ − yₙ₋₁) ) × (speed(yₙ) − speed(yₙ₋₁))
   ```
   (si `yₙ − yₙ₋₁ = 0`, le ratio vaut 0 et `S(y) = speed(yₙ₋₁)`)
5. Entre deux points renseignés (`yᵢ ≤ y ≤ yᵢ₊₁`) :
   **interpolation linéaire** entre les deux voisins
   ```text
   ratio = (y − yᵢ) / (yᵢ₊₁ − yᵢ)
   S(y)  = speed(yᵢ) + ratio × (speed(yᵢ₊₁) − speed(yᵢ))
   ```
   (recherche binaire des voisins consécutifs : `scientific-precompute.ts:42-54`)

**Bornes d'application (section 11.3)**

La péréquation n'est déclenchée que pour les modes dits *actifs* l'année `y`,
c'est-à-dire vérifiant `yearBegin ≤ y ≤ yearEnd` (voir section 11.9) ; le
filtre est fait à `scientific-precompute.ts:145`. Un mode inactif l'année `y`
n'a **aucune** vitesse ni alpha pour cette année : il est exclu des calculs de
cônes et de courbes.

Un cas particulier concret (vérifié par `tests/unit/domain/data.test.ts:228`) :
avec des points `speedTab = {1998: 100, 2002: 150}`, la péréquation linaire
donne `S(2000) = 125 km/h`.

**Conformité :** ✅ L'extrapolation constante par en-deçà et l'interpolation
linéaire entre points reproduisent le comportement historique `toBabylon`.
L'extrapolation linéaire au-delà de `yₙ` (pas d'extrapolation constante au
sommet de la série) est un choix assumé à documenter dans les tests. Veiller à
ce que `S(y > yₙ)` reste fini et plausible — aucune borne haute n'est imposée.

**Localisation :** `src/lib/domain/dataset/scientific-precompute.ts:16-63`
(`createSpeedInterpolator`), appliqué au calcul annuel à
`scientific-precompute.ts:144-157`.
