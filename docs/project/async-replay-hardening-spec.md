# Spécification Technique : Async Replay Hardening (Lot 1) - Mise à jour

## 1. Contexte et Objectifs
Gestion de la fluidité et robustesse des pipelines GPU (Cônes, Courbes, Pays). L'objectif est d'éliminer les conditions de course et les corruptions de buffers lors d'interactions rapides tout en maintenant une UI réactive.

## 2. Principes Fondamentaux (Désisions prises)
1. **Réactivité UI (Non-bloquant)** : L'UI doit rester manipulable pendant les calculs. Nous introduirons des points de suspension (`await Promise.resolve()`) entre les étapes GPU lourdes pour rendre la main au thread principal.
2. **Gestion de Cycle de Vie (LIFO/Invalidation)** : 
    - Le `ReplayCoordinator` gère une file d'attente.
    - Les changements de **Topologie** (dataset/voisinage) sont prioritaires et purgent les files d'attente de rejeu annuel obsolètes.
    - La stratégie est de **coalescence** : seule la dernière requête reçue est traitée, les intermédiaires sont ignorées.
3. **Persistance vs Volatilité** :
    - Buffers de Topologie : Persistants, invalidés explicitement via `topologyDirty`.
    - Buffers de Replay (Annual/Yearly) : Volatils, réutilisés de manière transactionnelle.
4. **Gestion de Dispose** :
    - Fermeture d'app = `isDisposed` global (arrêt immédiat des résolutions de promesses).
    - Annulation des calculs "in-flight" : Les dispatchs GPU se terminent normalement (pour ne pas corrompre l'état interne du GPU), mais le résultat est ignoré dès qu'il revient si le pipeline est devenu obsolète ou clos.

## 3. Plan d'Implémentation
1. **Implémenter le `ReplayCoordinator`** : centraliser la file d'attente et la logique de priorité.
2. **Refactoriser les Pipelines** : Isoler la logique de dispatch (`executePipeline`) et sécuriser le cycle de vie des buffers éphémères.
3. **Tests de non-régression** :
    - Test de collision : Simuler deux `run()` quasi-simultanés.
    - Test d'abandon : Simuler une fermeture d'app en plein calcul.
    - Test de topologie : Vérifier que le changement de dataset purge correctement les caches annuels.
