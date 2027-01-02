# Formats

Les fichiers sont du JSON. Lecture, migration et nettoyage : `js/core/schema.js`. Les coordonnées de cases sont axiales (q, r), côté plat en haut. Une clé `"q,r"` désigne une case ; une clé `"a,b"` désigne une tuile technique de 37 cases (`js/core/chunks.js`).

## Monde (`*.monde.json`), version 4

```jsonc
{
  "format": "hexmonde/world", "version": 4,
  "id": "…", "name": "…", "savedAt": 1798656141000,
  "overview": 4.2,              // facultatif : taille d'une case, en pixels, à partir de laquelle la carte passe aux continents (2,3 à 6)
  "parchment": true,            // facultatif : le zoom Continents est dessiné comme une vieille carte
  "credit": "…",              // facultatif : mention légale qui suit le fichier (exemple de Golarion), 1 000 caractères au plus
  "biomes": {
    "0,0": {                    // case centrale du biome, « q,r »
      "t": "f",                 // terrain (code de core/terrain.js)
      "n": "Bois-Noir",         // nom, facultatif
      "note": "…"               // MJ seulement, facultatif
    }
  },
  "cells": { "0,0": "....l…" }, // par tuile « a,b » : 37 caractères, un terrain ou « . » si la case n'est pas retouchée
  "continents": {               // par tuile « a,b » : le continent de chaque case
    "0,0": { "ids": ["<poiId>"], "cells": "0011…" } // 37 caractères : rang dans ids, plus un (0-9, a-z, A-Z) ; 0 = aucun
  },
  "countries": {},              // même forme : le pays de chaque case
  "pois": {
    "<id>": {
      "id": "<id>", "q": 0, "r": 0,
      "type": "city",           // core/poi-types.js
      "name": "…", "desc": "…", // montrés à qui connaît le lieu
      "note": "…",              // MJ seulement
      "secret": false,
      "rank": 1,                // facultatif : 1 visible jusqu'au zoom continents, 2 biomes, 3 cases
      "obvious": true,          // facultatif : reconnu au premier regard
      "full": true,             // facultatif, lieux : remplit sa case ; absent = selon le type (capitale : oui)
      "shared": true,           // personnages : true, une position pour tous les groupes ; false, une par groupe ; absent, décidé à l'ouverture
      "icon": "<iconId>"        // facultatif : icône importée, à la place de celle du type
    }
  },
  "icons": {                    // 100 au plus
    "<id>": { "id": "<id>", "name": "…", "src": "data:image/webp;base64,…" } // carré de 256 px au plus, WebP ou PNG, 64 000 caractères au plus
  },
  "annotations": {}             // MJ seulement, jamais envoyées
}
```

Terrain d'une case : sa retouche, sinon son biome, sinon la mer. Deux centres de biomes sont à 7 cases au moins ; à la lecture, un biome qui en chevauche un autre est ignoré.

Version 1 → 2 : les biomes étaient rangés par tuile, avec leurs retouches dans `c`. Chacun garde sa place ; la mer et les hauts-fonds sans nom deviennent de simples retouches.

Version 2 → 3 : rien à convertir. Le numéro change pour qu'une page restée sur l'ancienne version refuse le fichier au lieu d'en effacer les nouveaux terrains, les territoires et les icônes.

Version 3 → 4 : un biome désignait son territoire (`z`), et un pays son continent (`continent`). Chaque case du biome reçoit les deux ; une terre hors de tout biome suit le plus proche, à trois cases au plus, comme l'encart le faisait déjà.

## Campagne (`*.campagne.json`), version 4

```jsonc
{
  "format": "hexmonde/campaign", "version": 4,
  "id": "…", "name": "…", "worldId": "…", "worldName": "…", "savedAt": 1798656141000,
  "atlas": ["<poiId>"],                 // continents dont le groupe a la carte, ou "all" : toutes les terres, même sans continent ou à venir
  "frontiers": true,                    // cette carte montre aussi les frontières des pays connus ; absent = false
  "relief": true,                       // carte parchemin : relief aussi là où le groupe n'est pas allé ; absent = false
  "fog": { "0,0": "0012…" },            // 37 chiffres : 0 inconnue, 1 terrain seul, 2 explorée
  "revealed": { "<poiId>": true },      // true montré, false caché, "map" (lieux) sur la carte des continents ; absent = automatique
  "known": { "<poiId>": 1 },            // 0 « ? », 1 type, 2 tout ; absent = 0, ou 2 si le pion est obvious
  "moved": { "<poiId>": { "q": 1, "r": 2 } }, // position d'un personnage pour ce groupe, s'il n'est pas "shared"
  "players": {                          // MJ seulement, jamais envoyé : couleur de chaque joueur, douze au plus
    "<clé>": { "name": "Ana", "color": "#2276b8", "seen": 1798656141000 } // clé : identifiant gardé dans le navigateur du joueur ; seen : dernière arrivée
  },
  "annotations": {
    "<id>": {
      "id": "<id>", "q": 0, "r": 0,
      "kind": "note",                   // ou "token"
      "text": "…", "color": "#d8432f", "author": "…",
      "gmOnly": true,                   // facultatif
      "on": "<poiId>",                  // facultatif, note seulement : attachée à ce lieu ou ce personnage ; q et r ne comptent plus
      "sight": 2, "glimpse": 1, "autoReveal": true, // pion du groupe ("token" seulement), facultatifs
      "toward": 0,         // idem : arrêté sur une frontière, de (q, r) vers ce voisin (rang dans DIRS)
      "trail": { "q": -2, "r": 0, "way": "00", "halted": true }, // idem : dernier trajet, case de départ puis un rang dans DIRS par pas ; effacé s'il ne mène pas à (q, r) ; "halted" : arrêté en route, facultatif
      "past": [{ "q": 0, "r": 0, "way": "334" }], // idem : le voyage avant ce trajet, 6000 pas au plus ; un tronçon de plus par téléportation
      "walked": 12,        // idem : cases parcourues depuis le début du voyage
      "walkFrom": 5        // idem : trajet animé à partir de ce nombre de cases, 2 si absent et au minimum
    }
  }
}
```

