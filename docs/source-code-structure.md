# Source Code Structure

Ce document décrit la structure de code source attendue pour la branche de
reconstruction orientée `app`.

La reference de contrats, de replay et de granularite des kernels reste la
branche de migration situee dans
`/home/abdou/workspace/shriveling_world_migration`.

La presente branche doit rester plus simple et plus lisible:

- `app` est la surface principale;
- `workspace` et les autres vues sont des declinaisons;
- le runtime de calcul doit rester persistant;
- les composants Babylon ne consomment que des geometies pretes a afficher;
- la documentation doit rester alignee avec les contrats de replay.

Conventions:

- chaque dossier non structurel est decrit par un court paragraphe;
- chaque fichier recoit une a deux phrases;
- les dossiers purement structurels imposes par SvelteKit sont cites uniquement
  a travers leurs fichiers utiles;
- la description reste volontairement courte pour conserver la lisibilite;
- ce document decrit la structure attendue, pas un inventaire de l'existant,
  puisque la branche de reprise repart d'une base saine.
- chaque lot technique doit etre accompagne de tests;
- Playwright doit intervenir tres tot pour verifier la fluidite sur les
  changements d'annee et de projection;
- toute regression de fluidite sur ces interactions doit etre traitee comme un
  probleme structurel et non comme un simple detail UI.

## Racine `src/`

Le dossier racine regroupe le point d'entree SvelteKit, les declarations
globales, les routes et toute la logique metier partagee par `app` et les
futurs ecrans derives.

| Fichier | Rôle |
| --- | --- |
| `src/README.md` | Resume la logique generale du dossier source et les conventions principales du projet. |
| `src/app.html` | Gabarit HTML principal injecte par SvelteKit dans la page finale. |
| `src/ambient.d.ts` | Declare les types ambient partages par l'environnement d'execution. |
| `src/vite-env.d.ts` | Expose les types Vite utilises par la compilation front. |

## `src/lib/application/`

Cette couche orchestre les cas d'usage metier de haut niveau. Elle relie le
chargement de donnees, la session de calcul, le routage applicatif, les
replays et les mecanismes de test.

### `src/lib/application/app/`

Ce sous-dossier porte la surface operationnelle de l'application Babylon. Il
transforme les resultats du calcul en couches de rendu, en interactions camera
et en controles de lecture.

| Fichier | Rôle |
| --- | --- |
| `babylon.ts` | Probee l'aptitude du navigateur a ouvrir un contexte Babylon sans consommer le canvas principal. |
| `business-layers.ts` | Construit et met a jour les couches de lignes affichant les courbes et les couches metier. |
| `city-markers.ts` | Gere les marqueurs de villes, leurs labels et les interactions de survol ou selection. |
| `compute.ts` | Lance le calcul du workspace depuis la page application avec les options operationnelles par defaut. |
| `cone-meshes.ts` | Construit les meshes de cones Babylon a partir du buffer final calcule. |
| `country-meshes.ts` | Construit les meshes de pays Babylon a partir des geometies finales pays. |
| `geometry.ts` | Centralise les constantes geometriques de l'espace Babylon de l'application. |
| `index.ts` | Reexporte la surface applicative pour simplifier les imports. |
| `measurement-geometry.ts` | Contient les calculs vectoriels necessaires aux outils de mesure 3D. |
| `measurement.ts` | Gere l'etat et les operations des outils de mesure visibles dans l'app. |
| `page.ts` | Definit l'etat canonique de la page application, ses modes et ses selections. |
| `projection.ts` | Convertit les points geographiques ou ECEF dans l'espace Babylon de l'application. Les projections de depart et d'arrivee gardent leurs propres parametres jusqu'au dernier mix. |
| `query.ts` | Branche la couche de requete metier a l'interface application. |
| `render.ts` | Transforme les resultats de calcul en descripteurs renderables pour Babylon. |
| `scene.ts` | Construit la scene Babylon, sa camera, ses couches et sa boucle de rendu. |
| `testing.ts` | Expose les crochets de test pour piloter l'application depuis les e2e. |

### `src/lib/application/runtime.ts` et `src/lib/application/replay.ts`

Ces deux fichiers portent le socle persistant de la branche de reprise. Le
premier conserve la session compute persistante et l'etat de warming, le
second coalesce les replays declenches par les changements d'etat.

| Fichier | Rôle |
| --- | --- |
| `runtime.ts` | Encapsule la session compute persistante de l'application et conserve l'etat par profil. |
| `replay.ts` | Coalesce les changements rapides d'etat avant de lancer un replay. |

### `src/lib/application/workspace/`

Cette couche prepare les donnees de calcul de fond. Elle gere les catalogues de
datasets, les caches annuels, le precompute, les summaries et les variantes
synthetic pour l'analyse de l'heuristique.

| Fichier | Rôle |
| --- | --- |
| `annual-cache.ts` | Gere le cache annuel des alpha et des prerequis de calcul. |
| `catalog.ts` | Decrit le catalogue des jeux de donnees disponibles. |
| `compute.ts` | Lance le calcul workspace avec selection de profil, projection et benchmark. |
| `datasets.ts` | Charge et structure un dataset workspace. |
| `index.ts` | Reexporte l'API workspace. |
| `invalidation.ts` | Calcule les invalidations minimales quand un parametre change. |
| `page.ts` | Definit l'etat canonique de la page workspace. |
| `precompute.ts` | Ordonne les etapes de precompute propres au workspace. |
| `summaries.ts` | Produit les resumes utilisables par l'UI workspace. |
| `synthetic-presets.ts` | Fournit des presets de datasets synthetiques. |
| `synthetic-replay.ts` | Rejoue les donnees synthetic pour analyser l'heuristique. |
| `synthetic.ts` | Prepare et manipule les donnees synthetic du workspace. |
| `testing.ts` | Expose les hooks de test du workspace. |

