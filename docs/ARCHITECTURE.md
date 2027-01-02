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

Le passage aux continents se fait à une taille de case fixe, sauf si le MJ en choisit une autre pour ce monde (`world.overview`). Il n'est pas déduit de la taille du monde : il bougerait pendant qu'on dessine, et dirait aux joueurs l'étendue de ce qui leur est caché. Ses bornes laissent toujours une place au zoom Biomes.

Au zoom Biomes, chaque biome est un hexagone simple de même aire que ses 37 cases, puis un masque applique la côte exacte. Deux leçons de mesure (`npm run perf`) : dessiner les hexagones un par un va plus vite qu'un seul grand tracé, et les traits larges coûtent cher, d'où les halos de côte tracés sur un contour grossier.

Trois canvas superposés : terrain, brume, marques. Rien n'est redessiné sans raison, sauf la brume, qui dérive lentement.

### Brouillard
Trois états par case : inconnue, terrain seul, explorée. Les données inconnues ne sont pas envoyées, donc il n'y a rien à trouver dans les outils du navigateur.

Visibilité d'un lieu, dans l'ordre : décision du MJ pour ce groupe (Montré, Caché ou Sur la carte), puis « secret », puis règle automatique (case explorée ; carte du continent pour les noms de continents et de pays). Un personnage doit en plus être à portée d'exploration du pion du groupe : un lieu découvert reste connu, un personnage se perd de vue. Sans pion sur la carte, la case explorée suffit.

Le pion du groupe peut s'arrêter sur la frontière entre deux cases si la personne qui le glisse a activé l'option. C'est une préférence de son navigateur (`app.midway`), pas un réglage du pion. Les noms des biomes en sont une autre, chez les joueurs (`app.biomeNames`). Sa position est celle des deux cases qui est la plus proche de la case d'où il part, en nombre de cases puis à vol d'oiseau ; à égalité, celle où on le lâche (`pawnSpot()`) ; `toward` dit seulement sur quel bord il est dessiné. Tout le reste (vision, brume à lever, découvertes) l'ignore et suit la position. Une croix rouge marque cette case, sans dépendre de la sélection : sur une frontière, rien d'autre ne dirait de quel côté est le groupe.

### Trajet du groupe
Le dernier trajet (`core/trail.js`) est rangé dans le pion, avec le reste du voyage (`past`) et le total des cases parcourues. Ils changent dans la même transaction que la position : annuler rend le tout. Un trajet s'écrit comme une case de départ et une suite de directions, donc deux cases qui se suivent sont toujours voisines. Le MJ recalcule le total lui-même et remplace par une ligne droite un trajet qui ne part pas de la case du pion.

La vue du MJ décide du mode (`app.walks`) : en Vue du groupe le pion marche, en Vue MJ il est posé (`putDown()`), même pendant un voyage : il n'a alors marché que jusque-là. Le tracé reste, et un nouveau tronçon part de l'arrivée. Un trajet attend d'abord la réponse du MJ (`GmApp.plan`), sauf si `autoReveal` est actif. Celui d'un joueur est retenu par `HostSession` (`holdMove`) : rien n'est enregistré. Il n'y a qu'un trajet en attente, le dernier reçu par le MJ, quel que soit son auteur. Il fait partie de la vue du groupe (`meta.plan`), donc tous les écrans montrent le même, y compris après une reconnexion. L'arrêt surprise n'y est pas. Un trajet dessiné depuis une case que le pion a quittée est refusé, et valider est impossible pendant les 700 ms qui suivent un remplacement : le MJ répondait à l'autre.

Une fois le départ validé, la position enregistrée est tout de suite celle de l'arrivée ; seul l'affichage marche. Mais tant que `GmApp.journey` existe, `groupView` place la vision du groupe à son départ, et la brume comme les découvertes attendent `#arrive()` : les joueurs ne doivent pas voir qui les attend au bout. L'arrivée dépend d'une minuterie et non du dessin, car un onglet caché ne dessine rien.

L'arrêt surprise (`journey.stop`) reste chez le MJ. Les joueurs reçoivent le trajet entier, puis un trajet plus court au même départ quand `#halt()` a lieu, une demi-case avant : leur pion s'arrête là. L'envoyer plus tôt en comptant sur l'affichage pour le taire serait une fuite.

`render/layer-trail.js` dessine le trait sous les pions. De près, un point marque chaque case, et les angles sont adoucis sans sortir des cases ; de loin, un coup de pinceau en couvre plusieurs.

