# Arcfall — le Gardien des Terres de Braise

Un run-and-gun d'exploration original, dans l'esprit des grands jeux d'action Amiga du début des
années 90 (grands niveaux ouverts à fouiller, tir dans toutes les directions, arc électrique,
mode boule, smart bomb), avec un confort de jeu actuel.

Tout est généré par le code : aucun fichier image ni son. Le jeu tient dans `index.html` et
`game.js`, sans dépendance ni étape de compilation.

## Jouer

Ouvrez `arcfall/index.html` dans un navigateur, ou servez le dépôt :

```bash
python3 -m http.server 8000   # puis http://localhost:8000/arcfall/
```

| Action | Clavier / souris | Manette |
|---|---|---|
| Bouger / viser (8 directions) | Flèches / WASD | Stick gauche / croix |
| Viser à 360° | Souris | Stick droit (tire aussi) |
| Sauter (Bas + Saut : traverser une passerelle) | Espace / Z | A |
| Tirer | X / J / clic gauche | X / RT |
| Arc électrique (maintenir, se balaie avec la visée) | C / K / clic droit | LB / LT |
| Gyro (boule) — puis Tirer pour poser des mines | Maj / L | B |
| Nova (détruit tout à l'écran) | V / N | Y |
| Changer d'arme | Q / Tab | RB |
| Pause · son · plein écran | Entrée · M · F | Start |

Sur écran tactile, un stick virtuel et des boutons s'affichent.

## Android

Le dossier `arcfall/android/` contient l'application Android (Kotlin). Le jeu y est embarqué
tel quel : c'est le même `index.html` + `game.js`, copié dans l'APK à la compilation et servi
en local, donc il tourne entièrement **hors ligne**.

- plein écran immersif en paysage, écran maintenu allumé ;
- commandes tactiles : stick virtuel sur la moitié gauche, boutons SAUT, TIR, ARC, GYRO,
  NOVA, ARME et pause ; toucher l'écran valide les menus ;
- manettes Bluetooth : A saut, X/RT tir, LB/LT arc, B gyro, Y nova, RB/Select arme,
  Start pause, **stick droit pour viser à 360°** ;
- vibrations (coup reçu, écrasement du boss, nova, mort) ;
- pause avec le bouton Retour et quand on quitte l'application ; record sauvegardé.

**Installer l'APK** : le workflow GitHub Actions `Arcfall APK` compile l'application à chaque
push qui touche `arcfall/`. Sur la branche principale, il publie `arcfall.apk` dans la release
**arcfall-apk** du dépôt : téléchargez-le sur le téléphone, ouvrez-le et autorisez
l'installation depuis cette source. Sur les autres branches, l'APK est dans l'onglet
*Actions* → exécution → artefact `arcfall-apk`.

En local : `cd arcfall/android && ./gradlew assembleDebug` (Android SDK requis), ou ouvrez
`arcfall/android/` dans Android Studio. L'APK « release » est signé avec la clé de debug pour
s'installer directement ; remplacez-la par votre propre clé avant une publication sur un store.

## Contenu

- **Un grand secteur** en cinq zones : terres de braise, ascension, crête et caverne, champ
  d'aiguilles, arène. Plusieurs chemins (la crête ou la caverne) et caméra qui suit en x et en y.
- **3 armes améliorables** (niveaux 1 à 3) : Éventail (tir dispersé), Lance (laser perçant),
  Ricochet (boules rebondissantes). Les capsules d'arme changent de type toutes les 1,4 s :
  on choisit en les attrapant au bon moment.
- **Arc électrique** continu qui se balaie autour du héros et grignote aussi les murs friables.
- **Gyro** : boule plus rapide qui passe dans les tunnels d'une tuile, pose des mines,
  et encaisse moitié moins de dégâts. Jauge d'énergie qui se recharge.
- **4 types d'ennemis** (rampant, drone, tourelle, sauteur) et un boss en deux phases,
  le **Gardien Hexacœur** : salves visées, anneaux de projectiles, drones, écrasement au sol
  avec ondes de choc.
- **73 éclats** à ramasser (50 = une vie), **3 zones secrètes** (mur friable, plateformes
  cachées, tunnel gyro), capsules de soin, nova et vie.
- **Confort moderne** : barre de vie plutôt que mort en un coup, balises de sauvegarde qui
  soignent, « coyote time » et saut mémorisé, hauteur de saut variable, continues illimités,
  record sauvegardé, score de fin avec bonus de temps et de secrets.
- **Rendu** : 400×225 pixels mis à l'échelle, halo lumineux additif, parallaxe sur trois plans,
  particules, tremblements d'écran, arrêt sur image aux impacts, HUD net en haute résolution.
- **Musique** : trois morceaux originaux (niveau, boss, victoire) joués par un petit
  séquenceur Web Audio, et des bruitages synthétisés.

## Comment c'est fait

`game.js` est organisé en sections : audio et musique, entrées (clavier, souris, manette,
tactile), niveau (construit par des appels `rect()` lisibles, puis pré-rendu une fois en
tuiles), physique, joueur, ennemis, boss, projectiles, caméra, rendu et HUD.

Pour les tests automatisés, `window.__arcfall` expose `start()`, `warp(x, y)` (en tuiles)
et `god()`.

## Pistes pour la suite

- D'autres secteurs (glace, usine, cité engloutie) et un écran de sélection.
- Un éditeur de niveau qui exporte la liste des `rect()`.
- Des réglages (difficulté, touches, volume) et des tableaux de scores en ligne.