### `src/lib/application/query/`

Ce dossier contient le moteur de requete partage entre workspace, application
et workers. Il separe le snapshot de requete, la structure d'arbre et le client
de worker du controleur haut niveau.

| Fichier | Rôle |
| --- | --- |
| `client.ts` | Implémente le client de requete cote navigateur. |
| `controller.ts` | Orchestre l'edition, la validation et l'execution des requetes. |
| `index.ts` | Reexporte les primitives de la couche requete. |
| `snapshot.ts` | Fige l'etat de requete exploitable par les UI. |
| `tree.ts` | Definit les operations sur l'arbre de requete. |
| `types.ts` | Regroupe les types canonique du moteur de requete. |
| `worker.ts` | Dialogue avec le worker de requete. |

### `src/lib/application/validation/`

Ce sous-dossier rassemble les verifications de coherence entre jeux de
donnees, precompute et contrats de rendu. Il sert de filet de securite avant
de lancer le calcul complet.

| Fichier | Rôle |
| --- | --- |
| `datasets.ts` | Valide et compare les contrats de donnees prepares pour l'execution. |
| `index.ts` | Reexporte les helpers de validation. |

## `src/lib/components/`

Les composants partages contiennent les panneaux, cartes, tables et editeurs
Svelte utilises par les surfaces `app`, `workspace` et `query`.

### `src/lib/components/app/`

Ces composants constituent le chrome visuel de l'application Babylon. Ils
gèrent les panneaux de controle, la barre d'annee, la selection de projection
et le viewport secondaire de mesure.

| Fichier | Rôle |
| --- | --- |
| `AppControlPanel.svelte` | Regroupe les controles scene, dataset, profil et options globales. |
| `AppLoadingModal.svelte` | Affiche les etapes detaillees du chargement de dataset. |
| `AppMeasurementPanel.svelte` | Affiche et pilote les outils de mesure 3D. |
| `AppMeasurementViewport.svelte` | Rend le viewport secondaire dedie aux mesures. |
| `AppModuleDock.svelte` | Propose le dock d'icones pour ouvrir les modules applicatifs. |
| `AppProjectionRail.svelte` | Affiche le rail de projection et le variateur de mix cartographique. Chaque projection n'expose que ses parametres utiles pour garder l'IHM lisible. |
| `AppQueryPanel.svelte` | Gere l'interface de requete metier de l'application. |
| `AppViewport.svelte` | Heberge le canvas Babylon et synchronise le rendu avec l'etat applicatif. Le viewport demarre sans globe visible tant qu'aucun dataset n'est charge. |
| `AppYearRail.svelte` | Propose la barre horizontale de selection d'annee. |
| `app-modules.ts` | Definit les modules visibles dans le dock applicatif. |

### `src/lib/components/query/`

Ces composants servent l'edition et la lecture de l'arbre de requete. Ils se
concentrent sur les noeuds, groupes, feuilles et resultats d'execution.

| Fichier | Rôle |
| --- | --- |
| `QueryExecutionResultPanel.svelte` | Presente le resultat d'une execution de requete. |
| `QueryNodeEditor.svelte` | Edite un noeud de l'arbre de requete. |
| `QueryNodeGroupEditor.svelte` | Edite un groupe de noeuds dans l'arbre. |
| `QueryNodeLeafEditor.svelte` | Edite une feuille atomique de requete. |
| `QuerySnapshotFieldsPanel.svelte` | Affiche les champs disponibles dans le snapshot de requete. |
| `queryEditor.ts` | Fournit les aides de manipulation de l'arbre de requete. |

### `src/lib/components/shared/`

Ces composants sont volontairement generiques et servent a afficher des
panneaux de diagnostic ou de metriques sans dependre d'un contexte metier
particulier.

| Fichier | Rôle |
| --- | --- |
| `DiagnosticsDetails.svelte` | Affiche le detail des diagnostics de calcul ou de validation. |
| `MetricCardGrid.svelte` | Dispose une grille de cartes de metriques partagee. |
| `metricCards.ts` | Decrit les cartes de metriques utilisables par les ecrans. |

### `src/lib/components/workspace/`

Cette partie porte le workspace d'analyse et de benchmark. Elle expose les
tableaux, vues resumées, controleurs de calcul et panneaux synthetic utilises
pour investiguer les pipelines.

| Fichier | Rôle |
| --- | --- |
| `WorkspaceAnnualCacheTable.svelte` | Affiche le cache annuel et ses etats de warming. |
| `WorkspaceCityPreviewTable.svelte` | Presente un apercu compact des villes du dataset. |
| `WorkspaceComputeBenchmarkTable.svelte` | Compare les temps de calcul par profil et par stage. |
| `WorkspaceComputePanel.svelte` | Regroupe les controles de calcul du workspace. |
| `WorkspaceControls.svelte` | Porte les controles principaux du workspace. |
| `WorkspaceDatasetDetails.svelte` | Affiche le detail du dataset courant. |
| `WorkspaceNoticePanel.svelte` | Affiche les messages et alertes workspace. |
| `WorkspaceQueryPanel.svelte` | Permet d'interroger les donnees depuis le workspace. |
| `WorkspaceQueryableFieldsTable.svelte` | Liste les champs interrogeables du snapshot. |
| `WorkspaceSummaryCard.svelte` | Resume une dimension cle du workspace sous forme de carte. |
| `WorkspaceSummaryGrid.svelte` | Organise les summaries du workspace en grille. |
| `WorkspaceSyntheticHeuristicPanel.svelte` | Sert a l'exploration des heuristiques synthetic. |
| `WorkspaceSyntheticPreview.svelte` | Affiche un apercu des donnees synthetic. |
| `WorkspaceTransportModesTable.svelte` | Montre les modes de transport et leurs attributs. |

