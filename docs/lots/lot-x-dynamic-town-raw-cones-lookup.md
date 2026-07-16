# Lot X — Dynamic Town raw-cones lookup + dette CPU liée

Statut : **à démarrer**.

Ce lot prolonge le nettoyage autour de `raw-cones` et du replay annuel. Il réoriente
`DynamicTownPrecompute` vers les données réellement consommées par `raw-cones` et traite
la dette CPU qui lui est intrinsèquement liée.

## Contexte

- `cityLinks` et les buffers annexes de l'ancien `DynamicTownPrecompute` ne sont utiles
  que pour préparer `raw-cones`.
- `raw-cones` doit devenir un chemin de lookup direct, sans scan complet des liens par
  rayon.
- Le replay annuel dispose déjà des données nécessaires pour construire les nouvelles
  tables.
- Le contrat public actuel de `DynamicTownPrecompute` transporte trop de données
  intermédiaires.
- La dette CPU autour de `computeScientificDynamicTownPrecomputeForYearCpu` doit être
  analysée en parallèle, puis retirée dès que le nouveau contrat est stabilisé.

## Objectif

Produire des buffers raw-cones-ready, par profil, avec une implémentation adaptée à
`webgpu` et `webgl2`.

## Lot X1 — Nouveau contrat Dynamic Town

Objectif: réorienter le contrat public vers les structures réellement consommées.

- [ ] Définir `DynamicTownPrecomputeWebGpu` et `DynamicTownPrecomputeWebGl2`.
- [ ] Retirer `citiesDict` et `cityLinks` du contrat public si aucun autre consommateur
      n’en dépend.
- [ ] Conserver uniquement les champs nécessaires à `raw-cones` et à la préparation
      annuelle.
- [ ] Documenter le contrat de sortie attendu pour `raw-cones`.
- [ ] Vérifier les usages résiduels de `computeScientificDynamicTownPrecomputeForYearCpu`
      et les documenter comme dette temporaire.

### Sortie attendue

- `cityLinkOffsets`
- `cityLinkCounts`
- `cityLinkDestinationIndexes`
- `cityLinkAzimuthRadians`
- `cityLinkAlphaRadians`
- `cityFastestTerrestrialAlphaRadians`
- `cityPrevLinkIndexBySample`
- `cityNextLinkIndexBySample`

## Lot X2 — Build GPU des lookup tables

Objectif: produire les tables de lookup au changement d’année, côté GPU quand c’est le
plus rapide.

- [ ] Définir un algorithme `webgpu` de construction des tables `prev/next` par ville et
      par sample.
- [ ] Définir un algorithme `webgl2` spécifique, compatible avec les contraintes du
      langage et du backend.
- [ ] Calculer les tables à partir de la liste annuelle des liens déjà triés par azimut.
- [ ] Valider le coût de préparation au changement d’année.
- [ ] S’assurer que le coût est payé une fois par année, pas par rayon.

### Pseudo-code cible

1. Charger les liens annuels triés par ville.
2. Pour chaque ville, construire les index `prev/next` pour chaque sample d’azimut.
3. Publier les buffers lookup au backend `raw-cones`.
4. Le shader `raw-cones` ne lit plus que deux liens par rayon.

## Lot X3 — Intégration `raw-cones`

Objectif: brancher le nouveau contrat sur les backends.

- [ ] Modifier `webgpu-cone.ts` pour consommer les tables de lookup.
- [ ] Modifier `webgl2-cone.ts` avec un chemin spécifique au profil.
- [ ] Supprimer le scan complet des liens dans le shader `raw-cones`.
- [ ] Conserver les comparaisons de profil et d’algorithme dans le benchmark.
- [ ] Garder les readbacks hors section chronométrée.

## Lot X4 — Nettoyage CPU lié

Objectif: retirer la dette CPU dès que le nouveau contrat est stabilisé.

- [ ] Analyser `computeScientificDynamicTownPrecomputeForYearCpu` et ses helpers.
- [ ] Analyser aussi `projectAppGeographicPoint` et ses consommateurs pour confirmer
      si elle reste utile dans le chemin replay / fallback.
- [ ] Identifier les morceaux devenus purement transitoires.
- [ ] Supprimer les buffers intermédiaires qui ne servent plus au runtime.
- [ ] Réduire les dépendances du pipeline annuel aux helpers CPU de préparation.
- [ ] Conserver seulement ce qui reste utile à la migration ou aux tests.

## Dépendances

- Lot W est le prérequis fonctionnel du chemin GPU actuel.
- Lot U a déjà purgé une partie de la dette CPU et prépare le terrain.
- Lot X doit rester compatible avec les benchmarks cone déjà stabilisés.

## Critères de validation

- `raw-cones` ne scanne plus la liste complète des liens par rayon.
- Le replay annuel produit les tables de lookup attendues.
- `webgpu` et `webgl2` ont chacun un chemin de préparation adapté.
- Les benchmarks continuent à comparer les profils et les algorithmes d’intersection.
- La dette CPU liée est explicitée puis réduite.
