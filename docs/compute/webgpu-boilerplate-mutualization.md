# Mutualisation Du Boilerplate GPU

Ce document decrit l'etat actuel de la reduction du boilerplate cote GPU et la strategie appliquee dans la migration.

L'objectif n'est pas de masquer WebGL2 ou WebGPU derriere un runtime generique. L'objectif est de concentrer les morceaux repetitifs et stables dans de petits helpers explicites, tout en laissant les passes et les shaders garder leur logique metier propre.

## Principes

- les contrats de donnees restent canoniques dans `src/lib/compute/gpu/contracts.ts` et dans les contrats de stage du runtime;
- les helpers ne contiennent pas la logique metier des passes;
- les passes gardent leurs noms, leurs contrats de replay et leurs shaders;
- les helpers partagent les gestes repetitifs: allocation, binding, packing, configuration de VAO, transform feedback, bind group et dispatch.
- la mutualisation reste volontairement fine pour ne pas diluer le sens des passes ni masquer les differences entre WebGL2 et WebGPU.

## Helpers En Place

### Contrats GPU

Le fichier `src/lib/compute/gpu/contracts.ts` centralise les contrats de buffers et de passes GPU.

Les elements utiles actuellement exposes sont:

- `ComputeGpuBufferContract`
- `ComputeGpuPassContract`
- `ComputeGpuPipelineContract`
- `ComputeGpuBackendResources`
- `createComputeGpuBufferContract(...)`

Ces contrats rendent explicites:

- le nom canonique du buffer ou de la passe;
- le type d'element;
- la taille logique et le stride;
- les unites ou ordres de coordonnees quand ils sont pertinents;
- les entrees, sorties et le profil de calcul associe.

### WebGPU

Le fichier `src/lib/compute/gpu/webgpu-buffer.ts` factorise la creation des buffers WebGPU.

Fonctions disponibles:

- `createWebGpuBuffer(device, sizeBytes, usage)`
- `createAndWriteWebGpuBuffer(device, sizeBytes, usage, data)`

Le fichier `src/lib/compute/gpu/webgpu-pass.ts` factorise le partage du boilerplate WebGPU de pass.

Fonctions disponibles:

- `resolveWebGpuShaderModule(device, shaderModuleCache, name, source)`
- `createWebGpuShaderModuleBundle(device, entries)`
- `createWebGpuComputePipeline(device, module, entryPoint)`
- `createWebGpuBindGroup(device, pipeline, entries)`
- `dispatchWebGpuComputePass(device, queue, pipeline, bindGroup, dispatchSize)`
- `measureAndDispatchWebGpuComputePass(stage, scope, profile, dispatch)`

### Projection partagee

Le fichier `src/lib/compute/shared/projection-uniforms.ts` centralise le packing des uniforms de projection.

Helpers exposes:

- `packProjectionTransitionUniformBlock(...)`
- `packProjectionSettingsUniformBlock(...)`
- `packProjectionUniformBlock(...)`

Ces helpers assurent le meme layout entre les passes finales WebGL2 et WebGPU.

### WebGL2

Le fichier `src/lib/compute/webgl2/passes/shared/resource-helpers.ts` regroupe les helpers communs aux passes WebGL2.

Fonctions disponibles:

- `configureGlVertexArray(...)`
- `configureGlTransformFeedbackTargets(...)`
- `writeGlProjectionUniforms(...)`
- `createFloatTexture2D(...)`
- `createIntTexture2D(...)`
- `createTexture2D(...)`
- `packScalarsAsRgba(...)`
- `packScalarsAsUintRgba(...)`

Ces helpers reduisent le code repetitif pour:

- la configuration des VAO;
- le routage du transform feedback;
- l'ecriture des uniforms de projection;
- l'upload de textures 2D utilisees comme stockage intermediaire;
- le packing de tableaux scalaires en textures RGBA.

## Ce Qui Est Mutualise

Les helpers actuels couvrent deja:

- la definition des contrats de buffers GPU;
- la creation et l'initialisation des buffers WebGPU;
- la creation des bind groups WebGPU;
- le packing des uniforms de projection;
- la configuration des VAO WebGL2;
- la configuration du transform feedback WebGL2;
- les textures de travail et leurs helpers de packing.

Cela suffit pour reduire le boilerplate sans melanger les modeles d'execution de WebGL2 et WebGPU.

## Ce Qui Reste Separable

Chaque backend garde ses differences techniques:

- compilation shader;
- choix des layouts;
- execution des passes;
- synchronisation;
- readback;
- detection de capacite navigateur.

Le code metier de chaque passe reste aussi dans son dossier propre pour conserver la lisibilite.

## Etat De La Mutualisation

La base de mutualisation est maintenant concrete et verifiee par le code:

- les passes WebGPU partagent les helpers de buffers et de bind groups;
- les passes WebGL2 partagent les helpers de VAO, de transform feedback et de projection;
- les contrats de buffers sont definis une seule fois;
- les passes finales utilisent le meme packing de projection dans les deux backends.
- le helper `createWebGpuShaderModuleBundle(...)` couvre le cas recurrent des modules shader nommes sans introduire de runtime WebGPU abstrait;
- aucun autre regroupement ne s'impose pour le moment sans perdre la lisibilite des passes.

## Pistes Eventuelles

Les prochaines reductions possibles doivent rester prudentes:

1. mutualiser davantage les validations de contrats;
2. reduire encore le code de creation des ressources quand plusieurs passes partagent exactement la meme forme;
3. documenter au niveau Typedoc tout nouvel export public avant de l'etendre a d'autres passes.
