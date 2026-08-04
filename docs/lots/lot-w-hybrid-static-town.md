# Lot W — Hybride static-town + purge CPU runtime

Statut : **clos**.

Ce lot prend le relais de l'audit `docs/lots/precompute-audit-table.txt`.
Il formalise la séparation entre ce qui doit rester dans le runtime `webgl2/webgpu`, ce
qui doit être déplacé en référence/test, et ce qui doit être supprimé.

## Contexte

- Le runtime cible du projet est limité à `webgl2` et `webgpu`.
- Le chemin `raw-cone` CPU n'a plus de place dans l'application.
- Le dossier `src/lib/compute/cpu` n'a plus de place dans le runtime applicatif; il ne
  peut subsister qu'en zone de référence ou disparaître complètement.
- La precompute static-town reste le point de transition controle: la sélection des
  voisins par secteur peut rester partiellement CPU selon le backend.
- Les autres helpers CPU de `src/lib/domain/precompute` ne doivent plus vivre comme
  API applicative.

## Tracé d'audit

La colonne `Ma decision` du tableau d'audit doit aboutir à trois catégories:

- `supprimer` : hors runtime, hors référence utile.
- `déplacer` : utile mais hors du runtime applicatif.
- `réserver` : la precompute static-town, à refactorer en hybride.

## Lot W1 — Cadrage d'interface et tri d'audit

Objectif: rendre l’audit exécutable sans ambiguïté.

- [x] Relire `docs/lots/precompute-audit-table.txt` et figer les
      colonnes `Decision` / `Ma decision` / `Appelants`.
- [x] Classer la precompute static-town en **réserve hybride**.
- [x] Classer le précompute raw-cone CPU en **supprimer**.
- [x] Classer tous les fichiers CPU de référence en **déplacer** ou **supprimer**.
- [x] Identifier les fonctions qui doivent rester visibles dans `src/lib/domain/precompute`
      après purge.
- [x] Détailler le pseudo-code de `computeDynamicTownPrecompute` avant de trancher
      le sort de ses sous-helpers internes.

### Pseudo-code de cadrage pour `computeDynamicTownPrecompute`

But: figer la logique métier avant de déplacer ou supprimer les helpers.

1. Construire la carte annuelle `year -> yearlyData` à partir du timeline scientifique.
2. Pour chaque année présente dans le timeline, récupérer le `roadAlpha` de l'année.
3. Construire les invariants par ville et par paire à partir de `staticTown`.
4. Parcourir les liens du réseau scientifique et ne garder que les liens terrestres valides
   pour l'année courante.
5. Dédupliquer les destinations par origine en conservant l'alpha le plus faible.
6. Trier les liens retenus par azimut, puis construire les buffers compacts de sortie.
7. Calculer pour chaque ville l'alpha terrestre le plus rapide.
8. Retourner la `Map<number, DynamicTownPrecompute>` annuelle.

Implication: les helpers internes (`setFastestLink`, `readPairAzimuth`) ne seront
tranchés qu'après validation de ce pseudo-code.

## Lot W2 — Refactor hybride de la precompute static-town

Objectif: conserver l’API, mais extraire le maximum de travail vers GPU.

- [x] Répartir le calcul en deux passes:
      - passe GPU pour les matrices NED et les données pairwise pré-calculables,
      - passe CPU pour la sélection finale des voisins par secteur.
- [x] S’inspirer de `prepareStaticTownGeometry` du projet legacy mentionné dans l’audit.
- [x] Garder `sectorCount <= 36` et `neighborLimit <= min(100, cityCount - 1)`.
- [x] Conserver la compatibilité du pipeline cone pendant la transition.
- [x] Prévoir une implémentation par profil si nécessaire (`webgl2`, `webgpu`).

### Validation branchée

- [x] Extraire la sélection `remainingSlots` dans `src/lib/domain/precompute/static-town-selection.ts`.
- [x] Ajouter une parité GPU de `static-town` côté `webgpu`.
- [x] Ajouter une parité GPU de `static-town` côté `webgl2`.
- [x] Ajouter le test e2e WebGL2 correspondant.

