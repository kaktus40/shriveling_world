# TODO List : Mise en conformite du code avec la Cartographie des Donnees (Audit V3)

> **Note** : Ce document est un rapport d'audit. Les tickets actionnables sont dans [`docs/project/app-fluidity-rebuild-plan.md`](../project/app-fluidity-rebuild-plan.md#next-tickets).
>
> **Statut : convergence terminée** — tous les items ci-dessous sont clos
> (tickets 1–4 du plan, lots T/U/V/W/Z). Un seul écart documentaire subsiste :
> la couverture e2e des erreurs de compilation / readback shader (dernier item
> de « Reprise produit »), non couverte par un test dédié. Les items sont
> conservés comme historique de convergence.

Cette liste detaille les actions techniques restantes pour finaliser la branche de migration.

The cone, curve, and country pipelines are fed by the same dataset and must
be treated as three parallel branches of the same Babylon scene. Shared events
such as dataset and year changes should fan out to the three pipelines in
parallel, then converge on the Babylon adapters together.

---

## Suite Prioritaire Après `final-countries`

- [ ] **Priority 1: déclinaison GPU du chemin pays**
  - [x] Transformer `final-countries` en vrai pass runtime WebGL2/WebGPU.
  - [x] Factoriser la logique de finalisation pays dans `compute/shared` et l’exposer par des wrappers `runWebGl2FinalCountriesPass` / `runWebGpuFinalCountriesPass`.
  - [x] Faire alimenter Babylon uniquement par la sortie de ce pass.
  - [x] Vérifier la parité de replay entre référence, WebGL2 et WebGPU sur les changements de dataset, projection et paramètres pays.

- [x] **Stabilisation de la compilation TypeScript**
  - [x] Corriger les erreurs `tsc` encore présentes hors du lot `final-countries`.
  - [x] Prioriser `src/lib/application/*`, `src/workers/compute-worker.ts` et les tests qui cassent la validation globale.
  - [x] Refaire un `tsc --noEmit` propre après correction.

- [x] **Branchement Babylon des pays**
  - [x] Ajouter l'adaptateur Babylon pour les pays dans `app`.
  - [x] Faire remonter `finalCountries` depuis `ComputeResult` jusqu'au rendu.
  - [x] Créer ou réutiliser les meshes pays au même titre que les cônes et les courbes.
  - [x] Vérifier la suppression des meshes obsolètes lors d’un changement de dataset.

- [x] **Alignement complet du contrat `final-countries`**
  - [x] Décider si le pays final reste un stage de référence ou devient un vrai kernel GPU dédié.
  - [x] Si le kernel GPU est retenu, remplacer la simple finalisation GeoJSON par un dispatch réel WebGL2/WebGPU.
  - [x] Harmoniser les timings, les diagnostics et les contrats de buffers entre référence, WebGL2 et WebGPU.

- [x] **Mode canonique partagé de sortie des cônes**
  - [x] Ajouter un paramètre unique au kernel `final-cones` pour sélectionner le niveau de restriction à appliquer.
  - [x] Couvrir les 4 modes attendus par l’IHM et les profils techniques:
    - [x] cônes libres, équivalent `raw-cones`;
    - [x] cônes limités uniquement par les frontières des pays;
    - [x] cônes limités uniquement par les intersections avec les autres cônes;
    - [x] cônes limités à la fois par les frontières des pays et par les intersections inter-cônes.
  - [x] Propager ce contrat dans la référence, WebGL2 et WebGPU.
  - [x] Définir la règle de replay minimale quand seul ce paramètre change.
  - [x] Mettre à jour les schémas et la documentation de flux pour expliciter ce paramètre.

- [x] **Nettoyage du vocabulaire runtime**
  - [x] Garder `runtime/` comme nom canonique du socle partagé.
  - [x] Conserver uniquement les compatibilites transitoires nécessaires sans les exposer comme vocabulaire métier.