## `src/lib/compute/`

Le coeur compute regroupe les contrats, l'orchestration, les backends CPU/GPU,
les kernels et les backends WebGL2/WebGPU. C'est la couche qui fait tourner le
pipeline event-driven et les passes de finalisation.

### `src/lib/compute/core/`

Cette couche definit les contrats canoniques du runtime de calcul. Elle porte
les types de stage, l'orchestrateur, le selector de profil, la session
persistante et la mesure de temps.

| Fichier | Rôle |
| --- | --- |
| `annual-cache.ts` | Gere les caches annuels reutilisables par le runtime. |
| `index.ts` | Reexporte le noyau compute. |
| `invalidation.ts` | Calcule quelles etapes doivent etre rejouees apres un changement. |
| `orchestrator.ts` | Ordonne les backends et les passes selon les contrats de replay. |
| `selector.ts` | Choisit le profil de calcul actif selon les capacites disponibles. |
| `session.ts` | Conserve une session de calcul persistante pendant la vie de la page. |
| `timing.ts` | Mesure les durations des stages et consolide les benchmark. |
| `types.ts` | Definit les types canoniques du runtime compute. |

### `src/lib/compute/cpu/`

Le backend CPU sert de reference fonctionnelle et de filet de secours. Il
heberge aussi les implementations de comparaison et les calculations de base
pour les autres profils.

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Ordonne le pipeline CPU et les passes finales. |
| `boundary.ts` | Execute le chemin GeoJSON, boundary raycast et finalisation pays cote CPU. |
| `cone.ts` | Execute les strategies d'intersection de cones cote CPU. |
| `index.ts` | Reexporte le backend CPU. |

### `src/lib/compute/gpu/`

Cette couche contient les contrats communs aux pipelines GPU et les petits
helpers de creation mutualises entre les backends. Elle sert de pont entre les
types de buffers, le packing de ressources et les backends WebGL2/WebGPU.
Le framework de mutualisation du boilerplate doit reduire au maximum le code
commun entre les deux profils browser GPU. Les backends WebGL2 et WebGPU ne
doivent garder ici que leurs divergences de bas niveau; tout le reste passe
par les contrats partages et la fabrique commune de passes.

Le fichier `shared-pass-factory.ts` doit porter le coeur de mutualisation du
setup de passes. Les fichiers `webgl2-pass.ts`, `webgl2-buffer.ts`,
`webgpu-pass.ts` et `webgpu-buffer.ts` gardent les variantes specifiques aux
deux backends, tandis que la logique commune passe par les contrats partages.

Structure cible autour de ce coeur:

```text
src/lib/compute/gpu/
  contracts.ts
  index.ts
  shared-pass-factory.ts
  webgl2-pass.ts
  webgl2-buffer.ts
  webgpu-pass.ts
  webgpu-buffer.ts
```

| Fichier | Rôle |
| --- | --- |
| `contracts.ts` | Decrit les contrats de buffers et d'allocations GPU. |
| `index.ts` | Reexporte les contrats GPU partages. |
| `shared-pass-factory.ts` | Definie le cadre mutualise de creation des passes entre WebGL2 et WebGPU. |
| `webgl2-pass.ts` | Factorise la creation des programmes, des binding points et du lancement des passes WebGL2. |
| `webgl2-buffer.ts` | Factorise la creation et le remplissage des buffers WebGL2. |
| `webgpu-buffer.ts` | Factorise la creation et le remplissage des buffers WebGPU. |
| `webgpu-pass.ts` | Factorise la creation des modules shader, le regroupement des modules nommes, les bind groups et l'execution des passes WebGPU. |

### `src/lib/compute/kernels/`

Le dossier kernels regroupe les sources shader canonique et les sous-catalogues
par passe. Les dossiers `shared` centralisent les fonctions math et de
projection reutilisees dans plusieurs shaders.

| Fichier | Rôle |
| --- | --- |
| `README.md` | Explique l'organisation des kernels et leur role dans le runtime. |
| `boundary-algebre/webgl2.vert` | Shader WebGL2 pour les limites GeoJSON et les intersections de ville. |
| `boundary-algebre/webgpu.wgsl` | Equivalent WGSL du calcul de boundary algebre. |
| `ciseled-cones/webgl2.vert` | Shader WebGL2 de cisaillement des cones. |
| `ciseled-cones/webgpu.wgsl` | Equivalent WGSL du cisaillement des cones. |
| `city-ned2ecef/webgl2.vert` | Shader WebGL2 qui convertit les villes en matrices NED->ECEF. |
| `city-ned2ecef/webgpu.wgsl` | Equivalent WGSL de la conversion NED->ECEF. |
| `curve-geometry/webgl2.vert` | Shader WebGL2 qui genere la geometie finale des courbes. |
| `curve-geometry/webgpu.wgsl` | Equivalent WGSL de la geometie finale des courbes. |
| `final-cones/webgl2.vert` | Shader WebGL2 de finalisation des cones pour le rendu. |
| `final-cones/webgpu.wgsl` | Equivalent WGSL de finalisation des cones pour le rendu. |
| `final-countries/webgl2.vert` | Shader WebGL2 de finalisation des pays pour le rendu. |
| `final-countries/webgpu.wgsl` | Equivalent WGSL de finalisation des pays pour le rendu. |
| `raw-cone-alphas/webgl2.vert` | Shader WebGL2 qui calcule les alpha bruts des cones. |
| `raw-cone-alphas/webgpu.wgsl` | Equivalent WGSL qui calcule les alpha bruts des cones. |