### Pions des groupes en mode Monde
La scène du monde reçoit les pions de toutes les campagnes (`partyPawns`), marqués `scope: 'group'`. Ce sont des copies en lecture seule : un groupe ne se déplace que dans sa campagne. `renderer.findPawn()` les ignore, `renderer.pawns()` les donne tous.

### Raccourcis clavier
`app/shortcuts.js` associe une touche à chaque action. Deux actions peuvent partager une touche si aucun mode ne propose les deux. Une touche est le caractère tapé, pas sa position : c'est ce que la personne lit sur son clavier. Les touches de départ suivent la disposition du clavier quand le navigateur la donne (Chrome, Edge), sinon la langue.

### Biomes dans la vue d'un groupe
Un joueur doit voir la limite entre deux biomes connus, mais pas apprendre où un biome s'arrête sous la brume. Il reçoit donc, pour ses seules cases connues, un alias par biome : ni centre, ni nombre de cases cachées. Son navigateur dessine un hexagone entier si les 37 cases sont connues, sinon les cases une par une.

### Identification
Un personnage a par défaut une seule position, celle du monde (`shared`). C'est la seule donnée du monde qu'une partie modifie. Le déplacement s'inscrit dans l'historique du mode où il est fait (`store.record()`), et `store.amend()` met à jour les étapes de l'historique du monde : sans cela, annuler un changement de nom ramènerait aussi le personnage en arrière. Sans `shared`, sa position est dans `campaign.moved`. `settlePositions()` décide pour les mondes d'avant la 1.9.

Voir un pion et savoir ce que c'est sont deux choses distinctes. `knownLevel()` (`core/campaign.js`) donne le savoir du groupe : rien, le type, ou tout. À « rien », la projection remplace le type par `unknown-place` ou `unknown-character` et vide le nom et la description : un joueur ne peut rien déduire des données reçues, sauf s'il s'agit d'un lieu ou d'un personnage. Le savoir est enregistré dans la campagne, donc un personnage perdu de vue puis retrouvé est reconnu.

### Savoir du groupe
« Sur la carte » (`revealed: 'map'`) donne un lieu au zoom Continents seulement, tant que sa case n'est pas explorée. La position exacte est envoyée, puisque le lieu est dessiné ; l'absence aux autres zooms est un choix d'affichage, pas un secret. Un lieu dont la position doit rester inconnue ne doit donc pas y être mis. Le MJ, lui, le voit à tous les zooms. Une pile qui en contient un ne s'ouvre pas en zoomant, puisqu'il disparaîtrait : le panneau en donne la liste (`openPile()`, `app/base-app.js`).

Une note attachée à un pion est une annotation de campagne avec le champ `on`. La projection ne l'envoie qu'avec un pion visible dont le groupe sait tout, et `HostSession` vérifie la même chose avant d'en accepter une. Contrairement aux autres annotations, seuls son auteur et le MJ y touchent (`playerRights()`) : elle est signée. L'auteur est reconnu à son nom, comme partout dans une room : deux joueurs du même nom partagent leurs notes. Supprimer le pion laisse ses notes dans la campagne, sans effet, pour que l'annulation les retrouve.

### Territoires
Chaque case a un continent et un pays, dans deux couches indépendantes rangées par tuile (`core/territories.js`). Jusqu'à la 1.5, un territoire se donnait par biome : les terres retouchées n'en avaient pas, et une frontière suivait forcément le bord d'un biome. Un pays n'est pas lié à un continent : les cases font foi, donc il peut en couvrir deux.

Le remplissage se propage aux cases de même territoire que la case cliquée. Il traverse les lacs, pas la mer, les hauts-fonds, les archipels ni les pics infranchissables ; un pays s'arrête aussi où le continent change. Un massif bordé par ce seul territoire le rejoint, sinon il ferait un trou.

`followTerrain()` complète toute retouche du terrain, dans la même étape d'annulation : la mer efface, une terre nouvelle rejoint le continent voisin s'il n'y en a qu'un. Entre deux, le site ne choisit pas : l'outil signale les terres sans continent. Supprimer un nom, ou en faire une région, libère ses cases ; changer un pays en continent les emporte.

Un groupe ne reçoit le territoire que des cases qu'il connaît, et seulement s'il en connaît le nom. Un pays inconnu se confond donc avec le reste de son continent, et l'encart dit « Terre inconnue » qu'il n'y ait pas de nom ou que le groupe l'ignore : distinguer les deux serait un indice.

Les frontières sont tracées par territoire, car trois peuvent se rejoindre en un point. Les couleurs n'existent que dans l'outil Territoire (`render/layer-zones.js`) : de près, un bord pour le continent et un cœur pour le pays ; de loin, un aplat et un contour. Ce calque est gardé en image, pour que le survol reste fluide.

