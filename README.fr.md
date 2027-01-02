# WNAM

[English](README.md) · **Français**

Cartes hexagonales pour jeu de rôle médiéval-fantastique : le MJ dessine son monde, chaque groupe de joueurs n'en découvre que ce qu'il explore, en direct.

![La vue du MJ : terrain exploré, brume et pion du groupe](docs/capture.png)

Site 100 % statique, en JavaScript natif, sans étape de build ni dépendance à installer pour l'utiliser.

## Ce que ça fait

- **Monde** : biomes de 37 cases posés librement à la case près, retouches case par case, lieux, personnages, icônes importées, continents et pays peints à la case ou remplis d'un clic, notes et lieux secrets.
- **Continents cachés** : chaque groupe reçoit la carte des continents que tu choisis, avec ou sans les frontières des pays, et ignore jusqu'à l'existence des autres.
- **Trois niveaux de zoom** : cases, biomes, continents, avec un passage aux continents réglable pour les petites cartes, et une carte parchemin en option, côtes à l'encre et relief. Seul ce qui est à l'écran est dessiné.
- **Campagnes** : un brouillard, des pions à identifier (« ? », puis type, puis tout), des annotations propres à chaque groupe, sur un monde commun. Un lieu peut n'être connu que par la carte, et chacun peut signer des notes sur un pion identifié. Un clic droit sur une case (ou un appui long) y pose une note, un pion ou un signal. Un personnage a la même position pour tous, ou une par groupe.
- **Rooms** : les joueurs rejoignent avec un lien ou un code et ne reçoivent que ce que leur groupe connaît. Le MJ peut amener tous les écrans au même endroit. Chaque joueur a sa couleur et son propre Ctrl+Z.
- **Voyage** : glisser le pion du groupe trace sa route case par case en pointillé rouge, puis il la parcourt sur tous les écrans quand le MJ valide. Le MJ peut préparer un arrêt surprise en chemin. Tout le voyage reste tracé sur la carte, avec ses cases comptées.
- **Raccourcis clavier** modifiables par chacun, avec ZQSD ou WASD pour se déplacer.
- **Sauvegarde** dans le navigateur, et dans un dossier de l'ordinateur si le MJ en choisit un.
- **Français et anglais**, selon le navigateur ou au choix.

## Essayer en local

Il faut Node 22 ou plus récent.

```
npm start        # http://localhost:8080
```

Sans Node, avec Python : `python -m http.server 8080` dans ce dossier (`python3` sur Mac et Linux), puis la même adresse.

Ouvrir `index.html` par double-clic ne marche dans aucun navigateur : ils refusent les modules hors d'un serveur.

## Mettre en ligne sur GitHub Pages

1. Crée un dépôt vide sur GitHub, puis, dans ce dossier :

   ```
   git init -b main
   git add .
   git commit -m "Première version"
   git remote add origin https://github.com/TON-COMPTE/TON-DEPOT.git
   git push -u origin main
   ```

2. Dans le dépôt : **Settings → Pages → Build and deployment → Source : GitHub Actions**.
3. Onglet **Actions** : relance « Publier le site » si la première exécution a eu lieu avant l'étape 2.

Le site est ensuite à l'adresse `https://TON-COMPTE.github.io/TON-DEPOT/`, et se met à jour à chaque push sur `main`.
Avec un compte gratuit, GitHub Pages demande un dépôt public. Tes mondes n'y sont jamais envoyés : ils restent chez toi.

Après une mise à jour, le MJ et les joueurs doivent recharger la page.

## Compatibilité

| | Chrome, Edge (ordinateur) | Firefox, Safari | Téléphone |
|---|---|---|---|
| Jouer, dessiner | Testé | Prévu, non testé | Interface joueur adaptée, testée en format réduit |
| Dossier de sauvegarde | Oui | Non : export manuel | Non |

Les rooms relient directement les navigateurs. Certains réseaux d'entreprise ou mobiles bloquent ces liaisons.

## Documentation

- [CLAUDE.md](CLAUDE.md) : règles du projet, pour Claude comme pour un humain
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) : comment c'est construit, et pourquoi
- [docs/FORMATS.md](docs/FORMATS.md) : fichiers monde et campagne, protocole des rooms
- [docs/ROADMAP.md](docs/ROADMAP.md) : ce qui reste à faire
- [docs/AUDIT-1.0.md](docs/AUDIT-1.0.md) : audit de la version 1.0
- [CHANGELOG.md](CHANGELOG.md)

## Tests

```
npm test                                   # unitaires, sans installation
npm ci && npx playwright install chromium  # une seule fois
npm run test:e2e                           # vrai navigateur, vraies rooms
```

## Licences

WNAM est publié sous [licence MIT](LICENSE) : utilise-le, modifie-le et partage-le librement, à condition de conserver le texte de la licence.

- Le logo (`assets/icon.svg`) est un clin d'œil à un personnage de League of Legends et n'est pas couvert par cette licence : remplace-le si tu publies ta propre version. WNAM n'est ni affilié à Riot Games, propriétaire de League of Legends, ni approuvé par lui.
- La carte d'exemple de Golarion (`assets/examples/`) est une carte de fan non officielle, elle aussi exclue de cette licence. La permission de Paizo est personnelle : si tu publies ta propre version, respecte toi-même sa politique ou [retire la carte](assets/examples/LICENSE-golarion.txt), et retire-la toujours pour un usage commercial. Mention officielle : « WNAM uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy (paizo.com/communityuse). We are expressly prohibited from charging you to use or access this content. WNAM is not published, endorsed, or specifically approved by Paizo. For more information about Paizo Inc. and Paizo products, visit paizo.com. ».
- Les composants tiers gardent leurs licences : [LICENCES-TIERCES.md](LICENCES-TIERCES.md).
- Les mondes que tu crées sont à toi.

Un projet de Deneyr, développé avec Claude.