Validation finale: `tests/e2e/app-cone-pipeline.spec.ts` passe avec le chemin
GPU `static-town` branché dans le runtime cone.

## Lot W3 — Purge du CPU runtime de `raw-cone`

Objectif: supprimer définitivement le precompute raw-cone CPU du code applicatif.

- [x] Retirer tous les imports applicatifs du precompute raw-cone CPU.
- [x] Garder `rawConeRimEcef` produit uniquement par le GPU.
- [x] Vérifier que `dispatchConeIntersections` et `dispatchFinalCones` consomment
      le buffer GPU partagé.
- [x] Supprimer le reste du chemin `raw-cone` CPU du runtime.

Validation finale: le runtime ne dépend plus de `raw-cone` CPU, et les tests ciblés
passent avec le chemin GPU partagé.

## Lot W4 — Suppression du dossier `src/lib/compute/cpu`

Objectif: retirer la couche CPU de calcul du projet applicatif.

- [x] Supprimer `src/lib/compute/cpu/cone.ts` une fois les benchmarks réécrits.
- [x] Supprimer `src/lib/compute/cpu/country-ray-cast.ts` une fois le `tPays` GPU stable.
- [x] Supprimer `src/lib/compute/cpu/index.ts` et ses réexports.
- [x] Déplacer les usages de référence vers des fixtures de test ou des dossiers hors runtime.
- [x] Vérifier que les backends `webgl2` / `webgpu` n’importent plus rien de `compute/cpu`.

Validation finale: `tsc` passe, les tests unitaires cone reference / country ray cast
passent, et aucun import runtime vers `src/lib/compute/cpu` ne subsiste.

Note de clôture: `Tpays` est désormais GPU-only côté `webgl2` et `webgpu`, sans cache
par année, et la vérification e2e dédiée `tests/e2e/tpays-gpu.spec.ts` passe.

## Lot W5 — Déplacement des helpers CPU de référence

Objectif: isoler la référence CPU des chemins applicatifs.

- [x] Déplacer les helpers CPU utilisés par les tests hors de `src/lib/domain/precompute`.
- [x] Remplacer les imports app par des fixtures de test dédiées si besoin.
- [x] Supprimer ce qui n’est plus utile à la comparaison ou à la validation.

Validation finale: aucun oracle CPU d'intersection ne subsiste dans les tests ou
benchmarks, et les helpers de référence associés ont été supprimés.

## Lot W6 — Benchmarks et validation

Objectif: réaligner la mesure sur le GPU réel.

- [x] Corriger `tests/e2e/benchmarks/phase2-synthetic-cone-parity-benchmark.spec.ts` et `tests/e2e/benchmarks/phase2-synthetic-cone-performance-benchmark.spec.ts`
      pour mesurer le stage GPU raw-cones.
- [x] Fixer `neighborLimit = 100` dans le benchmark concerné.
- [x] Réécrire/supprimer les benchmarks et probes qui lisaient encore le CPU raw-cone.
- [x] Relancer les benchmarks ciblés `phase2-synthetic-cone-parity` et `phase2-synthetic-cone-performance` sur le chemin GPU.
- [x] Valider avec `tsc` et `svelte-check`.

## Lot W7 — Dynamic Town raw-cones lookup + dette CPU liée

Objectif: faire évoluer `DynamicTownPrecompute` vers les données réellement
consommées par `raw-cones`, puis nettoyer la dette CPU devenue transitoire.

Ce sous-lot doit être traité avant la clôture documentaire finale, car il modifie
le contrat de données et le chemin de replay annuel.

### W7.1 — Contrat dynamique par profil

Statut : **spécification figée**. L’implémentation appartient à W7.2.

W7.1 fixe le contrat cible, pas l'implémentation. Le but est de rendre explicite
ce que le replay annuel doit fournir au runtime GPU.

Le contrat public doit être un **GPU output contract** centré sur les lookup tables.
Les tables de liens détaillées restent internes à la préparation si besoin.

