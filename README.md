# WNAM

**English** · [Français](README.fr.md)

Hex maps for medieval-fantasy role-playing games: the GM draws a world, and each party of players discovers only what it explores, live.

![The GM's view: explored terrain, fog and party token](docs/capture-en.png)

A 100% static site in plain JavaScript, with no build step and no dependency to install in order to use it.

## What it does

- **World**: 37-hex biomes placed freely, to the nearest hex; hex-by-hex retouches, places, characters, imported icons, continents and countries painted hex by hex or filled in one click, secret notes and places.
- **Hidden continents**: each party gets the map of the continents you choose, with or without country borders, and does not even know the others exist.
- **Three zoom levels**: hexes, biomes, continents, with an adjustable switch to continents for small maps, and an optional parchment map with inked coasts and relief. Only what is on screen gets drawn.
- **Campaigns**: each party has its own fog, tokens to identify ("?", then the type, then everything) and annotations, on a shared world. A place may be known from the map only, and anyone can sign notes on an identified token. A right click on a hex (or a long press) adds a note, a token or a ping. A character has the same position for all, or one per party.
- **Rooms**: players join with a link or a code, and only receive what their party knows. The GM can bring every screen to the same spot. Each player has their own colour and their own undo.
- **Travel**: dragging the party token draws its route hex by hex in dashed red, and it walks it on every screen once the GM agrees. The GM can set up a surprise stop on the way. The whole voyage stays on the map, with its hexes counted.
- **Keyboard shortcuts** everyone can change, with WASD or ZQSD to move around.
- **Saving** in the browser, and in a folder on the computer if the GM chooses one.
- **English and French**, following the browser or your own choice.

## Try it locally

You need Node 22 or later.

```
npm start        # http://localhost:8080
```

Without Node, using Python: run `python -m http.server 8080` in this folder (`python3` on Mac and Linux), then open the same address.

Opening `index.html` with a double-click does not work in any browser: they refuse modules that do not come from a server.

## Publish it on GitHub Pages

1. Create an empty repository on GitHub, then, in this folder:

   ```
   git init -b main
   git add .
   git commit -m "First version"
   git remote add origin https://github.com/YOUR-ACCOUNT/YOUR-REPO.git
   git push -u origin main
   ```

2. In the repository: **Settings → Pages → Build and deployment → Source: GitHub Actions**.
3. **Actions** tab: run "Publier le site" (publish the site) again if its first run came before step 2.

The site is then available at `https://YOUR-ACCOUNT.github.io/YOUR-REPO/`, and is updated on every push to `main`.
With a free account, GitHub Pages requires a public repository. Your worlds are never sent there: they stay with you.

After an update, the GM and the players must reload the page.

## Compatibility

| | Chrome, Edge (computer) | Firefox, Safari | Phone |
|---|---|---|---|
| Playing, drawing | Tested | Intended, not tested | Player interface adapted, tested at a reduced size |
| Backup folder | Yes | No: manual export | No |

Rooms connect browsers directly to one another. Some corporate or mobile networks block these connections.

## Documentation

The code comments are in English; the documents below are in French.

- [CLAUDE.md](CLAUDE.md): project rules, for Claude and humans alike
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): how it is built, and why
- [docs/FORMATS.md](docs/FORMATS.md): world and campaign files, room protocol
- [docs/ROADMAP.md](docs/ROADMAP.md): what remains to be done
- [docs/AUDIT-1.0.md](docs/AUDIT-1.0.md): audit of version 1.0
- [CHANGELOG.md](CHANGELOG.md)

## Tests

```
npm test                                   # unit tests, nothing to install
npm ci && npx playwright install chromium  # only once
npm run test:e2e                           # real browser, real rooms
```

## Licences

WNAM is released under the [MIT licence](LICENSE): use it, change it and share it freely, as long as you keep the licence text.

- The logo (`assets/icon.svg`) is a nod to a League of Legends character, and is not covered by this licence: replace it if you publish your own version. WNAM is not affiliated with or endorsed by Riot Games, which owns League of Legends.
- The Golarion example map (`assets/examples/`) is an unofficial fan map, and is not covered by this licence either. Paizo's permission is personal: if you publish your own version, follow its policy yourself or [remove the map](assets/examples/LICENSE-golarion.txt), and always remove it for commercial use. WNAM uses trademarks and/or copyrights owned by Paizo Inc., used under Paizo's Community Use Policy (paizo.com/communityuse). We are expressly prohibited from charging you to use or access this content. WNAM is not published, endorsed, or specifically approved by Paizo. For more information about Paizo Inc. and Paizo products, visit paizo.com.
- Third-party components keep their own licences: [LICENCES-TIERCES.md](LICENCES-TIERCES.md).
- The worlds you create are yours.

Made by Deneyr, developed with Claude.
