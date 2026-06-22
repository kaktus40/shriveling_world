# Source Code Structure

Ce document décrit la structure du code source du projet.

La reference API generée par Typedoc se trouve dans `docs/typedoc/` et
complemente ce document avec les signatures et commentaires d'export public.

Conventions:
- chaque dossier non structurel est décrit par un court paragraphe;
- chaque fichier reçoit une a deux phrases;
- les dossiers purement structurels imposes par SvelteKit sont cites uniquement a travers leurs fichiers utiles;
- les descriptions restent volontairment courtes pour conserver la lisibilite.

## Racine `src/`

Le dossier racine regroupe le point d'entree SvelteKit, les declarations globales, les routes et toute la logique metier partagee par `app`, `workspace` et les tests.

| Fichier | Rôle |
| --- | --- |
| `src/README.md` | Resume la logique generale du dossier source et les conventions principales du projet. |
| `src/app.html` | Gabarit HTML principal injecte par SvelteKit dans la page finale. |
| `src/ambient.d.ts` | Declare les types ambient partages par l'environnement d'execution. |
| `src/vite-env.d.ts` | Expose les types Vite utilises par la compilation front. |

## `src/lib/application/`

Cette couche orchestre les cas d'usage metier de haut niveau. Elle relie le chargement de donnees, la session de calcul, le routage applicatif, le moteur de requete et les mecanismes de replay.

### `src/lib/application/app/`

Ce sous-dossier porte la surface operationnelle de l'application Babylon. Il transforme les resultats du calcul en couches de rendu, en interactions camera et en controles de lecture.

| Fichier | Rôle |
| --- | --- |
| `babylon.ts` | Probee l'aptitude du navigateur a ouvrir un contexte Babylon sans consommer le canvas principal. |
| `business-layers.ts` | Construit et met a jour les couches de lignes affichant les courbes et les couches metier. |
| `city-markers.ts` | Gere les marqueurs de villes, leurs labels et les interactions de survol ou selection. |
| `compute.ts` | Lance le calcul du workspace depuis la page application avec les options operationnelles par defaut. |
| `cone-meshes.ts` | Construit les meshes de cones Babylon a partir du buffer final calcule. |
| `country-meshes.ts` | Construit les meshes de pays Babylon a partir des geometies finales pays. |
| `geometry.ts` | Centralise les constantes geometriques du globe Babylon de l'application. |
| `index.ts` | Reexporte la surface applicative pour simplifier les imports. |
| `measurement-geometry.ts` | Contient les calculs vectoriels necessaires aux outils de mesure 3D. |
| `measurement.ts` | Gere l'etat et les operations des outils de mesure visibles dans l'app. |
| `page.ts` | Definit l'etat canonique de la page application, ses modes et ses selections. |
| `projection.ts` | Convertit les points geographiques ou ECEF dans l'espace Babylon de l'application. Les projections de depart et d'arrivee gardent leurs propres parametres jusqu'au dernier mix. |
| `query.ts` | Branche la couche de requete metier a l'interface application. |
| `render.ts` | Transforme les resultats de calcul en descripteurs renderables pour Babylon. |
| `scene.ts` | Construit la scene Babylon, son camera, ses couches et sa boucle de rendu. |
| `testing.ts` | Expose les crochets de test pour piloter l'application depuis les e2e. |

### `src/lib/application/query/`

Ce dossier contient le moteur de requete partage entre workspace, application et workers. Il separe le snapshot de requete, la structure d'arbre et le client de worker du controleur haut niveau.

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

Ce sous-dossier rassemble les verifications de cohérence entre jeux de donnees, precompute et contrats de rendu. Il sert de filet de securite avant de lancer le calcul complet.

| Fichier | Rôle |
| --- | --- |
| `datasets.ts` | Valide et compare les contrats de donnees prepares pour l'execution. |
| `index.ts` | Reexporte les helpers de validation. |

### `src/lib/application/workspace/`

