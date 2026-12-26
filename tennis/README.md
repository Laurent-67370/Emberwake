# Ligne de Fond — simulation de tennis 3D pour Android

Jeu de tennis 3D original, jouable au doigt ou à la manette, hors ligne. Son schéma de commandes
(maintenir un coup, viser au stick, puis frapper) et ses outils de replay s'inspirent de
*Tennis Horizon Pro*, un jeu PC sous Unreal Engine. **Aucun fichier de ce jeu n'est repris** :
code, joueurs, courts et sons sont générés par le code de ce dossier.

## Contenu

- **Physique de balle** : traînée, effet Magnus (lifté, slicé, latéral), rebond selon la surface, bande du filet.
- **Coups** : lifté, à plat, slicé, lob, amortie, volée, smash, service en trois effets.
- **5 courts** : dur, terre battue, gazon, parc, salle. **8 joueurs** fictifs, chacun avec son style.
- **Modes** : match (tie-break à deux sets gagnants), tournoi sauvegardé, entraînement à la machine à balles.
- **5 caméras de jeu**, replay avec 10 caméras et ralenti, **Close Call** sur les balles limites.
- **4 niveaux**, frappe simple ou au timing, placement assisté ou manuel.

Simplification : les joueurs ne changent pas de côté, le vôtre reste toujours en bas de l'écran.

## Commandes

| Action | Tactile | Manette | Clavier |
|---|---|---|---|
| Se déplacer / viser | Pouce gauche | Stick gauche | Flèches |
| Sprinter | Stick poussé à fond | LT | Maj |
| Lifté, à plat, slicé, lob | Boutons (maintenir) | X, A, B, Y puis RT | J, K, L, I |
| Amortie | Bouton | RB | U |
| Caméra | Icône | Croix ← → | C |
| Replay, ralenti, Close Call | Boutons après le point | L3, R3, croix ↓ | R, –, V |

Au service : maintenir un coup pour lancer la balle, relâcher quand la jauge atteint le repère.

## Installer

La CI publie l'APK dans la release [`tennis-apk`](https://github.com/Laurent-67370/emberwake/releases/tag/tennis-apk).
Il est signé avec une clé de débogage : il s'installe directement, mais il faut une vraie clé pour le Play Store.

Dans un navigateur : `python3 -m http.server` dans ce dossier, puis `http://localhost:8000`.

## Développer

- `src/physics.js`, `rules.js`, `match.js` : le jeu sans affichage ; `athlete.js`, `venue.js`, `main.js` : l'image et l'interface.
- `node tools/sim.mjs [ia|courts|humain]` : vérifie la physique et le score, puis simule des matchs pour l'équilibrage.
- `node tools/e2e.mjs <dossier> none [match|menus]` : joue dans Chromium et enregistre des captures.
- `vendor/three.module.min.js` : three.js r170 (licence MIT).
