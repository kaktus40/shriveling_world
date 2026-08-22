# BabylonPipelineHost — Transcription développeur

Ce document est la référence stable de l’API publique de la bibliothèque de rendering/compute. Il ne doit pas être dupliqué dans `agents.md`, qui conserve les décisions et la todo list.

## 1. Vue d’ensemble

La bibliothèque expose un **hôte pipeline** qui encapsule toute la logique de préparation de données, de scheduling de replay et d’injection de meshs dans la scène Babylon.js. Elle ne dépend pas de Svelte et peut être consommée par n’importe quel shell UI.

```
Shell UI (Svelte, CLI, Electron, …)
  └─ init(engine, scene, hostElement) → PipelineHost
       └─ loadData(csvFiles, geojson, onProgress)
       └─ setters / getters
       └─ onRuntimeReady / onReplayBoundary / onPipelineEvent / onProgress
```

## 2. Initialisation

```typescript
import { initPipelineHost } from '$lib/babylon/pipeline-host';

const host = initPipelineHost({
  engine: babylonEngine,
  scene: babylonScene,
  host: document.getElementById('viewport'),
  profile: 'webgl2', // ou 'webgpu'
});
```

L’initialisation configure :
- le render loop Babylon.js ;
- le contexte GPU actif ;
- le replay coordinator interne ;
- les événements pipeline (`raw-cones-pending`, `replay-settled`).

Elle ne charge pas de dataset : c’est un appel séparé via `loadData`.

## 3. Chargement de données

```typescript
await host.loadData({
  csvFiles: [citiesBuffer, transportNetworkBuffer, transportModesBuffer, transportModeSpeedsBuffer, populationsBuffer],
  geojson: countryBoundariesBuffer,
  onProgress: (event) => {
    if (event.kind === 'phase') console.log(event.label, event.phaseIndex, '/', event.phaseCount);
    if (event.kind === 'issue') console.warn(event.level, event.message, event.source);
    if (event.kind === 'timing') console.debug(event.stage, event.durationMs.toFixed(0), 'ms');
  },
});
```

`loadData` :
1. **Reset tous les meshs Babylon.js existants** (pays, cônes, courbes, villes) sans détruire la scène.
2. Parse les CSV + GeoJSON bruts.
3. Construit la topologie (villes, arêtes, pays).
4. Précalcule `staticTowns` (sélection top-k voisins, matrices NED→ECEF).
5. Construit l’atlas alpha (edge-alpha-phase).
6. Calcule les tPays.
7. Lance en arrière-plan les caches dérivés : invariant courbes, fused-cones précalculés, etc.
8. Déclenche un replay initial `yearChanged` pour afficher l’année par défaut.

Il n’y a **pas de cache de dataset** : chaque appel `loadData` recommence depuis les fichiers bruts.

La scène Babylon.js n’est **pas détruite** pendant `loadData`. Elle n’est détruite que par `dispose()`.

### 3.1 Fichiers CSV attendus

Jusqu’à 5 fichiers CSV peuvent être fournis. L’ordre n’a pas d’importance : l’identification se fait par en-têtes.

| Kind | En-têtes obligatoires | Description |
|------|-----------------------|-------------|
| `cities` | `citycode`, `latitude`, `longitude`, `radius` | villes |
| `transportNetwork` | `transportmodecode`, `citycodedes`, `citycodeori` | réseau de transport |
| `transportModes` | `code`, `name`, `terrestrial` | modes de transport |
| `transportModeSpeeds` | `transportmodecode`, `year`, `speedkph` | vitesses par mode et année |
| `populations` | `citycode` (+ `popYYYY` optionnelles) | populations |

Un GeoJSON FeatureCollection est également requis pour les frontières pays.

### 3.2 Progress events

| Kind | Champs | Signification |
|------|--------|---------------|
| `phase` | `phaseIndex`, `phaseCount`, `label` | Étape de chargement |
| `issue` | `level`, `message`, `source?` | Avertissement ou erreur pendant le parsing |
| `timing` | `stage`, `durationMs` | Durée d’une sous-étape (diagnostic) |

