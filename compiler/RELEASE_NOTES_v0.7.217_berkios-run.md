# BERKIOS v0.7.217 — `berkios run` : lancement unifié (étape 1 de la bibliothèque standard)

## Ce qui change
- `berkios run` (alias `berkios lancer`) devient le point d'entrée unique :
  - `berkios run` : lance le projet du dossier courant (`berkios.project.json` et son `entry`, sinon `main.bk`, sinon `main.bks`).
  - `berkios run <dossier>` : lance le projet de ce dossier.
  - `berkios run main.bk` : application BERKIOS CODE — interface → hôte d'aperçu (navigateur), commande → exécution CLI.
  - `berkios run main.bks` : programme BERKIOS Core (équivalent de `berkios core`).
  - `berkios run x.berkios` et `concurrence native` : inchangés.
- Options placées AVANT le fichier : `--port N`, `--no-open` / `--sans-ouvrir`, `--target web`.
  Tout ce qui suit le fichier est transmis au programme (en mode projet, après `--`).
- `--target windows|android|linux|macos` : refus explicite (code 2). Aucune cible n'est simulée tant que le Runtime Host n'existe pas.
- Sécurité : l'entrée du manifeste doit rester dans le dossier du projet (y compris après résolution des liens symboliques).

## Compatibilité
`apercu`, `lancer`, `core`, `concurrence`, `construire` : comportement conservé.

## Limite connue
Pour une application avec interface, l'hôte actuel est le navigateur (aperçu). La fenêtre native sans Studio est l'objet de l'étape suivante (Runtime Host).

## Vérification
Suite du compilateur : 144 réussis, 0 échec (137 existants + 7 nouveaux dans `tests/run.test.mjs`).
Essai réel : `berkios nouveau main.bk` puis `berkios run` sert l'application sur 127.0.0.1.
