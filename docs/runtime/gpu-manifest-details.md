# GPU Manifestes : Contrats de calcul (Détails Techniques)

Ce document définit les contrats d'interface entre les shaders et le code TypeScript (`backends`). Il sert de **Source de Vérité unique** pour les bindings GPU.

## 1. Pipeline : TPAYS_RAY_CAST
Calcul des liens de transport terrestres et aériens obstrués par les frontières.
- **`city_data` (Format: `vec4<f32>` Buffer)** : Coordonnées et attributs des villes. *Origine: IngestionDataset*.
- **`contour_meta` (Format: `u32` Buffer)** : Indexation des segments de frontières. *Origine: GeoJSON Precompute*.
- **`contour_nvectors` (Format: `vec4<f32>` Buffer)** : Vecteurs normaux pour tests d'intersection. *Origine: GeoJSON Precompute*.
- **`uniforms` (Format: `struct` Buffer)** : Paramètres de simulation (précision, limite). *Origine: Orchestrator*.
- **`output_t_pays` (Format: `f32` Buffer)** : Alpha/Visibilité des liens. *Usage: Input pour Raw Cones / Curves*.

## 2. Pipeline : STATIC_TOWN
Calcul des voisinages spatiaux optimisés pour la simulation.
- **`city_lon_lat` (Format: `vec2<f32>` Buffer)** : Positions géographiques. *Origine: Dataset*.
- **`uniforms` (Format: `vec4<f32>` Buffer)** : Rayon terrestre, secteurCount. *Origine: Pipeline*.
- **`city_matrices` (Format: `vec4<f32>` Buffer)** : Matrices NED vers ECEF. *Usage: Réutilisé par tous les pipelines*.

## 3. Pipeline : RAW_CONES
Génération brute des cônes de visibilité.
- **`city_matrices`** : Matrices de transformation. *Origine: Static Town*.
- **`city_links` / `prev` / `next`** : Indexation des chemins. *Origine: Precompute*.
- **`raw_rim`** : Texture des points de bordure des cônes. *Usage: Input pour Intersections*.

## 4. Pipeline : CONE_INTERSECTIONS
Résolution des recouvrements de cônes par test d'intersection triangle-triangle.
- **`city_matrices`** : Matrice de transformation.
- **`raw_rim`** : Géométrie des cônes bruts.
- **`overlap_candidates` / `counts`** : Voisins potentiels (Index des villes). *Origine: Static Town Oracle*.
- **`t_cones`** : Paramètre `t` d'intersection. *Usage: Final Cone Stage*.

## 5. Pipeline : FINAL_CONES
Assemblage final de la géométrie des cônes pour le rendu.
- **`raw_rim`** : Géométrie source.
- **`t_cones`** : Résultats des intersections.
- **`output_geometry`** : Sommets finaux (Bézier/Cône). *Usage: Babylon Mesh Gen*.

## 6. Pipeline : FINAL_CURVES
Génération des courbes Bézier de transport.
- **`curve_controls`** : Points de contrôle Bézier. *Origine: Curve Precompute*.
- **`output_positions`** : Sommets des courbes. *Usage: Rendu Babylon*.

## 7. Pipeline : FINAL_COUNTRIES
Projection finale des contours de pays.
- **`city_matrices`** : Transformation.
- **`terrain_map`** : Texture globe. *Origine: Assets*.
- **`output_geometry`** : Sommets extrudés des pays. *Usage: Babylon Mesh*.
