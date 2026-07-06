# Lot T — Cone Pipeline Rewrite (tPays, tCones scalaire, shader unique, projection mutualisée)

## Goal

Refondre le pipeline de rendu des cônes pour :

1. **Ajouter `tPays`** et produire le dictionnaire annuel des alphas — Étape 2.
2. **Réduire l'intersection au scalaire `tCones`** — Étape 2Bis.
3. **Créer le shader combiné `combined-raw-final`** en WGSL (Étape 3) qui fusionne raw + final + projection en 1 dispatch.
4. **Mutualiser la projection** entre pays, cônes et courbes via `shared/projection/`.
5. **Supprimer `ECEF_TO_APP_SCALE`** et le remplacer par un paramètre utilisateur `userScale`.
6. **Rendre `stabilityLimit` paramétrable** par l'utilisateur avec rejeu de l'Étape 2Bis.
7. **Mettre en conformité** les 3 profils (CPU oracle, WebGL2, WebGPU).
8. **Éliminer le code mort** : shaders obsolètes (raw-cones, final-cones, combined-raw-intersections), cascade Path A/B/C/D, méthodes dispatch superflues.
9. **Prévoir la non-régression** via tests e2e Playwright et benchmarks dédiés.

## Checklist de suivi

### T0 — Validation transverse (e2e + benchmarks)

- [ ] Définir le test e2e réduit de parité `country-ray-cast` (CPU oracle vs WebGL2/WebGPU).
- [ ] Définir le test e2e `app-cone-pipeline` sur dataset réduit avec visibilité des cônes par défaut.
- [ ] Garder les benchmarks dédiés `benchmark/cone-benchmark.spec.ts` et `benchmark/cone-intersection-benchmark.spec.ts`.
- [ ] Vérifier : `npm run test:e2e` passe.
- [ ] Vérifier : `npm run benchmark:e2e` passe.
- [ ] Vérifier : `npm test` passe.

### T1 — tPays + dictionnaire annuel des alphas (Étape 2)

**Statut :** tPays ✅ complet (CPU + GPU + tests). Dictionnaire annuel des alphas ✅ complet (type + builder + tests).

- [x] Implémenter `computeTpaysCpu()` dans `src/lib/domain/precompute/cpu/country-ray-cast.ts`
- [x] Implémenter `annualConeAlphaDictionaryByYear` à partir de `preparedDataset.yearlyRoadAlphaRadians` sous forme de `roadAlpha` + `terrestrialLinks` compact vec2 + `cityLinkRanges` compact (Uint32Array stride 2: offset, count) par ville
- [x] Écrire les tests unitaires CPU (`tests/unit/compute/country-ray-cast.test.ts`)
- [x] Écrire les tests unitaires du dictionnaire annuel des alphas (`tests/unit/compute/annual-cone-alpha-dictionary.test.ts`)
- [x] Créer le shader WebGPU `country-ray-cast/webgpu.wgsl`
- [x] Créer le shader WebGL2 `country-ray-cast/webgl2.vert`
- [x] Implémenter le backend WebGPU `webgpu-country-ray-cast.ts`
- [x] Implémenter le backend WebGL2 `webgl2-country-ray-cast.ts`
- [x] Écrire le test de parité e2e (`tests/e2e/country-ray-cast-parity.spec.ts`)
- [x] Vérifier : `npm run test:units` passe
- [ ] Vérifier : `npm run test:e2e` passe (profil chrome)
- [x] Vérifier : `npm run benchmark:e2e` passe pour le reporting app-level (benchmark dédié existant)
- [x] Vérifier : `npm run validate` passe
- [ ] Commit `feat(lot-t1): add tPays and annual alpha dictionary` (bloqué par le dictionnaire manquant)

**Ce qui a été livré pour tPays :** CPU oracle = 189 lignes, shaders WebGPU/WebGL2, backends (157/112 lignes), tests unitaires (204 lignes), test e2e (81 lignes).