Version 1 → 2 : ajout de `known`. Une campagne de version 1 porte `legacy: true` jusqu'à son ouverture avec son monde ; `keepKnowledge()` identifie alors tout ce que le groupe avait découvert.

Version 2 → 3 : `atlas` était un booléen. `false` devient une liste vide, le reste `"all"`. En version 3, une valeur illisible vaut une liste vide : mieux vaut redonner une carte que trahir un secret.

Version 3 → 4 : rien à convertir. Le numéro change pour qu'une page restée sur l'ancienne version refuse le fichier : elle prendrait une note attachée pour une note ordinaire, et l'enverrait à tous les joueurs.

## Vue d'un groupe

Produite par `projectForPlayers()`. C'est tout ce qu'un joueur reçoit.

```jsonc
{
  "meta": { "name": "Les Corbeaux gris", "lands": true, "overview": 4.2, "parchment": true }, // lands : ce monde a des territoires, sans dire lesquels ; overview, parchment : comme dans le monde
  "atlas": { "<clé>": [x0, y0, x1, y1] },          // silhouettes des continents connus, en dixièmes d'unité
  "cuts": { "<clé>": [x0, y0, x1, y1] },           // lignes où la terre continue vers un continent que le groupe ignore
  "borders": { "<clé>": [x0, y0, x1, y1] },        // frontières des pays connus sur cette carte ; vide sans l'accord du MJ
  "relief": { "0,0": "t" },                        // par tuile, son terrain principal ; vide sans l'accord du MJ. Rien pour une plaine
  "chunks": { "0,0": { "s": "..fF…", "o": "0011…", "a": ["b1x…"], "continents": {}, "countries": {} } }, // s : . inconnue, minuscule terrain seul, MAJUSCULE explorée
                                                                    // o : rang de l'alias du biome dans a, plus un ; 0 = aucun ou inconnu
                                                                    // continents, countries : comme dans le monde, cases et noms connus seulement
  "biomes": { "b1x…": { "n": "Bois-Noir" } },                       // nom connu, par alias
  "icons": { "<id>": "data:image/webp;base64,…" },                  // celles des seuls pions entièrement identifiés
  "pois": {}, "annotations": {}
}
```

Un pion non identifié y a pour type `unknown-place` ou `unknown-character`, sans nom ni description. Un pion dont le groupe sait tout porte `notes: true` : on peut y attacher des notes. Un lieu « Sur la carte » porte `chart` : `only` tant que sa case n'est pas explorée, puis `also`.

## Protocole des rooms, version 10

JSON, un objet par message.

| Sens | Message | Contenu |
|---|---|---|
| joueur → MJ | `hello` | `v`, `name`, `id` (identifiant du navigateur, pour retrouver sa couleur) |
| | `ann:put` | `ann`, `n` |
| | `ann:del` | `id`, `n` |
| | `undo`, `redo` | |
| | `color` | `color` : celle que le joueur voudrait |
| | `ping` | `q`, `r` |
| | `alive` | |
| MJ → joueur | `welcome` | `v`, `view`, `you: { name, color }`, `n` |
| | `patch` | `patch: { set, del, meta }`, `n` |
| | `peers` | `list`, `taken` : couleurs prises, absents compris |
| | `you` | `you` : sa couleur a changé |
| | `history` | `undo`, `redo` : ce qu'il peut faire ; `done: 'undo' \| 'redo' \| 'stale'` en réponse à sa demande |
| | `ping` | `q`, `r`, `by`, `color` |
| | `look` | `q`, `r`, `s` (zoom, en pixels par case), `color` : amener la vue ici. Ignoré avant la 1.14 |
| | `alive`, `bye` | |
| | `refused` | `reason: 'version' \| 'full'` |

`n` est le numéro du dernier `patch`. Le joueur renvoie celui qu'il a reçu : si le MJ a modifié l'annotation depuis, le message est écarté.

Limites côté MJ : 24 joueurs, 1 000 annotations par campagne, 20 000 caractères par message, débit limité par joueur.