### Pions et noms
`render/arrange.js` décide des places, sans rien dessiner ; `layer-marks.js` l'applique et `mark-shapes.js` dessine. L'ordre de priorité est fixe : groupe, lieux « case entière », villes, biomes, petits lieux, notes. Chaque image transmet à la suivante la place de chaque nom et la composition des piles : un nom ne bouge que si sa place devient gênante, ou si une meilleure se libère franchement, et le seuil pour quitter une pile est plus haut que pour y entrer. Sans cette mémoire, tout clignoterait pendant un zoom.

La fiche au survol (`ui/hover-card.js`) ne lit que la scène affichée. Chez un joueur, elle ne contient donc rien de plus que la projection.

Le menu du clic droit (`ui/context-menu.js`) suit la même règle. `input.js` reconnaît le geste (clic droit sans glisser, ou doigt immobile une demi-seconde) et appelle `app.openMenu`, que l'interface fournit. L'annotation n'est créée qu'une fois le texte validé : un clic parti par erreur ne doit pas arriver chez toute la table. En mode Monde, il n'y a pas de signal (ni par Alt + clic), qui pourrait désigner un secret ; de trop loin (`showsNotes()`), pas de note, qui tomberait au hasard sans se voir.

### Icônes importées
Le fichier du MJ n'est jamais gardé : il est redessiné en une image carrée de 256 px, ou moins si elle pèse trop (`storage/icon-file.js`). La limite de poids ne doit pas monter : une page plus ancienne effacerait les icônes qui la dépassent. Un SVG ne peut donc rien exécuter, et le monde reste léger. Un portrait en dit autant qu'un nom : il n'est envoyé qu'au dernier degré d'identification.

### Langues
Le français est écrit dans le code et sert de clé ; `tr()` et `plural()` (`core/i18n.js`) cherchent l'anglais dans `core/locales/en.js`. Le code reste lisible et un oubli s'affiche en français, jamais vide. `js/lang.js`, chargé avant tout, choisit la langue : celle enregistrée, sinon celle du navigateur, sinon l'anglais. En changer recharge la page, donc aucun écran n'a à se redessiner. Rien de traduit ne passe par une room : chaque navigateur affiche les types et les messages dans sa langue.

### Carte parchemin
Une autre façon de dessiner le zoom Continents (`render/layer-parchment.js`), au choix du MJ pour son monde. Aucune image : tout vient des cases et d'un bruit fixe (`render/noise.js`), donc la même carte donne le même dessin sur tous les écrans.

- **Lignes** : les dents des hexagones sont lissées, puis une seule déformation s'applique au plan entier. Déformer chaque ligne à part ferait se croiser les deux rives d'une rivière.
- **Relief** : une grille de points, chacun prenant le dessin du terrain qu'il recouvre. Les dessins gardent leur taille à l'écran ; en zoomant, d'autres apparaissent entre eux sans déplacer les premiers.
- **Vue d'un groupe** : deux cartes superposées, la silhouette donnée en encre pâle, puis la zone explorée tracée d'après les vraies cases, au bord fondu. Les vaguelettes couvrent aussi l'inconnu : un blanc y désignerait une terre cachée.
- **Coût** : le calque déborde de l'écran et glisse avec la carte. Pendant un zoom, le dernier dessin est étiré, puis refait à l'arrêt ; pendant qu'on peint, il est refait par à-coups. Un dessin complet occupe le processeur **et** la carte graphique plusieurs images de suite : pendant le glissement, seules les bandes qui vont entrer à l'écran sont donc dessinées (`#strips()`), à part et en avance sur le mouvement, une étape ou plus par image (`#continue()`, chaque `yield` de `#paint()`). Une fois prêtes, l'image est décalée d'un nombre entier de pixels et elles s'y raccordent. Tout ce que dessine `#paint()` doit donc dépendre du monde, jamais du bord de la vue : sinon le raccord se verrait. Côté calcul, le terrain est lu dans une grille (`terrainReader()`), la pleine mer est écartée d'avance (`reliefMask()`), et les côtes à venir se préparent par tranches de quelques millisecondes (`#prepare()`). Les images sautées vues par JavaScript ne montrent pas la charge de la carte graphique : la mesurer avec une trace (fil `CrGpuMain`).

Si le MJ accorde le relief partout (`campaign.relief`), la projection envoie un seul terrain par tuile (`buildRelief()`), jamais celui des cases : de quoi situer une chaîne de montagnes, pas dessiner un biome. Les îlots et les lacs absents de la silhouette n'y sont pas trahis.