Cette couche prepare le calcul de fond du workspace. Elle gere les catalogues de datasets, les caches annuels, le precompute, les summaries et les variantes synthetic pour l'analyse de l'heuristique.

| Fichier | Rôle |
| --- | --- |
| `annual-cache.ts` | Gere le cache annuel des alpha et des prerequis de calcul. |
| `catalog.ts` | Decrit le catalogue des jeux de donnees disponibles. |
| `compute.ts` | Lance le calcul workspace avec selection de profil, projection et benchmark. |
| `datasets.ts` | Charge et structure un dataset workspace. |
| `index.ts` | Reexporte l'API workspace. |
| `invalidation.ts` | Calcule les invalidations minimales quand un parametre change. |
| `page.ts` | Definit l'etat canonical de la page workspace. |
| `precompute.ts` | Ordonne les etapes de precompute propres au workspace. |
| `summaries.ts` | Produit les resumes utilisables par l'UI workspace. |
| `synthetic-presets.ts` | Fournit des presets de datasets synthhetiques. |
| `synthetic-replay.ts` | Rejoue les donnees synthetic pour analyser l'heuristique. |
| `synthetic.ts` | Prepare et manipule les donnees synthetic du workspace. |
| `testing.ts` | Expose les hooks de test du workspace. |

## `src/lib/components/`

Les composants partages contiennent les panneaux, cartes, tables et editeurs Svelte utilises par les surfaces `app`, `workspace` et `query`.

### `src/lib/components/app/`

Ces composants constituent le chrome visuel de l'application Babylon. Ils gèrent les panneaux de controle, la barre d'annee, la selection de projection et le viewport secondaire de mesure.

| Fichier | Rôle |
| --- | --- |
| `AppControlPanel.svelte` | Regroupe les controles scene, dataset, profil et options globales. |
| `AppMeasurementPanel.svelte` | Affiche et pilote les outils de mesure 3D. |
| `AppMeasurementViewport.svelte` | Rend le viewport secondaire dedie aux mesures. |
| `AppModuleDock.svelte` | Propose le dock d'icones pour ouvrir les modules applicatifs. |
| `AppProjectionRail.svelte` | Affiche le rail de projection et le variateur de mix cartographique. Chaque projection n'expose que ses parametres utiles pour garder l'IHM lisible. |
| `AppQueryPanel.svelte` | Gere l'interface de requete metier de l'application. |
| `AppViewport.svelte` | Heberge le canvas Babylon et synchronise le rendu avec l'etat applicatif. Le viewport demarre sans globe visible tant qu'aucun dataset n'est charge. |
| `AppYearRail.svelte` | Propose la barre horizontale de selection d'annee. |
| `app-modules.ts` | Definie les modules visibles dans le dock applicatif. |

### `src/lib/components/query/`

Ces composants servent l'edition et la lecture de l'arbre de requete. Ils se concentrent sur les noeuds, groupes, feuilles et resultats d'execution.

| Fichier | Rôle |
| --- | --- |
| `QueryExecutionResultPanel.svelte` | Presente le resultat d'une execution de requete. |
| `QueryNodeEditor.svelte` | Edite un noeud de l'arbre de requete. |
| `QueryNodeGroupEditor.svelte` | Edite un groupe de noeuds dans l'arbre. |
| `QueryNodeLeafEditor.svelte` | Edite une feuille atomique de requete. |
| `QuerySnapshotFieldsPanel.svelte` | Affiche les champs disponibles dans le snapshot de requete. |
| `queryEditor.ts` | Fournit les aides de manipulation de l'arbre de requete. |

### `src/lib/components/shared/`

Ces composants sont volontairement generiques et servent a afficher des panneaux de diagnostic ou de metriques sans dependre d'un contexte metier particulier.

| Fichier | Rôle |
| --- | --- |
| `DiagnosticsDetails.svelte` | Affiche le detail des diagnostics de calcul ou de validation. |
| `MetricCardGrid.svelte` | Dispose une grille de cartes de metriques partagee. |
| `metricCards.ts` | Decrit les cartes de metriques utilisables par les ecrans. |

