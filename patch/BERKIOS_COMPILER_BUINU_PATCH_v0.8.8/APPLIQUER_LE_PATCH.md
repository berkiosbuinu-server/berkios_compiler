# Mise à jour de berkios_compiler — BERKIOS CODE 0.8.8 + BUINU

Cette archive est un **patch d'overlay** pour le dépôt existant `berkiosbuinu-server/berkios_compiler`.

## Application

1. Cloner ou ouvrir le dépôt existant :
   `git clone https://github.com/berkiosbuinu-server/berkios_compiler.git`
2. Créer une branche :
   `git switch -c feature/buinu-standard-library`
3. Extraire le contenu de cette archive à la racine du dépôt. Le dossier `compiler/` vient se superposer au dossier existant `compiler/`.
4. Ne pas supprimer les autres dossiers racine du dépôt (`.github/`, `host/`, `examples/`, etc.). Cette archive ne les remplace pas.
5. Depuis `compiler/`, exécuter :
   `npm run test:publish`
   `node bin/berkios.mjs core examples/core/buinu-demo.bks`
   `npm pack --dry-run`
6. Vérifier le diff puis pousser la branche et ouvrir une Pull Request vers `main`.

## Contenu

- Source BERKIOS CODE issue de l'archive officielle locale `BERKIOS_NPM_RELEASE_v0.8.8.zip`.
- Intégration de la résolution des imports `buinu/<module>` dans `berkios core` et `berkios check`.
- BUINU initial : `math`, `text`, `collections`, `validation`.
- Exemple exécutable `examples/core/buinu-demo.bks`.
- Test automatisé `tests/buinu-stdlib.test.mjs` ajouté à `test:publish`.
- README et documentation BUINU.

## Vérification effectuée dans l'environnement de préparation

- `npm run test:publish` : **87 réussis, 0 échec**.
- Exécution de `examples/core/buinu-demo.bks` : réussie, sortie `12`, `100`, `20`.
- `npm pack --dry-run` : réussi, les fichiers `stdlib/buinu/*.bks` sont inclus.

La suite complète `npm test` lancée depuis le seul dossier extrait de l'archive ne constitue pas un contrôle valide du dépôt monorepo : certains tests attendent des dossiers racine absents de l'archive de publication (`examples/application/offline-first`, `host/berkios-host`). Il faut exécuter la suite complète après superposition dans le dépôt existant.

## Important

Cette préparation n'a pas publié de nouvelle version npm et n'a pas modifié la branche `main`. La version npm publiée `0.8.8` reste inchangée. Avant publication de BUINU sur npm, préparer une version suivante (par exemple `0.8.9`) et relancer la suite complète dans le dépôt.
