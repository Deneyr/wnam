# Architecture

## Vue d'ensemble

```
          fichier monde ─┐
                         ├─► store (transact) ─► sauvegarde (navigateur, puis dossier)
       fichier campagne ─┘        │
                                  ├─► scène du MJ ─────────────► rendu
                                  │
                                  └─► projection ─► scène du groupe ─► rendu (« Vue du groupe »)
                                          │
                                          └─► différences ─► transport ─► joueur ─► scène du groupe ─► rendu
```

La « Vue du groupe » du MJ et l'écran des joueurs partent de la même projection et du même code de rendu : ce que le MJ vérifie est ce que les joueurs voient.

## Décisions

### Deux fichiers au lieu d'un
Le monde est la source ; une campagne ne contient que ce qui est propre à un groupe et désigne son monde par `worldId`. Plusieurs groupes jouent ainsi dans le même monde. Contrepartie : supprimer un lieu laisse dans les campagnes des références sans effet.

### Modifications par opérations
`core/store.js` n'accepte que des listes `{ path, value }`. On obtient l'inverse pour annuler, les clés touchées pour ne redessiner que le nécessaire, et un point unique pour sauvegarder et synchroniser.

### Biomes libres, tuiles invisibles
Un biome est un hexagone de 37 cases posé où le MJ veut, à la case près, sans chevauchement (`core/biomes.js`). Dans le fichier, sa clé est sa case centrale : l'unicité et la recherche du biome d'une case se font sans index.

Le stockage du brouillard et des retouches, les mises à jour et le dessin passent par des **tuiles** (`core/chunks.js`), un pavage régulier que personne ne voit. Une tuile a la taille d'un biome, mais n'en est pas un. Jusqu'à la version 1.1, les deux étaient confondus et les biomes devaient suivre la grille.

L'aimant (`findSpot`, touche Maj) compare les places libres proches et préfère celle qui partage le plus de côtés de cases avec les voisins. Sans la touche, un biome se pose exactement sous le curseur, ou à la place libre la plus proche. Peindre en glissant prolonge le premier biome posé sur un pavage régulier qui part de lui.

### Niveaux de détail plutôt qu'images
Les trois niveaux sont dessinés à partir des mêmes données, avec un fondu entre eux (`render/lod.js`). Les côtes sont tracées arête par arête, simplifiées selon le zoom, puis découpées à l'écran (`core/contours.js`, `core/clip.js`, `render/contour-cache.js`).

Au zoom Biomes, chaque biome est un hexagone simple de même aire que ses 37 cases, puis un masque applique la côte exacte. Deux leçons de mesure (`npm run perf`) : dessiner les hexagones un par un va plus vite qu'un seul grand tracé, et les traits larges coûtent cher, d'où les halos de côte tracés sur un contour grossier.

Trois canvas superposés : terrain, brume, marques. Rien n'est redessiné sans raison, sauf la brume, qui dérive lentement.

### Brouillard
Trois états par case : inconnue, terrain seul, explorée. Les données inconnues ne sont pas envoyées, donc il n'y a rien à trouver dans les outils du navigateur.

Visibilité d'un lieu, dans l'ordre : décision du MJ pour ce groupe (Montré ou Caché), puis « secret », puis règle automatique (case explorée ; carte des continents pour les noms de continents et de pays). Un personnage doit en plus être à portée d'exploration du pion du groupe : un lieu découvert reste connu, un personnage se perd de vue. Sans pion sur la carte, la case explorée suffit.

### Biomes dans la vue d'un groupe
Un joueur doit voir la limite entre deux biomes connus, mais pas apprendre où un biome s'arrête sous la brume. Il reçoit donc, pour ses seules cases connues, un alias par biome : ni centre, ni nombre de cases cachées. Son navigateur dessine un hexagone entier si les 37 cases sont connues, sinon les cases une par une.

### Identification
Voir un pion et savoir ce que c'est sont deux choses distinctes. `knownLevel()` (`core/campaign.js`) donne le savoir du groupe : rien, le type, ou tout. À « rien », la projection remplace le type par `unknown-place` ou `unknown-character` et vide le nom et la description : un joueur ne peut rien déduire des données reçues, sauf s'il s'agit d'un lieu ou d'un personnage. Le savoir est enregistré dans la campagne, donc un personnage perdu de vue puis retrouvé est reconnu.

### Carte des continents
`core/atlas.js` calcule une silhouette grossière sans terrain. Les petits lacs et les îlots en sont absents, pour ne pas trahir une île secrète. Sur un grand monde, le calcul est espacé pendant que le MJ peint.

### Rooms
Le navigateur du MJ héberge la partie en WebRTC ; PeerJS ne sert qu'à la mise en relation. `HostSession` fait autorité, sans DOM ni stockage. Le transport est un petit contrat (`net/transports.js`) : `peer`, ou `local` entre onglets pour essayer sans réseau (`js/config.js`).

L'hôte garde la dernière vue envoyée et ne transmet que l'écart, regroupé toutes les 50 ms.

Un joueur voit ses propres modifications tout de suite, sans attendre l'accord du MJ. L'hôte retient donc les annotations que chacun a touchées : si l'écart ne les contient pas, il renvoie sa version à ce joueur. Après une rafale de messages écartés sans être lus, il lui renvoie toute la vue (`welcome`).

### Sauvegarde
IndexedDB est la copie de travail. Le dossier en est un double, écrit 1,5 s après la dernière modification. À la connexion, `storage/reconcile.js` compare les dates : la version la plus récente gagne, l'autre est archivée. Un fichier modifié par un autre programme est archivé avant d'être remplacé.

## Limites assumées

- La room vit dans l'onglet du MJ et s'arrête avec lui.
- Le code de la room est la seule protection d'accès ; les noms des joueurs ne sont pas vérifiés.
- Un joueur fait confiance au MJ dont il ouvre le lien : les données reçues de l'hôte ne sont pas revalidées.
- Deux onglets sur le même monde : un avertissement, pas de fusion.
