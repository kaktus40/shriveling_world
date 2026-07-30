# Modele Scientifique: Angle Alpha, Cones Dynamiques Et Courbes

## Statut

Ce document definit le contrat scientifique retenu pour l'angle `alpha`, le
precalcul dynamique annuel des cones et les courbes reliant deux villes. Il
constitue la reference a utiliser lors des implementations de reference, WebGL2, WebGPU
et du rendu final.

Sources de verite confrontees:

- `markdown/usrdoc/create_dataset.md`;
- `markdown/usrdoc/model_geometry.md`;
- `markdown/usrdoc/basic_usage_tutorial.md`;
- `markdown/devdoc/README_DEVDOC.md`;
- blog TimeSpace, notamment `https://timespace.hypotheses.org/121`;
- article scientifique cite par le projet:
  *What Is Geographical Time-Space? A Three-Dimensional Model
  Made of Curves and Cones*.

Schéma synthétique:

![Alpha, cones dynamiques et courbes](diagrams/precompute/08-alpha-dynamic-cones-curves.png)

Source image:
`docs/diagrams/precompute/08-alpha-dynamic-cones-curves.png`.

## Definition De L'Angle Alpha

`alpha` est l'angle de pente utilise pour construire la surface d'un cone de
temps-espace. Il exprime le rapport entre:

- `maximumSpeed`: vitesse maximale disponible pendant l'annee consideree;
- `ambientSpeed`: vitesse terrestre representee localement par la surface.

Formule:

```text
alpha = atan(sqrt((maximumSpeed / ambientSpeed)^2 - 1))
```

Relations equivalentes utiles pour les tests et le rendu final:

```text
cos(alpha) = ambientSpeed / maximumSpeed
maximumSpeed / ambientSpeed = 1 / cos(alpha)
```

Toutes les vitesses internes sont en metres par seconde et `alpha` est en
radians.

### Interpretation Geometrique

Dans le repere local NED d'une ville, une direction de cone est construite avec:

```text
x = cos(alpha) * cos(azimuth)
y = cos(alpha) * sin(azimuth)
z = sin(alpha)
```

Par consequent:

- `alpha = 0`: surface localement plate et `ambientSpeed = maximumSpeed`;
- `alpha` faible: vitesse terrestre locale elevee et cone plus plat;
- `alpha` eleve: vitesse terrestre locale faible et cone plus pentu.

La monotonie fondamentale est:

```text
speedA > speedB  =>  alphaA < alphaB
```

## Note De Conformite Article -> Docs -> Runtime

- L'article fixe `alpha = atan(sqrt((maximumSpeed / ambientSpeed)^2 - 1))` comme relation canonique.
- `Road` est la vitesse terrestre de base et la borne inférieure scientifique du modèle.
- Tout mode terrestre plus lent que `Road` doit etre signale puis clamped avant calcul.
- Les liaisons aeriennes courtes utilisent la loi lineaire sous `2000 km`.
- Les courbes utilisent les points de controle `[A, P, Q, B]` et la variable `theta`.
- `modelledSpeedKph` est une vitesse intermediaire de calcul; `speedRatio` est une grandeur derivee.
- Le runtime GPU doit consommer des buffers compacts, pas des atlas pairwise densse exposés brut.

### MaximumSpeed Et RoadAlpha

`maximumSpeed` est calcule pour chaque annee parmi les modes disponibles. Un
mode non terrestre peut definir cette echelle commune sans definir directement
la pente locale d'un cone.

`Road` definit la vitesse terrestre banale et la surface par defaut:

```text
roadAlpha = alpha(maximumSpeed, roadSpeed)
```

La vitesse `Road` est aussi la borne inferieure scientifique des vitesses
terrestres de l'annee consideree. Si un autre mode terrestre actif est plus
lent que `Road`, le traitement doit:

- emettre un diagnostic d'erreur dans le compte rendu de traitement;
- remplacer la vitesse annuelle de ce mode par la vitesse `Road` avant le calcul
  de `maximumSpeed` et des alphas.