**Dictionnaire annuel des alphas ✅** : type `AnnualConeAlphaDictionary` + builder + entrelacement `cityLinkOffsets`/`cityLinkCounts` → `cityLinkRanges` + renommage `cityLinks` → `terrestrialLinks`. Tests unitaires (7 tests). Fichiers : `src/lib/domain/precompute/types.ts`, `src/lib/domain/precompute/annual-cone-alpha-dictionary.ts`.

### T2 — tCones scalaire (Étape 2Bis) ✅

**Statut :** T2 livré et commité. `tCones` scalaire produit par les 3 profils. `stabilityLimit` et `neighborLimit` paramétrables utilisateur via `coneSettings` store + événements IHM. Shaders combinés `combined-raw-intersections` supprimés (architecture invalide : pas de barrière globale entre workgroups). Cache rim entre faces adjacentes (-50% lectures `raw_rim_ecef`). Debug metadata unifié `#ifdef DEBUG_INTERSECTION_METADATA`.

- [x] Modifier `cone-intersections/webgpu.wgsl` : sortie `array<f32>`, `stability_limit` → uniform, cache rim entre faces adjacentes, debug metadata
- [x] Modifier `cone-intersections/webgl2.vert` : idem + suppression fallback exhaustif
- [x] Adapter `webgpu-cone.ts` : `stabilityLimit` stocké, debug buffers optionnels (bindings 7-9), méthodes `combinedRawIntersections` supprimées
- [x] Adapter `webgl2-cone.ts` : idem + suppression `combinedRawIntersections` (import, dispose, uniformLocations)
- [x] Adapter `src/lib/compute/cpu/cone.ts` : oracle → `tCones` scalaire, `stabilityLimit` + `neighborLimit` en paramètres optionnels
- [x] Ajouter `stabilityLimit` + `neighborLimit` dans l'IHM (store `coneSettings`, événements `AppEventController`)
- [x] Ajouter `neighborLimitChanged` dans `ComputeReplayReason` → replay `static-town-precompute`
- [x] Ajouter `stabilityLimitChanged` dans les flags d'invalidation → replay `cone-intersections-precompute`
- [x] Mettre à jour `pipeline.ts` : supprimer Path B (combined raw+intersections)
- [x] Mettre à jour `benchmark/cone-benchmark.spec.ts` : migrer combined → staged
- [x] Supprimer `kernels/combined-raw-intersections/*` (shaders invalides)
- [x] Vérifier : `npm run validate` passe
- [x] Commit `feat(lot-t2): scalar tCones, configurable stabilityLimit + neighborLimit`

**État réel constaté après reprise :**
- `cone-intersections` WebGPU/WebGL2 reste en parité avec le CPU oracle sur le probe réduit.
- le fixture Deno `tests/deno/cone-kernel-parity.test.ts` couvre maintenant `raw-cones`, `cone-intersections` et la chaîne complète `raw-cones -> cone-intersections` sur WebGPU vs WebGL2.
- le backend WebGPU a été durci avec layout explicite et buffers storage arrondis à 32 bytes minimum pour éviter les faux échecs de validation sur les petits jeux de données.
- Le probe dédié `benchmark/cone-intersections-probe.spec.ts` valide le dispatch/rachat du premier rayon et garde `tCones` scalar comme contrat.
- Le chemin de secours CPU et les traces de quarantaine ont été retirés du flux normal.
- Les configs Playwright/benchmark ciblent Brave Beta comme navigateur dédié de test.

### T3 — Combined raw+final WGSL (Étape 3)

**Statut :** prochaine phase après stabilisation T2. Objectif = finaliser la fusion raw + final + projection en un seul dispatch WebGPU et fermer la cascade A/B/C/D.

**Intention T3 :**
- conserver `tPays` et `tCones` comme entrées séparées au shader final;
- recalculer `rim_ecef` avant le choix de la restriction effective;
- mutualiser la projection finale via `shared/projection/`;
- introduire `userScale` dans le contrat final;
- brancher `prepareCombinedRawFinal()` / `dispatchCombinedRawFinal()` côté WebGPU puis raccorder la pipeline unique.

- [ ] Dépend de T1: `tPays`
- [ ] Dépend de T2: `tCones`

