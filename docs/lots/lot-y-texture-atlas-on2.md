# Lot Y — Texture/atlas pour données O(n²)

Statut : **clos**. Implémenté dans le code.

Note de lecture: ce lot est historique; le contrat runtime courant du projet a ensuite évolué vers des buffers compacts et des reconstructions temporaires.

Ce lot prend le relais du diagnostic établi dans le lot T pour traiter les données
pairwise trop volumineuses pour un buffer unique `WebGPU`.

## Objectif

Note de lecture: ce lot est historique et documente une étape de transition vers un stockage pairwise paginé; il ne décrit pas le contrat runtime actuel.

Mettre en place une représentation **texture/atlas paginée** pour les ressources en
`O(n²)` du `static-town` afin de respecter les limites réelles des devices tout en gardant
un comportement fonctionnel cohérent entre `WebGPU` et `WebGL2`.

## Constat de départ

- Le chemin `WebGPU` casse à partir de `2049` villes sur le benchmark phase 2.
- Le device de benchmark expose `maxBufferSize = 256 MiB`.
- `cityPairCurveControlsEcef` atteint `256 MiB` à `2048` villes et dépasse ensuite la limite.
- `WebGL2` ne subit pas ce plafond exact car son implémentation actuelle ne repose pas sur
  le même buffer monolithique.

## Principes

- Pas de texture monolithique géante.
- Découpage en pages/tuiles de taille fixe.
- Schéma d’adressage partagé entre backends.
- `readback` réservé aux tests et benchmarks, mais supporté par blocs.
- Les dimensions exactes doivent être **adaptatives** aux limites GPU de la machine.

## Politique atlas

- Déterminer la taille de page et la taille de banque à l'exécution à partir de:
  - `maxTextureDimension2D`
  - la mémoire cible par ressource
  - une valeur par défaut raisonnable pour la majorité des PC
- Garder un ordre de grandeur simple et stable pour les backends, mais ne jamais bloquer
  l'implémentation sur une dimension unique.
- Utiliser une taille de page de départ modérée, puis monter ou descendre selon le device.
- Politique de sélection: préférer la plus grande page possible, puis la plus grande densité
  de pages possible, tant que les limites mémoire et dimensionnelles sont respectées.

## Format par ressource

- `pairInvariants`: `RGBA32F`, 1 texel par paire.
- `pairSectorIndexes`: `R32UI`, 1 texel par paire.
- `pairCurveA`: `RGBA32F`, 1 texel par paire.
- `pairCurveP`: `RGBA32F`, 1 texel par paire.
- `pairCurveQ`: `RGBA32F`, 1 texel par paire.
- `pairCurveB`: `RGBA32F`, 1 texel par paire.

Chaque paire est donc adressée par un seul texel dans chaque atlas. Les 4 points de courbe
sont séparés pour éviter un packing artificiel en 4 texels/pair.

## Adresse logique

- `pairIndex = originCityIndex * cityCount + destinationCityIndex`
- `pageIndex = floor(pairIndex / 65536)`
- `bankIndex = floor(pageIndex / 256)`
- `pageSlot = pageIndex % 256`
- `pageLocalIndex = pairIndex % 65536`
- `localX = pageLocalIndex % 256`
- `localY = floor(pageLocalIndex / 256)`

Pour une banque atlas de `16 x 16` pages:

- `pageX = pageSlot % 16`
- `pageY = floor(pageSlot / 16)`
- `atlasX = pageX * 256 + localX`
- `atlasY = pageY * 256 + localY`

Les shaders ne manipulent que cette fonction d'adresse commune.

## Validation mémoire

- Sur le device de benchmark, `RGBA32F` sur `4096 x 4096` = `256 MiB`.
- Sur le device de benchmark, `R32UI` sur `4096 x 4096` = `64 MiB`.
- Pour `5000` villes, `cityCount² = 25 000 000` paires.
- Une représentation complète reste donc possible en plusieurs banques, mais le nombre
  de banques et leur taille doivent rester dépendants du device.
- Le format doit donc être pensé comme un **atlas paginé adaptatif**, pas comme une taille
  figée.

## Contrat cible

- `(cityA, cityB) -> page + coordonnées locales`
- mêmes données logiques pour `WebGPU` et `WebGL2`
- stockage GPU-resident tant que le runtime en a besoin
- duplication temporaire uniquement pour le chemin de lecture de test

## Découpage proposé

- `static-town` pairwise textures pageables pour:
  - `cityPairInvariants`
  - `cityPairSectorIndexes`
  - `cityPairCurveControlsEcef`
- helpers communs de packing dans `src/lib/compute/shared/`
- bindings backend-specific seulement pour l’accès shader
- helper de sélection de dimensions par device à placer dans `shared/`

## Livraison

- [x] Helper commun de layout et d’adressage: `src/lib/compute/shared/texture-atlas-layout.ts`
- [x] Contrat precompute enrichi: `textureAtlasLayouts`, `pairwiseAtlasReader`, `pairwiseTextureAtlases`
- [x] Construction des atlas pairwise côté runtime: `src/lib/compute/backends/static-town-runtime.ts`
- [x] Lecture atlas côté shaders WebGPU et WebGL2
- [x] Raccordement des backends `webgpu-cone.ts` et `webgl2-cone.ts`
- [x] Validation unitaires ciblée
- [x] Benchmark réduit WebGPU-only
- [x] Benchmark partiel avec `DEBUG_PHASE2_MAX_RUNS`

## Vérifications

- `npm run validate`
- `npx vitest run tests/unit/compute/texture-atlas-layout.test.ts tests/unit/domain/precompute.test.ts tests/unit/compute/raw-cones-lookup.test.ts`
- `RUN_PHASE2_SYNTHETIC_BENCHMARK=1 DEBUG_PHASE2_MAX_RUNS=1 npm run benchmark:phase2`

## Bilan final

- Le stockage pairwise `O(n²)` n’est plus un buffer unique, mais un atlas paginé adaptatif.
- Les chemins `WebGPU` et `WebGL2` lisent le même adressage logique.
- Le lot est clos côté code et validé sur le chemin partiel de benchmark.

## Dépendances

- Lot T pour le cadrage et la validation du diagnostic.
- Tests e2e benchmark pour confirmer la parité et la stabilité.