Toute direction sans influence d'une liaison terrestre plus rapide utilise
`roadAlpha`. Apres ce clamp de vitesse, une liaison terrestre ne peut donc pas
rendre la surface plus lente que Road:

```text
selectedAlpha = min(roadAlpha, candidateAlpha)
```

## Alpha A Conserver Entre Plusieurs Modes

Lorsque plusieurs modes terrestres actifs relient une ville a la meme
destination pendant une annee, le modele represente la meilleure vitesse
terrestre disponible.

Puisque la vitesse la plus elevee produit l'alpha le plus faible:

```text
selectedAlpha = minimum(activeTerrestrialAlphas)
```

Le code historique `toBabylon/prepareDynamicTownGeometry` conserve le plus
grand alpha. Ce comportement selectionne le mode le plus lent et contredit les
sources de verite. Il ne doit pas etre reproduit dans la migration.

## Variantes De Cones

### Cone Road

- pente uniforme;
- toutes les directions utilisent `roadAlpha`;
- aucune liaison particuliere n'est necessaire.

### Cone Regulier Selon La Meilleure Connexion Terrestre

- pente uniforme pour une ville et une annee;
- utilise le minimum entre `roadAlpha` et tous les alphas terrestres actifs
  connectes a la ville;
- represente la meilleure accessibilite terrestre de la ville dans toutes les
  directions;
- ignore volontairement l'effet tunnel.

### Cone Complexe

- pente variable selon l'azimut;
- pour chaque destination, conserve le minimum alpha parmi les modes terrestres
  actifs reliant cette destination;
- trie les influences par azimut;
- interpole ou attenue entre ces influences et `roadAlpha`;
- s'aplatit dans les directions des reseaux terrestres rapides.

### Loi Directionnelle Retenue Pour Le Cone Complexe

La reference de calcul historique reprend l'intention du bloc commente de
`toBabylon/src/application/cone/shaders/rawCones.frag`.

Pour chaque couple `(ville, azimut echantillonne)`:

1. trouver circulairement le lien immediatement inferieur;
2. trouver circulairement le lien immediatement superieur;
3. remplacer un cote situe au-dela de `attenuationRadians` par un point
   artificiel portant `roadAlpha`;
4. interpoler les deux alphas avec `smoothstep`.

Si plusieurs destinations partagent le meme azimut dans la tolerance Float32,
la direction retient le minimum alpha, donc la vitesse terrestre la plus
elevee.

Avec un lien unique, chaque cote est traite independamment. L'influence
complete peut donc s'etendre jusqu'a `2 * attenuationRadians` autour du lien,
avec un retour progressif vers Road. Ce comportement historique est maintenant
caracterise par les tests et reproduit par les profils WebGL2 et WebGPU.

Les comparaisons aux bornes utilisent
`FLOAT32_ANGULAR_EPSILON_RADIANS = 1e-6` afin que la reference de calcul reste
compatible avec la precision attendue des shaders Float32, notamment au
passage `0/2 PI`.

### Generation Du Bord Brut

Pour une longueur oblique `coneLengthMeters`, chaque echantillon est construit
dans le repere local NED:

```text
north = coneLengthMeters * cos(alpha) * cos(azimuth)
east  = coneLengthMeters * cos(alpha) * sin(azimuth)
down  = coneLengthMeters * sin(alpha)
```

Le vecteur local est ensuite transforme en ECEF metres par la matrice
`cityNed2EcefMatrices` de la ville. Le buffer `rawConeRimEcef` ne contient que
le bord du cone. Le sommet n'est pas duplique puisqu'il est deja disponible
dans la colonne de translation de la matrice NED vers ECEF.

 Les profils WebGL2 et WebGPU consomment le meme contrat compact que la reference de calcul:
 `roadAlpha`, `terrestrialLinks` et `cityLinkRanges`. Les preuves e2e comparent les sorties
 raw-cones GPU a la reference de calcul, y compris le passage circulaire `0/2 PI` et le cas
d'une ville sans lien.

Schéma:

![Reference de calcul des cones bruts](diagrams/precompute/09-raw-cone-cpu-reference.png)

## Courbes Reliant Deux Villes