- [ ] Créer `combined-raw-final/webgpu.wgsl` — shader fusionné avec projection mutualisée
- [ ] Implémenter `prepareCombinedRawFinal` + `dispatchCombinedRawFinal` dans `webgpu-cone.ts`
- [ ] Modifier `webgl2-cone.ts` : adapter l'existant pour projection mutualisée + tPays/tCones
- [ ] Créer le packing uniformes dans `final-cone-geometry.ts`
- [ ] Mettre à jour `pipeline/cone/types.ts` : nouveaux types entrée/sortie
- [ ] Mettre à jour `pipeline/cone/pipeline.ts` : chemin unique Étape 3
- [ ] Ajouter `userScale` event dans `events.ts`
- [ ] Vérifier : `npm run test:units` passe
- [ ] Vérifier : `npm run test:e2e` passe
- [ ] Vérifier : `npm run benchmark:e2e` passe
- [ ] Vérifier : `npm run validate` passe
- [ ] Commit `feat(lot-t3): combined-raw-final WebGPU shader with mutualized projection`

### T4 — Conformité CPU + WebGL2

- [ ] Implémenter `computeCombinedRawFinalCpu()` dans `src/lib/compute/cpu/cone.ts`
- [ ] Mettre à jour `combined-raw-final/webgl2.vert` : tPays, tCones, project_display, user_scale, interpolate_alpha
- [ ] Mutualiser le packing uniformes entre WebGL2 et WebGPU (`final-cone-geometry.ts`)
- [ ] Adapter les tests e2e de parité (webgpu-country-parity → cone-pipeline-parity)
- [ ] Vérifier : CPU oracle = WebGPU = WebGL2 aux arrondis près
- [ ] Vérifier : `npm run test:units` passe
- [ ] Vérifier : `npm run test:e2e` passe
- [ ] Vérifier : `npm run benchmark:e2e` passe
- [ ] Vérifier : `npm run validate` passe
- [ ] Commit `feat(lot-t4): CPU and WebGL2 conform to unified pipeline`

### T5 — Refactor et nettoyage du code mort

- [ ] Supprimer `raw-cones/webgpu.wgsl`
- [ ] Supprimer `raw-cones/webgl2.vert`
- [ ] Supprimer `final-cones/webgpu.wgsl`
- [ ] Supprimer `final-cones/webgl2.vert`
- [ ] Supprimer `combined-raw-intersections/webgpu.wgsl`
- [ ] Supprimer `combined-raw-intersections/webgl2.vert`
- [ ] Vérifier si `ray-intersect-triangle/webgpu.wgsl` est encore utilisé
- [ ] Simplifier l'interface `ConeGpuEngine` dans `cone-compute-backend.ts`
- [ ] Supprimer les méthodes dispatch obsolètes des backends
- [ ] Remplacer cascade Path A/B/C/D dans `pipeline.ts` par un chemin unique
- [ ] Supprimer `ECEF_TO_APP_SCALE` de `shared/constants.ts`
- [ ] Vérifier : aucune référence à Path A/B/C/D dans le code
- [ ] Vérifier : `npm run test:units` passe
- [ ] Vérifier : `npm run test:e2e` passe
- [ ] Vérifier : `npm run benchmark:e2e` passe
- [ ] Vérifier : `npm run validate` passe
- [ ] Commit `refactor(lot-t5): remove dead shaders, paths, and simplify interface`

### T6 — Documentation finale et IHM

- [ ] Mettre à jour `docs/README.md` (pointer vers Lot T)
- [ ] Mettre à jour `docs/lots/README.md` (ajouter Lot T)
- [ ] Mettre à jour `docs/domain/cones-pipeline-specification.md`
- [ ] Mettre à jour `docs/reports/improvement-paths.md`
- [ ] Mettre à jour `DEVELOPER.md`
- [ ] Ajouter `userScale` dans l'IHM (contrôle utilisateur)
- [ ] Ajouter `stabilityLimit` dans l'IHM (slider 1–100)
- [ ] Vérifier : `npm run validate` passe
- [ ] Commit `docs(lot-t6): update documentation and UI controls`

---

## Contexte