Invariants W7.1:
- les buffers publiés restent GPU-residents jusqu'au changement d'année
- les tables de lookup sont la seule sortie publique consommée par `raw-cones`
- le contrat final est décliné en deux interfaces par profil, avec un type commun
  minimal si nécessaire

### Shape cible

Public runtime output:
- `roadAlpha`
- `cityPrevLinkIndexBySample`
- `cityNextLinkIndexBySample`

Internal preparation only:
- `citiesDict`
- `terrestrialLinks`
- `cityLinkRanges`
- `cityLinkOffsets`
- `cityLinkCounts`
- `cityLinkDestinationIndexes`
- `cityLinkAzimuthRadians`
- `cityLinkAlphaRadians`
- `cityFastestTerrestrialAlphaRadians`

### Cible de sortie

Le contrat W7.1 doit fournir, pour chaque année et pour chaque profil, une sortie GPU-
résidente directement consommable par `raw-cones`.

- entrée: année courante + `preparedDataset` + `staticTown` + timeline scientifique
- sortie: buffers lookup prêts pour le dispatch GPU
- fallback: `roadAlpha` lorsque la ville n'a aucun lien actif
- invariant: le comportement fonctionnel reste équivalent entre `webgpu` et `webgl2`
- invariant: les buffers restent GPU-residents jusqu'au changement d'année

### Pseudo-code cible

1. Lire les liens annuels actifs pour l'année courante.
2. Construire une vue triée par azimut local pour chaque ville.
3. Pour `webgpu`, calculer `prev/next` par ville et par sample d'azimut.
4. Pour `webgl2`, calculer la même sortie fonctionnelle avec une implémentation adaptée
   au backend.
5. Publier uniquement les buffers GPU-résidents nécessaires au runtime.
6. Laisser les structures de préparation détaillées dans le scope interne si elles sont
   encore utiles.

- [x] Définir des variantes par profil de `DynamicTownPrecompute` (`webgpu`, `webgl2`).
- [x] Retirer `citiesDict` et les buffers de construction du contrat public; exposer les lookup tables GPU-résidentes nécessaires, dont `cityLinkRanges`.
- [x] Garder seulement les lookup tables publiques nécessaires au runtime GPU et les
      rendre GPU-résidents.
- [x] Faire de `DynamicTownPrecompute` un producteur de buffers pour `raw-cones`, pas un
      simple retour TypeScript orienté CPU.
- [x] Stabiliser un contrat de sortie compatible avec `raw-cones` sans regrouper les
      buffers intermédiaires dans une structure CPU unique.
- [x] Définir explicitement que `webgpu` et `webgl2` peuvent diverger en interne tant que
      le contrat public de sortie de lookup reste identique pour le runtime.
- [x] Valider ce contrat avec des tests de type, des tests unitaires, un e2e et un
      benchmark de replay annuel sur le chemin GPU.
- [x] Considérer W7.1 terminé uniquement quand le contrat est typé, les tests unitaires
      ciblés passent, et le runtime consomme la nouvelle sortie GPU sans readback dans le
      chrono.
- [x] Pour `webgpu`, produire des tables `prev/next` par ville et par sample en azimut
      NED local, avec wrap-around angulaire.
- [x] Pour `webgl2`, produire le même comportement fonctionnel que `webgpu` avec des
      tables `prev/next`, tout en gardant une implémentation adaptée au backend.
- [x] Prévoir `roadAlpha` comme fallback pour les villes sans lien actif.
- [x] Retirer explicitement `cityLinkDestinationIndexes` et
      `cityFastestTerrestrialAlphaRadians` du contrat public si le runtime n’en a plus
      besoin.
- [x] Définir clairement que les tables triées internes ne sont pas exposées comme API
      runtime tant qu’elles ne sont nécessaires qu’à la préparation.
- [x] Documenter l’ordre de calcul: données annuelles → lookup tables → `raw-cones`.
- [x] Marquer W7.1 terminé uniquement quand les deux contrats par profil existent et
      que le runtime consomme les lookup tables sans readback dans le chrono.

### W7.2 — Lookup tables GPU

Statut : **implémentation terminée**. Les tables `prev/next` sont produites
par le helper commun et uploadées dans les backends `webgpu` et `webgl2`.

