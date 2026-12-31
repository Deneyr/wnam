# Feuille de route

Ordre proposé, à revoir après les premières vraies parties. Chaque point dit pourquoi, et par où commencer.

## À valider d'abord

- [ ] **Une vraie session entre deux connexions internet.** Jamais testée : tout l'a été sur une seule machine. Noter les réseaux qui échouent ; s'ils sont nombreux, le passage au serveur remonte en tête.
- [ ] **Dossier de sauvegarde avec un vrai dossier**, y compris synchronisé dans le cloud.
- [ ] **Firefox et Safari**, côté joueur au moins, puis un vrai téléphone.

## 1.5 : la découverte du monde

- [ ] **Donner les continents un par un.** Aujourd'hui, la carte des continents est tout ou rien. Un groupe échoué sur une plage devrait pouvoir découvrir son île sans apprendre que le reste du monde existe.
  - Remplacer le booléen `campaign.atlas` par « tout », « rien » ou une liste de continents. C'est un changement de sens : version 3 du format campagne et migration.
  - Difficulté : identifier une terre de façon stable quand le MJ la retouche. Piste : la désigner par son continent, que les biomes connaissent depuis la 1.4 (`core/territories.js`), plutôt que par son contour.
  - Interface : la liste des continents dans l'outil Brouillard, et « Donner la carte de ce continent » dans le panneau de son nom.
- [ ] **Frontières sur la carte des continents.** Depuis la 1.4, un groupe ne voit une frontière qu'entre des cases qu'il connaît, même s'il a la carte. À trancher : la carte devrait-elle aussi les montrer ?
- [ ] **Terrains infranchissables.** « Archipel » et « Pics infranchissables » sont indicatifs : le site n'empêche pas d'y poser le pion. À relier à la mesure de distance, si elle se fait.
- [ ] **Trajet du pion.** Écarté pour l'instant. Si le besoin revient : proposer aussi les cases traversées, en option par pion, avec `hexLine()`.

## 1.6 : le confort en partie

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
- [ ] **Nettoyer les références mortes** des campagnes quand un lieu est supprimé (`revealed`, `known`, `moved`).
- [ ] **Revalider côté joueur** les données reçues de l'hôte.
- [ ] **`app/gm-app.js` et `render/renderer.js`** sont les deux plus gros fichiers. Sortir la room du premier et les effets du second à la prochaine évolution qui les touche.
- [ ] **Accessibilité** : la carte se déplace au clavier, mais on ne peut pas y choisir une case sans souris.
