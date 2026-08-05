# App Fluidity Rebuild - Documentation Projet

Ce document est le point d'entrée unique pour le plan, l'état et les règles du projet.

## 1. Plan de Projet

### Objectif
Fluidité maximale : toute interaction utilisateur (année, projection, profil) doit être immédiate sans rechargement complet.

### État actuel
- **Phase de stabilisation GPU** : Terminée.
- **Pipeline Cônes et Courbes** : Transactionnel, files d'attente LIFO, buffers GPU protégés.
- **Documentation** : Centralisée ici.

### Tâches restantes
| Lot | Statut | Description |
| :--- | :--- | :--- |
| P1 - Async Replay Hardening | ✅ Terminé | ReplayCoordinator, sérialisation, coalescence |
| P1 - Parallel Replay Fan-out | 🔲 En attente | Promise.all sur les 3 pipelines |
| P2 - DataPipeline (Indépendance Métier) | 🔲 En attente | Extraction topologie/Tpays du GPU |
| P2 - Découplage UI | 🔲 En attente | Suppression callbacks Svelte |

---

## 2. Registre des Événements (Replay Boundaries)

Tout changement utilisateur est mappé à une frontière de rejeu. Le `ReplayCoordinator` utilise ce mapping pour décider de l'étendue du recalcul.

| Événement | Source | Cible | Conséquence |
| :--- | :--- | :--- | :--- |
| Chargement Dataset | `dataset-loader` | Tout | Purge totale + recalcul Topologie (Static Town, Tpays) |
| Changement `neighborLimit` / `sectorCount` | ConeSettings | Topologie | Recalcul Static Town + Tpays + Raw Cones + Final |
| Changement `fibonacciDensity` | CountrySettings | Topologie Pays | Recalcul Tpays (densification maillage) |
| Changement Année | UI (YearRail) | Cache Annuel | Recalcul Raw Cones + Final Cones + Final Curves |
| Changement `angularPrecision` | ConeSettings | Cônes | Recalcul Raw Cones + Final Cones |
| Changement `projection` | UI (Projection) | Final Stage | Recalcul Final Cones + Final Countries + Final Curves |
| Changement `profile` | UI | Backend | Ré-initialisation moteur complet |
| Changement `stabilityLimit` / `coneLength` | ConeSettings | Intersections | Recalcul Intersections + Final Cones |
| Changement `restrictionMode` | ConeSettings | Final Cones | Recalcul Final Cones |
| Changement `pointsPerCurve` / `tubeRadius` | CurveSettings | Courbes | Recalcul Final Curves |
| Changement `extrusionPercent` | CountrySettings | Pays | Recalcul Final Countries |
| Changement `countryMaterialOpacity` | CountrySettings | Pays | Aucun (rendu uniquement) |

---

## 3. Architecture GPU (Manifestes)

Les bindings entre TypeScript et les shaders WGSL/GLSL sont centralisés dans `src/lib/compute/gpu/manifests/`.

**Règles :**
- Tout ajout de buffer dans un shader doit être déclaré dans le manifeste correspondant.
- Le script `npm run validate:shaders` vérifie la cohérence à la compilation.
- Les manifestes sont séparés par profil (WebGPU / WebGL2) pour respecter leurs contraintes respectives.

---

## 4. Stratégie Async Replay

- **File d'attente LIFO** : Les demandes de replay sont coalescées. Seule la plus récente est traitée.
- **Sérialisation** : Un seul dispatch GPU actif par pipeline à la fois.
- **Réactivité UI** : Les pipelines implémentent des points de suspension pour ne jamais bloquer le thread principal.
- **Cache Annualisé** : `RawCones` et `Curves` possèdent leur propre cache annuel, rempli en arrière-plan.

---

## 5. Voir aussi

- `app-fluidity-rebuild-plan.md` : Détail historique des lots et tickets.
- `source-code-structure.md` : Arborescence du code source.
- `../runtime/gpu-manifest.md` : Contrats techniques des bindings GPU.