#### `src/lib/compute/kernels/shared/math/`

Ces fichiers centralisent les helpers math employes par les kernels shaders.
Ils evitent de dupliquer les formules geometriques et les constantes communes.

| Fichier | Rôle |
| --- | --- |
| `README.md` | Documente les helpers math partages entre kernels. |
| `webgl2.glsl` | Fonctions GLSL partagees par les shaders WebGL2. |
| `webgpu.wgsl` | Fonctions WGSL partagees par les shaders WebGPU. |

#### `src/lib/compute/kernels/shared/projection/`

Ce sous-dossier porte les formules de projection geographique partagees. Il
permet d'appliquer la meme logique entre les shaders de finalisation et les
tests de projection.

| Fichier | Rôle |
| --- | --- |
| `webgl2.glsl` | Helpers de projection geographique pour les shaders WebGL2. |
| `webgpu.wgsl` | Helpers de projection geographique pour les shaders WebGPU. |

#### `src/lib/compute/kernels/shared/ray-intersect-triangle/`

Ces helpers factorisent les tests d'intersection rayon-triangle pour les kernels
concernes. Ils servent notamment aux variantes de cisaillement et de clipping.

| Fichier | Rôle |
| --- | --- |
| `webgl2.glsl` | Implementations GLSL des intersections rayon-triangle. |
| `webgpu.wgsl` | Implementations WGSL des intersections rayon-triangle. |

### `src/lib/compute/runtime/`

Le runtime partage les mecanismes de double-buffering, les types communs et le
worker runtime. Il constitue le socle persistant utilise par les backends
browser.

| Fichier | Rôle |
| --- | --- |
| `index.ts` | Reexporte le runtime partage et ses helpers. |
| `double-buffer.ts` | Gere les buffers front/back utilises pour les replays. |
| `types.ts` | Definit les types du runtime partage. |
| `worker-runtime.ts` | Encapsule le cycle de vie du worker de calcul. |

### `src/lib/compute/shared/`

Ces helpers sont consommés par plusieurs backends et kernels. Ils centralisent
les contrats de projection, de validation et de finalisation partagés.

| Fichier | Rôle |
| --- | --- |
| `index.ts` | Reexporte les helpers partages au niveau compute. |
| `compute.ts` | Regroupe les helpers communs au runtime de calcul. |
| `final-cone-restriction.ts` | Definit le contrat de restriction partage du final-cone. |
| `final-country-geometry.ts` | Centralise les contrats de geometie finale pays. |
| `projection-uniforms.ts` | Construit les uniformes de projection partages. |
| `validation.ts` | Valide les contrats d'entree et de sortie du pipeline. |

### `src/lib/compute/webgl2/`

Le backend WebGL2 execute les passes de calcul browser en restant proche du
modele historique de `GPUComputer`. Il garde le contexte, les ressources et les
caches vivants pour ne rejouer que les passes necessaires.
Il s'appuie sur le framework de mutualisation du boilerplate pour limiter les
duplications de setup et garder les passes lisibles.

Structure cible:

```text
src/lib/compute/webgl2/
  backend.ts
  boundary.ts
  buffers.ts
  cone.ts
  index.ts
  pass-bindings.ts
  pass-utils.ts
  programs.ts
  resources.ts
  types.ts
  validation.ts
  passes/
    boundary-algebre/
    ciseled-cones/
    city-ned2ecef/
    curve-geometry/
    final-cones/
    final-countries/
    raw-cone-alphas/
    shared/
```

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Ordonne le pipeline WebGL2 et ses passes finales. |
| `boundary.ts` | Execute les passes WebGL2 de boundary et de finalisation. |
| `buffers.ts` | Creuse les buffers WebGL2 partages par les passes. |
| `cone.ts` | Execute la logique WebGL2 de cone-cone. |
| `index.ts` | Reexporte le backend WebGL2. |
| `pass-bindings.ts` | Factorise les bind groups et les liaisons d'attributs. |
| `pass-utils.ts` | Regroupe les helpers de dispatch WebGL2. |
| `programs.ts` | Construit et maintient les programmes WebGL2. |
| `resources.ts` | Centralise les ressources et contrats de buffers des passes. |
| `types.ts` | Definit les types locaux du backend WebGL2. |
| `validation.ts` | Verifie les preconditions du backend WebGL2. |

### `src/lib/compute/webgl2/passes/`

Chaque sous-dossier porte une etape distincte du pipeline WebGL2. Cette
separation garde les compute passes lisibles et faciles a replay. Chaque
dossier d'etape contient au minimum un `index.ts` pour l'orchestration et un
`buffers.ts` pour le contrat de donnees. Les variantes qui ont besoin de
sources intermediaires, de pretraitements ou d'aide au partage ajoutent leurs
fichiers propres sans sortir du dossier d'etape.

Structure cible:

```text
src/lib/compute/webgl2/passes/
  boundary-algebre/
    index.ts
    buffers.ts
  ciseled-cones/
    index.ts
    buffers.ts
  city-ned2ecef/
    index.ts
    buffers.ts
  curve-geometry/
    index.ts
    buffers.ts
  final-cones/
    index.ts
    buffers.ts
  final-countries/
    index.ts
    buffers.ts
  raw-cone-alphas/
    index.ts
    buffers.ts
    source.ts
  shared/
    resource-helpers.ts
```