Une arête du graphe est distincte de sa representation graphique. Toute arête
connue hors mode `Road` peut etre representee par une courbe.

Les invariants statiques de la courbe sont:

- `A`: ville de depart en ECEF metres;
- `B`: ville d'arrivee en ECEF metres;
- `P`: point au quart du grand cercle;
- `Q`: point aux trois quarts du grand cercle;
- `theta`: distance angulaire entre A et B.

Ils sont regroupes dans `curveControlPointsEcef`:

```text
[A, P, Q, B]
```

La geometrie finale de la courbe depend ensuite:

- de l'annee;
- de la vitesse du mode;
- de `maximumSpeed`;
- du modele eventuel de vitesse des liaisons aeriennes courtes;
- du nombre de points demande;
- de la representation choisie: droite, ligne brisee, geodesique ou Bezier.

Les courbes ne definissent pas directement l'alpha local du cone lorsqu'elles
representent un mode non terrestre.

Le prerequis scientifique annuel des courbes est produit par la passe
de precompute annuelle des courbes:

- reconstruit les controles `[A, P, Q, B]` a partir des villes et du dataset prepare;
- conserve `theta` pour chaque arête active;
- calcule `modelledSpeedKph` avec la fonction historique `getModelledSpeed`;
- calcule `speedRatio = (maxSpeedPerYear[year] * theta) / (2 * modelledSpeed)`;
- respecte `eYearBegin` / `eYearEnd`.

Dans le contrat actuel, les controles `[A, P, Q, B]` sont reconstruits a partir
des villes et du dataset prepare, sans atlas pairwise dense expose au runtime.

La vitesse modelisee suit le comportement historique:

```text
terrestrial: modelledSpeed = transportModeSpeed
aerial and distance < 2000 km:
  modelledSpeed = earthRadiusKm * theta * transportModeSpeed / 2000
aerial and distance >= 2000 km:
  modelledSpeed = transportModeSpeed
```

## Arêtes Et Periodes Actives

Une ligne du fichier reseau decrit un service ou une infrastructure
bidirectionnelle. Le precalcul dynamique traite chaque arête resolue une seule
fois, puis emet:

```text
origin -> destination
destination -> origin
```

Une arête influence une annee uniquement si:

- son mode possede une vitesse et un alpha pour cette annee;
- son mode est terrestre pour les calculs de cone;
- `eYearBegin` est absent ou inferieur ou egal a l'annee;
- `eYearEnd` est absent ou superieur ou egal a l'annee.

## Algorithme Dynamique De Reference Valide

Pour chaque annee du span historique:

1. Lire `roadAlpha`.
2. Initialiser l'alpha regulier de chaque ville avec `roadAlpha`.
3. Parcourir chaque arête preparee une seule fois.
4. Ignorer les arêtes inactives pendant l'annee.
5. Ignorer les modes non terrestres pour la deformation des cones.
6. Emettre les deux directions de l'arête.
7. Recuperer l'azimut directement depuis les matrices NED/ECEF des villes.
8. Regrouper les influences par `(originCityIndex, destinationCityIndex)`.
9. Conserver le minimum alpha pour chaque destination.
10. Les vitesses terrestres plus lentes que Road ont deja ete signalees et
    remplacees par la vitesse Road pendant le calcul annuel des alphas.
11. Trier les influences de chaque ville par azimut.
12. Produire les buffers compacts.
13. Conserver pour chaque ville le minimum alpha terrestre connecte.

## Contrat De Buffers Cible

Le format cible reprend la distinction `toBabylon`:

- `roadAlpha` est un scalaire annuel issu du mode `Road`;
- `terrestrialLinks` est un tableau compact de paires `(azimuthRadians, alphaRadians)`;
- `cityLinkRanges` est le contrat GPU final, au format `Uint32Array` stride 2 `(offset, count)`;
- `cityLinkOffsets` et `cityLinkCounts` restent une représentation interne de construction ou de test.

