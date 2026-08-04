# Lot Z - Atlas des voisins + courbes compactes

Note de lecture: ce lot contient le cadrage et les décisions de transition; les contrats runtime courants ont ensuite été réduits et alignés sur les buffers compacts.

Statut : **terminé**. Le voisinage spiralé, la compaction des courbes, le builder annuel partagé et le warmup UI sont implémentés et vérifiés.

## But

1. Réduire les buffers pairwise temporaires à un atlas de calcul transitoire.
2. Produire un atlas final de voisins en `O(cities x neighborLimit)`.
3. Construire les courbes avec un buffer final en `O(edges)` quand cela suffit.
4. Introduire un builder annuel partagé `(azimut, alpha)` pour courbes et cônes.

## Constat

- Les métriques pairwise restent calculées à la demande pendant la construction interne.
- La sortie runtime doit rester compacte et ne pas exposer d'atlas pairwise dense durable.
- Le résultat consommable par le pipeline cônes doit rester compacté en `cities x neighborLimit`.
- `neighborLimit` doit agir comme une simple troncature logique du tableau spiralé.
- Changer `sectorCount` ou l'année change les échantillons à construire.
- Les courbes ont besoin d'invariants et de points de contrôle, mais leur sortie finale peut rester en `O(edges)` si le rendu le permet.

## Spirale attendue

Pour chaque ville A et un `sectorCount = N`:

- les `N` premières entrées sont les plus proches voisins de chaque secteur
- les `N` suivantes sont les deuxièmes plus proches voisins de chaque secteur
- puis les troisièmes, etc.
- `neighborLimit` ne fait que tronquer cette spirale interleavée

## Faisabilité

- Faisable en CPU immédiatement, avec un coût de mise en place faible.
- Faisable en GPU si la sélection top-k est mesurée comme hotspot réel.
- Le GPU est préférable uniquement si la reconstruction à la volée devient le goulot d'étranglement.
- Le chemin le plus sûr est: calculs géométriques temporaires -> échantillonnage annuel `(azimut, alpha)` -> buffers finaux compacts.

## Gains espérés

- Mémoire: forte réduction sur les buffers voisins, de `O(cities²)` à `O(cities x 100)`.
- Cache locality: meilleure compaction pour les étapes suivantes du pipeline cônes.
- Débit: moins de données à relire dans les shaders et moins de transferts inutiles.
- Courbes: si la sortie finale reste en `O(edges)`, gros gain par rapport à un stockage pairwise durable.

## Inconvénients

- `sectorCount` et l'année deviennent des événements de reconstruction.
- Le pipeline de construction doit gérer des tableaux d'indirection supplémentaires.
- La version GPU ajoute de la complexité et n'est pas forcément rentable si le dense pairwise n'est pas le hotspot principal.
- Les courbes ne peuvent être compactées en `O(edges)` que si le rendu accepte une reconstruction paramétrique ou une tessellation tardive.

## Plan proposé

### Z1 - Voisins compacts

- Garder les calculs pairwise strictement temporaires pour les métriques seulement.
- Calculer les voisins top-k par secteur.
- Interleaver la sélection en spirale.
- Invalider le cache quand `sectorCount` ou l'année change.

### Z2 - Courbes compactes

- Séparer les invariants de courbe et les points de contrôle.
- Garder un buffer final `O(edges)` pour les courbes si le pipeline de rendu le permet.
- Réserver la reconstruction dense aux phases de construction uniquement.
- Mutualiser le builder annuel des couples `(azimut, alpha)` avec le pipeline cônes.
- [x] Remonter les points de contrôle de courbe dans les invariants statiques.
- [x] Ajouter un builder annuel partagé côté domaine pour les sorties courbes/cônes.
- [x] Ajouter un benchmark courbes annuel sur le vrai chemin UI (`npm run benchmark:curve-year-replay`).

### Z3 - GPU opérationnel

- Mesurer le coût CPU avant de déplacer la sélection top-k en GPU.
- N'activer le GPU que si le gain est démontré.

## Critères d'acceptation

- `neighborLimit` agit comme une simple troncature du tableau spiralé.
- Un changement de `sectorCount` ou d'année force une reconstruction complète.
- Le buffer final des courbes reste en `O(edges)` si la chaîne de rendu le permet.
- Les atlas pairwise ne persistent pas au-delà de la phase de construction.

## Questions ouvertes (toutes tranchées)

- [x] Faut-il faire la spirale en CPU ou sur GPU par défaut ? — **Décision** : CPU
  opérationnel (mesures Z4: CPU ~0.33–1.83ms vs GPU ~9.07–9.97ms sur 50–200
  villes); le GPU reste réservé aux tests de parité.
