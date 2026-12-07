# BERKIOS GRAPHIC v0.7.211 — dépendances locales du build

## Ajouts
- Résolution des dépendances locales directes et transitives via `dependencies` dans `berkios.project.json` et `berkios.library.json`.
- Vérification des noms, chemins internes au projet, versions exactes et manifestes JSON.
- Détection des cycles et des définitions incompatibles d’une même dépendance.
- Génération de `berkios.lock.json` avec version verrouillée, chemin relatif et empreinte SHA-256 du manifeste.
- Copie des dépendances résolues dans le dossier `dependencies/` du build et ajout des dépendances au `build-manifest.json`.
- Exclusion de `.git` et `node_modules` lors de la copie des dépendances.

## Limites connues
- Les dépendances doivent être locales au dossier du projet; aucun registre distant ni téléchargement automatique.
- Les contraintes de version acceptées sont une version exacte ou `*`; les plages semver ne sont pas prises en charge.
- La résolution et l’empaquetage ne connectent pas encore les imports de bibliothèques au compilateur BERKIOS CODE.
- La cible de build demeure `json`; pas de binaire natif.

## Tests
- `npm test` dans `compiler/` : 132 tests réussis, 0 échec.
