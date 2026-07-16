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
- `computeStaticTownPrecomputeCpu` est une exception contrôlée: il reste comme point
  d'entrée hybride, car la sélection des voisins par secteur peut rester partiellement
  CPU.
- Les autres helpers CPU de `src/lib/domain/precompute` ne doivent plus vivre comme
  API applicative.

## Tracé d'audit

La colonne `Ma decision` du tableau d'audit doit aboutir à trois catégories:

- `supprimer` : hors runtime, hors référence utile.
- `déplacer` : utile mais hors du runtime applicatif.
- `réserver` : `computeStaticTownPrecomputeCpu`, à refactorer en hybride.

## Lot W1 — Cadrage d'interface et tri d'audit

Objectif: rendre l’audit exécutable sans ambiguïté.

- [x] Relire `docs/lots/precompute-audit-table.txt` et figer les
      colonnes `Decision` / `Ma decision` / `Appelants`.
- [x] Classer `computeStaticTownPrecomputeCpu` en **réserve hybride**.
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

## Lot W2 — Refactor hybride de `computeStaticTownPrecomputeCpu`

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
- [x] Vérifier que `dispatchConeIntersections` et `dispatchCombinedRawFinal` consomment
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

## Lot W5 — Déplacement des helpers CPU de référence

Objectif: isoler la référence CPU des chemins applicatifs.

- [x] Déplacer les helpers CPU utilisés par les tests hors de `src/lib/domain/precompute`.
- [x] Remplacer les imports app par des fixtures de test dédiées si besoin.
- [x] Supprimer ce qui n’est plus utile à la comparaison ou à la validation.

Validation finale: aucun oracle CPU d'intersection ne subsiste dans les tests ou
benchmarks, et les helpers de référence associés ont été supprimés.

## Lot W6 — Benchmarks et validation

Objectif: réaligner la mesure sur le GPU réel.

- [x] Corriger `tests/e2e/benchmarks/phase2-synthetic-cone-benchmark.spec.ts`
      pour mesurer le stage GPU raw-cones.
- [x] Fixer `neighborLimit = 100` dans le benchmark concerné.
- [x] Réécrire/supprimer les benchmarks et probes qui lisaient encore le CPU raw-cone.
- [x] Relancer le benchmark ciblé `phase2-synthetic-cone-benchmark` sur le chemin GPU.
- [x] Valider avec `tsc` et `svelte-check`.

## Lot W7 — Documentation et hygiène

Objectif: faire correspondre la doc à la nouvelle architecture.

- [ ] Mettre à jour `docs/lots/README.md` et les lots liés si la hiérarchie change.
- [ ] Retirer les mentions d’un profil CPU applicatif dans la documentation.
- [ ] Refléter la réserve hybride de `computeStaticTownPrecomputeCpu` dans les docs.

## Dépendances

- W1 est préalable à tous les autres lots.
- W2 dépend de W1.
- W3 peut avancer en parallèle de W2, mais ne doit pas casser le pipeline hybride.
- W4 dépend de W3 et de la réécriture des benchmarks.
- W5 dépend de W4 pour éviter les doublons de logique.
- W6 dépend de W2/W3 pour mesurer le bon chemin.
- W7 peut suivre en parallèle une fois W1 stabilisé.

## Todo

- [ ] Valider le tableau d’audit final.
- [ ] Découper `computeStaticTownPrecomputeCpu` en étapes GPU/CPU.
- [x] Supprimer le precompute raw-cone CPU du runtime.
- [ ] Supprimer `src/lib/compute/cpu` du projet applicatif.
- [ ] Déplacer/supprimer les helpers CPU de référence.
- [ ] Refaire les benchmarks sur le chemin GPU.
- [ ] Synchroniser la documentation.

## Référence

- Audit: `docs/lots/precompute-audit-table.txt`
- Plan global: `docs/project/app-fluidity-rebuild-plan.md`
