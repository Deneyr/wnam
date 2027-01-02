# CLAUDE.md

WNAM : cartes hexagonales et sessions de JdR avec brouillard de guerre. Site statique, JavaScript natif en modules ES, **aucun build, aucune dépendance d'exécution** hors `vendor/peerjs.min.js`.

## Commandes

```
npm start            # serveur local, http://localhost:8080 (PORT=… pour changer)
npm test             # unitaires, ~5 s, sans npm install
npm run perf         # fluidité sur un très grand monde
npm run test:e2e     # navigateur, ~1 min ; npm ci et `npx playwright install chromium` d'abord
                     # ou CHROME_PATH=/chemin/vers/chrome
```

Avant de dire qu'un travail est fini : `npm test` **et** `npm run test:e2e` passent, et le rendu a été regardé (capture) si l'interface change.

## Où est quoi

```
js/core/      règles pures, sans DOM : grille, biomes, brouillard, projection, formats, historique
js/render/    canvas : une couche par fichier, orchestrées par renderer.js
js/net/       protocole, room côté MJ (host) et joueur (guest), transports interchangeables
js/storage/   IndexedDB, dossier de l'ordinateur, import/export
js/app/       gm-app (MJ), player-app (joueur), outils, gestes souris/tactile/clavier
js/ui/        panneaux et dialogues
js/app.js     assemble le tout
```

`core` n'importe que `core`. `net`, `render` et `storage` importent `core`. `app` n'importe jamais `ui`. Détails : `docs/ARCHITECTURE.md`.

## Règles à ne pas casser

1. **`js/core/projection.js` est la frontière des secrets.** C'est le seul endroit qui décide de ce que reçoivent les joueurs. Un nouveau champ de lieu, de biome ou d'annotation est privé tant qu'il n'y est pas ajouté explicitement. Tout changement ici s'accompagne d'un test dans `tests/projection.test.js`. Ne jamais envoyer une donnée en comptant sur l'interface pour la cacher.
2. **Toute modification d'un document passe par `store.transact()`** (via `editWorld` / `editCampaign`). Les valeurs sont remplacées, jamais modifiées en place. Annulation, sauvegarde, rendu et synchronisation en dépendent.
3. **Ne rien croire du réseau ni d'un fichier.** Ce qui entre est nettoyé par `core/schema.js` (fichiers) ou `sanitizeAnnotation` (joueurs). Un champ absent du nettoyage est effacé au prochain chargement : tout nouveau champ s'y ajoute.
4. **Les anciens fichiers s'ouvrent toujours.** Champ facultatif avec valeur par défaut : rien d'autre à faire. Changement de sens ou de structure : augmenter la version et ajouter une étape dans `MIGRATIONS`, avec un test. Les codes de terrain et les `id` de types ne changent jamais.
5. **Le MJ fait autorité.** Un joueur ne modifie que des annotations, et `HostSession` revérifie tout. Les réglages du pion du groupe (`sight`, `glimpse`, `autoReveal`) appartiennent au MJ.
6. **Le monde est commun, la campagne est propre au groupe.** Ce qui change pendant une partie va dans la campagne, jamais dans le monde. Seule exception : la position d'un personnage `shared`, changée par `#editCharacter()` (`gm-app.js`).
7. **Le nombre d'objets dessinés dépend de l'écran, pas de la taille du monde.** Pas de boucle sur tout le monde à chaque image ; ce qui en a besoin est mis en cache et invalidé.
8. **Pas de HTML construit avec du texte.** `h()` dans `ui/dom.js` met du texte. Le seul `innerHTML` est celui des icônes, constantes.

Changer un message de `net/protocol.js` de façon incompatible : augmenter `PROTOCOL_VERSION`.

## Conventions

- Commentaires et noms de code en anglais ; documentation (`*.md`) et intitulés de tests en français. Le README existe dans les deux langues : `README.md` (anglais) et `README.fr.md` changent ensemble.
- Interface bilingue. Le français s'écrit dans le code et sert de clé : `tr('Nouveau monde')`, `tr('Supprimer {name}', { name })`, `plural(n, '{n} case', '{n} cases')`. Tout texte affiché y passe, avec sa ligne dans `js/core/locales/en.js` (un test le vérifie). Une phrase entière par clé : pas de phrase assemblée par morceaux.
- Vocabulaire anglais : party (groupe), GM (MJ), hex (case), fog (brume), token (pion), place (lieu), ping (signal).
- Le MJ est tutoyé, le joueur vouvoyé.
- Vocabulaire affiché : monde, campagne, groupe, brume, case, biome, lieu, personnage, room.
- Espaces insécables dans les guillemets « ».
- Couleurs et polices : uniquement par les variables de `css/tokens.css`. Actions principales en `--wax`, une seule par panneau si possible.
- Icônes : Lucide, copiées dans `render/icons.js`.
- Respecter `prefers-reduced-motion`, le focus visible et les étiquettes `aria`.
- Commentaires : le pourquoi, pas le quoi.

