# Suivi des Évolutions et Bugs - Benchmark Pipeline

Ce document suit les évolutions techniques et les corrections nécessaires pour le système de benchmark du pipeline de cônes.

## 🚀 Évolutions Prioritaires

### 1. Optimisation de `computeDynamicTownPrecomputeForYearCpu`
- **Problème** : Actuellement, la fonction est appelée par année, ce qui peut être redondant et impacter la fluidité globale.
- **Cible** : Migrer vers une approche "dictionnaire annualisé" (inspiré de la branche `toBaBylon` et de la fonction `prepareDynamicTownGeometry`).
- **Objectif** : Fournir un dictionnaire global des alphas et road-alphas pour toutes les années en un seul passage, rendant le pipeline indépendant de l'année lors de l'exécution GPU.
- **Statut** : ⏳ À implémenter.
- **Critère d'acceptation** : Temps de traitement global compatible avec les contraintes temps réel.

### 2. Implémentation du Mode Debug
- **But** : Permettre une analyse poussée de la parité.
- **Besoin** : Extraire des données internes des kernels GPU (ex: `winningNeighborCityIndex`, `winningFaceIndex`, `testedFaceCount`).
- **Action** : Ajouter un flag `debug` dans les options du pipeline pour activer la capture de ces buffers additionnels.
- **Statut** : ⏳ À implémenter.

### 3. Migration vers Brave-Beta
- **But** : Garantir l'utilisation des drivers GPU les plus récents pour WebGPU et WebGL2.
- **Action** : Configurer Playwright pour utiliser l'exécutable de Brave-Beta.
- **Statut** : ⏳ À implémenter.

### 4. Optimisation du chemin `raw-cones`
- **Constat** : le benchmark Phase 2 montre que `raw-cones` domine le budget total, alors que le calcul visible est en réalité `computeRawConePrecomputeCpu()`.
- **Problème** : pour chaque ville et chaque rayon, le code rescane tous les liens de la ville pour retrouver les bornes angulaires, ce qui donne un coût proche de `O(rayons × liens)`.
- **Propositions** :
  - trier les liens par azimut une seule fois par ville, puis effectuer un parcours monotone sur les rayons;
  - pré-calculer les azimuts des rayons une fois pour toutes;
  - séparer le calcul d’alpha du calcul géométrique pour isoler l’effet de `coneLengthMeters`;
  - conserver les buffers CPU/GPU réutilisables pour éviter les réallocations.
- **Statut** : ⏳ À investiguer.

### 5. Réduction du coût de `final-vertices`
- **Constat** : le coût final reste élevé à cause des readbacks et du recalcul CPU des UVs côté WebGL2.
- **Propositions** :
  - sortir les UVs directement du shader final WebGL2 au lieu de les reconstruire côté JS;
  - privilégier le chemin GPU-resident en WebGPU quand le rendu suivant n’a pas besoin d’un readback;
  - limiter les conversions et copies intermédiaires entre GPU et CPU.
- **Statut** : ⏳ À investiguer.

## ✅ État actuel des benchmarks
- **Benchmark Playwright** : opérationnel pour le pipeline cônes et le profil app via `tests/e2e/benchmarks/*-benchmark.spec.ts`.
- **Contexte browser** : le benchmark est servi sur `http://127.0.0.1` pour obtenir un `secure context` et activer `navigator.gpu`.
- **Parité** : le rapport compare maintenant les tableaux par type de donnée:
  - `rawRim` et `geometry` comme vecteurs 3D,
  - `UVs` comme vecteurs 2D,
  - `tCones` comme distance scalaire.
- **Mesures** : le rapport inclut maintenant `mean`, `stdDev`, `rms`, et des erreurs normalisées par l’échelle CPU de chaque buffer.
- **Qualification** : le rapport distingue explicitement:
  - `numerical-acceptable` pour les écarts compatibles float32 GPU vs float64 CPU,
  - `algorithmic-real` pour les divergences de parcours / de logique.
- **WebGL2** :
  - l’upload des buffers et le `rawRim` sont stabilisés,
  - la version exhaustive de l’intersection ramène `rawRim`, `geometry` et `uvs` en erreur numérique acceptable,
  - la version bidirectionnelle réintroduit une divergence algorithmique réelle sur `tCones`.
- **WebGPU** : le runner benchmark est branché et exécutable dans le navigateur, mais la parité reste en attente d’un alignement plus fin de l’algorithme / des bindings selon les cas.
- **Phase 2** : à porter vers un benchmark Playwright équivalent sur la grille `(neighborLimit, year, coneLengthMeters, stabilityLimit)`; la voie Deno historique est désormais obsolète.
- **Rapports de référence** :
  - `benchmark/reports/cone-benchmark.latest.md` couvre les mesures synthétiques du pipeline cônes,
  - `benchmark/reports/app-profile-benchmark.latest.md` couvre le pipeline applicatif World_1M,
  - `benchmark/reports/phase2-synthetic-cone-benchmark.latest.md` couvre le Phase 2 Playwright sur le dataset synthétique 5000 villes,
  - ces rapports ne sont pas des duplicats du tracker, ils servent de points de mesure datés.
