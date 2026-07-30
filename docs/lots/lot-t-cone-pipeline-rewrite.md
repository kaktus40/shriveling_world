# Lot T - Cone Pipeline Rewrite (tPays, tCones scalaire, shader unique, projection mutualisee)

Note de lecture: ce lot documente le cadrage historique; les contrats runtime courants ont ensuite été resserrés autour de buffers compacts et de reconstructions temporaires.

## Goal

Refondre le pipeline de rendu des cones pour :

1. Ajouter `tPays` et produire le dictionnaire annuel des alphas - Etape 2.
2. Reduire l'intersection au scalaire `tCones` - Etape 2Bis.
3. Creer le shader final unique (Etape 3) qui consomme `rawConeRimEcef`, applique la restriction effective, projette et produit les UVs en 1 dispatch.
4. Mutualiser la projection entre pays, cones et courbes via `shared/projection/`.
5. Supprimer `ECEF_TO_APP_SCALE` et le remplacer par `userScale`.
6. Rendre `stabilityLimit` parametrable par l'utilisateur avec rejeu de l'Etape 2Bis.
7. Mettre en conformite le chemin de reference et les 2 profils GPU (WebGL2, WebGPU).
8. Eliminer le code mort: shaders obsoletes, cascade Path A/B/C/D, methodes dispatch superflues.
9. Prevoir la non-regression via tests e2e Playwright et benchmarks dedies.
10. Maintenir `tPays`, `tCones` et `rawConeRimEcef` GPU-residents tant que l'annee ne change pas.

## Etat reel

- T1, T2 et T3 sont deja livres dans le code.
- Le pipeline runtime utilise deja la voie unifiee `final-cones` avec `userScale` et `stabilityLimit` branches.
- Le travail restant ici est surtout de la validation, du nettoyage et de la mise a jour documentaire.

## Principes directeurs (sentinelles)

- `tPays`: sentinelle = demi-perimetre terrestre (~20 000 km) si pas d'intersection.
- `tCones`: sentinelle = `coneLengthMeters`.

## Checklist de suivi

### T0 - Validation transverse (e2e + benchmarks)

- [ ] Definir le test e2e reduit de parite `country-ray-cast` (chemin de reference vs WebGL2/WebGPU).
- [ ] Definir le test e2e `app-cone-pipeline` sur dataset reduit avec visibilite des cones par defaut.
- [ ] Les benchmarks actifs sont `tests/e2e/benchmarks/phase2-synthetic-cone-parity.spec.ts` et `tests/e2e/benchmarks/phase2-synthetic-cone-performance.spec.ts`.
- [x] Verifier: `npm run validate` passe.
- [x] Verifier: `RUN_PHASE2_SYNTHETIC_BENCHMARK=1 DEBUG_PHASE2_MAX_RUNS=1 npm run benchmark:phase2` passe.
- [x] Verifier: `DEBUG_PHASE2_WEBGPU_ONLY=1 DEBUG_PHASE2_CITY_LIMIT=50 RUN_PHASE2_SYNTHETIC_BENCHMARK=1 npm run benchmark:phase2` passe.
- [ ] Verifier: `RUN_PHASE2_SYNTHETIC_BENCHMARK=1 npm run benchmark:phase2` sur toute la matrice, hors contrainte de timeout locale.

### T1 - tPays + dictionnaire annuel des alphas (Etape 2)

**Statut:** tPays complet (CPU + GPU + tests). Dictionnaire annuel des alphas complet.

- [x] `dispatchTpays()` dans `src/lib/compute/backends/cone-compute-backend.ts`
- [x] `annualConeAlphaDictionaryByYear` dans `src/lib/domain/precompute/annual-cone-alpha-dictionary.ts`
- [x] Shaders `country-ray-cast/webgpu.wgsl` et `country-ray-cast/webgl2.vert`
- [x] Backends `webgpu-country-ray-cast.ts` et `webgl2-country-ray-cast.ts`
- [x] Test e2e de parite `tests/e2e/country-ray-cast-parity.spec.ts`
- [x] `npm run test:units`
- [x] `npm run test:e2e`
- [x] `npm run validate`