## Recettes

- **Terrain** : une ligne dans `core/terrain.js` (nouveau `code` d'une lettre minuscule), un motif facultatif dans `render/motifs.js`. Augmenter aussi la version du monde et `PROTOCOL_VERSION` : une page plus ancienne effacerait un code qu'elle ne connaît pas.
- **Dessin d'un terrain sur la carte parchemin** : une ligne dans `RELIEF` (`render/layer-parchment.js`), un dessin dans `render/parchment-glyphs.js`. Sans cela, il reste nu comme une plaine.
- **Type de lieu ou de personnage** : une ligne dans `core/poi-types.js` (`mobile: true` pour un personnage).
- **Outil** : une entrée dans `app/tools.js`, citée dans `TOOLSETS` ; ses options dans `ui/toolbar.js`.
- **Raccourci clavier** : une entrée dans `ACTIONS` (`app/shortcuts.js`), son effet dans `ACTS` (`app/input.js`). Un outil y est ajouté tout seul.
- **Référence à un pion ou à une icône** (`continents`, `countries`, `poi.icon`) : la supprimer dans la même transaction que sa cible, et la vérifier dans `core/schema.js`.
- **Réglage par groupe** : champ dans `core/campaign.js`, nettoyage dans `core/schema.js`, effet dans `core/projection.js`, test.
- **Langue** : un catalogue dans `js/core/locales/`, son entrée dans `core/i18n.js`, son code dans `js/lang.js`, son drapeau dans `assets/flags/`, son message de secours dans `index.html` et `css/layout.css`.

## Pièges connus

- **Biome ≠ tuile.** Un biome (`core/biomes.js`) est posé librement ; une tuile (`core/chunks.js`) est un découpage technique invisible. Le brouillard et les retouches sont rangés par tuile. Le réseau des tuiles est inscrit dans les fichiers : ne jamais le changer.
- Rendu : mesurer avec `npm run perf` avant de croire à un gain. Un essai isolé hors du site a déjà donné une fausse piste.
- Une source réseau de plus = l'ajouter à la balise CSP d'`index.html`.
- `renderer.scene.pois()` renvoie des copies décorées (`hidden`, `withheld`, `known`, `home`, `chart`, `distant`, `noted`, position du groupe) : retirer ces champs avant d'enregistrer, comme `editPoi`.
- Une modification faite par un joueur passe par `store.follow()`, et `HostSession.sync()` reçoit les `id` des annotations changées par le MJ : c'est ce qui lui donne la priorité.
- Un nom ou une pile sur la carte dépend aussi de l'image précédente (`layout`, `render/layer-marks.js`) : deux chemins de zoom peuvent donner deux places différentes.
- L'inspecteur n'est pas reconstruit pendant une saisie ; ses gestionnaires relisent l'élément avec `current()`.
- Une transaction qui change le terrain passe par `editWorld` : `followTerrain()` y ajoute la mise à jour des territoires. Un appel direct à `transact()` laisserait des territoires en mer.
- La vue du MJ en « Vue du groupe » utilise la même scène que les joueurs : ne pas y ajouter d'information réservée.
- **Golarion appartient à Paizo** (`assets/examples/`, hors licence MIT). `PAIZO_NOTICE` est un texte imposé : ni traduit ni raccourci, affiché à l'accueil et dans l'aide. Aucune image, aucun logo ni règle de Paizo dans le dépôt, et rien de payant sur le site.
- **Le projet s'appelait Hexmonde.** Les identifiants internes gardent ce nom (`hexmonde/world`, bases IndexedDB, clés `hexmonde.*`, préfixe des rooms) : les renommer ferait perdre leurs mondes aux utilisateurs.
- Version : `package.json` et `js/version.js` ensemble.
- La langue est fixée avant le chargement des modules (`js/lang.js`) et ne change qu'en rechargeant : les constantes (`TERRAINS`, `TOOLS`…) sont traduites une seule fois. Dans Node, c'est le français.
- Les noms saisis ne sont jamais traduits. Ceux des mondes d'exemple le sont à leur création, puis appartiennent au monde.

## Travailler avec le propriétaire du projet

Il veut être challengé : signaler ce qui paraît faux ou fragile, et proposer mieux plutôt qu'acquiescer. Poser une question quand une règle de jeu est ambiguë. Il privilégie la solidité, et une interface épurée, lisible et didactique. La suite prévue est dans `docs/ROADMAP.md` ; y déplacer ce qui est fait vers `CHANGELOG.md`.