Le pipeline actuel a 4 chemins (A/B/C/D) hérités d'une époque où existaient des cônes « simples ». En réalité, tous les cônes sont complexes (avec `roadAlpha` et couples `(azimuth, alpha)` par ville). La nouvelle architecture unifie le traitement en 3 étapes :

```
Étape 1  → Ingestion (CSV + GeoJSON) — inchangée
Étape 2  → Enrichissement : invariants géométriques + tPays + dictionnaire annuel alpha
Étape 2Bis → Intersections (différé, arrière-plan) : tCones par (ville, rayon, année)
Étape 3  → Vertex final : alpha + tPays + tCones → rim → projection → UVs (1 dispatch)
```

La projection est mutualisée : `project_display_from_ecef()` depuis `shared/projection/` est utilisée par les pipelines pays, cônes et courbes.

## Lotissement

### T1 — tPays + dictionnaire annuel des alphas (Étape 2) — En cours

**Objectif** : Produire `tPays[cityCount × azimuthSampleCount]` et le dictionnaire annuel des alphas, afin de préparer `tCones`.

**Statut :** 8 fichiers créés. tPays + dictionnaire annuel des alphas sont implémentés.

#### Partie tPays ✅ Implémenté

**Algorithme** : Ray-cast grand cercle contre les arêtes du polygone du pays (identique au legacy `boundaryAlgebre.frag`).

**Fichiers existants :**

| Fichier | Rôle | Statut |
|---------|------|--------|
| `src/lib/compute/kernels/country-ray-cast/webgpu.wgsl` | Compute shader WebGPU | ✅ |
| `src/lib/compute/kernels/country-ray-cast/webgl2.vert` | TF vertex shader WebGL2 | ✅ |
| `src/lib/compute/backends/webgpu-country-ray-cast.ts` | WebGPU backend | ✅ (157 lignes) |
| `src/lib/compute/backends/webgl2-country-ray-cast.ts` | WebGL2 backend | ✅ (112 lignes) |
| `src/lib/domain/precompute/cpu/country-ray-cast.ts` | Oracle CPU (algorithme) | ✅ (189 lignes) |
| `src/lib/compute/cpu/country-ray-cast.ts` | Wrapper oracle | ✅ |
| `tests/unit/compute/country-ray-cast.test.ts` | Tests unitaires CPU | ✅ (204 lignes) |
| `tests/e2e/country-ray-cast-parity.spec.ts` | Parité GPU vs CPU | ✅ (81 lignes) |

**Format GPU** : 3 storage buffers compacts :
- `edges: array<vec4<f32>>` — `(lon0, lat0, lon1, lat1)` par arête, pas de padding.
- `ranges: array<vec2<u32>>` — `(startEdge, count)` par pays.
- `city_country_map: array<u32>` — ville → index pays.

**Pour WebGL2** : les buffers storage sont encodés en textures RGBA32F (edges) / R32F (ranges + map), accès via `texelFetch`.

**Tests validés** :
- tPays CPU oracle correspond aux valeurs calculées manuellement sur un cas simple (1 ville, 4 rayons, 1 pays carré).
- WebGPU tPays = CPU tPays à Float32 près.
- WebGL2 tPays = CPU tPays à Float32 près.
- Ville en bordure de pays → tPays ≈ 0 pour les rayons vers la frontière.

#### Partie dictionnaire annuel des alphas ✅ Implémenté

**Ce qui a été créé :**
- Type `AnnualConeAlphaDictionaryEntry` et `AnnualConeAlphaDictionary` (Map<number, entry>) dans `src/lib/domain/precompute/types.ts`
- Builder `buildAnnualConeAlphaDictionaryEntry(dynamicTown)` — adapte `DynamicTownPrecompute` vers le contrat nommé, entrelace `cityLinkOffsets` + `cityLinkCounts` → `cityLinkRanges`, renomme `cityLinks` → `terrestrialLinks`
- Builder `buildAnnualConeAlphaDictionary(preparedDataset, staticTown)` — itère les années, produit le dictionnaire complet
- Tests unitaires (7 tests) dans `tests/unit/compute/annual-cone-alpha-dictionary.test.ts`