- [x] **Refonte fluidité d'abord autour de `app`**
  - [x] Faire de `app` la page principale de référence et considérer `workspace` et les autres vues comme des déclinaisons spécialisées de cette même logique d'interaction.
  - [x] Repartir d'une architecture où le runtime calcul reste vivant pendant toute la vie de la page, comme dans la branche `master`, avec un contexte, des programmes et des textures persistants.
  - [x] Revoir le contrat des événements pour distinguer clairement:
    - [x] changement de dataset;
    - [x] changement d'année;
    - [x] changement de mix de projection;
    - [x] changement des paramètres de projection;
    - [x] changement du profil runtime;
    - [x] changement d'état d'affichage des couches métier.
  - [x] Supprimer tout chemin qui relance un chargement complet du workspace pour une interaction locale année/projection.
  - [x] Rendre les replay strictement minimaux:
    - [x] année: repartir du cache annuel et rejouer seulement les passes dépendantes;
    - [x] mix de projection: rejouer seulement les passes finales concernées;
    - [x] paramètres de projection: rejouer les mêmes passes finales sans reconstruire les caches amont;
    - [x] profil de calcul: basculer le backend sans relecture du dataset.
  - [x] Reprendre la logique de `GPUComputer.calculate()` comme modèle de conception:
    - [x] un runtime unique et persistant;
    - [x] update des uniforms et textures sans recréation des objets GPU;
    - [x] replay ciblé sur les passes finales au lieu d'une recomputation globale.
  - [x] Revoir l'orchestrateur `app` pour qu'il ne mélange plus chargement de dataset et replay d'interaction.
  - [x] Repenser les caches annuels pour qu'ils soient injectés intelligemment dans les passes finales des deux profils runtime quand la donnée est déjà disponible.
  - [x] Prévoir un warm-up des kernels au démarrage de `app`, sans affichage de modale hors chargement initial du dataset.
  - [x] Reprendre les tests e2e en partant du comportement attendu:
    - [x] ouverture de `app` sans dataset chargé automatiquement;
    - [x] chargement explicite d'un dataset réduit;
    - [x] vérification de la génération des meshes Babylon;
    - [x] vérification de la fluidité perçue sur les changements d'année et de projection.
  - [x] Si la dette de structure devient trop coûteuse, créer une nouvelle branche de reprise et reconstruire l'application autour de cette cible de fluidité plutôt que d'empiler des corrections locales.

- [x] **Reprise produit**
  - [x] Consolider l’IHM `app` pour les pays, cônes et courbes.
  - [x] Reprendre les tests e2e réduits sur les deux profils runtime.
  - [x] Mettre à jour les tests e2e Playwright pour couvrir les kernels WebGL2 et WebGPU avec des datasets réduits.
    - [x] Prévoir au moins un scénario par profil runtime pour `final-cones`, `final-countries` et `final-curves`.
    - [x] Vérifier l’initialisation des contextes sans chargement automatique de dataset.
    - [x] Utiliser des fixtures réduites pour rester compatibles avec le chemin de référence et garder les temps de test bornés.
    - [x] Valider le replay année/projection et un contrôle de rendu minimal après chaque changement d’état.
    - [ ] Couvrir les erreurs de compilation / readback shader sur WebGL2 et WebGPU. _(écart documentaire — aucun test e2e dédié)_
  - [x] Valider la fluidité des changements d’année et de projection après branchement complet.

---

## Phase 3 : Phase Operationnelle (Calcul Dynamique)

### 3.1 Pipeline des Cones (GPU)
- [x] **Câblage Orchestrateur / Cache**
- [x] **Implementation Kernel `final-cones`**
    - [x] UV Calculation (Sphérique)
    - [x] Câblage projection et clipping
    - [x] Garder le pipeline des cônes coordonne en parallelle avec les courbes et les pays sur les evenements partages.

### 3.2 Courbes (GPU)
- [ ] **Parité finale du Kernel `curve-geometry`** :
    - [x] Le kernel est branché dans les profils WebGL2 et WebGPU ainsi que dans le rendu applicatif.
    - [x] Ajouter un test de caractérisation du contrat `final-curves-precompute` sur le mix de projection et l’année sélectionnée.
    - [x] Valider la projection des courbes avec les mêmes conventions de mix que les cônes.
    - [x] Vérifier le contrat de replay sur changement d'année et de projection pour éviter toute divergence entre cache annuel et rendu final.
    - [x] Garder le pipeline des courbes coordonne en parallelle avec les cônes et les pays sur les evenements partages.

### 3.3 Pays : Extrusion & Projection (GPU)
- [x] **Finalisation du chemin pays vers `final-countries`** :
    - [x] Le kernel de préparation existe et les tests unitaires ciblés sont présents.
    - [x] Le helper provisoire WebGPU a été supprimé du chemin runtime.
  - [x] Introduire le contrat canonique final `final-countries` pour la sortie pays.
  - [x] Intégrer le résultat dans un contrat de phase canonique partagé.
  - [x] Supprimer les `any` restants et réconcilier le type de résultat avec le pipeline GeoJSON.
  - [x] **Test** : Vérifier la projection des sommets extrudés (Position vs UVs) après intégration du contrat de phase final.
  - [x] Garder le pipeline des pays coordonne en parallelle avec les cônes et les courbes sur les evenements partages.