### Carte des continents
`core/atlas.js` calcule une silhouette grossière sans terrain. Les petits lacs et les îlots en sont absents, pour ne pas trahir une île secrète. Sur un grand monde, le calcul est espacé pendant que le MJ peint.

Un groupe peut n'avoir la carte que de certains continents (`campaign.atlas`). Une terre se reconnaît au continent de ses cases, pas à son contour, qui change à chaque retouche. Les autres ne sont pas envoyées du tout ; une terre sans continent non plus, puisque rien ne dit à qui elle est. Là où un continent connu touche un continent caché, `cuts` donne la ligne de coupure et `render/layer-atlas.js` y efface la terre en dégradé : un trait de côte serait un mensonge, une coupure nette un indice trop précis.

Un pays est connu s'il s'étend sur un continent connu. Si son nom est écrit sur un continent caché, il est envoyé au milieu de sa partie connue : sa position trahirait l'autre. Explorer ne donne jamais la carte ; `unmappedLands()` repère les continents foulés sans carte, et le MJ décide.

Les frontières des pays ne sont sur cette carte que si le MJ l'accorde (`campaign.frontiers`). Elles viennent des cases, avec les seuls pays que le groupe connaît : un pays ignoré compte comme une terre sans pays. Une frontière sur un îlot absent de la silhouette n'est pas envoyée, et une frontière traverse les lacs sans s'interrompre : l'une et l'autre révéleraient ce que la silhouette tait.

### Rooms
Le navigateur du MJ héberge la partie en WebRTC ; PeerJS ne sert qu'à la mise en relation. `HostSession` fait autorité, sans DOM ni stockage. Le transport est un petit contrat (`net/transports.js`) : `peer`, ou `local` entre onglets pour essayer sans réseau (`js/config.js`).

L'hôte garde la dernière vue envoyée et ne transmet que l'écart, regroupé toutes les 50 ms.

« Montrer aux joueurs » (`look`) n'envoie qu'une case et un zoom, jamais ce qui s'y trouve. Un joueur en plein geste le termine d'abord (`whenFree()`). Le MJ ne peut le faire qu'en mode Campagne : en mode Monde, une touche malheureuse désignerait un secret.

Un joueur voit ses propres modifications tout de suite, sans attendre l'accord du MJ. L'hôte retient donc les annotations que chacun a touchées : si l'écart ne les contient pas, il renvoie sa version à ce joueur. Après une rafale de messages écartés sans être lus, il lui renvoie toute la vue (`welcome`).

### Joueurs : couleurs, annulation, priorité du MJ
`core/players.js` attribue les couleurs et les range dans `campaign.players`. Un joueur est reconnu par un identifiant gardé dans son navigateur, sinon par son nom. Cet identifiant vaut une couleur : il n'est jamais transmis aux autres.

L'historique de chaque joueur est tenu par `HostSession`, pas par son navigateur : seul le MJ sait à coup sûr si un élément est resté tel que le joueur l'a laissé. Sinon, l'annulation est refusée. Cet historique survit à une reconnexion, pas à la fermeture de la room.

Les actions des joueurs n'entrent pas dans l'historique du MJ. `store.follow()` en informe toutefois ses étapes : annuler un changement de couleur ne doit pas ramener le pion qu'un joueur a déplacé ensuite. Les champs de position (`PLACE`) forment un tout.

Une annotation appartient au MJ si elle est signée « MJ » ou « GM » (`isByGm()`), ce qui couvre aussi les anciens fichiers. `HostSession` refuse ce nom aux joueurs et signe lui-même leurs annotations.

Deux modifications simultanées : chaque envoi est numéroté, et un message écrit par un joueur avant d'avoir reçu celle du MJ est écarté. Entre joueurs, la dernière arrivée compte.

### Sauvegarde
IndexedDB est la copie de travail. Le dossier en est un double, écrit 1,5 s après la dernière modification. À la connexion, `storage/reconcile.js` compare les dates : la version la plus récente gagne, l'autre est archivée. Un fichier modifié par un autre programme est archivé avant d'être remplacé.

## Limites assumées

- La room vit dans l'onglet du MJ et s'arrête avec lui.
- Le code de la room est la seule protection d'accès ; les noms des joueurs ne sont pas vérifiés.
- Un joueur fait confiance au MJ dont il ouvre le lien : les données reçues de l'hôte ne sont pas revalidées.
- Deux onglets sur le même monde : un avertissement, pas de fusion.
