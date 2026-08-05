# Bilan de la Stabilisation du Pipeline GPU

## 1. Accomplissements (Lot 1 - Async Replay Hardening)
- **Correction Critique** : Correction du décalage des bindings GPU dans `webgpu-cone.ts` (mismatch entre TypeScript et WGSL). Le kernel GPU est passé d'un état de "no-op" (8ms) à un état fonctionnel (~60-90ms).
- **Architecture Transactionnelle** : Introduction du `ReplayCoordinator` dans `ConePipeline` et `CurvePipeline`. Cela garantit que les dispatchs GPU sont sérialisés et que les buffers ne sont jamais corrompus par des interactions UI simultanées.
- **Fiabilité** : Parité bit-exacte validée entre CPU, WebGL2 et WebGPU.
- **Documentation** : Mise en place d'un registre de manifestes GPU centralisé (`docs/runtime/gpu-manifest.md`) et d'une spécification détaillée du rejeu asynchrone (`docs/project/async-replay-hardening-spec.md`).
- **Tests** : Ajout d'un test e2e de stress UI (`tests/e2e/stress-replay.spec.ts`) pour valider la stabilité sous interactions rapides.

## 2. État du Tracker
- **Tâches Terminées** :
    - Fix du binding mismatch Shader/TS.
    - Implémentation du `ReplayCoordinator`.
    - Refactorisation des pipelines (Cônes/Courbes).
    - Tests e2e de stress.
    - Centralisation des manifestes GPU.
- **Tâches Futures (Lancement de la phase suivante)** :
    - Création du `DataPipeline` indépendant (Indépendance métier).
    - Découplage de la logique Svelte (Élimination des callbacks UI).

## 3. Statut du Build
- Build opérationnel (SPA mode activé).
- Benchmarks passés (Performance validée, Parité confirmée).
- Environnement propre.
