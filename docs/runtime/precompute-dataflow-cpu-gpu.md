# Cheminement Des Donnees: Reseau Lossless, Precalcul, Compute Et Affichage

## TL;DR
- Canonical runtime index: [`docs/runtime/README.md`](README.md)
- This is the CPU/GPU precompute chain appendix.
- Keep it aligned with the dataset-to-render flow, not duplicated with it.

Ce document resume le cheminement cible des donnees depuis l'agregation du reseau lossless jusqu'a l'affichage des cones et des courbes.

Le detail des contrats runtime, des caches et des regles de replay est traite dans:

- [`docs/runtime/browser-gpu-runtime-stage-matrix.md`](browser-gpu-runtime-stage-matrix.md)
- [`docs/runtime/dataset-change-to-render-runtime.md`](dataset-change-to-render-runtime.md)
- [`docs/domain/final-countries-flow.md`](../domain/final-countries-flow.md)
- [`docs/domain/final-cones-flow.md`](../domain/final-cones-flow.md)
- [`docs/domain/final-curves-flow.md`](../domain/final-curves-flow.md)
- [`docs/domain/static-town-flow.md`](../domain/static-town-flow.md)
- [`docs/domain/dynamic-town-flow.md`](../domain/dynamic-town-flow.md)

## Vue D'Ensemble

Les profils `WebGL2` et `WebGPU` partagent le meme contrat logique:

- `WebGL2` fournit le fallback accelere (avec sélection GPU);
- `WebGPU` vise l'execution de production (avec sélection GPU).

(La selection `static-town` est desormais GPU-native sur les deux backends. Le profil `CPU` de reference a ete supprime du runtime — Lot U ; la voie CPU ne subsiste que dans les tests unitaires et les benchmarks de parite.)

Les donnees restent en metres et en radians a l'interieur du pipeline. Les surfaces visuelles ne convertissent les unites qu'a la frontiere utilisateur.

## Galerie Des Diagrammes

![Responsabilites CPU / GPU / Renderer](diagrams/precompute/01-responsibilities.png)

![Chaine CPU des donnees](diagrams/precompute/02-cpu-function-chain.png)

![Precalcul statique des villes](diagrams/precompute/03-static-town-precompute.png)

![Precalcul dynamique annuel](diagrams/precompute/04-dynamic-town-precompute.png)

![Graphe compute WebGPU](diagrams/precompute/05-webgpu-compute-graph.png)

![Sequence changement annee](diagrams/precompute/06-change-year-sequence.png)

![GeoJSON et limites](diagrams/precompute/07-geojson-boundaries.png)

![Alpha, cones dynamiques et courbes](diagrams/precompute/08-alpha-dynamic-cones-curves.png)

![Reference CPU cones bruts](diagrams/precompute/09-raw-cone-cpu-reference.png)