| Fichier | Rôle |
| --- | --- |
| `boundary-algebre/index.ts` | Lance le calcul de boundary algebre WebGL2. |
| `boundary-algebre/buffers.ts` | Prepare les buffers du calcul de boundary algebre. |
| `ciseled-cones/index.ts` | Lance le calcul de cisaillement des cones WebGL2. |
| `ciseled-cones/buffers.ts` | Prepare les buffers du cisaillement. |
| `city-ned2ecef/index.ts` | Lance la conversion ville NED->ECEF. |
| `city-ned2ecef/buffers.ts` | Prepare les buffers pour la conversion des villes. |
| `curve-geometry/index.ts` | Lance la generation de la geometie finale des courbes. |
| `curve-geometry/buffers.ts` | Prepare les buffers de la geometie de courbes. |
| `final-cones/index.ts` | Lance la finalisation des cones WebGL2. |
| `final-cones/buffers.ts` | Prepare les buffers de sortie cones. |
| `final-countries/index.ts` | Lance la finalisation des pays WebGL2. |
| `final-countries/buffers.ts` | Prepare les buffers de sortie pays. |
| `raw-cone-alphas/index.ts` | Lance le calcul des alpha bruts des cones. |
| `raw-cone-alphas/buffers.ts` | Prepare les buffers des alpha bruts. |
| `raw-cone-alphas/source.ts` | Decrit la source de donnees des alpha bruts. |
| `shared/resource-helpers.ts` | Mutualise les helpers de ressources entre passes. |

### `src/lib/compute/webgpu/`

Le backend WebGPU reprend les memes contrats que WebGL2 mais sur un runtime
natif de compute browser. Il doit rester aligné sur les memes principes de
replay minimal et de cache persistant.
Le meme framework de mutualisation reduit le code de preparation et de binding
pour rester lisible.

Structure cible:

```text
src/lib/compute/webgpu/
  backend.ts
  boundary.ts
  buffers.ts
  cone.ts
  index.ts
  resources.ts
  types.ts
  validation.ts
  warming.ts
  passes/
    boundary-algebre/
    ciseled-cones/
    city-ned2ecef/
    curve-geometry/
    final-cones/
    final-countries/
    raw-cone-alphas/
```

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Ordonne le pipeline WebGPU et sa strategie de warm-up. |
| `boundary.ts` | Execute les passes WebGPU de boundary et de finalisation. |
| `buffers.ts` | Gere les buffers et allocations du backend WebGPU. |
| `cone.ts` | Execute la logique WebGPU de cone-cone. |
| `index.ts` | Reexporte le backend WebGPU. |
| `resources.ts` | Centralise les ressources et contrats de buffers des passes. |
| `types.ts` | Definit les types locaux du backend WebGPU. |
| `validation.ts` | Verifie les preconditions du backend WebGPU. |
| `warming.ts` | Prechauffe les buffers et caches annuels pour conserver la fluidite. |

### `src/lib/compute/webgpu/passes/`

Chaque sous-dossier porte une etape distincte du pipeline WebGPU. Les memes
contrats que WebGL2 doivent s'y retrouver pour simplifier la maintenance.
Les dossiers d'etape gardent la meme convention d'entree que WebGL2:
`index.ts` pour l'orchestration, `buffers.ts` pour le contrat de donnees et
des fichiers complementaires si une etape a besoin d'un assemblage specifique.

Structure cible:

```text
src/lib/compute/webgpu/passes/
  boundary-algebre/
    index.ts
    buffers.ts
  ciseled-cones/
    index.ts
    buffers.ts
  city-ned2ecef/
    index.ts
    buffers.ts
  curve-geometry/
    index.ts
    buffers.ts
  final-cones/
    index.ts
    buffers.ts
  final-countries/
    index.ts
    buffers.ts
  raw-cone-alphas/
    index.ts
    buffers.ts
```

| Fichier | Rôle |
| --- | --- |
| `boundary-algebre/index.ts` | Lance le calcul de boundary algebre WebGPU. |
| `boundary-algebre/buffers.ts` | Prepare les buffers du calcul de boundary algebre. |
| `ciseled-cones/index.ts` | Lance le calcul de cisaillement des cones WebGPU. |
| `ciseled-cones/buffers.ts` | Prepare les buffers du cisaillement. |
| `city-ned2ecef/index.ts` | Lance la conversion ville NED->ECEF. |
| `city-ned2ecef/buffers.ts` | Prepare les buffers pour la conversion des villes. |
| `curve-geometry/index.ts` | Lance la generation de la geometie finale des courbes. |
| `curve-geometry/buffers.ts` | Prepare les buffers de la geometie de courbes. |
| `final-cones/index.ts` | Lance la finalisation des cones WebGPU. |
| `final-cones/buffers.ts` | Prepare les buffers de sortie cones. |
| `final-countries/index.ts` | Lance la finalisation des pays WebGPU. |
| `final-countries/buffers.ts` | Prepare les buffers de sortie pays. |
| `raw-cone-alphas/index.ts` | Lance le calcul des alpha bruts des cones. |
| `raw-cone-alphas/buffers.ts` | Prepare les buffers des alpha bruts. |

## `src/lib/domain/`

Cette couche contient les contrats metier de plus bas niveau. Elle decrit les
donnees, les geometies GeoJSON, les precomputes et le moteur de requete.

### `src/lib/domain/data/`

Ce dossier contient les primitives de chargement, d'inspection et de
preparation des datasets. Il alimente le workspace et la page app avec des
snapshots coherents.

