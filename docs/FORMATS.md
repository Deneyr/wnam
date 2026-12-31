# Formats

Les fichiers sont du JSON. Lecture, migration et nettoyage : `js/core/schema.js`. Les coordonnées de cases sont axiales (q, r), côté plat en haut. Une clé `"q,r"` désigne une case ; une clé `"a,b"` désigne une tuile technique de 37 cases (`js/core/chunks.js`).

## Monde (`*.monde.json`), version 3

```jsonc
{
  "format": "hexmonde/world", "version": 3,
  "id": "…", "name": "…", "savedAt": 1798656141000,
  "biomes": {
    "0,0": {                    // case centrale du biome, « q,r »
      "t": "f",                 // terrain (code de core/terrain.js)
      "n": "Bois-Noir",         // nom, facultatif
      "note": "…",              // MJ seulement, facultatif
      "z": "<poiId>"            // facultatif : pays ou continent auquel il appartient
    }
  },
  "cells": { "0,0": "....l…" }, // par tuile « a,b » : 37 caractères, un terrain ou « . » si la case n'est pas retouchée
  "pois": {
    "<id>": {
      "id": "<id>", "q": 0, "r": 0,
      "type": "city",           // core/poi-types.js
      "name": "…", "desc": "…", // montrés à qui connaît le lieu
      "note": "…",              // MJ seulement
      "secret": false,
      "rank": 1,                // facultatif : 1 visible jusqu'au zoom continents, 2 biomes, 3 cases
      "obvious": true,          // facultatif : reconnu au premier regard
      "icon": "<iconId>",       // facultatif : icône importée, à la place de celle du type
      "continent": "<poiId>"    // facultatif, pays seulement
    }
  },
  "icons": {                    // 100 au plus
    "<id>": { "id": "<id>", "name": "…", "src": "data:image/webp;base64,…" } // 96 × 96, WebP ou PNG, 64 000 caractères au plus
  },
  "annotations": {}             // MJ seulement, jamais envoyées
}
```

Terrain d'une case : sa retouche, sinon son biome, sinon la mer. Deux centres de biomes sont à 7 cases au moins ; à la lecture, un biome qui en chevauche un autre est ignoré.

Version 1 → 2 : les biomes étaient rangés par tuile, avec leurs retouches dans `c`. Chacun garde sa place ; la mer et les hauts-fonds sans nom deviennent de simples retouches.

Version 2 → 3 : rien à convertir. Le numéro change pour qu'une page restée sur l'ancienne version refuse le fichier au lieu d'en effacer les nouveaux terrains, les territoires et les icônes.

## Campagne (`*.campagne.json`), version 2

```jsonc
{
  "format": "hexmonde/campaign", "version": 2,
  "id": "…", "name": "…", "worldId": "…", "worldName": "…", "savedAt": 1798656141000,
  "atlas": true,                        // le groupe a la carte des continents ; true si absent
  "fog": { "0,0": "0012…" },            // 37 chiffres : 0 inconnue, 1 terrain seul, 2 explorée
  "revealed": { "<poiId>": true },      // true montré, false caché ; absent = automatique
  "known": { "<poiId>": 1 },            // 0 « ? », 1 type, 2 tout ; absent = 0, ou 2 si le pion est obvious
  "moved": { "<poiId>": { "q": 1, "r": 2 } }, // position d'un personnage pour ce groupe
  "annotations": {
    "<id>": {
      "id": "<id>", "q": 0, "r": 0,
      "kind": "note",                   // ou "token"
      "text": "…", "color": "#d8432f", "author": "…",
      "gmOnly": true,                   // facultatif
      "sight": 2, "glimpse": 1, "autoReveal": true // pion du groupe ("token" seulement), facultatifs
    }
  }
}
```

Version 1 → 2 : ajout de `known`. Une campagne de version 1 porte `legacy: true` jusqu'à son ouverture avec son monde ; `keepKnowledge()` identifie alors tout ce que le groupe avait découvert.

## Vue d'un groupe

Produite par `projectForPlayers()`. C'est tout ce qu'un joueur reçoit.

```jsonc
{
  "meta": { "name": "Les Corbeaux gris", "lands": true },           // lands : ce monde a des territoires, sans dire lesquels
  "atlas": { "<clé>": [x0, y0, x1, y1] },          // silhouettes, en dixièmes d'unité
  "chunks": { "0,0": { "s": "..fF…", "o": "0011…", "a": ["b1x…"] } }, // s : . inconnue, minuscule terrain seul, MAJUSCULE explorée
                                                                    // o : rang de l'alias du biome dans a, plus un ; 0 = aucun ou inconnu
  "biomes": { "b1x…": { "n": "Bois-Noir", "z": "<poiId>" } },       // nom et territoire connus, par alias
  "icons": { "<id>": "data:image/webp;base64,…" },                  // celles des seuls pions entièrement identifiés
  "pois": {}, "annotations": {}
}
```

Un pion non identifié y a pour type `unknown-place` ou `unknown-character`, sans nom ni description.

## Protocole des rooms, version 5

JSON, un objet par message.

| Sens | Message | Contenu |
|---|---|---|
| joueur → MJ | `hello` | `v`, `name` |
| | `ann:put` | `ann` |
| | `ann:del` | `id` |
| | `ping` | `q`, `r` |
| | `alive` | |
| MJ → joueur | `welcome` | `v`, `view`, `you` |
| | `patch` | `patch: { set, del, meta }` |
| | `peers` | `list` |
| | `ping` | `q`, `r`, `by`, `color` |
| | `alive`, `bye` | |
| | `refused` | `reason: 'version' \| 'full'` |

Limites côté MJ : 24 joueurs, 1 000 annotations par campagne, 20 000 caractères par message, débit limité par joueur.