![Strategie d'intersection des cones](diagrams/precompute/10-cone-intersection-strategy.png)

![Generation des courbes](diagrams/precompute/11-curve-generation.svg)

![Affichage Babylon](diagrams/precompute/12-affichage-babylon.svg)

![Sequence changement d'annee](diagrams/precompute/13-change-year-sequence.svg)

![Sequence changement de dataset](diagrams/precompute/14-change-dataset-sequence.svg)

## Etapes Metier

### 1. Agregation Lossless Du Reseau

Responsable principal: CPU.

Entrees:

- fichiers CSV et GeoJSON du dataset;
- contenu texte des fichiers;
- colonnes caracteristiques reconnues par contrat;
- colonnes libres inconnues, conservees pour enrichissement et requetes.

Traitements:

- inspection de tous les fichiers sans presumer leur nom ni leur ordre;
- identification des tables primaires par colonnes caracteristiques;
- rattachement des fichiers contenant `cityCode` comme enrichissements de villes;
- construction des entites de base;
- conservation des lignes sources dans `SourceRecord`;
- creation des indexes de relation.

Sortie:

- `BaseNetwork`.

### 2. Preparation Metier Du Dataset

Responsable principal: CPU.

Entree:

- `BaseNetwork`.

Traitements:

- construire `cityMap`;
- nettoyer ou marquer les arcs non connectables;
- rattacher les arcs incidents aux villes;
- identifier le mode `Road`;
- calculer les distances geodesiques utiles;
- construire les listes de transport par type.

Sortie:

- `PreparedDataset`.

### 3. Preparation Des Vitesses Et Des Alphas

Responsable principal: CPU.

Entrees:

- modes de transport;
- vitesses connues par mode et par annee;
- span temporel;
- mode `Road`.

Traitements:

- interpolation des vitesses par mode pour chaque annee du span;
- calcul de `maxSpeedPerYear`;
- calcul de l'angle `alpha` par mode et par annee;
- separation modes terrestres / non terrestres;
- calcul de l'alpha terrestre minimal ou de l'alpha de reference route.

Sorties:

- `speedPerTranspModePerYear`;
- `maxSpeedPerYear`;
- `terrestrialMinAlphaPerYear`;
- `roadAlphaByYear`;
- `transportTypes`.

### 4. Precalcul Statique Des Villes Et Des Paires

Responsables cibles: CPU, WebGL2 et WebGPU, avec la meme topologie stable.

Entrees:

- villes preparees;
- longitude et latitude en radians;
- rayon terrestre;
- nombre de secteurs voisins;
- limite maximale de voisins par ville.

Traitements:

- produire `cityNed2EcefMatrices`;
- calculer les invariants de paires;
- construire une selection bornee de voisins par secteurs angulaires;
- calculer les points de controle `[A, P, Q, B]` uniquement pour les arêtes connues.

Sortie:

- `StaticTownPrecompute`.

### 5. Precalcul Dynamique Par Annee

Responsable principal: CPU.

Entrees:

- `PreparedDataset`;
- `StaticTownPrecompute`;
- `speedPerTranspModePerYear`;
- `roadAlphaByYear`;
- arcs connectes;
- dates de debut/fin des arcs.

Traitements:

- initialiser la surface par defaut avec `roadAlpha`;
- selectionner les arcs actifs;
- conserver les arcs terrestres pour les cones;
- produire des tableaux compacts separes par ville;
- stocker `roadAlpha`.

Sortie:

- `DynamicTownPrecomputeByYear`.

### 6. Upload Vers Les Buffers GPU

Responsable principal: orchestration TypeScript + GPU.

Traitements CPU:

- creer les `GPUBuffer`;
- ecrire les donnees statiques une fois;
- ecrire les donnees dynamiques quand l'annee change;
- creer les bind groups;
- selectionner les pipelines WGSL.

Sorties:

- `GpuPreparedResources`;
- bind groups prets pour les passes compute.

### 7. Generation Des Cones Bruts

Responsable principal: GPU.

Entrees GPU:

- sommets ECEF des villes;
- matrices NED/ECEF;
- `terrestrialLinks`;
- `cityLinkRanges`;
- `roadAlphaRadians`;
- longueur maximale des cones;
- attenuation angulaire.

Sortie:

- `RawConeBuffer`.

### 8. Intersections Cone / Cone

Responsable principal: GPU.

Entrees GPU:

- `RawConeBuffer`;
- `overlapCandidates`;
- `overlapCandidateCounts`;
- invariants de paires;
- hierarchie circulaire de blocs de faces.

Sortie:

- `CiseledConeBuffer`.

### 9. Clipping Par Limites Geographiques

Responsable principal: GPU, avec preparation CPU des limites.

Entrees CPU:

- `BoundaryPrecompute`;
- `townBoundaryEcef`;
- association ville -> pays ou continent.

Entrees GPU:

- `CiseledConeBuffer`;
- `TownBoundaryBuffer`;
- `AcceptLimitsBuffer`.

Sortie:

- `FinalConeBuffer`.

### 10. Generation Des Courbes

Responsables principaux: CPU ou GPU pour les invariants, GPU pour les vertices de rendu.

Entrees CPU invariantes:

- `curveEdgePairs`;
- `curveControlPointsEcef`;
- theta;
- mode de transport;
- vitesses ou vitesses modelisees par annee;
- `maxSpeedPerYear`.

Entrees dynamiques:

- annee;
- position de courbe;
- nombre de points par courbe;
- projection.

Sortie:

- `CurveVertexBuffer`.

Note: le runtime public des courbes consomme l'atlas réduit des invariants et
les buffers de rendu; les structures de construction séparées restent internes
au précompute et aux tests.

### 11. Affichage Babylon.js

Responsable principal: renderer.

Entrees:

- `FinalConeBuffer`;
- `CurveVertexBuffer`;
- buffers d'indices;
- donnees de picking;
- metadata ville/source si necessaire.

Traitements:

- creer ou mettre a jour les vertex buffers Babylon;
- affecter les materiaux;
- gerer visibilite, selection, highlighting;
- synchroniser l'UI avec l'etat de calcul.

Sorties:

- meshes visibles;
- interactions utilisateur.

## Rappel De Priorite

Le pipeline doit rester:

1. lisible;
2. stable sur les topologies;
3. event-driven;
4. mesurable par profil;
5. fluide au changement d'annee et de projection.