- [x] Les courbes peuvent-elles être consommées comme buffer paramétrique final sans tessellation dense durable ? — **Décision** : oui, buffer final `O(edges)` via invariants + points de contrôle séparés.
- [x] Faut-il conserver un atlas dense de courbes ou seulement un atlas d'indirection vers les edges ? — **Décision** : atlas dense supprimé; seule l'indirection `curveEdgePairs` persiste.
- [x] Faut-il mutualiser le builder annuel `(azimut, alpha)` entre courbes et cônes ? — **Décision** : oui, builder annuel partagé côté domaine (consommé par les deux pipelines).

## Plan d'implémentation

### Z0 - Verrouillage des contrats

- [x] Ajouter `sectorCount` aux signatures de cache qui dépendent de la topologie voisinage.
- [x] Définir le contrat final du voisinage spiralé: `cities x neighborLimit`, ordre interleavé par secteur.
- [x] Définir le contrat final des courbes: `O(edges)` en sortie, atlas dense seulement si nécessaire à la construction.
- [x] Décider si le calcul annuel `(azimut, alpha)` doit être GPU opérationnel avec CPU réservé à la parité.

### Z1 - Atlas pairwise transitoire

- [x] Conserver l'atlas dense `cities x cities` uniquement pour calculer azimut et invariants pendant la construction.
- [x] Écrire les helpers d'adressage/lecture pour les métriques pairwise temporaires.
- [x] Vérifier que les textures pairwise ne sont plus conservées après construction du voisinage compact.

### Z2 - Voisinage spiralé compact

- [x] Calculer les candidats par secteur puis les interleaver en spirale.
- [x] Garantir que `neighborLimit` ne fait qu'une troncature du tableau spiralé.
- [x] Faire de `sectorCount` et de l'année des événements de reconstruction complète.
- [x] Ajouter des tests sur l'ordre des voisins et l'invalidation au changement de secteur.

### Z3 - Courbes compactes

- [x] Séparer explicitement invariants de courbe et points de contrôle.
- [x] Garder le buffer final des courbes en `O(edges)` si la chaîne de rendu le permet.
- [x] N'utiliser un atlas dense de courbes que comme artefact de construction si aucune forme compacte ne suffit.
- [x] Ajouter un test de taille mémoire/contrat pour confirmer l'absence de buffer pairwise durable.
- [x] Valider le replay annuel des courbes via benchmark Playwright.
- [x] Ajouter un smoke e2e du warmup d'année dans l'UI.

### Z4 - Parité CPU / Benchmark

- [x] Mesurer le temps CPU du top-k spiralé sur un dataset représentatif.
- [x] Comparer avec une version GPU pour valider la parité.
- [x] Garder la voie CPU uniquement pour les tests et benchmarks de parité.

### Mesures

- 50 villes: CPU ~0.33 ms, GPU ~9.07 ms.
- 100 villes: CPU ~0.77 ms, GPU ~9.97 ms.
- 200 villes: CPU ~1.83 ms, GPU ~9.50 ms.
- Conclusion: le warmup a réduit le coût fixe GPU, mais il reste largement au-dessus du CPU sur ces tailles. C’est maintenant une base d’évaluation crédible pour des charges plus grandes.
- Décision: le calcul annuel `(azimut, alpha)` est GPU opérationnel; la voie CPU reste dans les tests et benchmarks de parité.

## Contrat Cible

Voir: [`docs/domain/gpu-runtime-target-contract.md`](gpu-runtime-target-contract.md)

## Vérifications attendues

- `neighborLimit` tronque, ne re-trie pas. [ok]
- `sectorCount` provoque un rebuild complet. [ok]
- Le chemin final des courbes reste `O(edges)` si le rendu le permet. [ok]
- Aucun atlas dense pairwise n'est conservé comme artefact final. [ok]

## Conformité Scientifique Et Runtime

- `alpha = atan(sqrt((maximumSpeed / ambientSpeed)^2 - 1))` reste la loi canonique.
- `Road` est la référence terrestre de base et la borne scientifique inférieure.
- Les modes terrestres plus lents que `Road` sont signalés puis clampés avant calcul.
- Le runtime ne transporte que des buffers compacts consommables par les shaders.
- `StaticTownPrecompute` expose un atlas réduit des invariants utiles au dataset, plus les lookups nécessaires.
- Le contrat annuel cible est `roadAlpha + terrestrialLinks + cityLinkRanges`.
- Les courbes consomment un contrat annuel edge-major fondé sur `curveEdgePairs`, `curveControlPointsEcef`, `theta`, `modelledSpeedKph` et `speedRatio`.
- La voie CPU reste dans `tests/` et les benchmarks de parité uniquement.

## Dépendances

- Lot Y pour la gestion atlas pairwise adaptative.
- Lot T pour le contrat de pipeline cône.
- Lot V pour la réutilisation des courbes et leur cycle de vie rendu.

## Clôture

- Le lot Z est clos côté code et côté vérifications.