### T2 - tCones scalaire (Etape 2Bis)

**Statut:** livre et commit. `tCones` scalaire produit par les 3 profils.

- [x] `cone-intersections/webgpu.wgsl` et `cone-intersections/webgl2.vert`
- [x] `dispatchConeIntersections()` adapte au contrat scalaire
- [x] `stabilityLimit` et `neighborLimit` parametrables via l'IHM
- [x] `pipeline.ts` supprime la cascade Path B
- [x] Le benchmark cônes historique a été remplacé par `tests/e2e/benchmarks/phase2-synthetic-cone-parity.spec.ts` et `tests/e2e/benchmarks/phase2-synthetic-cone-performance.spec.ts`
- [x] `npm run validate`

### T3 - Shader final unique (Etape 3)

**Statut:** livre dans le code.

**Objectif:** consommer `rawConeRimEcef`, appliquer `tPays` + `tCones`, projeter et produire les UVs.

**Dépend de:** T1 et T2.

- [x] Shader final unique WebGPU: `src/lib/compute/kernels/final-cones/webgpu.wgsl`
- [x] Shader final unique WebGL2: `src/lib/compute/kernels/final-cones/webgl2.vert`
- [x] `prepareFinalCones()` et `dispatchFinalCones()` dans `webgpu-cone.ts`
- [x] adaptation de `webgl2-cone.ts`
- [x] `final-cone-geometry.ts` pour le packing uniforme (`userScale`, `coneLengthMeters`)
- [x] `pipeline/cone/types.ts` et `pipeline/cone/pipeline.ts`
- [x] `cone-finalization.ts` et `events.ts`

### T4 - Conformite WebGL2 + WebGPU

**Statut:** livre.

**Objectif:** aligner le chemin de reference, WebGL2 et WebGPU sur le meme contrat final.

- [x] La référence CPU cone n'est plus dans le chemin actif
- [x] `final-cones/webgl2.vert`
- [x] `shared/final-cone-geometry.ts`
- [x] tests e2e de parite entre profils (au moins sur le chemin réduit / benchmark partiel)

### T4bis - Sortie GPU-to-GPU vers BabylonJS

**Objectif:** supprimer le passage CPU intermediaire quand le backend fournit des buffers natifs.

- [x] contrat de sortie Babylon GPU-resident pour `finalConeGeometry` et `finalConeUvs`
- [x] `ConeLayerController` sur `BindableBuffer.kind = 'native'`
- [x] `cone-finalization.ts` sans materialisation `Float32Array` quand le flux natif existe
- [x] chemin de secours CPU explicite pour les chemins non compatibles

### T5 - Refactor et nettoyage du code mort

**Objectif:** supprimer les shaders, chemins et methodes obsoletes.

- [ ] supprimer les shaders `raw-cones/*` et `final-cones/*` - encore utilises par le chemin final actuel
- [x] simplifier `ConeGpuEngine`
- [x] supprimer les methodes dispatch obsoletes et le chemin `compactPairInvariants`
- [x] remplacer Path A/B/C/D dans `pipeline.ts` par un chemin unique
- [x] supprimer `ECEF_TO_APP_SCALE`

### T6 - Documentation finale et IHM

**Objectif:** mettre a jour la documentation et l'IHM.

- [x] `docs/README.md`
- [x] `docs/lots/README.md`
- [ ] `docs/domain/cones-pipeline-specification.md`
- [ ] `docs/reports/improvement-paths.md`
- [ ] `DEVELOPER.md`
- [x] controles IHM pour `userScale` et `stabilityLimit`

### T7 - Refactor lisibilite + contrats natifs/readback

**Objectif:** homogeneiser les noms, rendre le contrat `native` / `readback` explicite partout, et garder un comportement identique entre WebGPU et WebGL2.

