# Feuille de route

Ordre proposé, à revoir après les premières vraies parties. Chaque point dit pourquoi, et par où commencer.

## À valider d'abord

- [ ] **D'autres vraies parties, sur des réseaux variés.** Une première room avec le MJ et deux joueurs a bien marché (décembre 2026). Noter les réseaux qui échouent ; s'ils sont nombreux, le passage au serveur remonte en tête.
- [ ] **Dossier de sauvegarde avec un vrai dossier**, y compris synchronisé dans le cloud.
- [ ] **Firefox et Safari**, côté joueur au moins, puis un vrai téléphone.

## Prochaine version : la suite de la découverte

- [ ] **Terrains infranchissables.** « Archipel » et « Pics infranchissables » sont indicatifs : le site n'empêche pas d'y poser le pion. À relier à la mesure de distance, si elle se fait.
- [ ] **Trajet du pion.** Écarté pour l'instant. Si le besoin revient : proposer aussi les cases traversées, en option par pion, avec `hexLine()`.

## Lots décidés avec le propriétaire (janvier 2027)

Le lot A, confort de partie, est dans la 1.14.

- [ ] **Lot B, joueurs.**
  - Une couleur par joueur, toutes différentes : 12 couleurs, le rouge du MJ réservé, les prises grisées. Elle sert aussi par défaut à ses notes et à ses pions. La campagne retient qui avait laquelle, par un identifiant gardé dans le navigateur, sinon par le nom. La couleur d'un absent reste réservée ; les 12 prises, celle de l'absent le plus ancien se libère. Aujourd'hui, deux joueurs peuvent avoir la même après un départ.
  - Ctrl+Z pour les joueurs, sur leurs propres actions. Le MJ a toujours priorité : sans effet s'il a modifié l'élément depuis, et son propre Ctrl+Z ne touche jamais aux actions des joueurs. Un bouton « Ramener le pion » annule pour lui un déplacement du pion par un joueur.
- [ ] **Lot C, lisibilité.** Maquettes avant de coder.
  - Lieux en hexagone, arête en haut comme les cases ; personnages ronds. Le pion du groupe reste un hexagone pointe en haut, avec son halo et son fanion. Option « case entière » par lieu, par défaut pour les capitales ; un « ? » garde la petite taille, pour ne pas trahir ce qu'il est.
  - Noms : plusieurs positions possibles, priorités fixes, stabilité pendant le zoom, pile avec compteur pour les pions d'une même case.
  - Fiche au survol d'un pion, avec son image en grand ; agrandir la taille des icônes importées.
- [ ] **Lot D, savoir du groupe.**
  - Visibilité « Sur la carte » : un lieu connu au zoom Continents seulement, tant que sa case n'est pas explorée.
  - Notes signées attachées à un pion dont le groupe sait tout, propres à ce groupe.

## Ensuite : le confort en partie

- [ ] **Gérer la room** : exclure un joueur, la verrouiller, choisir qui peut annoter.
- [ ] **Encadrer le pion du groupe.** Un joueur le déplace librement : choix assumé pour l'instant (31 décembre 2026), à revoir si une table en abuse.
  - Ce que ça permet : repérer les personnages non secrets sur les cases déjà explorées, puisque leur visibilité suit la position du pion (`isPoiVisible()`), et lever la brume sans le MJ si `autoReveal` est actif. L'annulation du MJ ne couvre pas ces déplacements.
  - Piste : un réglage par campagne, « libre », « à valider par le MJ » ou « MJ seulement », vérifié dans `HostSession`. À valider, le pion ne bouge pour personne avant l'accord du MJ.
- [ ] **Mesurer une distance** en cases et en jours de voyage, avec une échelle par monde.
- [ ] **Chercher un lieu** par son nom et y aller.
- [ ] **Changer un lieu en personnage** sans le recréer.
- [ ] **Tout exporter en un fichier** (un monde et ses groupes), surtout utile hors de Chrome et Edge.
- [ ] **Journal du groupe** : ce qui a été découvert, et quand.

## 2.0 : le serveur

Le site reste statique ; seules les rooms passent par un serveur. La room survit alors au MJ, les réseaux difficiles ne posent plus problème, et le groupe peut consulter sa carte entre deux parties.

- [ ] Choisir l'hébergement. Piste retenue au départ : Cloudflare Durable Objects, un objet par room.
- [ ] Écrire un transport WebSocket dans `net/transports.js`, au contrat inchangé.
- [ ] Déplacer `HostSession` sur le serveur : elle n'utilise ni DOM ni stockage. Le serveur détient alors le monde, donc les secrets du MJ.
- [ ] Prévoir une identité pour le MJ : aujourd'hui, posséder l'onglet suffit.
- [ ] Garder le pair-à-pair comme option.

## Technique

- [ ] **Halos de côte** : le poste le plus lourd aux zooms Biomes et Continents depuis la 1.2. Mesurer avec `npm run perf` sur une machine avec carte graphique avant d'optimiser.
- [ ] **Nettoyer les références mortes** des campagnes quand un lieu est supprimé (`revealed`, `known`, `moved`, `atlas`).
- [ ] **Revalider côté joueur** les données reçues de l'hôte.
- [ ] **`app/gm-app.js` et `render/renderer.js`** sont les deux plus gros fichiers. Sortir la room du premier et les effets du second à la prochaine évolution qui les touche.
- [ ] **Accessibilité** : la carte se déplace au clavier, mais on ne peut pas y choisir une case sans souris.