## 4. Getters / Setters

### 4.1 Lifecycle

| Opération | Signature | Effet |
|-----------|-----------|-------|
| dispose | `dispose(): void` | Libère GPU, arrête render loop, détruit la scène |

### 4.2 Dataset (lecture seule)

| Propriété | Type | Description |
|-----------|------|-------------|
| `dataset` | `DatasetDescriptor \| null` | `{ cityCount, edgeCount, yearSpan, firstYear, lastYear, countryCount }` |

### 4.3 Cônes

| Opération | Signature | Rebuild | Description |
|-----------|-----------|---------|-------------|
| get `coneAngularPrecision` | `readonly coneAngularPrecision: 1 \| 5 \| 15 \| 30` | — | Précision angulaire en degrés |
| set `coneAngularPrecision` | `setConeAngularPrecision(value: 1 \| 5 \| 15 \| 30): void` | ✅ depuis staticTowns | Invalide atlas alpha, fused-cones, caches |
| get `coneSectorCount` | `readonly coneSectorCount: number` | — | Secteurs pour static-town (défaut `36`) |
| set `coneSectorCount` | `setConeSectorCount(value: number): void` | ✅ depuis staticTowns | Rebuild complet cônes |
| get `coneNeighborLimit` | `readonly coneNeighborLimit: number` | — | Limite voisins par ville (défaut `100`) |
| set `coneNeighborLimit` | `setConeNeighborLimit(value: number): void` | ✅ depuis staticTowns | Rebuild complet cônes |
| get `coneRestrictionMode` | `readonly coneRestrictionMode: 'raw' \| 'cones-only' \| 'country-only' \| 'country-and-cones'` | — | Mode de filtrage final |
| set `coneRestrictionMode` | `setConeRestrictionMode(value): void` | ✅ cônes | Rebuild couche cônes |
| get `coneLengthKm` | `readonly coneLengthKm: number` | — | Longueur fixe dérivée des distances au chargement (lecture seule) |
| get/set `coneVisible` | `readonly coneVisible: boolean` / `setConeVisible(value: boolean): void` | ❌ propriété mesh | Visibilité couche cônes (pas de rebuild) |

### 4.4 Courbes

| Opération | Signature | Rebuild | Description |
|-----------|-----------|---------|-------------|
| get/set `curveVisible` | `readonly curveVisible: boolean` / `setCurveVisible(value: boolean): void` | ❌ propriété mesh | Visibilité courbes |
| get/set `curveOpacity` | `readonly curveOpacity: number` / `setCurveOpacity(value: number): void` | ❌ propriété mesh | Opacité courbes |
| get/set `curveColor` | `readonly curveColor: [number, number, number]` / `setCurveColor(value): void` | ❌ propriété mesh | Couleur RGB courbes |
| get `curvePointsPerCurve` | `readonly curvePointsPerCurve: number` | — | Points par courbe |
| set `curvePointsPerCurve` | `setCurvePointsPerCurve(value: number): void` | ✅ courbes | Rebuild couche courbes |
| get `curveTubeRadius` | `readonly curveTubeRadius: number` | — | Rayon du tube |
| set `curveTubeRadius` | `setCurveTubeRadius(value: number): void` | ✅ courbes | Rebuild couche courbes |

### 4.5 Pays

| Opération | Signature | Rebuild | Description |
|-----------|-----------|---------|-------------|
| get/set `countryMaterialOpacity` | `readonly countryMaterialOpacity: number` / `setCountryMaterialOpacity(value: number): void` | ❌ propriété matériau | Opacité du matériau pays (0–100) |
| get/set `countryExtrusionPercent` | `readonly countryExtrusionPercent: number` / `setCountryExtrusionPercent(value: number): void` | ✅ pays | Extrusion des pays |
| get/set `countryInteriorPointSpacingDegrees` | `readonly countryInteriorPointSpacingDegrees: number` / `setCountryInteriorPointSpacingDegrees(value: number): void` | ✅ topologie pays | Espacement points intérieurs (0.5–10) |