| Fichier | Rôle |
| --- | --- |
| `assembly.ts` | Assemble le graphe de base a partir des fichiers sources. |
| `csv.ts` | Parse les fichiers CSV des datasets. |
| `index.ts` | Reexporte les primitives data. |
| `inspection.ts` | Detecte et normalise les fichiers utiles d'un dataset. |
| `preparation.ts` | Produit les snapshots preparés utilisables par le compute. |
| `prepared-dataset.ts` | Definit la structure du dataset prepare. |
| `prepared-views.ts` | Expose les vues derivees du dataset prepare. |
| `types.ts` | Regroupe les types du domaine data. |

### `src/lib/domain/geojson/`

Ce dossier porte la representation metier des geometies GeoJSON et des calculs
associes a la boundary et aux intersections.

| Fichier | Rôle |
| --- | --- |
| `boundary-raycast.ts` | Definie le calcul de raycast contre les frontieres. |
| `geometry.ts` | Regroupe les helpers de geometie GeoJSON. |
| `index.ts` | Reexporte les primitives GeoJSON. |
| `precompute.ts` | Decrit les precomputes GeoJSON utilises par les backends. |
| `types.ts` | Regroupe les types GeoJSON du domaine. |

### `src/lib/domain/precompute/`

Cette couche decrit les structures de calcul consommées par les kernels. Elle
reste agnostique du backend et sert de contrat commun entre CPU, WebGL2 et
WebGPU.

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Definit le contrat du backend de calcul. |
| `benchmark.ts` | Decrit les rapports de benchmark inter-profil. |
| `cpu/README.md` | Documente les implementations CPU de reference. |
| `cpu/cone-intersection-alpha-aware.ts` | Decrit la strategie alpha-aware. |
| `cpu/cone-intersection-block-pruned.ts` | Decrit la strategie block-pruned. |
| `cpu/cone-intersection-constants.ts` | Centralise les constantes des intersections de cones. |
| `cpu/cone-intersection-cpu.ts` | Contient le coeur CPU des intersections. |
| `cpu/cone-intersection-oracle.ts` | Contient l'oracle de verification. |
| `cpu/cone-intersection-support.ts` | Fournit les helpers communs des intersections. |
| `cpu/cone-intersection-symmetric.ts` | Contient la strategie symetrique. |
| `cpu/cone-intersection-traversal.ts` | Parcourt les structures pour l'intersection. |
| `cpu/cone-intersection-validation.ts` | Valide les contrats d'intersection. |
| `cpu/curve-cpu.ts` | Contient le precompute CPU des courbes. |
| `cpu/dynamic-town-cpu.ts` | Contient le cache annuel dynamique CPU. |
| `cpu/final-cone-cpu.ts` | Contient la finalisation CPU des cones. |
| `cpu/final-country-cpu.ts` | Contient la finalisation CPU des pays. |
| `cpu/final-curve-cpu.ts` | Contient la finalisation CPU des courbes. |
| `cpu/index.ts` | Reexporte les precomputes CPU. |
| `cpu/overlap-cpu.ts` | Gere les calculs de recouvrement CPU. |
| `cpu/raw-cone-cpu.ts` | Contient le precompute brut des cones. |
| `cpu/static-town-cpu.ts` | Contient le precompute statique des villes. |
| `index.ts` | Reexporte le domaine de precompute. |
| `types.ts` | Regroupe les types de precompute. |
| `views.ts` | Definit les vues metier des precomputes. |

### `src/lib/domain/query/`

Ce dossier regroupe le moteur de requete metier partage. Il reste independant
du framework de presentation.

| Fichier | Rôle |
| --- | --- |
| `evaluator.ts` | Evalue un arbre de requete sur un snapshot. |
| `index.ts` | Reexporte les primitives de requete. |
| `types.ts` | Regroupe les types du domaine requete. |

## `src/lib/shared/`

Cette couche contient les constantes, la geometrie spherical et les helpers de
projections ou de vecteurs partages par plusieurs domaines.

| Fichier | Rôle |
| --- | --- |
| `constants.ts` | Definit les constantes physiques et graphiques communes. |
| `index.ts` | Reexporte les helpers partages. |
| `math/README.md` | Documente les helpers math partages. |
| `math/angles.ts` | Fournit les helpers d'angles geometriques. |
| `math/index.ts` | Reexporte les helpers math. |
| `math/projections.ts` | Contient les formules de projection partagees. |
| `spherical.ts` | Fournit les helpers spherical et ECEF. |
| `vector3.ts` | Centralise les utilitaires vectoriels 3D. |

## `src/lib/workers/`

Ce dossier contient les workers utilises pour les calculs hors thread
principal. Les workers doivent rester minces et appeler les couches metier
partagees.

| Fichier | Rôle |
| --- | --- |
| `city-query.worker.ts` | Execute les requetes de villes hors du thread principal. |

## `src/routes/`

Les routes SvelteKit doivent rester minces. Elles lient l'UI, les actions
utilisateur et les couches metier sans dupliquer la logique de calcul.

### `src/routes/app/`

La route `app` est la surface principale de cette branche. Elle orchestre le
chargement du dataset, le runtime persistant et les interactions de replay.

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Compose l'application principale et relie les panneaux, le runtime et le scene controller. |
| `+page.ts` | Prepare les datasets et les donnees statiques de la page. |

### `src/routes/workspace/`

La route `workspace` reste une declinaison d'analyse et de benchmark. Elle
doit reutiliser les memes contrats de replay que `app` sans devenir plus
prioritaire qu'elle.

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Composant de la page workspace. |
| `+page.ts` | Charge les datasets et les options de la page workspace. |

### `src/routes/test/`

Cette zone contient des pages de validation locale ou de prototypage.

| Fichier | Rôle |
| --- | --- |
| `+layout.svelte` | Layout specifique aux pages de test. |
| `+page.svelte` | Page de test racine. |
| `test1/+page.svelte` | Scenario de test 1. |
| `test2/+page.svelte` | Scenario de test 2. |
| `test3/+page.svelte` | Scenario de test 3. |

