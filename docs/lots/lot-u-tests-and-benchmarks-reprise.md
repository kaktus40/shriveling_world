# Lot U — Reprise des tests et benchmarks T2

Statut : **clos**. La reprise est livrée; ce lot est l'historique du filet de
sécurité post-T2 (complète le lot `lot-u-remove-cpu-profile.md`).

## Goal

Rejouer et stabiliser la couverture de validation du lot T2 après livraison :

1. relancer les e2e critiques du pipeline cône;
2. relancer le benchmark synthétique phase 2 et les validations de profil associées;
3. relever les écarts de performance et les flakies;
4. documenter les résultats dans les rapports `benchmark/reports/`.

## Scope

- e2e `app-cone-pipeline`, `app-cone-events`, `country-ray-cast-parity`, `raw-cones-gpu-parity`, `scientific-preparation-pipeline`;
- benchmarks `phase2-synthetic-cone-parity` et `phase2-synthetic-cone-performance` et leurs sorties de rapport;
- suivi des profils de reference / WebGL2 / WebGPU;
- contrôle des temps de replay et des écarts de parité.

## Checklist

- [x] Relancer les e2e T2 utiles
- [x] Ajouter le test e2e manquant pour les événements cône
- [x] Relancer `tests/e2e/benchmarks/phase2-synthetic-cone-parity-benchmark.spec.ts` et `tests/e2e/benchmarks/phase2-synthetic-cone-performance-benchmark.spec.ts`
- [x] Documenter les écarts résiduels dans un rapport de synthèse
- [x] Garder les fichiers `benchmark/reports/*.latest.*` à jour après chaque reprise

## Notes

- Le lot sert de filet de sécurité après la refonte T2.
- Le test e2e ajouté ici est `tests/e2e/app-cone-events.spec.ts`.
- Les rapports générés sont la source de vérité pour les durées par profil et par étape.
- Les rapports `benchmark/reports/*.latest.*` sont générés localement et ne sont
  plus suivis par git.