- [x] renommer les fonctions GPU pour refléter le contrat métier, y compris `dispatchFinalCones`
- [x] aligner les sorties GPU sur le meme discriminant `kind` partout ou c'est utile
- [x] garder les chemins `native` sans readback inutile
- [x] etendre le meme contrat de validation a WebGL2 quand c'est pertinent
- [x] `compactPairInvariants` a ete retire du pipeline et des backends cone
- [x] revoir les tests unitaires, e2e et benchmarks pour consommer ce contrat unique

### T8 - Chantier texture/atlas pour données O(n²)

**Statut:** livré via Lot Y.

Ce sous-chapitre retranscrit l'échange de cadrage autour de `static-town` et des limites
GPU observées sur les jeux de données volumineux.

#### Constat établi

- Le benchmark phase 2 casse à partir de `2049` villes sur le chemin `WebGPU`.
- Le device utilisé expose `maxBufferSize = 256 MiB` et `maxStorageBufferBindingSize = 128 MiB`.
- La ressource la plus coûteuse est `cityPairCurveControlsEcef`, de taille `64 * cityCount²` bytes.
- À `2048` villes, cette ressource atteint `256 MiB` pile.
- `WebGL2` passe car son implémentation actuelle utilise un autre modèle de stockage
  (textures + transform feedback), donc la limite n’est pas frappée de la même manière.

#### Décision de cadrage

- On n'utilise pas une texture monolithique pour les paires `O(n²)`.
- On part sur une représentation texture/atlas paginée.
- La même logique de découpage devra pouvoir s'appliquer à `WebGPU` et `WebGL2` pour
  conserver la cohérence fonctionnelle.
- Le `readback` reste un chemin de test/benchmark et pourra être fait par blocs sans
  imposer une grosse texture unique côté runtime.

#### Contraintes retenues

- Prendre en compte `maxTextureDimension2D` et le budget mémoire réel du device.
- Garder les textures GPU-residentes tant que le contexte de rendu les utilise.
- Prévoir une duplication/copie dédiée pour le chemin de `readback` des tests et benchmarks.
- Ne pas traiter `5000` villes comme une simple conversion buffer -> texture: la forme
  des données doit changer.

#### Lot proposé

- [x] Ouvrir un lot dédié `Lot Y` pour la mise en place texture/atlas des données `O(n²)`.
- [x] Retenir un atlas banké par ressource, avec dimensions adaptatives selon les limites GPU.
- [x] Définir le schéma d'adressage commun `(cityA, cityB) -> page + coordonnées locales`.
- [x] Mutualiser la logique de packing entre `WebGPU` et `WebGL2`.
- [x] Adapter les shaders et helpers de lecture à la représentation paginée.
- [x] Conserver le comportement observable du runtime pendant la transition.

---

## Contexte

Le pipeline actuel unifie le traitement en 3 etapes:

```text
Etape 1  -> Ingestion (CSV + GeoJSON)
Etape 2  -> Enrichissement: invariants geometriques + tPays + dictionnaire annuel alpha
Etape 2Bis -> Rim brut puis intersections (`tCones` par ville x rayon x annee)
Etape 3  -> Vertex final: `rawConeRimEcef` + `tPays` + `tCones` -> restriction -> projection -> UVs
```

## Lotissement

### T1 -> T2 -> T3

- T1 produit `tPays` et le dictionnaire annuel des alphas.
- T2 produit `tCones` scalaire.
- T3 consomme `rawConeRimEcef`, `tPays` et `tCones`.

### T4 -> T4bis -> T5 -> T6 -> T7

- T4 aligne le contrat final entre WebGL2 et WebGPU.
- T4bis supprime les readbacks inutiles vers Babylon quand le flux natif est disponible.
- T5 nettoie le code mort.
- T6 met a jour la doc et l'IHM.
- T7 unifie les noms et les contrats `native` / `readback`.

## Dépendances entre lots

```text
T1 -> T2 -> T3 -> T4 -> T4bis -> T5 -> T6 -> T7
```

## Tests globaux

- `npm run test:units`
- `npm run test:e2e`
- `npm run validate`

Commit conventionnel:

```text
feat(lot-tN): description
```