## `tests/`

Les tests se repartissent entre characterization, integration, unit et e2e.
Ils valident les contrats de replay, la parite des backends et le rendu Babylon.

### `tests/e2e/`

Ces tests pilotent `app` de bout en bout avec des datasets reduits. Ils
valident que le chargement, le rendu Babylon et les replays restent fluides.

| Fichier | Rôle |
| --- | --- |
| `app.spec.ts` | Verifie le chargement explicite d'un dataset reduit et la generation des meshes Babylon. |
| `home.spec.ts` | Verifie la page d'accueil ou le point d'entree de la navigation. |
| `support.ts` | Fournit les helpers partages des tests e2e. |
| `workspace.spec.ts` | Verifie le comportement de la page workspace. |

### `tests/integration/`

Ces tests valident le comportement des backends, du runtime et des replays
avec des contrats plus proches de la production.

| Fichier | Rôle |
| --- | --- |
| `cpu-backend-worker-preference.test.ts` | Verifie la preference de backend CPU dans les cas de secours. |
| `data-pipeline.test.ts` | Verifie le pipeline de donnees de bout en bout. |
| `event-driven-replay.test.ts` | Verifie la reprise minimale des stages apres changement d'etat. |
| `full-compute-pipeline.test.ts` | Verifie le pipeline complet de calcul. |
| `pipeline-persistence.test.ts` | Verifie la persistence du runtime et des caches. |
| `webgl2-backend.test.ts` | Verifie le backend WebGL2 et ses passes. |
| `webgpu-backend-caching.test.ts` | Verifie le cache et le warm-up WebGPU. |
| `worker-fallback.test.ts` | Verifie les chemins de repli des workers. |

### `tests/unit/`

Les tests unitaires decrivent les contrats fins du domaine, des kernels et des
adaptateurs. Ils servent de garde-fou contre les regressions locales.

| Fichier | Rôle |
| --- | --- |
| `application/app-babylon.test.ts` | Verifie la projection vers Babylon. |
| `application/app-geometry.test.ts` | Verifie les helpers geometriques de l'app. |
| `application/app-measurement.test.ts` | Verifie les outils de mesure. |
| `application/app-projection.test.ts` | Verifie les projections de la surface app. |
| `application/app-query.test.ts` | Verifie la couche de requete de l'app. |
| `application/app-render.test.ts` | Verifie la construction des descripteurs de rendu. |
| `application/cone-meshes.test.ts` | Verifie les adapters de cones Babylon. |
| `application/query-snapshot.test.ts` | Verifie le snapshot de requete. |
| `application/replay.test.ts` | Verifie le scheduler de replay. |
| `application/workspace-annual-cache.test.ts` | Verifie le cache annuel workspace. |
| `application/workspace-invalidation.test.ts` | Verifie les invalidations de workspace. |
| `application/workspace-precompute.test.ts` | Verifie les étapes de precompute workspace. |
| `application/workspace-synthetic-presets.test.ts` | Verifie les presets synthetic. |
| `application/workspace-synthetic-replay.test.ts` | Verifie le replay synthetic. |
| `application/workspace-synthetic.test.ts` | Verifie les helpers synthetic. |
| `application/workspace.test.ts` | Verifie le socle workspace. |
| `compute/benchmark-parity.test.ts` | Compare les benchmark entre profils. |
| `compute/cpu-backend.test.ts` | Verifie le backend CPU. |
| `compute/curve-geometry-contracts.test.ts` | Verifie le contrat de geometie des courbes. |
| `compute/final-cones-pass.test.ts` | Verifie la passe finale des cones. |
| `compute/invalidation.test.ts` | Verifie les regles d'invalidation. |
| `compute/orchestrator-invalidation.test.ts` | Verifie l'orchestrateur et ses invalidations. |
| `compute/pass-filter-boundary.test.ts` | Verifie le filtrage des passes boundary. |
| `compute/probe-webgl2-availability.test.ts` | Verifie la detection WebGL2. |
| `compute/probe-webgpu-availability.test.ts` | Verifie la detection WebGPU. |
| `compute/profile-selector.test.ts` | Verifie la selection de profil. |
| `compute/shared-projection-kernels.test.ts` | Verifie les kernels de projection partages. |
| `compute/shared-shader-math.test.ts` | Verifie les helpers math des shaders. |
| `compute/validation.test.ts` | Verifie les contrats de validation. |
| `compute/webgl2-backend.test.ts` | Verifie le backend WebGL2. |
| `compute/webgl2-buffer-contracts.test.ts` | Verifie les contrats de buffers WebGL2. |
| `compute/webgl2-final-cones-readback.test.ts` | Verifie le readback des cones finaux WebGL2. |
| `compute/webgpu-backend.test.ts` | Verifie le backend WebGPU. |
| `compute/webgpu-boundary-readback.test.ts` | Verifie le readback boundary WebGPU. |
| `compute/webgpu-buffer-contracts.test.ts` | Verifie les contrats de buffers WebGPU. |
| `compute/webgpu-ciseled-readback.test.ts` | Verifie le readback ciseled WebGPU. |
| `compute/webgpu-city-matrix-readback.test.ts` | Verifie le readback de la matrice ville WebGPU. |
| `compute/webgpu-warming-queue.test.ts` | Verifie la file de warming WebGPU. |
| `compute/webgpu-warming.test.ts` | Verifie le warming WebGPU. |
| `data/preparation.test.ts` | Verifie la preparation des datasets. |
| `geojson/boundary-raycast.test.ts` | Verifie les raycasts GeoJSON. |
| `geojson/precompute.test.ts` | Verifie les precomputes GeoJSON. |
| `precompute/cone-intersection-cpu.test.ts` | Verifie les intersections de cones CPU. |
| `precompute/curve-geometry-cpu.test.ts` | Verifie la geometie CPU des courbes. |
| `precompute/dynamic-town-cpu.test.ts` | Verifie le cache annuel dynamique CPU. |
| `precompute/final-cone-cpu.test.ts` | Verifie la finalisation CPU des cones. |
| `precompute/final-country-cpu.test.ts` | Verifie la finalisation CPU des pays. |
| `precompute/raw-cone-cpu.test.ts` | Verifie le precompute brut des cones. |
| `precompute/ray-range-heuristics.test.ts` | Verifie les heuristiques de sweep et de rayon. |
| `precompute/static-town-cpu.test.ts` | Verifie le precompute statique des villes. |
| `query/ast-evaluator.test.ts` | Verifie l'evaluateur d'AST de requete. |
| `query/query-tree.test.ts` | Verifie la structure d'arbre de requete. |
| `shared/angles.test.ts` | Verifie les helpers d'angles. |
| `shared/spherical.test.ts` | Verifie les helpers spherical. |