### `src/lib/components/workspace/`

Cette partie porte le workspace d'analyse et de benchmark. Elle expose les tableaux, vues resumées, controleurs de calcul et panneaux synthetic utilises pour investiguer les pipelines.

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

Le coeur compute regroupe les contrats, l'orchestration, les backends CPU/GPU, les kernels et les backends WebGL2/WebGPU. C'est la couche qui fait tourner le pipeline event-driven et les passes de finalisation.

### `src/lib/compute/core/`

Cette couche definit les contrats canoniques du runtime de calcul. Elle porte les types de stage, l'orchestrateur, le selector de profil, la session persistante et la mesure de temps.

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

Le backend CPU sert de reference fonctionnelle et de filet de secours. Il heberge aussi les implementations de comparaison et les calculations de base pour les autres profils.

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Ordonne le pipeline CPU et les passes finales. |
| `boundary.ts` | Execute le chemin GeoJSON, boundary raycast et finalisation pays cote CPU. |
| `cone.ts` | Execute les strategies d'intersection de cones cote CPU. |
| `index.ts` | Reexporte le backend CPU. |

### `src/lib/compute/gpu/`

Cette couche contient les contrats communs aux pipelines GPU et les petits helpers de creation mutualises entre les backends. Elle sert de pont entre les types de buffers, le packing de ressources et les backends WebGL2/WebGPU.

| Fichier | Rôle |
| --- | --- |
| `contracts.ts` | Decrit les contrats de buffers et d'allocations GPU. |
| `index.ts` | Reexporte les contrats GPU partages. |
| `webgpu-buffer.ts` | Factorise la creation et le remplissage des buffers WebGPU. |
| `webgpu-pass.ts` | Factorise la creation des modules shader, le regroupement des modules nommes, les bind groups et l'execution des passes WebGPU. |

### `src/lib/compute/kernels/`

Le dossier kernels regroupe les sources shader canonique et les sous-catalogues par passe. Les dossiers `shared` centralisent les fonctions math et de projection reutilisees dans plusieurs shaders.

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
| `raw-cone-alphas/webgl2.vert` | Shader WebGL2 qui calcule les alpha bruts des cones. |
| `raw-cone-alphas/webgpu.wgsl` | Equivalent WGSL qui calcule les alpha bruts des cones. |

#### `src/lib/compute/kernels/shared/math/`

Ces fichiers centralisent les helpers math emploies par les kernels shaders. Ils evite de dupliquer les formules geometriques et les constantes communes.

| Fichier | Rôle |
| --- | --- |
| `README.md` | Documente les helpers math partages entre kernels. |
| `webgl2.glsl` | Fonctions GLSL partagees par les shaders WebGL2. |
| `webgpu.wgsl` | Fonctions WGSL partagees par les shaders WebGPU. |

#### `src/lib/compute/kernels/shared/projection/`

Ce sous-dossier porte les formules de projection geographique partagees. Il permet d'appliquer la meme logique entre les shaders de finalisation et les tests de projection.

| Fichier | Rôle |
| --- | --- |
| `webgl2.glsl` | Helpers de projection geographique pour les shaders WebGL2. |
| `webgpu.wgsl` | Helpers de projection geographique pour les shaders WebGPU. |

#### `src/lib/compute/kernels/shared/ray-intersect-triangle/`

Ces helpers factorisent les tests d'intersection rayon-triangle pour les kernels concernes. Ils servent notamment aux variantes de cisaillement et de clipping.

| Fichier | Rôle |
| --- | --- |
| `webgl2.glsl` | Implementations GLSL des intersections rayon-triangle. |
| `webgpu.wgsl` | Implementations WGSL des intersections rayon-triangle. |

### `src/lib/compute/runtime/compat/`

