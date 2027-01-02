# Timonier, un agent façon NOCA sur Android

Décrivez une tâche : l'agent la planifie, l'exécute à l'écran, puis vérifie son résultat. Vous
gardez la barre, car il demande votre accord avant d'agir.

C'est un portage indépendant du fonctionnement de
[NOCA](https://github.com/NVIDIA/NOCA) (NVIDIA-Labs Open Computer Agent), d'après son
[guide de démarrage](https://github.com/NVIDIA/NOCA/blob/main/hosted_docs/docs/quickstart/index.mdx).
Le code est original. Le projet n'est ni affilié à NVIDIA, ni approuvé par elle.

## Installer et lancer une première tâche

Il faut Android 11 ou plus récent.

1. Installez l'APK et ouvrez **Timonier**.
2. Touchez **Relier un modèle**, choisissez un fournisseur et collez votre clé.
3. Touchez **Choisir** pour prendre un modèle qui accepte les images, puis **Tester et enregistrer**.
4. Écrivez une tâche, ou prenez un exemple, et touchez **Lancer la tâche**.

Pour agir dans vos propres apps, choisissez **Ce téléphone** : l'app vous guide pour activer
l'accès à l'écran. Le **Navigateur isolé** n'a besoin d'aucune autorisation.

## Correspondance avec le guide NOCA

Docker, Multipass et OpenShell n'existent pas sur un téléphone. L'agent tourne donc dans l'app.

| NOCA | Timonier |
|---|---|
| `noca router provider create`, routes `planning` et `general` | Réglages, un ou deux modèles compatibles OpenAI |
| `noca router probe` | **Tester et enregistrer** : vérifie l'appel d'outils et la vision |
| VM Ubuntu (`noca vm create`) | Navigateur isolé, ou le téléphone lui-même |
| `noca task start / status / result` | Accueil et écran de la tâche |
| `noca task events` | Journal et captures, conservés comme preuves |
| `noca task respond` | Carte d'accord, dans l'app ou par-dessus les autres |
| `--approve-tools` | Autonomie « Autonome », sauf actions sensibles |
| Planificateur, exécutants, évaluateur | Les mêmes rôles, étapes exécutées l'une après l'autre |

Non repris : machines et tâches multiples en parallèle, terminal, serveurs MCP, compétences
(*skills*), transfert de fichiers et isolation par bac à sable OpenShell.

## Garde-fous

- Une action approuvée est annulée si l'écran a changé entre-temps.
- Payer, envoyer, supprimer, autoriser ou écrire un mot de passe demande toujours un accord. Le
  repérage se fait sur le libellé du bouton, en français et en anglais : il peut en manquer.
- L'agent ne peut ni voir ni toucher Timonier, donc pas ses propres demandes d'accord.
- Une tâche ne réussit que si chaque exigence cite une observation réellement enregistrée.
- Après un arrêt brutal, la tâche revient « Interrompue » et perd son autonomie complète.
- La clé est chiffrée par l'Android Keystore. Le HTTP simple est refusé hors du réseau local.

Avec **Ce téléphone**, tout ce qui s'affiche part chez votre fournisseur de modèle. Un texte
affiché peut aussi tenter de détourner l'agent : évitez le mode « Autonome » sur des comptes
importants.

## Compiler

```bash
cd timonier && ./gradlew testDebugUnitTest assembleRelease
```

L'APK de version est signé avec la clé de débogage, pour s'installer directement. Utilisez votre
propre clé avant de le distribuer. Le workflow `Timonier APK` produit le même fichier.

- `core/` : boucle de l'agent, règles d'accord, client des modèles, stockage. Sans dépendance à l'interface.
- `target/` : navigateur isolé, service d'accessibilité, affichage par-dessus les apps.
- `ui/` : écrans en Jetpack Compose.
