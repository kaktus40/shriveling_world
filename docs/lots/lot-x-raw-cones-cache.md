# Lot X — Cache CPU des raw-cones + warmup idle + priorité utilisateur

Statut : **clos**. Le cache par année, le warmup idle, la priorité utilisateur
et la purge dataset sont livrés et testés (`tests/unit/application/raw-cones-cache.test.ts`,
`tests/unit/application/annual-cache.test.ts`).

## Goal

Mettre en place un cache CPU des `raw-cones` du dataset courant, par année, afin de :

1. produire un premier résultat immédiatement au chargement du dataset pour l’année courante,
2. pré-calculer en arrière-plan les années restantes quand l’application est idle,
3. prioriser une année demandée par l’utilisateur si elle n’est pas encore en cache,
4. garder l’UI fluide pendant la préparation, puis la libérer dès que `final-cones` est prêt,
5. purger l’intégralité du cache au changement de dataset.

## Contexte

- Le cache `raw-cones` doit être **CPU-résident**.
- Le cache ne dépend pas du profil runtime (`webgl2` / `webgpu`).
- Le cache ne dépend pas de `coneLengthMeters`, `angularPrecision`, `algorithmMode` ni `stabilityLimit`.
- `raw-cones` est calculé une seule fois à la précision maximale retenue pour ce cache.
- Les étapes suivantes du pipeline cône doivent consommer ce cache sans le dupliquer inutilement.

## Contraintes de conception

- Clé de cache : `year`.
- Purge complète au switch de dataset.
- Aucune stratégie LRU tant que l’on assume le cache complet des années du dataset courant.
- Le cache doit être rempli en arrière-plan, sans bloquer l’interaction utilisateur.
- Une année demandée par l’utilisateur doit passer en priorité sur le warmup idle.

## Impact sur le pipeline cône

Le cache `raw-cones` entraîne une révision de la chaîne suivante :

1. `raw-cones` devient la source CPU de référence immédiate pour l’année courante.
2. `cone-intersections` doit attendre la disponibilité du `raw-cones` demandé si l’année n’est pas encore chaude.
3. `final-cones` est le point de libération de l’UI pour un changement d’année non cachée.
4. Les backends GPU consomment la source CPU cached, sans re-simuler les années déjà produites.

## Séquence cible

### Au chargement du dataset

1. Charger le dataset.
2. Calculer immédiatement le `raw-cones` de l’année courante.
3. Produire `cone-intersections`.
4. Produire `final-cones`.
5. Afficher le premier résultat.
6. Démarrer le warmup idle des années restantes.

### Si l’utilisateur demande une année non cachée

1. Marquer l’UI comme temporairement en attente.
2. Prioriser le calcul du `raw-cones` de l’année demandée.
3. Enchaîner `cone-intersections`.
4. Enchaîner `final-cones`.
5. Libérer l’UI dès que le rendu final est prêt.
6. Reprendre ensuite le warmup idle.

## Plan d’implémentation

### X0 — Contrat

- Définir le payload CPU directement consommable par `cone-intersections` et `final-cones`.
- Définir l’interface du cache dataset-scoped.
- Définir l’état `pending | ready | failed`.
- Définir le mode priorité vs warmup.

### X1 — Cache CPU raw-cones

- [x] Implémenter `schedule(years: readonly number[])` pour enregistrer la file idle dans l’ordre fourni.
- [x] Traiter la première année de `schedule(...)` comme l’année courante à produire en priorité.
- [x] Implémenter `get(year)` pour retourner l’année si elle est prête ou interrompre la file idle afin de la produire en priorité.
- [x] Dédoublonner les calculs concurrents pour une même année.
- [x] Ajouter `dispose()` pour purge complète au switch dataset.
- [x] Vider l’ancien cache à chaque appel de `schedule(...)`.

### X2 — Warmup idle

- [x] Planifier la génération des années non encore cachées pendant les phases idle, dans l’ordre reçu par `schedule(...)`.
- [x] Garantir qu’un calcul utilisateur prioritaire interrompt la file idle.
- [x] Conserver l’UI réactive pendant les calculs en arrière-plan.

### X3 — Intégration pipeline cône

- [x] Consommer le cache au chargement initial du dataset.
- [x] Consommer le cache lors d’une demande d’année utilisateur.
- [x] Faire remonter le statut de disponibilité jusqu’au viewport.
- [x] Vérifier l’impact sur `cone-intersections` et `final-cones`.

### X4 — UI et temporisation

- [x] Afficher un état d’attente explicite uniquement quand `raw-cones` manque pour l’année demandée.
- [x] Libérer l’UI dès que le rendu final est prêt.
- [x] Garder la navigation et les autres panneaux interactifs quand l’année est déjà en cache.

### X5 — Tests

- [x] Test d’initialisation sur l’année courante.
- [x] Test d’ordre strict de la file idle fournie à `schedule(...)`.
- [x] Test de purge au changement de dataset.
- [x] Test de priorité sur année non cachée.
- [x] Test de warmup idle sans blocage UI.
- [x] Test de cohérence pipeline `raw-cones -> intersections -> final`.

### X6 — Documentation

- Mettre à jour les lots connexes et la roadmap.
- Documenter la consommation mémoire par année.
- Documenter l’impact sur les étapes `cone-intersections` et `final-cones`.

### Notes de livraison

- Le lot est maintenant complet: le warmup idle est relancé depuis le pipeline et les tests couvrent le cache, la priorité et le retour sur une année déjà chaude.
- Le cache `raw-cones` reste CPU-résident, mais la source consommée par les étapes suivantes est le payload annuel déjà calculé, sans recomputation de l’année chaude.
- Le `final-cones` ne duplique plus les données amont: il consomme `rawConeRimEcef` et ne rejoue que la finalisation quand la projection ou la restriction change.

## Lotissage

| Lot | Contenu | Sortie attendue |
|---|---|---|
| X0 | Contrat du cache | interfaces, états, clés, cycle de vie |
| X1 | Cache raw-cones CPU | cache par année, purge dataset, dédoublonnage |
| X2 | Warmup idle | préchauffage des années restantes en arrière-plan |
| X3 | Intégration pipeline | consommation du cache par intersections/final |
| X4 | UI/temporisation | attente utilisateur, reprise au final-cones |
| X5 | Tests | non-régression, priorité, purge, idle |
| X6 | Doc | roadmap et conséquences pipeline |

## Critères d’acceptation

- Le dataset courant produit un premier rendu sans délai artificiel.
- Le `raw-cones` de l’année courante est disponible dès le chargement.
- Les années restantes sont warmées en arrière-plan.
- Une année absente du cache est priorisée sans casser l’UI.
- Le changement de dataset purge complètement le cache.
- `cone-intersections` et `final-cones` restent cohérents avec la source CPU cached.

## Budget mémoire

- Une entrée `RawConePrecompute` contient deux tableaux principaux: `coneAlphaRadians` et `rawConeRimEcef`.
- Taille par année: `20 * cityCount * azimuthSampleCount` octets, hors overhead des objets JavaScript.
- Décomposition: `4 * cityCount * azimuthSampleCount` octets pour `coneAlphaRadians` + `16 * cityCount * azimuthSampleCount` octets pour `rawConeRimEcef`.
- Le cache complet du dataset reste donc linéaire en `#villes × #échantillons` et n’implique pas de duplication côté `cone-intersections` / `final-cones`.
- `cone-intersections` ajoute seulement ses buffers de travail par exécution, et `final-cones` réutilise les sorties précédentes tant que l’année ne change pas.
- Si le budget mémoire devient trop élevé, un lot ultérieur devra introduire une politique de compression ou de limitation.