Ce sous-ensemble regroupe les compatibilites encore nécessaires autour du socle runtime partage. Il sert uniquement à préserver les anciens imports pendant la migration, sans introduire de nouveau vocabulaire métier.

| Fichier | Rôle |
| --- | --- |
| `compatibility facade` | Reexporte les primitives du runtime partage pour les anciens imports de compatibilite. |

### `src/lib/compute/runtime/`

Le runtime partage les mecanismes de double-buffering, les types communs et le worker runtime. Il constitue le socle persistant utilise par les backends browser.

| Fichier | Rôle |
| --- | --- |
| `double-buffer.ts` | Gere les buffers front/back pour les passes GPU persistantes. |
| `types.ts` | Definit les types generiques du runtime partage. |
| `worker-runtime.ts` | Execute les actions de calcul dans un worker in-process ou distant. |

### `src/lib/compute/shared/`

Les helpers partages entre backends CPU et GPU vivent ici. Ils encapsulent les conversions de contrats et les utilitaires de validation communs.

| Fichier | Rôle |
| --- | --- |
| `compute.ts` | Regroupe les aides communes au runtime compute. |
| `final-cone-restriction.ts` | Encode et decode le mode canonique de restriction finale des cones. |
| `projection-uniforms.ts` | Packe les blocs uniforms de projection partages par les passes finales. |
| `validation.ts` | Contient les utilitaires de comparaison et de validation des buffers. |

### `src/lib/compute/webgl2/`

Le backend WebGL2 implemente les passes de calcul sur transform feedback et textures. Il sert de chemin browser rapide tout en restant proche du contrat CPU de reference.

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Orchestre le backend WebGL2 et sa session persistante. |
| `boundary.ts` | Combine la raycast GeoJSON, les final cones et les pays cote WebGL2. |
| `buffers.ts` | Decrit les contrats et allocations de buffers WebGL2. |
| `cone.ts` | Ordonne les passes cone WebGL2 et leur cache annuel. |
| `index.ts` | Reexporte le backend WebGL2. |
| `pass-bindings.ts` | Associe les textures, uniforms et attributs aux programmes WebGL2. |
| `pass-utils.ts` | Fournit les utilitaires de dispatch pour les passes WebGL2. |
| `programs.ts` | Compile et met en cache les programmes shader WebGL2. |
| `resources.ts` | Decrit les ressources et contrats de passes WebGL2. |
| `types.ts` | Regroupe les types du backend WebGL2. |
| `validation.ts` | Compare les sorties WebGL2 aux references CPU. |

#### `src/lib/compute/webgl2/passes/`

Chaque sous-dossier correspond a une passe browser distincte. L'organisation reste par etape pour garder la lecture du pipeline simple.

| Fichier | Rôle |
| --- | --- |
| `boundary-algebre/buffers.ts` | Prepare les buffers du calcul de boundary algebre. |
| `boundary-algebre/index.ts` | Dispatch la passe WebGL2 de boundary algebre. |
| `ciseled-cones/buffers.ts` | Prepare les buffers de cisaillement des cones. |
| `ciseled-cones/index.ts` | Dispatch la passe WebGL2 de cisaillement des cones. |
| `city-ned2ecef/buffers.ts` | Prepare les buffers de la conversion NED->ECEF. |
| `city-ned2ecef/index.ts` | Dispatch la passe WebGL2 de conversion NED->ECEF. |
| `curve-geometry/buffers.ts` | Prepare les buffers de la geometie des courbes. |
| `curve-geometry/index.ts` | Dispatch la passe WebGL2 de geometie des courbes. |
| `final-cones/buffers.ts` | Prepare les buffers et uniforms du final-cones WebGL2. |
| `final-cones/index.ts` | Dispatch la passe finale des cones avec projection et restriction. |
| `final-countries/index.ts` | Dispatch la passe finale des pays WebGL2. |
| `raw-cone-alphas/buffers.ts` | Prepare les buffers de calcul des alpha bruts. |
| `raw-cone-alphas/index.ts` | Dispatch la passe WebGL2 des alpha bruts. |
| `raw-cone-alphas/source.ts` | Centralise les sources ou snippets utilises par raw-cone-alphas. |
| `pass-bindings.ts` | Centralise les bindings de textures et d'uniforms partages par les passes WebGL2. |
| `programs.ts` | Centralise la compilation et l'assemblage des programmes transform-feedback WebGL2. |
| `shared/resource-helpers.ts` | Fournit les helpers de ressources communs aux passes WebGL2. |