- **Générateur de dataset synthétique** : désormais porté dans `scripts/generate-synthetic-dataset.mjs` (Node-compatible). Il génère `benchmark/synthetic-dataset/` avec `cities.csv`, `countries.geojson`, `transport_modes.csv`, `transport_mode_speed.csv`, `transport_network.csv` et `population.csv`.
- **Phase 2 Playwright (synthétique 5000 villes)** : le benchmark total `alphas -> final vertices` a été mesuré sur 5 années (2000, 2004, 2008, 2012, 2016) avec `neighborLimit=100`, `coneLengthMeters=4_000_000`, `azimuthSampleCount=360`, shape `complex`, restriction `country-and-cones`.
  - Heuristique (stabilityLimit=32) : ~3.94 s en moyenne.
  - Exhaustif (stabilityLimit=360) : ~3.97 s en moyenne.
  - Les intersections ne dominent pas le temps total ici; `raw-cones` et `final-vertices` restent les postes principaux.

## 🐛 Bugs & Problèmes Identifiés

| ID | Description | Priorité | Statut |
| :--- | :--- | :--- | :--- |
| B001 | `npm:gl` (headless-gl) ne supporte pas le Transform Feedback (TF) et possède un `getBufferSubData` cassé. | Haute | ❌ Bloquant |
| B002 | `npm:webgl2` (WASM soft-GL) ne supportt pas TF et les VAOs. | Haute | ❌ Bloquant |
| B003 | `gl_VertexID` non supporté ou instable dans certains runtimes WASM. | Moyenne | ⏳ En analyse |

### B004 | Parcours bidirectionnel d'intersection WebGL2 trop heuristique
- **Contexte** : le stage `cone-intersections` du benchmark WebGL2 utilise un parcours bidirectionnel sur l’anneau de faces d’un voisin pour accélérer la recherche du meilleur `tCones`.
- **Mécanisme actuel** :
  - calcul d’un `startFace` à partir des invariants angulaires `gammaAB` / `gammaBA`,
  - marche en avant et en arrière depuis ce point de départ,
  - arrêt anticipé avec `stabilityLimit` dès qu’un certain nombre de faces consécutives n’améliore plus la distance.
- **Symptômes observés** :
  - sur les datasets moyens et grands, `tCones` diverge fortement sur certains rayons,
  - `geometry` et `uvs` héritent immédiatement de ces erreurs,
  - l’erreur n’est pas constante: beaucoup de rayons restent proches du CPU, d’autres s’écartent nettement.
- **Diagnostic déjà fait** :
  - la version exhaustive du shader ramène `rawRim`, `geometry` et `uvs` en erreur numérique acceptable,
  - la version bidirectionnelle réintroduit une divergence algorithmique réelle sur `tCones`,
  - le pire cas observé sur 20 villes montre une sous-estimation importante de `tCones` GPU par rapport au CPU.
- **Cause probable** :
  - `startFace` peut être trop loin de la face optimale,
  - `stabilityLimit` coupe parfois avant d’explorer la bonne zone angulaire,
  - le parcours suppose une localité angulaire qui n’est pas garantie pour tous les rayons,
  - la marche bidirectionnelle est donc une heuristique incomplète, pas une preuve d’exhaustivité.
- **Pistes d’amélioration envisagées** :
  - rendre `stabilityLimit` adaptatif selon le voisin / le rayon,
  - ajouter un fallback exhaustif local si le meilleur gain reste faible,
  - tester plusieurs `startFace` (double seed) pour réduire la sensibilité au point de départ,
  - introduire un critère de convergence géométrique au lieu d’un simple compteur de stabilité,
  - faire un parcours hiérarchique: scan grossier puis raffinement local,
  - conserver la marche bidirectionnelle comme optimisation, mais avec un chemin de secours déterministe vers l’exhaustif.
- **Statut** : ⏳ À traiter.
- **Critère d'acceptation** : réduire ou supprimer la divergence algorithmique de `tCones` par rapport au CPU, sans perdre l’intérêt perf du parcours optimisé.
- **Statut détaillé** :
  - version exhaustive: acceptable numériquement sur les sorties dérivées,
  - version bidirectionnelle: divergence algorithmique encore présente sur certains rayons,
  - prochaine étape: instrumenter / améliorer le parcours sans perdre les gains de perf.

## 🛠️ Architecture Validée
- **Orchestrateur** : Node.js + Playwright.
- **Runtime** : Brave-Beta (Launch flags: `--ozone-platform=x11 --enable-unsafe-webgpu --use-gl=angle --use-angle=vulkan --enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan`).
- **Séquence** : Static $\rightarrow$ Dynamic $\rightarrow$ Raw $\rightarrow$ Intersections $\rightarrow$ Final.
- **Validation** : Parité CPU vs GPU (Phase 1) $\rightarrow$ Performance GPU (Phase 2, implémentée côté Deno benchmark en attendant la migration finale sans Deno).