**Décision de conception :** `cityLinkRanges` est un `Uint32Array` flat stride 2 : `[offset, count]` par ville. En WGSL, un seul binding `array<vec2<u32>>` suffit (vs deux bindings séparés pour `cityLinkOffsets` + `cityLinkCounts`). `DynamicTownPrecompute` garde ses champs séparés en interne.

**Critères d'acceptation** :
- [x] `npm run test:units` passe (79 tests, dont 7 nouveaux).
- [x] Type `AnnualConeAlphaDictionary` défini.
- [x] Builder produisant le contrat nommé.
- [x] Tests unitaires du dictionnaire.
- [x] `npm run validate` passe.
- [ ] `npm run test:e2e` passe (test de parité inclus mais nécessite intégration pipeline complète).
- [ ] Commit `feat(lot-t1): add tPays and annual alpha dictionary`

---

### T2 — tCones scalaire (Étape 2Bis)

**Objectif** : Modifier le shader d'intersection de cônes pour produire `tCones[city × ray]` (scalaire f32) au lieu du rim ciselé complet (vec4). `stabilityLimit` devient un uniform paramétrable par l'utilisateur.

**Fichiers à modifier :**

| Fichier | Changement |
|---------|-----------|
| `src/lib/compute/kernels/cone-intersections/webgpu.wgsl` | Sortie : `array<f32>` au lieu de `array<vec4<f32>>`. `stability_limit` → uniform. |
| `src/lib/compute/kernels/cone-intersections/webgl2.vert` | Idem. TF varie `outTCones` au lieu de `outCiseledRim`. |
| `src/lib/compute/backends/webgpu-cone.ts` | Nouvelle méthode `dispatchConeIntersectionsToTCones()` (ou modifiée). |
| `src/lib/compute/backends/webgl2-cone.ts` | Idem. |
| `src/lib/compute/cpu/cone.ts` | Adapter la sortie oracle à `tCones` scalaire. |
| `tests/unit/compute/cone-oracle.test.ts` | Adapter les assertions. |
| `benchmark/cone-intersection-benchmark.spec.ts` | Adapter au nouveau format. |

**Valeur sentinelle** : `-1.0` = pas d'intersection (le shader Étape 3 utilisera `cone_length` comme fallback).

**Paramétrage `stabilityLimit`** :
- Nouveau champ dans les événements IHM.
- Uniform passé au shader d'intersection.
- Changement → rejoue l'Étape 2Bis → met à jour le cache → rejoue l'Étape 3.

