# Roadmap d'Amélioration de l'Architecture Compute

Ce document répertorie les pistes d'amélioration identifiées pour sécuriser, optimiser et rendre plus observable le pipeline de calcul GPU du projet `app-fluidity-rebuild`.

## 1. Sécurisation : Contrats de Bindings (Priorité Haute)
- **Contexte** : La désynchronisation entre les indices `@binding` (WGSL) et le mapping TypeScript (`bindingsMapping`) est critique.
- **Action** : Centraliser les définitions dans `src/lib/compute/gpu/contracts.ts` et créer un script de validation qui vérifie la cohérence à la compilation.
- **Impact** : Élimination totale des erreurs de "no-op" dues à des décalages d'indices.

## 2. Optimisation des performances (Priorité Moyenne)
- **Contexte** : Le "Cold Start" (compilation JIT) et la ré-upload inutile des matrices statiques lors de chaque relecture annuelle.
- **Action** : 
    - Séparer les données `UniformBuffer` en deux blocs : Statique (matrices) et Dynamique (année/paramètres).
    - Optimiser la stratégie de préchauffage (warm-up) pour paralléliser la compilation des shaders au démarrage.
- **Impact** : Réduction de la latence de replay (fluidité).

## 3. Observabilité du Replay (Priorité Basse)
- **Contexte** : L'orchestrateur de rejeu est opaque.
- **Action** : Injecter un système de log conditionnel pour tracer les décisions de "cache hit/miss" de chaque étape du pipeline.
- **Impact** : Facilite le débogage des comportements inattendus lors des changements de paramètres UI.

---
## Tracking des tâches (TODO)
| Tâche | Priorité | Statut |
| :--- | :--- | :--- |
| Centraliser les définitions de bindings dans `src/lib/compute/gpu/contracts.ts` | Haute | En attente |
| Implémenter un validateur de bindings TS/WGSL | Haute | En attente |
| Refactoriser les Uniforms pour séparer statique/dynamique | Moyenne | En attente |
| Ajouter un log d'observabilité dans l'orchestrateur | Basse | En attente |
