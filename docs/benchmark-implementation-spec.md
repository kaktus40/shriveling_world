# Spécifications Techniques : Benchmark du Pipeline de Cônes

Ce document définit l'implémentation complète du système de benchmark pour le pipeline de calcul des cônes. L'objectif est de valider la **conformité numérique (parité)** et la **performance** des implémentations GPU (WebGPU, WebGL2) par rapport à l'Oracle CPU.

## 1. Environnement d'Exécution
- **Orchestrateur** : Node.js (CLI).
- **Runtime GPU** : Navigateur Brave-Beta (piloté via Playwright).
- **Paramètres de Lancement (Brave-Beta)** : Pour activer le support complet de WebGPU et WebGL2 via Vulkan, le navigateur doit être lancé avec les flags suivants :
  - `--ozone-platform=x11`
  - `--enable-unsafe-webgpu`
  - `--use-gl=angle`
  - `--use-angle=vulkan`
  - `--enable-features=Vulkan,VulkanFromANGLE,DefaultANGLEVulkan`
- **Séquence d'exécution** : 
  `Node.js Orchestrator` $\rightarrow$ `Playwright` $\rightarrow$ `Brave-Beta` $\rightarrow$ `GPU Drivers`.

---

## 2. Architecture du Benchmark

Le benchmark est structuré en trois phases.

### Phase 0 : Génération de Dataset (Optionnelle)
**But** : Créer des jeux de données synthétiques pour tester des cas limites.
- **Logique** : Générer un fichier CSV (transport network) et un GeoJSON (cities) avec :
  - $N$ villes (ex: 100, 5000, 1M).
  - $M$ arêtes par ville.
  - Distribution aléatoire des positions et des poids.
- **Attendus** : Fichiers déposés dans `benchmark/synthetic-dataset/`.

### Phase 1 : Validation de Parité (Conformité)
**But** : Vérifier que le GPU produit les mêmes résultats que le CPU pour une configuration unique.
**Config Fixe** : `{ neighborLimit: 32, year: 2000, coneLengthMeters: 4_000_000, stabilityLimit: 32 }`.

#### Séquence de calcul et contrats de données :
L'implémentation doit suivre strictement cet ordre. Chaque étape GPU doit être comparée à son équivalent CPU.

| Étape | Fonction CPU à utiliser | Entrée GPU | Sortie GPU (Buffer) | Attendu (Parité) |
| :--- | :--- | :--- | :--- | :--- |
| **1. Static Town** | `computeStaticTownPrecomputeCpu` | Dataset | `cityNed2EcefMatrices`, `overlapCandidates` | N/A (Input GPU) |
| **2. Dynamic Town** | `computeDynamicTownPrecomputeForYearCpu` | StaticTown + Year | `citiesDict`, `cityLinks` | N/A (Input GPU) |
| **3. Raw Cones** | `computeRawConePrecomputeCpu` | Static + Dynamic | `rawConeRimEcef` (Float32) | $\text{CPU}_{\text{raw}} \approx \text{GPU}_{\text{raw}}$ |
| **4. Intersections** | `computeConeIntersectionOracleCpu` | Static + RawRim | `tCones` (Float32) | $\text{CPU}_{\text{t}} \approx \text{GPU}_{\text{t}}$ |
| **5. Final Cones** | `computeFinalConesPrecomputeCpu` | tCones + RawRim + Static | `finalConeGeometry` (Float32) | $\text{CPU}_{\text{final}} \approx \text{GPU}_{\text{final}}$ |

**Règle de Parité** : 
- Comparaison élément par élément.
- Verdict `PASS` si $\max(| \text{CPU}_i - \text{GPU}_i |) < 1e-4$.

**Mode Debug (Optionnel)** :
Si `debug: true`, le pipeline GPU doit extraire et retourner des buffers supplémentaires pour analyse :
- `winningNeighborCityIndex`
- `winningFaceIndex`
- `testedFaceCount`

### Phase 2 : Benchmark de Performance (Scalabilité)
**But** : Mesurer le temps d'exécution GPU sur une matrice de configurations.
- **Profils testés** : WebGPU, WebGL2.
- **Axes de variation (Sweep)** :
  - `neighborLimit` : $[50, 100, 200]$
  - `year` : $[2000, 2004, 2008, 2012, 2016]$
  - `coneLengthMeters` : $[2\text{M}, 4\text{M}, 6.4\text{M}]$
  - `stabilityLimit` : $[16, 50, 100]$
- **Mesure** : $\text{Durée}(\text{ms})$ pour chaque étape GPU (`rawCones`, `coneIntersections`, `finalCones`).
- **Attendus** : Un fichier JSON contenant la matrice `(params) $\rightarrow$ (durations)`.

---

## 3. Mapping du Code Source

Le développeur doit reprendre les fonctions suivantes sans les modifier pour garantir la fidélité du benchmark.

### 📁 Logique CPU (L'Oracle)
- **Static Town** : `src/lib/domain/precompute/cpu/static-town-cpu.ts` $\rightarrow$ `computeStaticTownPrecomputeCpu()`
- **Dynamic Town** : `src/lib/domain/precompute/cpu/dynamic-town-cpu.ts` $\rightarrow$ `computeDynamicTownPrecomputeForYearCpu()`
- **Raw Cones** : `src/lib/domain/precompute/cpu/raw-cone-cpu.ts` $\rightarrow$ `computeRawConePrecomputeCpu()`
- **Intersections** : `src/lib/domain/precompute/cpu/cone-intersection-oracle.ts` $\rightarrow$ `computeConeIntersectionOracleCpu()`
- **Final Cones** : `src/lib/domain/precompute/cpu/final-cones-cpu.ts` $\rightarrow$ `computeFinalConesPrecomputeCpu()`

### 📁 Kernels GPU (L'implémentation à tester)
- **Raw Cones** : `src/lib/compute/kernels/raw-cones/` (WGSL / GLSL)
- **Intersections** : `src/lib/compute/kernels/cone-intersections/` (WGSL / GLSL)
- **Final Cones** : `src/lib/compute/kernels/final-cones/` (WGSL / GLSL)

---

## 4. Règles d'implémentation et Contraintes

1. **Isolation** : Le code du benchmark ne doit pas modifier le code source de `src/lib`. Si des modifications sont nécessaires pour l'export, elles doivent être minimales.
2. **Précision** : Utiliser `Float32Array` pour tous les échanges de buffers.
3. **Cache Binaire** : Les résultats de chaque étape doivent être persistés dans `benchmark/cache/` sous forme de fichiers `.bin` et `.meta.json` pour permettre l'analyse a posteriori.
4. **Séquençage** : Le GPU ne doit jamais commencer l'étape $N$ avant que l'étape $N-1$ n'ait terminé son readback.
5. **Sloppy Imports** : Comme le projet utilise des imports Vite/SvelteKit, utiliser `--sloppy-imports` ou un bundler léger pour charger les modules dans le navigateur.

---

## 5. Évolutions futures (Backlog)
- [ ] **Annualized Dictionary** : Modifier `computeDynamicTownPrecomputeForYearCpu` pour générer un dictionnaire global annuel (logique `toBaBylon`).
- [ ] **Rapport HTML** : Générer un rapport visuel avec courbes de performance.
- [ ] **Auto-detection** : Détection automatique du meilleur profil GPU disponible.