### `tests/characterization/`

Les tests de caracterisation figent les comportements de reference issus de la
migration et des datasets de comparaison.

| Fichier | Rôle |
| --- | --- |
| `backend-parity.test.ts` | Compare les sorties CPU/GPU sur des fixtures reduites. |
| `fixture-30-europe.json` | Fixture de reference Europe. |
| `fixture-30-world.json` | Fixture de reference monde. |
| `reference-europe-1m.json` | Reference de caracterisation Europe. |
| `reference-world-1m.json` | Reference de caracterisation monde. |
| `summary.json` | Resume des caracterisations. |

### `tests/fixtures/`

Ces fichiers fournissent les jeux de donnees reduits utilises par les tests.
Ils doivent rester petits et stables pour garder la suite rapide.

| Fichier | Rôle |
| --- | --- |
| `fixtures-manifest.json` | Catalogue des fixtures disponibles. |

### `tests/conformance/`

Ce dossier regroupe les tests de conformite contracts and docs.

| Fichier | Rôle |
| --- | --- |
| `cpu-gpu/README.md` | Explique la logique de conformite CPU/GPU. |

## `docs/`

La documentation reste la source de decision sur les contrats, les flux de
données et les objectifs de fluidité. Elle doit toujours refleter le code
reellement present dans cette branche.

| Fichier | Rôle |
| --- | --- |
| `app-fluidity-rebuild-plan.md` | Fil rouge de la reprise de la branche orientée fluidité. |
| `browser-gpu-runtime-stage-matrix.md` | Matrice des stages et de leurs replay minimaux. |
| `browser-gpu-runtime-notes.md` | Notes de reference sur le runtime browser GPU. |
| `compute-factorization-strategy.md` | Strategie de factorisation et mutualisation du compute. |
| `compute-naming-contract.md` | Contrat de vocabulaire canonique des noms. |
| `cone-intersection-alpha-aware-case-studies.md` | Cas d'usage et validation de l'heuristique alpha-aware. |
| `cone-intersection-architecture.md` | Architecture des intersections de cones. |
| `dataflow-boxes.md` | Schémas des boîtes de flux entre couches. |
| `dataflow-dataset-to-render.md` | Flux complet du dataset jusqu'au rendu Babylon. |
| `dataset-change-to-render-runtime.md` | Trace détaillée des replays depuis un changement de dataset. |
| `detailed_data_cartography.md` | Cartographie détaillée des données et de leurs transformations. |
| `event-driven-replay-summary.md` | Résumé des règles de replay event-driven. |
| `final-countries-contract.md` | Contrat canonique de finalisation des pays. |
| `ihm-project-controls-and-interactions.md` | Document d'IHM pour les interactions projet. |
| `mapping-report.md` | Rapport de correspondance entre code, flux et documentation. |
| `precompute-dataflow-cpu-gpu.md` | Flux de precompute entre CPU et GPU. |
| `pull_request_template.md` | Modèle de contribution. |
| `query-controller-contract.md` | Contrat canonique du contrôleur de requête. |
| `query-engine-architecture.md` | Architecture du moteur de requête. |
| `renderer-evaluation.md` | Critères d'évaluation du renderer. |
| `scientific-model-alpha-and-dynamic-cones.md` | Modèle scientifique des alpha et des cones dynamiques. |
| `source-code-structure.md` | Ce document. |
| `static-town-precompute-architecture.md` | Architecture du precompute statique des villes. |
| `todo_conformity_cartography.md` | Liste des lots de reprise et de conformité. |
| `ui-two-panes-modularization.md` | Notes sur la modularisation IHM. |
| `webgpu-boilerplate-mutualization.md` | Strategie de mutualisation du boilerplate WebGPU. |

## `docs/diagrams/`

Ce dossier regroupe les diagrammes de flux et d'architecture utilisés par la
documentation. Les diagrammes doivent etre mis a jour a chaque changement de
contrat de replay ou de structure de dossiers.

| Fichier | Rôle |
| --- | --- |
| `data_flow_comprehensive.mermaid` | Diagramme Mermaid du flux global des donnees. |
| `data_mapping_comprehensive.plantuml` | Diagramme PlantUML des correspondances de donnees. |
| `dataflow.svg` | Version SVG d'un diagramme de dataflow. |

## `docs/typedoc/`

La reference API generée par Typedoc se trouve dans ce dossier. Elle
complemente ce document avec les signatures et les commentaires d'export
public lorsque le code source est reconstruit.