### `src/lib/compute/webgpu/`

Le backend WebGPU implemente le meme contrat que WebGL2 avec des buffers et pipelines de compute natifs. Il est structure pour garder la persistance du runtime et la parite fonctionnelle avec le CPU.

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Orchestre le backend WebGPU et sa selection de capacite. |
| `boundary.ts` | Combine boundary, final cones et pays dans le flux WebGPU. |
| `buffers.ts` | Decrit les contrats et allocations de buffers WebGPU. |
| `cone.ts` | Ordonne les passes cone WebGPU et le warming annuel. |
| `index.ts` | Reexporte le backend WebGPU. |
| `resources.ts` | Decrit les ressources et les contracts de shader modules WebGPU. |
| `types.ts` | Regroupe les types du backend WebGPU. |
| `validation.ts` | Compare les sorties WebGPU aux references CPU. |
| `warming.ts` | Gere le warming background des caches annuels et des ressources. |

#### `src/lib/compute/webgpu/passes/`

Comme pour WebGL2, chaque dossier porte une etape distincte du pipeline. Cette separation garde les compute passes lisibles et faciles a replay.

| Fichier | Rôle |
| --- | --- |
| `boundary-algebre/buffers.ts` | Prepare les allocations WebGPU de boundary algebre. |
| `boundary-algebre/index.ts` | Dispatch la passe WebGPU de boundary algebre. |
| `ciseled-cones/buffers.ts` | Prepare les buffers WebGPU du cisaillement des cones. |
| `ciseled-cones/index.ts` | Dispatch la passe WebGPU du cisaillement des cones. |
| `city-ned2ecef/buffers.ts` | Prepare les allocations WebGPU de conversion NED->ECEF. |
| `city-ned2ecef/index.ts` | Dispatch la passe WebGPU de conversion NED->ECEF. |
| `curve-geometry/buffers.ts` | Prepare les buffers WebGPU pour les courbes. |
| `curve-geometry/index.ts` | Dispatch la passe WebGPU de geometie des courbes. |
| `final-cones/buffers.ts` | Prepare les allocations WebGPU du final-cones. |
| `final-cones/index.ts` | Dispatch la passe finale des cones WebGPU. |
| `final-countries/index.ts` | Dispatch la passe finale des pays WebGPU. |
| `raw-cone-alphas/buffers.ts` | Prepare les buffers WebGPU des alpha bruts. |
| `raw-cone-alphas/index.ts` | Dispatch la passe WebGPU des alpha bruts. |

## `src/lib/domain/`

Le domaine contient les contrats de donnees et les transformations metier pures. Il ne depend ni de SvelteKit ni des APIs de rendu.

### `src/lib/domain/data/`

Ce dossier gere l'ingestion, la validation et la preparation lossless des datasets. Il produit les structures canonique consommees ensuite par le precompute.

| Fichier | Rôle |
| --- | --- |
| `assembly.ts` | Assemble le base network a partir des fichiers sources. |
| `csv.ts` | Parse et normalise les CSV du dataset. |
| `index.ts` | Reexporte le domaine data. |
| `inspection.ts` | Inspecte les fichiers d'entree et leurs schemas. |
| `preparation.ts` | Construit le dataset prepare canonique. |
| `prepared-dataset.ts` | Definit les formes de donnees du dataset prepare. |
| `prepared-views.ts` | Expose des vues compactes du dataset prepare. |
| `types.ts` | Definit les types de base du domaine data. |