---

## Phase 4 : Mise a jour Babylon.js

- [x] **Optimisation du Renderer**
    - [x] Utiliser exclusivement `mesh.updateVerticesData` pour injecter les buffers GPU (Positions + UVs).
    - [x] **Test** : Vérifier que le nombre de draw calls reste stable (instanciation unique).
- [x] **Feedback Utilisateur (Warming UI)**
    - [x] Afficher un indicateur si l'annee demandee est en cours de warming.

---

## Phase 5 : Alignement des Profils (WebGL2)

- [x] **Refactoring du Backend WebGL2 (Phase 5)**
    - [x] Créer un test d'intégration pour le pipeline WebGL2 (prérequis).
    - [x] Ajouter un test de caractérisation de parité WebGL2/WebGPU.
    - [x] Adapter `src/lib/compute/webgl2/backend.ts` pour intégrer le `WarmingOrchestrator`.
    - [x] Appliquer la structure de double-buffering aux passes WebGL2 (final-cones, final-countries).
    - [x] Assurer que `runWebGl2ConeStages` vérifie le cache avant de dispatcher les shaders.
    - [x] Intégrer `curve-geometry` dans le `WarmingOrchestrator` et refactoriser `runWebGl2CurveGeometryPass` pour utiliser le cache pré-calculé.

---

## Phase 6 : Restrict CPU Backend (Test-Only Mode)

- [x] **1. Registre** : Séparer le `cpu` backend dans `createDefaultComputeBackendRegistry`.
- [x] **2. Sécurité** : Implémenter la limite `cityCount <= 30` dans `src/lib/compute/cpu/backend.ts`.
- [x] **3. Interface** : Exclure le profil `cpu` des sélecteurs de `src/lib/application/workspace`.
- [x] **4. Documentation** : Mettre à jour `DEVELOPER.md` pour acter le rôle de la référence historique.

- [x] **Validation par Contrats (Contract-Based Mocking)** :
    - Remplacement de l'émulation WGSL binaire (incompatible) par une validation des contrats de buffers (taille, usage, bindgroups) dans les tests d'intégration.

---

## Post-audit : sujets résiduels à étudier (dictionnaire / replay)

### S1 — Taille de `Final Cone Geometry` (CORRIGÉ)
- Le kernel GPU `final-cones/webgpu.wgsl` émet **1 vec4/rayon = 16 B/ray** (`output_geometry[global_id.x] = vec4(scaled, 1.0)`).
- La référence CPU émet **3 vec4/rayon = 48 B/ray**.
- Action déjà réalisée : le dictionnaire `docs/data-dictionary/data-dictionary.md` a été corrigé pour les profils WebGPU et WebGL2 (16 B/ray). La référence CPU garde 48 B/ray.
- Ticket recommandé : vérifier que le maillage Babylon attend bien 1 position par rayon (et construit lui-même les triangles), ou, au contraire, compléter le kernel GPU pour émettre 3 vec4/ray afin de matcher la référence CPU.

### L1 — Replay sur changement de projection (À ÉTUDIER)
- `invalidation.ts` route `projectionChanged` → stage `final-countries` ; `applyReplayBoundary` ne rejoue **que country** sur ce stage.
- Le doc déclare `Final Cone Geometry` / `Final Curve Positions` recalculés sur projection.
- Action recommandée : tracer le chemin de production réel (`session.getDirtyStage()` / orchestrateur) pour confirmer si cônes et courbes sont bien rejoués sur projection. Si non, corriger la propagation du replay.

### L2 — `azimuthSampleCount` change (À ÉTUDIER)
- `invalidation.ts` produit le stage `dynamic-town-precompute` pour `azimuthSampleCountChanged`, mais `applyReplayBoundary` **ne traite pas** ce stage.
- Conséquence potentielle : `tPays`, `Raw Rim ECEF`, `Final Cone UVs` (dont le `rayCount` dépend) ne se rafraîchiraient pas via ce chemin.
- Action recommandée : vérifier si un autre chemin (ex. session dirty-stage) gère ce cas ; sinon, ajouter la branche `dynamic-town-precompute` dans `applyReplayBoundary` ou mapper l'invalidation vers un stage existant.