- [x] Ajouter `cityPrevLinkIndexBySample` et `cityNextLinkIndexBySample` côté WebGPU.
- [x] Produire les tables de lookup au changement d’année, côté GPU quand c’est le plus
      rapide.
- [x] Définir un algorithme `webgpu` de construction des tables `prev/next` par ville et
      par sample.
- [x] Définir pour `webgl2` une stratégie de construction des mêmes tables `prev/next`
      avec une implémentation adaptée aux textures / shaders du backend.
- [x] Décrire le coût mémoire de ces buffers dans la doc de conception si besoin.
- [x] Conserver les tables de liens triées comme données internes si elles sont encore
      nécessaires à la construction des lookup tables, sans les exposer au runtime.

### W7.3 — Intégration `raw-cones`

- [x] Brancher `raw-cones` sur ces tables et supprimer le scan complet des liens par rayon.
- [x] Vérifier que le replay annuel expose directement les données attendues par le
      shader.
- [x] Garder les readbacks hors section chronométrée dans les benchmarks.
- [x] Ajuster le benchmark pour comparer les profils et les algorithmes d'intersection sur
      le nouveau chemin `raw-cones`.
- [x] Faire diverger l’implémentation `raw-cones` selon le profil: lookup direct WebGPU,
      binning + lookup pour WebGL2.
- [x] Mesurer en priorité le replay annuel end-to-end jusqu’aux buffers prêts pour le
      runtime GPU.

Validation finale: `tests/unit/compute/raw-cones-lookup.test.ts`,
`tests/unit/domain/precompute.test.ts` et
`tests/e2e/benchmarks/phase2-synthetic-cone-parity-benchmark.spec.ts` et `tests/e2e/benchmarks/phase2-synthetic-cone-performance-benchmark.spec.ts` passent.

### W7.4 — Dette CPU liée

- [x] Analyser `computeDynamicTownPrecompute` et ses helpers.
- [x] Analyser aussi `projectAppGeographicPoint` et ses consommateurs pour confirmer
      si elle reste utile dans le chemin replay / fallback.
- [x] Supprimer les buffers intermédiaires qui ne servent plus au runtime.
- [x] Réduire les dépendances du pipeline annuel aux helpers CPU de préparation.

## Lot W8 — Documentation et hygiène

Objectif: faire correspondre la doc à la nouvelle architecture une fois W7 stabilisé.

- [x] Mettre à jour `docs/lots/README.md` et les lots liés si la hiérarchie change.
- [x] Retirer les mentions d’un profil CPU applicatif dans la documentation.
- [x] Refléter la réserve hybride de la precompute static-town dans les docs.
- [x] Finaliser les renvois doc après stabilisation du contrat `DynamicTownPrecompute`.

Clôture W8: l'index des lots reflète désormais Lot W comme lot historique clos, et la documentation de replay/topologie pointe vers le contrat annuel `DynamicTownPrecompute` stabilisé.

## Dépendances

- W1 est préalable à tous les autres lots.
- W2 dépend de W1.
- W3 peut avancer en parallèle de W2, mais ne doit pas casser le pipeline hybride.
- W4 dépend de W3 et de la réécriture des benchmarks.
- W5 dépend de W4 pour éviter les doublons de logique.
- W6 dépend de W2/W3 pour mesurer le bon chemin.
- W7 dépend du chemin GPU stabilisé par W2/W3/W6.
- W8 suit après stabilisation de W7.

## Todo

- [x] Valider le tableau d’audit final.
- [x] Découper la precompute static-town en étapes GPU/CPU.
- [x] Supprimer le precompute raw-cone CPU du runtime.
- [x] Supprimer `src/lib/compute/cpu` du projet applicatif.
- [x] Déplacer/supprimer les helpers CPU de référence.
- [x] Refaire les benchmarks sur le chemin GPU.
- [x] Synchroniser la documentation.

## Référence

- Audit: `docs/lots/precompute-audit-table.txt`
- Plan global: `docs/project/app-fluidity-rebuild-plan.md`