### `src/lib/domain/geojson/`

Le domaine GeoJSON prepare les contours de pays et les limites de villes pour le clipping et l'extrusion. Il centralise les structures geometriques utilises par les backends CPU et GPU.

| Fichier | Rôle |
| --- | --- |
| `boundary-raycast.ts` | Calcule les intersections entre rayons de villes et contours pays. |
| `geometry.ts` | Contient les helpers geometriques de conversion et de validation. |
| `index.ts` | Reexporte le domaine GeoJSON. |
| `precompute.ts` | Prepare les geometies pays, les contours et les associations ville-pays. |
| `types.ts` | Definit les contrats des contours, maillages et limites GeoJSON. |

### `src/lib/domain/precompute/`

Le precompute contient les contrats intermediaires et les implementations CPU de reference pour chaque etape du pipeline. C'est la couche centrale qui fait le lien entre le domaine brut et les buffers finalises.

| Fichier | Rôle |
| --- | --- |
| `backend.ts` | Definit les contrats de backend precompute. |
| `benchmark.ts` | Produit les rapports de benchmark du precompute. |
| `cpu/README.md` | Documente la partie CPU du precompute et ses conventions. |
| `cpu/cone-intersection-alpha-aware.ts` | Implémente l'intersection alpha-aware cote CPU. |
| `cpu/cone-intersection-block-pruned.ts` | Implémente l'intersection block-pruned cote CPU. |
| `cpu/cone-intersection-constants.ts` | Centralise les constantes des intersections CPU. |
| `cpu/cone-intersection-cpu.ts` | Fournit les helpers communs aux intersections CPU. |
| `cpu/cone-intersection-oracle.ts` | Implémente l'oracle d'intersection des cones cote CPU. |
| `cpu/cone-intersection-support.ts` | Regroupe les helpers de support des intersections CPU. |
| `cpu/cone-intersection-symmetric.ts` | Implémente l'intersection symetrique cote CPU. |
| `cpu/cone-intersection-traversal.ts` | Gere les parcours d'intersection des cones. |
| `cpu/cone-intersection-validation.ts` | Valide les resultats des intersections CPU. |
| `cpu/curve-cpu.ts` | Prepare les courbes cote CPU. |
| `cpu/dynamic-town-cpu.ts` | Calcule le cache annuel dynamique des villes. |
| `cpu/final-cone-cpu.ts` | Finalise les cones selon le mode de restriction et la projection. |
| `cpu/final-country-cpu.ts` | Finalise les geometies pays pour le rendu Babylon. |
| `cpu/final-curve-cpu.ts` | Finalise les courbes visibles selon l'annee et la projection. |
| `cpu/index.ts` | Reexporte les implementations CPU du precompute. |
| `cpu/overlap-cpu.ts` | Prepare les structures de voisinage et de recouvrement. |
| `cpu/raw-cone-cpu.ts` | Calcule les cones bruts et leurs alpha. |
| `cpu/static-town-cpu.ts` | Calcule les invariants statiques des villes. |
| `index.ts` | Reexporte le domaine precompute. |
| `types.ts` | Definit les contrats de buffers et de resultats precompute. |
| `views.ts` | Fournit des vues d'acces de haut niveau sur les resultats precompute. |

### `src/lib/domain/query/`

Le domaine query contient la logique pure d'evaluation des arbres de requete sur les snapshots. Il est indepedant de l'UI et des workers.

| Fichier | Rôle |
| --- | --- |
| `evaluator.ts` | Evalue un arbre de requete sur un snapshot. |
| `index.ts` | Reexporte le domaine query. |
| `types.ts` | Definit les types du langage de requete. |

## `src/lib/shared/`

Les helpers partages rassemblent les constantes et math utilises partout dans le projet. Ils servent de socle commun au calcul, a l'app et aux tests.