**Critères d'acceptation** :
- [ ] `tCones` CPU oracle correspond aux valeurs précédentes (distance de l'intersection).
- [ ] WebGPU tCones = CPU tCones à Float32 près.
- [ ] `stabilityLimit` modifiable en IHM, changement → recalcul.
- [ ] Buffer de sortie 4× plus petit qu'avant.
- [ ] `npm run test:units` passe.
- [ ] `npm run validate` passe.
- [ ] Commit `feat(lot-t2): cone intersections output tCones scalar, user stabilityLimit`.

---

### T3 — Combined raw+final WGSL (Étape 3)

**Objectif** : créer un shader final unique qui calcule d'abord `rim_ecef`, puis applique la restriction effective (`raw`, `country-only`, `cones-only`, `country-and-cones`) et enfin projette la géométrie vers Babylon.

**Dépend de** : T1 (`tPays` prêt), T2 (`tCones` prêt), `shared/projection/webgpu.wgsl` (existant).

**Règle de conception** : la formule `rim_ecef` doit être strictement la même qu'en T2Bis. Si elle diverge entre les chemins, elle doit être extraite dans un helper partagé avant d'écrire le shader T3.

**Ordre de calcul attendu** :

1. reconstruire `rim_ecef`;
2. calculer `t_raw = length(rim_ecef - origin)`;
3. lire `tPays` et `tCones`;
4. déterminer `t_effectif` selon `restrictionMode`;
5. produire `final_rim = origin + normalize(rim_ecef - origin) * t_effectif`;
6. appliquer la projection partagée et écrire les UVs.

**Nouveaux fichiers :**

| Fichier | Rôle |
|---------|------|
| `src/lib/compute/kernels/combined-raw-final/webgpu.wgsl` | Compute shader fusionné |
| `src/lib/compute/shared/cone-rim.ts` | Helper partagé pour la formule `rim_ecef` si elle n'est pas déjà mutualisée |
| `src/lib/compute/kernels/combined-raw-final/webgl2.vert` | Vertex shader final à adapter |

**Fichiers à modifier :**

| Fichier | Changement |
|---------|-----------|
| `src/lib/compute/backends/webgpu-cone.ts` | Méthodes `prepareCombinedRawFinal` + `dispatchCombinedRawFinal`. |
| `src/lib/compute/backends/webgl2-cone.ts` | Modifier `combined-raw-final` existant pour projection mutualisée. |
| `src/lib/compute/shared/final-cone-geometry.ts` | Nouveau packing uniformes pour le shader combiné. |
| `src/lib/pipeline/cone/types.ts` | Nouveaux types d'entrée/sortie. |
| `src/lib/pipeline/cone/pipeline.ts` | Nouveau chemin unique Étape 3 (supprime cascade A/B/C/D provisoirement). |
| `src/lib/application/app/events.ts` | Ajouter `userScale` event. |
| `src/lib/application/app/cone-finalization.ts` | Brancher le nouveau contrat final et la persistance des paramètres. |

**Entrées logiques** :

- `annualConeAlphaDictionaryByYear[year]` : alpha annuel et liens terrestres.
- `annualTPaysByYear[year]` : limitation pays annuelle.
- `AnnualTConesCache[year]` : limitation cônes annuelle.
- `staticTown.cityNed2EcefMatrices` : sommets et matrices ECEF/NED.
- `staticTown.cityPairInvariants` + `overlapCandidates` + `overlapCandidateCounts` : sélection locale des voisins.
- `projection` + `projectionSettings` + `userScale` : projection finale et mise à l'échelle.

**Uniforms struct (WGSL)** :
```wgsl
struct CombinedUniforms {
    city_count: u32,
    azimuth_sample_count: u32,
    cone_length_meters: f32,
    restriction_mode: u32,
    road_alpha: f32,
    attenuation_radians: f32,
    user_scale: f32,
    projection_packed_0: vec4<f32>,
    projection_packed_1: vec4<f32>,
    projection_packed_2: vec4<f32>,
    projection_packed_3: vec4<f32>,
    projection_packed_4: vec4<f32>,
    projection_packed_5: vec4<f32>,
}
```

**Sorties** :
- `output_positions: array<vec4<f32>>` — `(x, y, z, 1)` du sommet projeté × `user_scale`.
- `output_uvs: array<f32>` — apex UV (2) + rim UVs (2 par sample) par ville.

**Restriction finale** :

- `raw` → `t = t_raw`
- `country-only` → `t = min(t_raw, tPays)`
- `cones-only` → `t = min(t_raw, tCones)`
- `country-and-cones` → `t = min(t_raw, tPays, tCones)`

**Critères d'acceptation** :
- [ ] 1 dispatch WebGPU remplace les 2 dispatches (raw + final) précédents.
- [ ] Les positions projetées WebGPU correspondent à `projectAppEcefPoint()` CPU.
- [ ] Les UVs sont corrects (géographique → UV).
- [ ] `userScale` est pris en compte.
- [ ] `npm run test:units` passe.
- [ ] `npm run test:e2e` passe.
- [ ] `npm run validate` passe.
- [ ] Commit `feat(lot-t3): combined-raw-final WebGPU shader with mutualized projection`.

**Checklist d'implémentation T3** :
- [ ] Extraire la formule `rim_ecef` dans un helper partagé si elle diverge entre T2Bis et T3.
- [ ] Brancher ce helper dans le calcul T2Bis et dans le shader T3.
- [ ] Faire calculer `rim_ecef` avant le choix de la restriction effective.
- [ ] Ajouter les entrées annuelles `tPays` et `tCones` au shader final.
- [ ] Appliquer la restriction finale via `min(t_raw, tPays, tCones)` selon `restrictionMode`.
- [ ] Mutualiser la projection finale via `shared/projection/`.
- [ ] Ajouter `userScale` au contrat d'interface et au packing uniforme.
- [ ] Brancher `combined-raw-final` dans `webgpu-cone.ts` et `webgl2-cone.ts`.
- [ ] Mettre à jour `pipeline/cone/types.ts` et `pipeline/cone/pipeline.ts`.
- [ ] Ajouter les tests e2e de parité et les vérifications de replay Step 3.
- [ ] Relancer les benchmarks cone pour valider les durées et la conformité.

---

### T4 — Conformité CPU + WebGL2

**Objectif** : Mettre le CPU oracle et le WebGL2 au même niveau que le WebGPU (même logique, mêmes sorties).

**Fichiers à modifier :**

| Fichier | Changement |
|---------|-----------|
| `src/lib/compute/cpu/cone.ts` | `computeCombinedRawFinalCpu()` — alpha + tPays + tCones → projeté + UV. |
| `src/lib/compute/kernels/combined-raw-final/webgl2.vert` | Ajouter `tPays`, `tCones`, `project_display`, `user_scale`, `interpolate_alpha`. |
| `src/lib/compute/shared/final-cone-geometry.ts` | Mutualiser le packing des uniformes entre WebGL2 et WebGPU. |
| `tests/e2e/webgpu-country-parity.spec.ts` | Renommer/adapter en test de parité WebGPU vs CPU oracle (avec tPays + tCones). |
| `tests/e2e/app-webgl2-country.spec.ts` | Adapter au nouveau pipeline si nécessaire. |

**Tests** :
- CPU oracle avec tPays + tCones = WebGPU à Float32 près.
- WebGL2 avec tPays + tCones = WebGPU à Float32 près.
- Tous les tests e2e passent pour les 2 profils (webgpu, webgl2).

**Critères d'acceptation** :
- [ ] CPU oracle utilise `tPays` + `tCones` + projection mutualisée.
- [ ] WebGL2 combined-raw-final est au même niveau que le WGSL.
- [ ] Parité WebGL2 = WebGPU = CPU aux arrondis près.
- [ ] `npm run test:units` passe.
- [ ] `npm run test:e2e` passe.
- [ ] `npm run validate` passe.
- [ ] Commit `feat(lot-t4): CPU and WebGL2 conform to unified pipeline`.

---

### T5 — Refactor et nettoyage du code mort

**Objectif** : Supprimer tous les fichiers et méthodes devenus obsolètes.

**Fichiers à supprimer :**

| Fichier | Remplacé par |
|---------|-------------|
| `src/lib/compute/kernels/raw-cones/webgpu.wgsl` | Fusionné dans T3 |
| `src/lib/compute/kernels/raw-cones/webgl2.vert` | Fusionné dans T3 |
| `src/lib/compute/kernels/final-cones/webgpu.wgsl` | Fusionné dans T3 |
| `src/lib/compute/kernels/final-cones/webgl2.vert` | Fusionné dans T3 |
| `src/lib/compute/kernels/combined-raw-intersections/webgpu.wgsl` | Obsolète (T2 séparé) |
| `src/lib/compute/kernels/combined-raw-intersections/webgl2.vert` | Obsolète (T2 séparé) |
| `src/lib/compute/kernels/shared/ray-intersect-triangle/webgpu.wgsl` | Vérifier si encore utilisé |

**Méthodes à supprimer des backends (`webgpu-cone.ts`, `webgl2-cone.ts`) :**

| Méthode | Devenue |
|---------|---------|
| `prepareRawCones` | Inline dans T3 |
| `dispatchRawCones` | Inline dans T3 |
| `dispatchRawConesToBuffer` | Inline dans T3 |
| `prepareConeIntersections` (ancienne) | Remplacée par T2 |
| `dispatchConeIntersections` (ancienne) | Remplacée par T2 |
| `dispatchConeIntersectionsFromRawBuffer` | Remplacée par T2 |
| `prepareFinalCones` | Inline dans T3 |
| `dispatchFinalCones` | Inline dans T3 |
| `prepareCombinedRawIntersections` | Obsolète |
| `dispatchCombinedRawIntersections` | Obsolète |
| `dispatchRoadConePipeline` | Obsolète |

**`cone-compute-backend.ts`** : L'interface `ConeGpuEngine` est simplifiée :
```typescript
interface ConeGpuEngine {
    prepareCombinedRawFinal(input): CombinedRawFinalPrepared;
    dispatchCombinedRawFinal(input): Promise<CombinedRawFinalResult>;
    prepareConeIntersections(input): ConeIntersectionsPrepared;
    dispatchConeIntersections(input): Promise<ConeIntersectionsResult>;
    dispose(): void;
}
```

**`pipeline.ts`** : La cascade if/else Path A/B/C/D devient un chemin unique.

**Constantes** : Supprimer `ECEF_TO_APP_SCALE = 3.092569184552592e-7` de `shared/constants.ts`.

**Tests** :
- L'ancien benchmark `cone-benchmark.spec.ts` est réécrit pour le nouveau pipeline.

**Critères d'acceptation** :
- [ ] Aucune référence à Path A/B/C/D dans le code source.
- [ ] Aucune référence à `ECEF_TO_APP_SCALE`.
- [ ] `raw-cones/*`, `final-cones/*`, `combined-raw-intersections/*` supprimés.
- [ ] `npm run test:units` passe.
- [ ] `npm run test:e2e` passe.
- [ ] `npm run validate` passe.
- [ ] Commit `refactor(lot-t5): remove dead shaders, paths, and simplify interface`.

---

### T6 — Documentation finale et IHM

**Objectif** : Mettre à jour la documentation projet et l'interface utilisateur pour les nouveaux paramètres.

**Fichiers à mettre à jour :**

| Fichier | Changement |
|---------|-----------|
| `docs/README.md` | Pointer vers Lot T |
| `docs/lots/README.md` | Ajouter Lot T |
| `docs/domain/cones-pipeline-specification.md` | Remplacer par la cartographie cible du pipeline cone |
| `docs/reports/improvement-paths.md` | Mettre à jour avec la nouvelle architecture |
| `DEVELOPER.md` | Commandes mises à jour |
| Fichiers IHM (à identifier) | Ajouter `userScale` et `stabilityLimit` dans les contrôles |

**Événements IHM** : Au moins 2 nouveaux paramètres :
- `userScale` — `number` (input texte ou slider), valeur absolue en mètres/pixels.
- `stabilityLimit` — `number` (slider 1–100), itérations max de la marche symétrique.

**Critères d'acceptation** :
- [ ] Tous les docs sont à jour.
- [ ] `userScale` et `stabilityLimit` sont réglables dans l'IHM.
- [ ] `npm run validate` passe.
- [ ] Commit final `docs(lot-t6): update documentation and UI controls`.

## Résumé des fichiers par lot

| Lot | Créés | Modifiés | Supprimés |
|-----|-------|----------|-----------|
| T1 | 7 | 0 | 0 |
| T2 | 0 | 10+ | 3 |
| T3 | 1 | 5 | 0 |
| T4 | 0 | 4 | 0 |
| T5 | 0 | 3 | 8+ |
| T6 | 0 | 5+ | 0 |

## Dépendances entre lots

```
T1 (tPays)
  │
  ├──→ T3 (combined shader a besoin de tPays + tCones)
  │
T2 (tCones scalaire)
  │
  └──→ T3
         │
         ├──→ T4 (conformité CPU/WebGL2)
         │
         └──→ T5 (refactor, dépend de T3+T4 finis)
                │
                └──→ T6 (doc finale, peut commencer après T3)
```

## Tests globaux

À chaque lot :
- `npm run test:units` — tests unitaires vitest.
- `npm run test:e2e` — tests e2e Playwright (profil chrome uniquement).
- `npm run validate` — 0 erreurs, 0 warnings.

À la fin de chaque lot, commit avec message conventionnel :
```
feat(lot-tN): description
```
