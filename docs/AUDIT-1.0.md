# Audit de la version 1.0

Mené le 30 décembre 2026, par relecture, recherches automatiques et essais dans Chrome. Pas d'audit externe.

## Corrigé pendant l'audit

| Gravité | Constat | Correction |
|---|---|---|
| Haute | Un joueur qui rejoignait la room interrompait la saisie en cours du MJ | Le panneau n'est plus reconstruit pendant une saisie |
| Haute | Un groupe supprimé pendant sa room pouvait être réenregistré par une annotation tardive | Room fermée et sauvegardes en attente annulées avant la suppression |
| Haute | Le même monde dans deux onglets : chacun écrasait l'autre en silence | Avertissement dans le second onglet |
| Moyenne | Aucune politique de sécurité du contenu | CSP stricte dans `index.html`, vérifiée par les tests de navigateur |
| Moyenne | Identifiants comme « constructor » acceptés depuis le réseau et les fichiers | Refusés par `isId()` |
| Moyenne | Bouton « Ouvrir une room » hors de l'écran sous 1400 px de large | Bandeau adapté et testé de 800 à 1920 px |
| Moyenne | Tests de navigateur absents du projet | Dossier `e2e/`, lancé par GitHub Actions |
| Faible | La couche `app` dépendait de `ui` | Affichage des messages fourni à la construction |
| Faible | Textes de licence des composants tiers absents | `LICENCES-TIERCES.md` |
| Faible | Icônes et exports inutiles, `npm test` incompatible avec Windows | Nettoyés |

## Vérifié

- **Confidentialité** : les joueurs ne reçoivent que la projection. Les tests cherchent les secrets dans les messages réellement envoyés.
- **Droits des joueurs** : ni les notes du MJ, ni la brume, ni les réglages du pion ne sont accessibles, même avec un client modifié.
- **Injection** : le texte des utilisateurs n'est jamais interprété comme du HTML.
- **Hébergement** : le site fonctionne dans un sous-dossier, comme sur GitHub Pages.
- **Fichiers** : les entrées invalides sont refusées ou nettoyées ; les anciens documents sont mis à niveau.
- **Couches** : aucun import de `core` vers l'extérieur.

## Performances

Monde de 3 353 biomes sur une zone de 406 000 cases, écran 1920 × 1080, machine **sans carte graphique**, donc cas défavorable.

| Niveau | Objets dessinés | Temps par image |
|---|---|---|
| Continents | 800 à 3 800 points de côte | 19 à 50 ms |
| Biomes, vue large | 1 395 biomes | 110 ms |
| Biomes, vue courante | 324 biomes | 52 ms |
| Cases, vue large | 6 808 cases | 36 ms |
| Cases, vue courante | 1 813 cases | 17 ms |

Le fichier de ce monde pèse moins de 0,3 Mo.

## Risques restants

- **Rooms entre deux réseaux : jamais testées.** C'est le principal inconnu.
- **Service public de PeerJS** : gratuit, sans garantie. En panne, on ne peut plus rejoindre une room, mais les joueurs déjà connectés restent.
- **Firefox et Safari** : non testés.
- **Deux onglets** : l'avertissement n'empêche pas l'écrasement.
- **Mise à jour du site pendant une partie** : MJ et joueurs doivent recharger. Des versions incompatibles sont détectées et expliquées au joueur.