| Fichier | Rôle |
| --- | --- |
| `constants.ts` | Centralise les constantes numeriques et physiques du projet. |
| `index.ts` | Reexporte les helpers partages. |
| `math/README.md` | Documente le contrat des helpers math partages. |
| `math/angles.ts` | Fournit les conversions et operations sur les angles. |
| `math/index.ts` | Reexporte les primitives math communes. |
| `math/projections.ts` | Contient les formules de projection partagees et applique le mix final seulement apres evaluation de chaque projection avec ses parametres propres. |
| `spherical.ts` | Fournit les fonctions de calcul spheriques. |
| `vector3.ts` | Propose des helpers de manipulation de vecteurs 3D. |

## `src/lib/testing/`

Les utilitaires de test regroupent les helpers de caracterisation et les heuristiques partagees entre les suites unitaires et d'integration.

| Fichier | Rôle |
| --- | --- |
| `ray-range-heuristics.ts` | Fournit des heuristiques de rayon pour les tests de cone-intersection. |

## `src/lib/workers/`

Ce dossier contient les workers de domaine utilises par l'application. Ils isolent les traitements plus lourds ou plus interactifs du thread UI principal.

| Fichier | Rôle |
| --- | --- |
| `city-query.worker.ts` | Execute les requetes de villes dans un worker dedie. |

## `src/workers/`

Les workers racine executent les calculs de fond de plus haut niveau. Ils servent de point d'entree aux traitements compute lourdement orientes donnees.

| Fichier | Rôle |
| --- | --- |
| `compute-worker.ts` | Execute les actions de calcul du pipeline dans un worker racine. |

## `src/routes/`

Ce dossier est structurel pour SvelteKit, donc ses sous-dossiers de routage ne sont pas decrits comme des composants metier autonomes. Seuls les fichiers de page et de layout sont resenses ci-dessous.

| Fichier | Rôle |
| --- | --- |
| `+layout.svelte` | Installe le layout racine applique a toutes les routes. |
| `+layout.ts` | Precharge les donnees partagees du layout racine. |
| `+page.svelte` | Porte la page d'accueil ou le hub principal de navigation. |
| `+page.ts` | Charge les donnees de la page d'accueil. |

### `src/routes/app/`

La route application heberge la surface Babylon operationnelle. Elle connecte le calcul, les panneaux de controle et les modules visibles a l'utilisateur final.

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Compose le shell Babylon, les panneaux overlay et la gestion des interactions. |
| `+page.ts` | Charge les donnees initiales de la page application. |

### `src/routes/workspace/`

La route workspace expose la surface d'analyse et de diagnostic. Elle sert a la fois au profilage, aux caches annuels et aux outils synthetic.

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Compose le workspace, les panneaux de calcul et les tableaux d'analyse. |
| `+page.ts` | Charge les donnees initiales du workspace. |

### `src/routes/test/`

La route test regroupe les scenes et maquettes de verification. Elle sert a reproduire rapidement des cas d'usage et a valider les controles ou le rendu.

| Fichier | Rôle |
| --- | --- |
| `+layout.svelte` | Fournit le layout commun aux pages de test. |
| `+page.svelte` | Pointe vers les sous-tests disponibles. |

#### `src/routes/test/test1/`

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Teste la visualisation et le chargement de la scene Babylon principale. |

#### `src/routes/test/test2/`

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Reproduit un cas de test oriente rendu ou shaders Babylon. |

#### `src/routes/test/test3/`

| Fichier | Rôle |
| --- | --- |
| `+page.svelte` | Reproduit un autre cas de test de la couche de rendu. |

## Notes de lecture

- Les dossiers `src/routes/**` et certains sous-dossiers SvelteKit sont structurels; ils organisent la navigation mais ne portent pas toujours de logique metier propre.
- Les dossiers `src/lib/application/**`, `src/lib/compute/**`, `src/lib/domain/**` et `src/lib/components/**` portent l'essentiel de la logique du projet.
- Les kernels `src/lib/compute/kernels/**` doivent rester centralises par etape et par famille de fonctions partages pour faciliter la maintenance.