```ts
interface DynamicTownPrecompute {
  year: number;
  roadAlpha: number;

  // Per-city compact ranges into terrestrialLinks, stride 2: (offset, count).
  cityLinkRanges: Uint32Array;

  // Construction-only helpers retained for validation and intermediate assembly.
  cityLinkOffsets?: Uint32Array;
  cityLinkCounts?: Uint32Array;

  // Interleaved (azimuthRadians, alphaRadians) pairs.
  terrestrialLinks: Float32Array;

  cityFastestTerrestrialAlphaRadians: Float32Array;
}
```

Lecture d'une liste:

```ts
const first = cityLinkRanges[cityIndex * 2];
const count = cityLinkRanges[cityIndex * 2 + 1];

if (count > 0) {
  for (let index = first; index < first + count; index += 1) {
    const azimuth = terrestrialLinks[index * 2];
    const alpha = terrestrialLinks[index * 2 + 1];
  }
}
```

Les destinations sont conservees explicitement pour les tests, diagnostics,
requêtes, interactions et futures evolutions algorithmiques.

## Etat De L'Implementation De Reference

 Le chemin de reference est implemente dans
  `src/lib/domain/precompute/dynamic-town.ts`.

- `computeScientificTimeline` produit les vitesses/alphas annuels, signale les
  modes terrestres plus lents que Road et les clamp a la vitesse Road;
- `computeDynamicTownPrecompute` produit le paquet annuel scientifique a partir
  du merge relationnel et de la timeline, puis expose les bornes par ville pour
  le contrat GPU;
- les arêtes scientifiques actives sont parcourues une seule fois par annee et
  emettent les deux sens;
- les modes non terrestres sont exclus des liens de cone;
- les doublons de destination retiennent le minimum alpha, equivalent a la
  vitesse terrestre la plus elevee apres clamp Road;
- les listes sont triees par azimut puis compactees sans trou;
- les benchmarks applicatifs mesurent maintenant les etapes de preparation
  static-town, dynamic-town, raw-cones GPU, intersections GPU et final-cones.

Ces sorties constituent la reference attendue pour les futurs profils WebGL2
et WebGPU.

 La passe suivante est maintenant test-only, via la fixture `tests/helpers/raw-cone-fixture.ts`:

- `computeConeAlphaSamples` selectionne les alphas directionnels;
- les formes `road`, `fastest-terrestrial` et `complex` partagent le meme
  contrat;
- `RawConeRimView` expose un echantillon sans recopier les buffers;

## Erreur D'Offsets Historique

`toBabylon/prepareDynamicTownGeometry` produit une borne de fin ressemblant a
une borne exclusive, mais le shader historique la parcourt comme une borne
inclusive. Il avance ensuite avec `oldPos = newPos + 1` sans inserer de valeur
dans `terrestrialLinks`.

Cela cree des lectures hors plage logique et des trous entre villes. Le bug est
masque dans `toBabylon` car le bloc consommant les liens est commente dans
`rawCones.frag`.

 La migration garde les noms internes `cityLinkOffsets` / `cityLinkCounts` pour l'assemblage,
 mais publie explicitement la représentation par ville via `cityLinkRanges` et `terrestrialLinks`:

```ts
offset = cursor;
count = numberOfLinks;
```

Une ville sans liens utilise `count = 0` avec un offset stable.

## Verifications Necessaires Lors Du Rendu Final

Le renderer ne calcule pas alpha, mais le resultat visuel doit respecter:

- une vitesse terrestre plus rapide produit un cone plus plat;
- `maximumSpeed == ambientSpeed` produit `alpha == 0`;
- une ville sans liaison terrestre rapide utilise `roadAlpha`;
- le cone regulier rapide utilise le minimum alpha connecte;
- le cone complexe s'aplatit dans les directions des liaisons rapides;
- une liaison plus lente que Road ne rend jamais la surface plus pentue que
  `roadAlpha`;
- une legende respecte
  `maximumSpeed / ambientSpeed = 1 / cos(alpha)`;
- les courbes relient les controles `[A, P, Q, B]` et leur longueur visuelle
  reste coherente avec le rapport de vitesses du modele.

Ces invariants doivent etre testes numeriquement avant les tests visuels.