### 4.6 Projection

| Opération | Signature | Rebuild |
|-----------|-----------|---------|
| get/set `projectionStart` | `readonly projectionStart: string` / `setProjectionStart(value: string): void` | ✅ |
| get/set `projectionEnd` | `readonly projectionEnd: string` / `setProjectionEnd(value: string): void` | ✅ |
| get/set `projectionPercent` | `readonly projectionPercent: number` / `setProjectionPercent(value: number): void` | ✅ |

### 4.7 Année

| Opération | Signature | Rebuild |
|-----------|-----------|---------|
| set `year` | `setYear(year: number): void` | ✅ cônes + courbes |

### 4.8 Profil runtime

| Opération | Signature | Rebuild |
|-----------|-----------|---------|
| `selectProfile` | `selectProfile(profile: 'webgl2' | 'webgpu'): Promise<void>` | ✅ full |

## 5. Événements

| Événement | Payload | Signification |
|-----------|---------|---------------|
| `onRuntimeReady` | — | Engine + scene Babylon.js prêts |
| `onReplayBoundary` | `ComputeReplayBoundary` (`reason`, `stage`) | Rebuild incrémental nécessaire |
| `onPipelineEvent` | `{ type: string; pending: boolean }` | `raw-cones-pending`, `replay-settled` |
| `onProgress` | `LoadDataProgressEvent` | Progression pendant `loadData` |

```typescript
const unsubscribe = host.onReplayBoundary((boundary) => {
  console.log('Rebuild', boundary.reason, boundary.stage);
});
```

## 6. Exemples

### 6.1 Charger un dataset et afficher l’année 2020

```typescript
const host = initPipelineHost({ engine, scene, host: el, profile: 'webgl2' });

host.onRuntimeReady(() => console.log('viewport ready'));
host.onReplayBoundary((b) => console.log('reboundary', b));

await host.loadData({
  csvFiles: [citiesBuffer, networkBuffer],
  geojson: boundariesBuffer,
  onProgress: (e) => console.log(e.kind, e),
});

host.setYear(2020);
```

### 6.2 Changer la précision angulaire (rebuild depuis staticTowns)

```typescript
host.setConeAngularPrecision(5); // invalide atlas alpha + fused-cones
```

### 6.3 Changer la visibilité des courbes (pas de rebuild)

```typescript
host.setCurveVisible(false); // mesh property only
host.setCurveOpacity(0.5);   // mesh property only
host.setCurveColor([1, 0, 0]); // mesh property only
```

## 7. Règles de rebuild

| Action | Rebuild nécessaire |
|--------|-------------------|
| `loadData` | Full sync |
| `setYear` | Cônes + courbes |
| `setProjectionStart/End/Percent` | Pays + cônes + courbes |
| `setCountryExtrusionPercent` | Pays |
| `setCountryInteriorPointSpacingDegrees` | Topologie pays |
| `setConeAngularPrecision` | Depuis staticTowns (atlas alpha, fused-cones) |
| `setConeNeighborLimit` | Depuis staticTowns |
| `setConeSectorCount` | Depuis staticTowns |
| `setConeRestrictionMode` | Cônes |
| `setCityVisible` | Cônes |
| `setCurvePointsPerCurve` | Courbes |
| `setCurveTubeRadius` | Courbes |
| `setCurveVisible/Opacity/Color` | Propriété mesh, pas de rebuild |
| `setConeVisible` | Propriété mesh, pas de rebuild |
| `setCountryMaterialOpacity` | Propriété matériau, pas de rebuild |
| `selectProfile` | Full |

## 8. Fichiers

| Fichier | Rôle |
|---------|------|
| `src/lib/babylon/pipeline-host-api.ts` | Contrat TypeScript de l’API publique |
| `docs/api/pipeline-host-api.md` | Transcription développeur (ce fichier) |
| `src/lib/babylon/pipeline-host.ts` | Implémentation de `PipelineHost` |
| `src/lib/babylon/index.ts` | Point d’export public de la bibliothèque |
